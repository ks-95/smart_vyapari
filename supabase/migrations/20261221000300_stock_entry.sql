-- =============================================================================
-- Smart-Vyapari migration 0008: guided stock entry
--
--   create_stock_entry(jsonb)          atomic: product → manufacturers → sizes
--                                      → prices → quantity → SKU + barcode
--   get_product_entry_context(uuid)    existing lines/variants/stock for a product
--                                      (cost prices only for owner/manager)
--
-- Request shape for create_stock_entry:
-- {
--   "idempotency_key": "<uuid>",           -- required; replays return the same result
--   "product": { "id": "<uuid>" }  |  { "name": "Cotton Shirt", "category_id": "<uuid>|null" },
--   "notes": "optional", "reference": "optional bill no.",
--   "lines": [
--     { "manufacturer_id": "<uuid>",
--       "uniform_pricing": true,             -- same price for all sizes
--       "purchase_price": 250, "selling_price": 499, "mrp": 599,
--       "variants": [ { "size": "M", "quantity": 10 }, { "size": "L", "quantity": 5 } ] },
--     { "manufacturer_id": "<uuid>", "uniform_pricing": false,
--       "variants": [ { "size": "M", "quantity": 4, "purchase_price": 200, "selling_price": 399 } ] }
--   ]
-- }
-- Price fields may be omitted for EXISTING items, meaning "keep current price".
-- Only owner/manager may change the price of an existing item.
-- =============================================================================

create table private.stock_entry_requests (
  shop_id         uuid not null references public.shops (id) on delete restrict,
  idempotency_key uuid not null,
  response        jsonb not null,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  primary key (shop_id, idempotency_key)
);
revoke all on table private.stock_entry_requests from public;

create or replace function private.parse_price(p_value jsonb, p_label text)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v numeric;
begin
  if p_value is null
     or jsonb_typeof(p_value) = 'null'
     or (jsonb_typeof(p_value) = 'string' and btrim(p_value #>> '{}') = '') then
    return null;
  end if;
  begin
    v := (p_value #>> '{}')::numeric;
  exception when others then
    raise exception '% must be a number', p_label using errcode = '22023';
  end;
  if v < 0 then
    raise exception '% cannot be negative', p_label using errcode = '22023';
  end if;
  if v >= 10000000000 then
    raise exception '% is too large', p_label using errcode = '22023';
  end if;
  if round(v, 2) <> v then
    raise exception '% can have at most 2 decimal places', p_label using errcode = '22023';
  end if;
  return v;
end;
$$;

revoke all on function private.parse_price(jsonb, text) from public;

create or replace function public.create_stock_entry(p_entry jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := auth.uid();
  v_shop         uuid := private.current_shop_id();
  v_can_price    boolean;
  v_key          uuid;
  v_resp         jsonb;
  v_product_in   jsonb;
  v_product      public.products;
  v_name         text;
  v_category     uuid;
  v_line_in      jsonb;
  v_item         jsonb;
  v_line         public.product_lines;
  v_mfr          public.manufacturers;
  v_uniform      boolean;
  v_lp           numeric;
  v_ls           numeric;
  v_lm           numeric;
  v_line_changed boolean;
  v_variant      public.product_variants;
  v_size         text;
  v_size_label   text;
  v_qty          integer;
  v_p            numeric;
  v_s            numeric;
  v_m            numeric;
  v_is_new       boolean;
  v_mov          public.stock_movements;
  v_balance      integer;
  v_barcode      text;
  v_items        jsonb := '[]'::jsonb;
  v_seen_mfr     uuid[] := '{}';
  v_seen_sizes   text[];
  v_notes        text;
  v_reference    text;
begin
  if v_uid is null or v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;
  v_can_price := private.has_shop_role(v_shop, array['owner', 'manager']::public.member_role[]);

  if p_entry is null or jsonb_typeof(p_entry) <> 'object' then
    raise exception 'Invalid stock entry' using errcode = '22023';
  end if;

  begin
    v_key := (p_entry ->> 'idempotency_key')::uuid;
  exception when others then
    v_key := null;
  end;
  if v_key is null then
    raise exception 'Missing request key' using errcode = '22023';
  end if;

  -- Serialise retries of the same request, then return the stored result.
  perform pg_advisory_xact_lock(hashtextextended(v_shop::text || ':' || v_key::text, 0));
  select r.response into v_resp from private.stock_entry_requests r
   where r.shop_id = v_shop and r.idempotency_key = v_key;
  if found then
    return v_resp;
  end if;

  v_notes := left(nullif(btrim(p_entry ->> 'notes'), ''), 500);
  v_reference := left(nullif(btrim(p_entry ->> 'reference'), ''), 100);

  -- ------------------------------------------------------------- product ----
  v_product_in := p_entry -> 'product';
  if v_product_in is null or jsonb_typeof(v_product_in) <> 'object' then
    raise exception 'Product is required' using errcode = '22023';
  end if;

  if nullif(v_product_in ->> 'id', '') is not null then
    begin
      select * into v_product from public.products
       where id = (v_product_in ->> 'id')::uuid and shop_id = v_shop
       for update;
    exception when invalid_text_representation then
      raise exception 'Product not found' using errcode = '22023';
    end;
    if v_product.id is null then
      raise exception 'Product not found' using errcode = '22023';
    end if;
  else
    v_name := regexp_replace(btrim(coalesce(v_product_in ->> 'name', '')), '\s+', ' ', 'g');
    if char_length(v_name) < 1 or char_length(v_name) > 120 then
      raise exception 'Product name must be between 1 and 120 characters' using errcode = '22023';
    end if;

    select * into v_product from public.products
     where shop_id = v_shop and lower(btrim(name)) = lower(v_name)
     for update;

    if v_product.id is null then
      begin
        v_category := nullif(v_product_in ->> 'category_id', '')::uuid;
      exception when invalid_text_representation then
        raise exception 'Category not found' using errcode = '22023';
      end;
      if v_category is not null and not exists (
        select 1 from public.categories c where c.id = v_category and c.shop_id = v_shop and c.is_active
      ) then
        raise exception 'Category not found' using errcode = '22023';
      end if;

      insert into public.products (shop_id, name, category_id, created_by)
      values (v_shop, v_name, v_category, v_uid)
      returning * into v_product;

      perform private.write_audit(v_shop, v_uid, 'product.created', 'product', v_product.id,
        jsonb_build_object('name', v_product.name));
    end if;
  end if;

  if not v_product.is_active then
    raise exception 'Product "%" is archived', v_product.name using errcode = '22023';
  end if;

  -- --------------------------------------------------------------- lines ----
  if jsonb_typeof(p_entry -> 'lines') is distinct from 'array' or jsonb_array_length(p_entry -> 'lines') = 0 then
    raise exception 'Select at least one manufacturer' using errcode = '22023';
  end if;
  if jsonb_array_length(p_entry -> 'lines') > 20 then
    raise exception 'At most 20 manufacturers per entry' using errcode = '22023';
  end if;

  for v_line_in in select value from jsonb_array_elements(p_entry -> 'lines') loop
    v_mfr := null;
    begin
      select * into v_mfr from public.manufacturers
       where id = nullif(v_line_in ->> 'manufacturer_id', '')::uuid and shop_id = v_shop;
    exception when invalid_text_representation then
      v_mfr := null;
    end;
    if v_mfr.id is null then
      raise exception 'Manufacturer not found' using errcode = '22023';
    end if;
    if not v_mfr.is_active then
      raise exception 'Manufacturer "%" is inactive', v_mfr.name using errcode = '22023';
    end if;
    if v_mfr.id = any (v_seen_mfr) then
      raise exception 'Manufacturer "%" is listed twice', v_mfr.name using errcode = '22023';
    end if;
    v_seen_mfr := v_seen_mfr || v_mfr.id;

    v_uniform := coalesce((v_line_in ->> 'uniform_pricing')::boolean, false);
    v_lp := private.parse_price(v_line_in -> 'purchase_price', 'Purchase price');
    v_ls := private.parse_price(v_line_in -> 'selling_price', 'Selling price');
    v_lm := private.parse_price(v_line_in -> 'mrp', 'MRP');

    v_line := null;
    select * into v_line from public.product_lines
     where product_id = v_product.id and manufacturer_id = v_mfr.id
     for update;

    if v_line.id is null then
      if v_uniform then
        if v_lp is null or v_ls is null then
          raise exception 'Enter purchase and selling price for %', v_mfr.name using errcode = '22023';
        end if;
        if v_lm is not null and v_ls > v_lm then
          raise exception 'Selling price cannot be more than MRP (%)', v_mfr.name using errcode = '22023';
        end if;
      end if;
      insert into public.product_lines (shop_id, product_id, manufacturer_id, uniform_pricing,
                                        purchase_price, selling_price, mrp)
      values (v_shop, v_product.id, v_mfr.id, v_uniform,
              case when v_uniform then v_lp end,
              case when v_uniform then v_ls end,
              case when v_uniform then v_lm end)
      returning * into v_line;
    else
      if v_uniform then
        v_lp := coalesce(v_lp, v_line.purchase_price);
        v_ls := coalesce(v_ls, v_line.selling_price);
        if not (v_line_in ? 'mrp') then v_lm := v_line.mrp; end if;
        if v_lp is null or v_ls is null then
          raise exception 'Enter purchase and selling price for %', v_mfr.name using errcode = '22023';
        end if;
        if v_lm is not null and v_ls > v_lm then
          raise exception 'Selling price cannot be more than MRP (%)', v_mfr.name using errcode = '22023';
        end if;
        v_line_changed := (v_line.uniform_pricing, v_line.purchase_price, v_line.selling_price, v_line.mrp)
                          is distinct from (true, v_lp, v_ls, v_lm);
      else
        v_line_changed := v_line.uniform_pricing;
      end if;

      if v_line_changed then
        if not v_can_price then
          raise exception 'Only the owner or a manager can change prices' using errcode = '42501';
        end if;
        update public.product_lines
           set uniform_pricing = v_uniform,
               purchase_price  = case when v_uniform then v_lp end,
               selling_price   = case when v_uniform then v_ls end,
               mrp             = case when v_uniform then v_lm end
         where id = v_line.id
        returning * into v_line;

        perform private.write_audit(v_shop, v_uid, 'price.updated', 'product_line', v_line.id,
          jsonb_build_object('product', v_product.name, 'manufacturer', v_mfr.name,
                             'uniform_pricing', v_uniform, 'purchase_price', v_lp,
                             'selling_price', v_ls, 'mrp', v_lm));
      end if;
    end if;

    -- ----------------------------------------------------------- variants ---
    if jsonb_typeof(v_line_in -> 'variants') is distinct from 'array'
       or jsonb_array_length(v_line_in -> 'variants') = 0 then
      raise exception 'Add at least one size for %', v_mfr.name using errcode = '22023';
    end if;
    if jsonb_array_length(v_line_in -> 'variants') > 100 then
      raise exception 'At most 100 sizes per manufacturer' using errcode = '22023';
    end if;

    v_seen_sizes := '{}';
    for v_item in select value from jsonb_array_elements(v_line_in -> 'variants') loop
      v_size := nullif(regexp_replace(btrim(coalesce(v_item ->> 'size', '')), '\s+', ' ', 'g'), '');
      v_size_label := coalesce(v_size, 'no size');
      if v_size is not null and char_length(v_size) > 40 then
        raise exception 'Size "%" is too long (max 40 characters)', left(v_size, 20) using errcode = '22023';
      end if;
      if lower(coalesce(v_size, '')) = any (v_seen_sizes) then
        raise exception 'Size "%" is listed twice for %', v_size_label, v_mfr.name using errcode = '22023';
      end if;
      v_seen_sizes := v_seen_sizes || lower(coalesce(v_size, ''));

      begin
        v_qty := coalesce((v_item ->> 'quantity')::integer, 0);
      exception when others then
        raise exception 'Quantity must be a whole number' using errcode = '22023';
      end;
      if v_qty < 0 or v_qty > 100000 then
        raise exception 'Quantity must be between 0 and 100000' using errcode = '22023';
      end if;

      v_p := private.parse_price(v_item -> 'purchase_price', 'Purchase price');
      v_s := private.parse_price(v_item -> 'selling_price', 'Selling price');
      v_m := private.parse_price(v_item -> 'mrp', 'MRP');

      v_variant := null;
      select * into v_variant from public.product_variants
       where line_id = v_line.id
         and lower(coalesce(btrim(size), '')) = lower(coalesce(v_size, ''))
         and attributes = '{}'::jsonb
       for update;
      v_is_new := v_variant.id is null;

      if v_is_new then
        if not v_line.uniform_pricing then
          if v_p is null or v_s is null then
            raise exception 'Enter purchase and selling price for % (%)', v_mfr.name, v_size_label
              using errcode = '22023';
          end if;
          if v_m is not null and v_s > v_m then
            raise exception 'Selling price cannot be more than MRP for % (%)', v_mfr.name, v_size_label
              using errcode = '22023';
          end if;
        end if;

        -- Prices are overwritten by the line prices when uniform_pricing is on.
        insert into public.product_variants (shop_id, line_id, size, sku, purchase_price, selling_price, mrp, created_by)
        values (v_shop, v_line.id, v_size, private.next_sku(v_shop, v_product.name, v_size),
                coalesce(v_p, 0), coalesce(v_s, 0), v_m, v_uid)
        returning * into v_variant;

        v_barcode := private.next_barcode();
        insert into public.barcodes (shop_id, variant_id, barcode_value)
        values (v_shop, v_variant.id, v_barcode);

        perform private.write_audit(v_shop, v_uid, 'variant.created', 'variant', v_variant.id,
          jsonb_build_object('product', v_product.name, 'manufacturer', v_mfr.name,
                             'size', v_variant.size, 'sku', v_variant.sku));
        perform private.write_audit(v_shop, v_uid, 'barcode.generated', 'variant', v_variant.id,
          jsonb_build_object('barcode', v_barcode, 'sku', v_variant.sku));

        if v_size is not null then
          insert into public.size_options (shop_id, name) values (v_shop, v_size) on conflict do nothing;
        end if;

        if v_qty > 0 then
          v_mov := private.apply_stock_movement(v_shop, v_variant.id, 'opening', v_qty, v_uid, v_notes, v_reference);
          v_balance := v_mov.new_balance;
        else
          insert into public.stock_balances (variant_id, shop_id, quantity) values (v_variant.id, v_shop, 0);
          v_balance := 0;
        end if;
      else
        if not v_variant.is_active then
          raise exception 'Item % (%) is archived', v_mfr.name, v_size_label using errcode = '22023';
        end if;

        if v_line.uniform_pricing then
          -- Prices already synced from the line; reload the current row.
          select * into v_variant from public.product_variants where id = v_variant.id;
        else
          v_p := coalesce(v_p, v_variant.purchase_price);
          v_s := coalesce(v_s, v_variant.selling_price);
          if not (v_item ? 'mrp') then v_m := v_variant.mrp; end if;
          if v_m is not null and v_s > v_m then
            raise exception 'Selling price cannot be more than MRP for % (%)', v_mfr.name, v_size_label
              using errcode = '22023';
          end if;
          if (v_variant.purchase_price, v_variant.selling_price, v_variant.mrp) is distinct from (v_p, v_s, v_m) then
            if not v_can_price then
              raise exception 'Only the owner or a manager can change prices' using errcode = '42501';
            end if;
            update public.product_variants
               set purchase_price = v_p, selling_price = v_s, mrp = v_m
             where id = v_variant.id
            returning * into v_variant;
            perform private.write_audit(v_shop, v_uid, 'price.updated', 'variant', v_variant.id,
              jsonb_build_object('product', v_product.name, 'manufacturer', v_mfr.name, 'size', v_variant.size,
                                 'purchase_price', v_p, 'selling_price', v_s, 'mrp', v_m));
          end if;
        end if;

        if v_qty > 0 then
          v_mov := private.apply_stock_movement(v_shop, v_variant.id, 'purchase', v_qty, v_uid, v_notes, v_reference);
          v_balance := v_mov.new_balance;
        else
          select b.quantity into v_balance from public.stock_balances b where b.variant_id = v_variant.id;
          v_balance := coalesce(v_balance, 0);
        end if;
      end if;

      select b.barcode_value into v_barcode from public.barcodes b
       where b.variant_id = v_variant.id and b.is_primary;

      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'variant_id', v_variant.id,
        'product_name', v_product.name,
        'manufacturer_name', v_mfr.name,
        'size', v_variant.size,
        'sku', v_variant.sku,
        'barcode', v_barcode,
        'selling_price', v_variant.selling_price,
        'mrp', v_variant.mrp,
        'quantity_added', v_qty,
        'new_balance', v_balance,
        'is_new', v_is_new
      ));
    end loop;
  end loop;

  v_resp := jsonb_build_object('product_id', v_product.id, 'product_name', v_product.name, 'items', v_items);
  insert into private.stock_entry_requests (shop_id, idempotency_key, response, created_by)
  values (v_shop, v_key, v_resp, v_uid);
  return v_resp;
end;
$$;

-- -----------------------------------------------------------------------------
-- get_product_entry_context: everything the wizard needs about an existing
-- product. Purchase prices are included only for owner/manager.
-- -----------------------------------------------------------------------------
create or replace function public.get_product_entry_context(p_product_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop      uuid := private.current_shop_id();
  v_can_cost  boolean;
  v_product   public.products;
begin
  if v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;
  select * into v_product from public.products where id = p_product_id and shop_id = v_shop;
  if v_product.id is null then
    raise exception 'Product not found' using errcode = '22023';
  end if;
  v_can_cost := private.has_shop_role(v_shop, array['owner', 'manager']::public.member_role[]);

  return jsonb_build_object(
    'product', jsonb_build_object('id', v_product.id, 'name', v_product.name,
                                  'category_id', v_product.category_id, 'is_active', v_product.is_active),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id,
        'manufacturer_id', m.id,
        'manufacturer_name', m.name,
        'uniform_pricing', l.uniform_pricing,
        'purchase_price', case when v_can_cost then l.purchase_price end,
        'selling_price', l.selling_price,
        'mrp', l.mrp,
        'variants', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', v.id,
            'size', v.size,
            'sku', v.sku,
            'barcode', b.barcode_value,
            'purchase_price', case when v_can_cost then v.purchase_price end,
            'selling_price', v.selling_price,
            'mrp', v.mrp,
            'is_active', v.is_active,
            'quantity', coalesce(sb.quantity, 0)
          ) order by v.created_at)
          from public.product_variants v
          left join public.barcodes b on b.variant_id = v.id and b.is_primary
          left join public.stock_balances sb on sb.variant_id = v.id
          where v.line_id = l.id
        ), '[]'::jsonb)
      ) order by m.name)
      from public.product_lines l
      join public.manufacturers m on m.id = l.manufacturer_id
      where l.product_id = v_product.id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.create_stock_entry(jsonb) from public, anon;
revoke all on function public.get_product_entry_context(uuid) from public, anon;
grant execute on function public.create_stock_entry(jsonb) to authenticated;
grant execute on function public.get_product_entry_context(uuid) to authenticated;
