-- =============================================================================
-- Smart-Vyapari migration 0009: barcode lookup & printable barcode catalog
--
--   lookup_variant_by_barcode(text)       tenant-isolated exact barcode lookup
--   list_barcode_catalog(text, integer)   searchable catalog for A4 reprinting
--
-- Both functions return selling price / MRP and current stock balance, NEVER
-- purchase (cost) price, so staff can safely scan and print labels.
-- =============================================================================

create or replace function public.lookup_variant_by_barcode(p_barcode text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop  uuid := private.current_shop_id();
  v_code  text := btrim(coalesce(p_barcode, ''));
  v_row   record;
begin
  if v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;

  if v_code = '' then
    return null;
  end if;

  select
    v.id              as variant_id,
    p.id              as product_id,
    p.name            as product_name,
    c.name            as category_name,
    m.id              as manufacturer_id,
    m.name            as manufacturer_name,
    v.size            as size,
    v.sku             as sku,
    b.barcode_value   as barcode,
    v.selling_price   as selling_price,
    v.mrp             as mrp,
    l.uniform_pricing as uniform_pricing,
    v.is_active       as is_active,
    coalesce(sb.quantity, 0) as quantity
  into v_row
  from public.barcodes b
  join public.product_variants v on v.id = b.variant_id and v.shop_id = b.shop_id
  join public.product_lines l on l.id = v.line_id and l.shop_id = v.shop_id
  join public.products p on p.id = l.product_id and p.shop_id = l.shop_id
  join public.manufacturers m on m.id = l.manufacturer_id and m.shop_id = l.shop_id
  left join public.categories c on c.id = p.category_id and c.shop_id = p.shop_id
  left join public.stock_balances sb on sb.variant_id = v.id and sb.shop_id = v.shop_id
  where b.shop_id = v_shop
    and b.barcode_value = v_code
  limit 1;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'variant_id', v_row.variant_id,
    'product_id', v_row.product_id,
    'product_name', v_row.product_name,
    'category_name', v_row.category_name,
    'manufacturer_id', v_row.manufacturer_id,
    'manufacturer_name', v_row.manufacturer_name,
    'size', v_row.size,
    'sku', v_row.sku,
    'barcode', v_row.barcode,
    'selling_price', v_row.selling_price,
    'mrp', v_row.mrp,
    'uniform_pricing', v_row.uniform_pricing,
    'is_active', v_row.is_active,
    'quantity', v_row.quantity
  );
end;
$$;

create or replace function public.list_barcode_catalog(
  p_search text default null,
  p_limit  integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop  uuid := private.current_shop_id();
  v_q     text := lower(btrim(coalesce(p_search, '')));
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 300);
begin
  if v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(item)
    from (
      select jsonb_build_object(
        'variant_id', v.id,
        'product_id', p.id,
        'product_name', p.name,
        'category_name', c.name,
        'manufacturer_id', m.id,
        'manufacturer_name', m.name,
        'size', v.size,
        'sku', v.sku,
        'barcode', b.barcode_value,
        'selling_price', v.selling_price,
        'mrp', v.mrp,
        'uniform_pricing', l.uniform_pricing,
        'is_active', v.is_active,
        'quantity', coalesce(sb.quantity, 0)
      ) as item
      from public.product_variants v
      join public.product_lines l on l.id = v.line_id and l.shop_id = v.shop_id
      join public.products p on p.id = l.product_id and p.shop_id = l.shop_id
      join public.manufacturers m on m.id = l.manufacturer_id and m.shop_id = l.shop_id
      join public.barcodes b on b.variant_id = v.id and b.shop_id = v.shop_id and b.is_primary
      left join public.categories c on c.id = p.category_id and c.shop_id = p.shop_id
      left join public.stock_balances sb on sb.variant_id = v.id and sb.shop_id = v.shop_id
      where v.shop_id = v_shop
        and v.is_active
        and p.is_active
        and (
          v_q = ''
          or position(v_q in lower(p.name)) > 0
          or position(v_q in lower(m.name)) > 0
          or position(v_q in lower(coalesce(v.size, ''))) > 0
          or position(v_q in lower(v.sku)) > 0
          or position(v_q in lower(b.barcode_value)) > 0
          or position(v_q in lower(coalesce(c.name, ''))) > 0
        )
      order by v.created_at desc
      limit v_limit
    ) sub
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.lookup_variant_by_barcode(text) from public, anon;
revoke all on function public.list_barcode_catalog(text, integer) from public, anon;
grant execute on function public.lookup_variant_by_barcode(text) to authenticated;
grant execute on function public.list_barcode_catalog(text, integer) to authenticated;
