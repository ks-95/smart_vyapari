-- =============================================================================
-- Smart-Vyapari migration 0010: Inventory search, Dashboard KPIs & Reports
--
--   list_inventory(...)            searchable, filterable inventory list
--   get_variant_movements(...)     movement ledger for a single variant
--   get_dashboard_summary(...)     KPIs, daily chart, low stock, recent activity
--   get_stock_movements_report(..) date/type filtered movement report (owner/mgr)
--   get_audit_logs_report(...)     audit log viewer (owner/manager)
--
-- Purchase (cost) prices & inventory cost valuation are strictly restricted to
-- owner and manager roles. Staff receive NULL for cost fields.
-- =============================================================================

create or replace function public.list_inventory(
  p_search          text default null,
  p_category_id     uuid default null,
  p_manufacturer_id uuid default null,
  p_size            text default null,
  p_low_stock_only  boolean default false,
  p_limit           integer default 200
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop      uuid := private.current_shop_id();
  v_can_cost  boolean;
  v_threshold integer := 5;
  v_q         text := lower(btrim(coalesce(p_search, '')));
  v_size      text := lower(btrim(coalesce(p_size, '')));
  v_limit     integer := least(greatest(coalesce(p_limit, 200), 1), 500);
begin
  if v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;

  v_can_cost := private.has_shop_role(v_shop, array['owner', 'manager']::public.member_role[]);
  select coalesce(low_stock_threshold, 5) into v_threshold from public.shops where id = v_shop;

  return coalesce((
    select jsonb_agg(item)
    from (
      select jsonb_build_object(
        'variant_id', v.id,
        'product_id', p.id,
        'product_name', p.name,
        'category_id', c.id,
        'category_name', c.name,
        'manufacturer_id', m.id,
        'manufacturer_name', m.name,
        'size', v.size,
        'sku', v.sku,
        'barcode', b.barcode_value,
        'purchase_price', case when v_can_cost then v.purchase_price else null end,
        'selling_price', v.selling_price,
        'mrp', v.mrp,
        'uniform_pricing', l.uniform_pricing,
        'quantity', coalesce(sb.quantity, 0),
        'is_low_stock', coalesce(sb.quantity, 0) <= v_threshold,
        'updated_at', coalesce(sb.updated_at, v.updated_at)
      ) as item
      from public.product_variants v
      join public.product_lines l on l.id = v.line_id and l.shop_id = v.shop_id
      join public.products p on p.id = l.product_id and p.shop_id = v.shop_id
      join public.manufacturers m on m.id = l.manufacturer_id and m.shop_id = v.shop_id
      left join public.categories c on c.id = p.category_id and c.shop_id = v.shop_id
      left join public.barcodes b on b.variant_id = v.id and b.shop_id = v.shop_id and b.is_primary
      left join public.stock_balances sb on sb.variant_id = v.id and sb.shop_id = v.shop_id
      where v.shop_id = v_shop
        and v.is_active
        and p.is_active
        and (p_category_id is null or p.category_id = p_category_id)
        and (p_manufacturer_id is null or l.manufacturer_id = p_manufacturer_id)
        and (v_size = '' or lower(coalesce(v.size, '')) = v_size)
        and (not coalesce(p_low_stock_only, false) or coalesce(sb.quantity, 0) <= v_threshold)
        and (
          v_q = ''
          or position(v_q in lower(p.name)) > 0
          or position(v_q in lower(m.name)) > 0
          or position(v_q in lower(coalesce(c.name, ''))) > 0
          or position(v_q in lower(coalesce(v.size, ''))) > 0
          or position(v_q in lower(v.sku)) > 0
          or position(v_q in lower(coalesce(b.barcode_value, ''))) > 0
        )
      order by p.name asc, m.name asc, v.created_at asc
      limit v_limit
    ) sub
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_variant_movements(
  p_variant_id uuid,
  p_limit      integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop  uuid := private.current_shop_id();
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 500);
begin
  if v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;

  if not exists (select 1 from public.product_variants v where v.id = p_variant_id and v.shop_id = v_shop) then
    raise exception 'Item not found' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(item)
    from (
      select jsonb_build_object(
        'id', sm.id,
        'movement_type', sm.movement_type,
        'quantity_delta', sm.quantity_delta,
        'previous_balance', sm.previous_balance,
        'new_balance', sm.new_balance,
        'performed_by', sm.performed_by,
        'performed_by_name', coalesce(pr.full_name, 'User'),
        'notes', sm.notes,
        'reference', sm.reference,
        'created_at', sm.created_at
      ) as item
      from public.stock_movements sm
      left join public.profiles pr on pr.id = sm.performed_by
      where sm.shop_id = v_shop and sm.variant_id = p_variant_id
      order by sm.created_at desc
      limit v_limit
    ) sub
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_dashboard_summary(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop        uuid := private.current_shop_id();
  v_can_val     boolean;
  v_threshold   integer := 5;
  v_days        integer := least(greatest(coalesce(p_days, 30), 1), 365);
  v_since       timestamptz := now() - (v_days || ' days')::interval;
  v_variants    integer;
  v_units       bigint;
  v_cost_val    numeric(14, 2);
  v_sell_val    numeric(14, 2);
  v_low_count   integer;
  v_sales_units bigint;
  v_sales_rev   numeric(14, 2);
  v_purch_units bigint;
begin
  if v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;

  v_can_val := private.has_shop_role(v_shop, array['owner', 'manager']::public.member_role[]);
  select coalesce(low_stock_threshold, 5) into v_threshold from public.shops where id = v_shop;

  select
    count(*)::integer,
    coalesce(sum(coalesce(sb.quantity, 0)), 0)::bigint,
    coalesce(sum(coalesce(sb.quantity, 0) * v.purchase_price), 0)::numeric(14, 2),
    coalesce(sum(coalesce(sb.quantity, 0) * v.selling_price), 0)::numeric(14, 2),
    count(*) filter (where coalesce(sb.quantity, 0) <= v_threshold)::integer
  into v_variants, v_units, v_cost_val, v_sell_val, v_low_count
  from public.product_variants v
  join public.product_lines l on l.id = v.line_id and l.shop_id = v.shop_id
  join public.products p on p.id = l.product_id and p.shop_id = v.shop_id
  left join public.stock_balances sb on sb.variant_id = v.id and sb.shop_id = v.shop_id
  where v.shop_id = v_shop and v.is_active and p.is_active;

  select
    coalesce(sum(abs(sm.quantity_delta)) filter (where sm.movement_type = 'sale'), 0)::bigint,
    coalesce(sum(abs(sm.quantity_delta) * v.selling_price) filter (where sm.movement_type = 'sale'), 0)::numeric(14, 2),
    coalesce(sum(sm.quantity_delta) filter (where sm.movement_type in ('opening', 'purchase')), 0)::bigint
  into v_sales_units, v_sales_rev, v_purch_units
  from public.stock_movements sm
  join public.product_variants v on v.id = sm.variant_id and v.shop_id = sm.shop_id
  where sm.shop_id = v_shop and sm.created_at >= v_since;

  return jsonb_build_object(
    'days', v_days,
    'low_stock_threshold', v_threshold,
    'total_variants', v_variants,
    'total_units', v_units,
    'total_cost_value', case when v_can_val then v_cost_val else null end,
    'total_selling_value', case when v_can_val then v_sell_val else null end,
    'low_stock_count', v_low_count,
    'sales_units', v_sales_units,
    'sales_revenue', case when v_can_val then v_sales_rev else null end,
    'purchase_units', v_purch_units,
    'low_stock_items', coalesce((
      select jsonb_agg(item)
      from (
        select jsonb_build_object(
          'variant_id', v.id,
          'product_name', p.name,
          'manufacturer_name', m.name,
          'size', v.size,
          'sku', v.sku,
          'quantity', coalesce(sb.quantity, 0),
          'selling_price', v.selling_price
        ) as item
        from public.product_variants v
        join public.product_lines l on l.id = v.line_id and l.shop_id = v.shop_id
        join public.products p on p.id = l.product_id and p.shop_id = v.shop_id
        join public.manufacturers m on m.id = l.manufacturer_id and m.shop_id = v.shop_id
        left join public.stock_balances sb on sb.variant_id = v.id and sb.shop_id = v.shop_id
        where v.shop_id = v_shop and v.is_active and p.is_active
          and coalesce(sb.quantity, 0) <= v_threshold
        order by coalesce(sb.quantity, 0) asc, p.name asc
        limit 8
      ) ls
    ), '[]'::jsonb),
    'recently_added', coalesce((
      select jsonb_agg(item)
      from (
        select jsonb_build_object(
          'variant_id', v.id,
          'product_name', p.name,
          'manufacturer_name', m.name,
          'size', v.size,
          'selling_price', v.selling_price,
          'quantity', coalesce(sb.quantity, 0),
          'created_at', v.created_at
        ) as item
        from public.product_variants v
        join public.product_lines l on l.id = v.line_id and l.shop_id = v.shop_id
        join public.products p on p.id = l.product_id and p.shop_id = v.shop_id
        join public.manufacturers m on m.id = l.manufacturer_id and m.shop_id = v.shop_id
        left join public.stock_balances sb on sb.variant_id = v.id and sb.shop_id = v.shop_id
        where v.shop_id = v_shop and v.is_active and p.is_active
        order by v.created_at desc
        limit 6
      ) ra
    ), '[]'::jsonb),
    'recent_movements', coalesce((
      select jsonb_agg(item)
      from (
        select jsonb_build_object(
          'id', sm.id,
          'product_name', p.name,
          'manufacturer_name', m.name,
          'size', v.size,
          'movement_type', sm.movement_type,
          'quantity_delta', sm.quantity_delta,
          'new_balance', sm.new_balance,
          'performed_by_name', coalesce(pr.full_name, 'User'),
          'created_at', sm.created_at
        ) as item
        from public.stock_movements sm
        join public.product_variants v on v.id = sm.variant_id and v.shop_id = sm.shop_id
        join public.product_lines l on l.id = v.line_id and l.shop_id = v.shop_id
        join public.products p on p.id = l.product_id and p.shop_id = v.shop_id
        join public.manufacturers m on m.id = l.manufacturer_id and m.shop_id = v.shop_id
        left join public.profiles pr on pr.id = sm.performed_by
        where sm.shop_id = v_shop
        order by sm.created_at desc
        limit 8
      ) rm
    ), '[]'::jsonb),
    'daily_movements', coalesce((
      select jsonb_agg(item order by day_date asc)
      from (
        select
          date_trunc('day', sm.created_at)::date as day_date,
          jsonb_build_object(
            'date', to_char(date_trunc('day', sm.created_at)::date, 'DD Mon'),
            'stock_in', coalesce(sum(sm.quantity_delta) filter (where sm.quantity_delta > 0), 0),
            'stock_out', coalesce(sum(abs(sm.quantity_delta)) filter (where sm.quantity_delta < 0), 0)
          ) as item
        from public.stock_movements sm
        where sm.shop_id = v_shop and sm.created_at >= v_since
        group by date_trunc('day', sm.created_at)::date
      ) dm
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.get_stock_movements_report(
  p_days  integer default 30,
  p_type  public.movement_type default null,
  p_limit integer default 300
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop  uuid := private.current_shop_id();
  v_days  integer := least(greatest(coalesce(p_days, 30), 1), 365);
  v_limit integer := least(greatest(coalesce(p_limit, 300), 1), 1000);
begin
  if v_shop is null or not private.has_shop_role(v_shop, array['owner', 'manager']::public.member_role[]) then
    raise exception 'Only the owner or a manager can view reports' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(item)
    from (
      select jsonb_build_object(
        'id', sm.id,
        'product_name', p.name,
        'manufacturer_name', m.name,
        'size', v.size,
        'sku', v.sku,
        'movement_type', sm.movement_type,
        'quantity_delta', sm.quantity_delta,
        'previous_balance', sm.previous_balance,
        'new_balance', sm.new_balance,
        'performed_by_name', coalesce(pr.full_name, 'User'),
        'reference', sm.reference,
        'notes', sm.notes,
        'created_at', sm.created_at
      ) as item
      from public.stock_movements sm
      join public.product_variants v on v.id = sm.variant_id and v.shop_id = sm.shop_id
      join public.product_lines l on l.id = v.line_id and l.shop_id = v.shop_id
      join public.products p on p.id = l.product_id and p.shop_id = v.shop_id
      join public.manufacturers m on m.id = l.manufacturer_id and m.shop_id = v.shop_id
      left join public.profiles pr on pr.id = sm.performed_by
      where sm.shop_id = v_shop
        and sm.created_at >= now() - (v_days || ' days')::interval
        and (p_type is null or sm.movement_type = p_type)
      order by sm.created_at desc
      limit v_limit
    ) sub
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_audit_logs_report(
  p_action_prefix text default null,
  p_limit         integer default 200
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop   uuid := private.current_shop_id();
  v_prefix text := lower(btrim(coalesce(p_action_prefix, '')));
  v_limit  integer := least(greatest(coalesce(p_limit, 200), 1), 500);
begin
  if v_shop is null or not private.has_shop_role(v_shop, array['owner', 'manager']::public.member_role[]) then
    raise exception 'Only the owner or a manager can view audit logs' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(item)
    from (
      select jsonb_build_object(
        'id', al.id,
        'actor_name', coalesce(al.actor_name, 'System'),
        'action', al.action,
        'entity_type', al.entity_type,
        'entity_id', al.entity_id,
        'details', al.details,
        'created_at', al.created_at
      ) as item
      from public.audit_logs al
      where al.shop_id = v_shop
        and (v_prefix = '' or al.action like v_prefix || '%')
      order by al.created_at desc
      limit v_limit
    ) sub
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_inventory(text, uuid, uuid, text, boolean, integer) from public, anon;
revoke all on function public.get_variant_movements(uuid, integer) from public, anon;
revoke all on function public.get_dashboard_summary(integer) from public, anon;
revoke all on function public.get_stock_movements_report(integer, public.movement_type, integer) from public, anon;
revoke all on function public.get_audit_logs_report(text, integer) from public, anon;

grant execute on function public.list_inventory(text, uuid, uuid, text, boolean, integer) to authenticated;
grant execute on function public.get_variant_movements(uuid, integer) to authenticated;
grant execute on function public.get_dashboard_summary(integer) to authenticated;
grant execute on function public.get_stock_movements_report(integer, public.movement_type, integer) to authenticated;
grant execute on function public.get_audit_logs_report(text, integer) to authenticated;
