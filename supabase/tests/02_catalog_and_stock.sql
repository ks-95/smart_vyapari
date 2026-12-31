-- =============================================================================
-- Catalog, stock entry and stock ledger tests (Phase 2)
-- =============================================================================
begin;
\ir _helpers.sql

create or replace function tests.variant_id(p_shop uuid, p_product text, p_mfr text, p_size text) returns uuid
language sql stable as $$
  select v.id from public.product_variants v
  join public.product_lines l on l.id = v.line_id
  join public.products p on p.id = l.product_id
  join public.manufacturers m on m.id = l.manufacturer_id
  where v.shop_id = p_shop and p.name = p_product and m.name = p_mfr
    and coalesce(v.size, '') = coalesce(p_size, '');
$$;
create or replace function tests.balance(p_variant uuid) returns int language sql stable as $$
  select quantity from public.stock_balances where variant_id = p_variant;
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------- setup ----
do $$
declare v_shop public.shops;
begin
  perform tests.set('owner_a', tests.create_user('owner.a@test.local', 'Owner A'));
  perform tests.set('staff_a', tests.create_user('staff.a@test.local', 'Staff A'));
  perform tests.set('owner_b', tests.create_user('owner.b@test.local', 'Owner B'));

  perform tests.as_user(tests.get('owner_a'));
  v_shop := public.create_shop('Shop A');
  perform tests.set('shop_a', v_shop.id);
  perform tests.as_user(tests.get('owner_b'));
  v_shop := public.create_shop('Shop B');
  perform tests.set('shop_b', v_shop.id);

  perform tests.as_service();
  perform public.admin_add_shop_member(tests.get('shop_a'), tests.get('staff_a'), 'staff', tests.get('owner_a'));
  perform tests.as_superuser();
end $$;

-- -------------------------------------------------------- manufacturers ----
do $$
declare v_id uuid; v_count int;
begin
  perform tests.as_user(tests.get('staff_a'));
  insert into public.manufacturers (name) values ('Alpha Mills') returning id into v_id;
  perform tests.set('mfr_alpha', v_id);
  perform tests.ok((select shop_id from public.manufacturers where id = v_id) = tests.get('shop_a'),
                   'staff can add a manufacturer; shop_id is filled automatically');
  perform tests.throws($q$insert into public.manufacturers (name) values ('alpha MILLS')$q$,
                       'manufacturers_shop_name_key', 'manufacturer names are unique per shop (case-insensitive)');
  perform tests.throws(format('insert into public.manufacturers (name, shop_id) values (%L, %L)', 'Evil', tests.get('shop_b')),
                       'permission denied', 'clients cannot choose shop_id');
  update public.manufacturers set name = 'Renamed' where id = v_id;
  get diagnostics v_count = row_count;
  perform tests.ok(v_count = 0, 'staff cannot edit manufacturers');

  perform tests.as_user(tests.get('owner_a'));
  insert into public.manufacturers (name, phone) values ('Beta Textiles', '9876543210') returning id into v_id;
  perform tests.set('mfr_beta', v_id);
  update public.manufacturers set notes = 'Surat supplier' where id = v_id;
  get diagnostics v_count = row_count;
  perform tests.ok(v_count = 1, 'owner can edit manufacturers');

  perform tests.as_user(tests.get('owner_b'));
  perform tests.ok((select count(*) from public.manufacturers) = 0, 'shop B cannot see shop A manufacturers');
  insert into public.manufacturers (name) values ('Alpha Mills') returning id into v_id;
  perform tests.set('mfr_b', v_id);
  perform tests.ok(true, 'same manufacturer name allowed in a different shop');
  perform tests.as_superuser();
end $$;

-- ------------------------------------------------- categories & sizes ----
do $$
declare v_id uuid;
begin
  perform tests.as_user(tests.get('staff_a'));
  perform tests.throws($q$insert into public.categories (name) values ('Shirts')$q$, 'row-level security',
                       'staff cannot create categories');
  perform tests.throws($q$insert into public.size_options (name) values ('M')$q$, 'row-level security',
                       'staff cannot edit the size library directly');

  perform tests.as_user(tests.get('owner_a'));
  insert into public.categories (name) values ('Shirts') returning id into v_id;
  perform tests.set('cat_shirts', v_id);
  insert into public.size_options (name, sort_order) values ('S', 1);
  perform tests.ok((select count(*) from public.size_options) = 1, 'owner manages the size library');

  perform tests.as_user(tests.get('owner_b'));
  perform tests.ok((select count(*) from public.categories) = 0, 'shop B cannot see shop A categories');
  perform tests.as_superuser();
end $$;

-- ------------------------------------------------ direct write protection ----
do $$
begin
  perform tests.as_user(tests.get('owner_a'));
  perform tests.throws(format('insert into public.products (shop_id, name) values (%L, %L)', tests.get('shop_a'), 'X'),
                       'permission denied', 'products cannot be inserted directly');
  perform tests.throws($q$insert into public.stock_balances (variant_id, shop_id) values (gen_random_uuid(), gen_random_uuid())$q$,
                       'permission denied', 'stock balances cannot be written directly');
  perform tests.throws($q$select purchase_price from public.product_variants$q$, 'permission denied',
                       'purchase price is not directly readable (even by owner; use RPC)');
  perform tests.as_superuser();
end $$;

-- ------------------------------------------------------ create stock entry ----
do $$
declare v_res jsonb; v_entry jsonb; v_count int;
begin
  perform tests.as_user(tests.get('owner_a'));
  v_entry := jsonb_build_object(
    'idempotency_key', 'aaaaaaaa-0000-0000-0000-000000000001',
    'product', jsonb_build_object('name', '  Cotton   Shirt ', 'category_id', tests.get('cat_shirts')),
    'reference', 'BILL-101',
    'lines', jsonb_build_array(
      jsonb_build_object('manufacturer_id', tests.get('mfr_alpha'), 'uniform_pricing', true,
        'purchase_price', 250, 'selling_price', 499, 'mrp', 599,
        'variants', jsonb_build_array(
          jsonb_build_object('size', 'M', 'quantity', 10),
          jsonb_build_object('size', 'L', 'quantity', 5),
          jsonb_build_object('size', 'XL', 'quantity', 0))),
      jsonb_build_object('manufacturer_id', tests.get('mfr_beta'), 'uniform_pricing', false,
        'variants', jsonb_build_array(
          jsonb_build_object('size', 'M', 'quantity', 4, 'purchase_price', 200, 'selling_price', 399)))));
  v_res := public.create_stock_entry(v_entry);
  perform tests.set('product_shirt', (v_res ->> 'product_id')::uuid);

  perform tests.ok(v_res ->> 'product_name' = 'Cotton Shirt', 'product name is trimmed and whitespace-normalised');
  perform tests.ok(jsonb_array_length(v_res -> 'items') = 4, 'one variant per manufacturer × size');
  perform tests.ok((select bool_and(i ->> 'barcode' ~ '^2[0-9]{11}$') from jsonb_array_elements(v_res -> 'items') i),
                   'barcodes are 12-digit numeric Code 128 values');
  perform tests.ok((select count(distinct i ->> 'barcode') = 4 from jsonb_array_elements(v_res -> 'items') i),
                   'every variant gets a distinct barcode');
  perform tests.ok((select count(distinct i ->> 'sku') = 4 from jsonb_array_elements(v_res -> 'items') i),
                   'every variant gets a distinct SKU');
  perform tests.ok((select bool_and((i ->> 'selling_price')::numeric = 499)
                      from jsonb_array_elements(v_res -> 'items') i where i ->> 'manufacturer_name' = 'Alpha Mills'),
                   'uniform price applied to every size of the line');
  perform tests.ok((select (i ->> 'selling_price')::numeric from jsonb_array_elements(v_res -> 'items') i
                     where i ->> 'manufacturer_name' = 'Beta Textiles') = 399,
                   'per-size price used when uniform pricing is off');
  perform tests.ok(v_res -> 'items' -> 0 ->> 'sku' like 'COT-M-%', 'SKU is readable (product prefix + size + sequence)');
  perform tests.ok(not (v_res::text like '%purchase_price%'), 'entry result never exposes purchase price');

  perform tests.as_superuser();
  perform tests.set('v_alpha_m', tests.variant_id(tests.get('shop_a'), 'Cotton Shirt', 'Alpha Mills', 'M'));
  perform tests.set('v_alpha_xl', tests.variant_id(tests.get('shop_a'), 'Cotton Shirt', 'Alpha Mills', 'XL'));
  perform tests.set('v_beta_m', tests.variant_id(tests.get('shop_a'), 'Cotton Shirt', 'Beta Textiles', 'M'));
  perform tests.ok(tests.balance(tests.get('v_alpha_m')) = 10, 'opening stock recorded (10)');
  perform tests.ok(tests.balance(tests.get('v_alpha_xl')) = 0, 'zero-quantity variant has a zero balance row');
  perform tests.ok((select count(*) from public.stock_movements where movement_type = 'opening') = 3,
                   'opening movements only for quantities > 0');
  perform tests.ok((select count(*) from public.stock_movements where reference = 'BILL-101') = 3,
                   'bill reference stored on movements');
  perform tests.ok((select count(*) from public.size_options where shop_id = tests.get('shop_a')) = 4,
                   'new sizes join the shop size library without duplicates (S + M, L, XL)');
end $$;

-- ------------------------------------------------------------ idempotency ----
do $$
declare v_res jsonb; v_before int;
begin
  perform tests.as_superuser();
  v_before := (select count(*) from public.stock_movements);
  perform tests.as_user(tests.get('owner_a'));
  v_res := public.create_stock_entry(jsonb_build_object(
    'idempotency_key', 'aaaaaaaa-0000-0000-0000-000000000001',
    'product', jsonb_build_object('name', 'Something else'),
    'lines', jsonb_build_array()));
  perform tests.ok(v_res ->> 'product_name' = 'Cotton Shirt', 'replaying a request key returns the original result');
  perform tests.as_superuser();
  perform tests.ok((select count(*) from public.stock_movements) = v_before, 'replay does not add stock twice');
end $$;

-- ------------------------------------------------- staff adds to existing ----
do $$
declare v_res jsonb; v_barcode text;
begin
  perform tests.as_user(tests.get('staff_a'));
  v_barcode := (select barcode_value from public.barcodes where variant_id = tests.get('v_alpha_m'));
  perform tests.set('barcode_alpha_m', null);

  v_res := public.create_stock_entry(jsonb_build_object(
    'idempotency_key', 'aaaaaaaa-0000-0000-0000-000000000002',
    'product', jsonb_build_object('name', 'cotton shirt'),  -- case-insensitive match
    'lines', jsonb_build_array(jsonb_build_object(
      'manufacturer_id', tests.get('mfr_alpha'), 'uniform_pricing', true,
      'variants', jsonb_build_array(
        jsonb_build_object('size', 'm', 'quantity', 3),      -- existing size (case-insensitive)
        jsonb_build_object('size', 'XXL', 'quantity', 2))))));  -- new size, no prices: inherits line price
  perform tests.ok((v_res ->> 'product_id')::uuid = tests.get('product_shirt'), 'existing product reused by name');
  perform tests.ok((v_res -> 'items' -> 0 ->> 'is_new')::boolean = false
                   and (v_res -> 'items' -> 0 ->> 'new_balance')::int = 13, 'staff adds 3 to existing size: 10 → 13');
  perform tests.ok(v_res -> 'items' -> 0 ->> 'barcode' = v_barcode, 'existing item keeps its barcode');
  perform tests.ok((v_res -> 'items' -> 1 ->> 'is_new')::boolean
                   and (v_res -> 'items' -> 1 ->> 'selling_price')::numeric = 499,
                   'new size under a same-price line inherits the line price');

  perform tests.throws(format($q$select public.create_stock_entry(%L::jsonb)$q$, jsonb_build_object(
    'idempotency_key', 'aaaaaaaa-0000-0000-0000-000000000003',
    'product', jsonb_build_object('id', tests.get('product_shirt')),
    'lines', jsonb_build_array(jsonb_build_object(
      'manufacturer_id', tests.get('mfr_alpha'), 'uniform_pricing', true, 'selling_price', 450,
      'variants', jsonb_build_array(jsonb_build_object('size', 'M', 'quantity', 1)))))),
    'Only the owner or a manager can change prices', 'staff cannot change prices of existing items');

  perform tests.throws(format($q$select public.create_stock_entry(%L::jsonb)$q$, jsonb_build_object(
    'idempotency_key', 'aaaaaaaa-0000-0000-0000-000000000004',
    'product', jsonb_build_object('id', tests.get('product_shirt')),
    'lines', jsonb_build_array(jsonb_build_object(
      'manufacturer_id', tests.get('mfr_beta'), 'uniform_pricing', false,
      'variants', jsonb_build_array(jsonb_build_object('size', 'M', 'quantity', 1, 'selling_price', 350)))))),
    'Only the owner or a manager can change prices', 'staff cannot change a per-size price');
  perform tests.as_superuser();
end $$;

-- ----------------------------------------------- owner changes line price ----
do $$
declare v_res jsonb; v_barcode text;
begin
  perform tests.as_superuser();
  v_barcode := (select barcode_value from public.barcodes where variant_id = tests.get('v_alpha_m'));
  perform tests.as_user(tests.get('owner_a'));
  v_res := public.create_stock_entry(jsonb_build_object(
    'idempotency_key', 'aaaaaaaa-0000-0000-0000-000000000005',
    'product', jsonb_build_object('id', tests.get('product_shirt')),
    'lines', jsonb_build_array(jsonb_build_object(
      'manufacturer_id', tests.get('mfr_alpha'), 'uniform_pricing', true,
      'purchase_price', 260, 'selling_price', 549, 'mrp', 599,
      'variants', jsonb_build_array(jsonb_build_object('size', 'L', 'quantity', 0))))));
  perform tests.ok(
    (select count(*) from public.product_variants v join public.product_lines l on l.id = v.line_id
      where l.manufacturer_id = tests.get('mfr_alpha') and v.selling_price <> 549) = 0,
    'changing the same-price line updates ALL its sizes (M, L, XL, XXL → 549)');
  perform tests.ok(
    (select selling_price from public.product_variants where id = tests.get('v_beta_m')) = 399,
    'other manufacturer line keeps its own price');
  perform tests.ok(
    (select barcode_value from public.barcodes where variant_id = tests.get('v_alpha_m')) = v_barcode,
    'price change does not change the barcode');
  perform tests.as_superuser();
  perform tests.ok((select count(*) from public.audit_logs where action = 'price.updated') = 1, 'price change audited');
end $$;

-- ------------------------------------------------------------ validation ----
do $$
declare v_base jsonb;
begin
  perform tests.as_user(tests.get('owner_a'));
  perform tests.throws(format($q$select public.create_stock_entry(%L::jsonb)$q$, jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'product', jsonb_build_object('name', 'Jeans'),
    'lines', jsonb_build_array(jsonb_build_object('manufacturer_id', tests.get('mfr_alpha'), 'uniform_pricing', true,
      'purchase_price', 500, 'selling_price', 900, 'mrp', 800,
      'variants', jsonb_build_array(jsonb_build_object('size', '32', 'quantity', 1)))))),
    'cannot be more than MRP', 'selling price above MRP rejected');
  perform tests.throws(format($q$select public.create_stock_entry(%L::jsonb)$q$, jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'product', jsonb_build_object('name', 'Jeans'),
    'lines', jsonb_build_array(jsonb_build_object('manufacturer_id', tests.get('mfr_alpha'), 'uniform_pricing', false,
      'variants', jsonb_build_array(jsonb_build_object('size', '32', 'quantity', 1, 'purchase_price', -5, 'selling_price', 10)))))),
    'cannot be negative', 'negative price rejected');
  perform tests.throws(format($q$select public.create_stock_entry(%L::jsonb)$q$, jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'product', jsonb_build_object('name', 'Jeans'),
    'lines', jsonb_build_array(jsonb_build_object('manufacturer_id', tests.get('mfr_alpha'), 'uniform_pricing', true,
      'purchase_price', 5, 'selling_price', 10,
      'variants', jsonb_build_array(jsonb_build_object('size', '32'), jsonb_build_object('size', ' 32 ')))))),
    'listed twice', 'duplicate size in one entry rejected');
  perform tests.throws(format($q$select public.create_stock_entry(%L::jsonb)$q$, jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'product', jsonb_build_object('name', 'Jeans'),
    'lines', jsonb_build_array(jsonb_build_object('manufacturer_id', tests.get('mfr_alpha'), 'uniform_pricing', true,
      'purchase_price', 5, 'selling_price', 10,
      'variants', jsonb_build_array(jsonb_build_object('size', '32', 'quantity', -1)))))),
    'between 0 and 100000', 'negative quantity rejected');
  perform tests.throws(format($q$select public.create_stock_entry(%L::jsonb)$q$, jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'product', jsonb_build_object('name', 'Jeans'),
    'lines', jsonb_build_array(jsonb_build_object('manufacturer_id', tests.get('mfr_b'), 'uniform_pricing', true,
      'purchase_price', 5, 'selling_price', 10,
      'variants', jsonb_build_array(jsonb_build_object('size', '32', 'quantity', 1)))))),
    'Manufacturer not found', 'another shop''s manufacturer cannot be used');
  perform tests.throws(format($q$select public.create_stock_entry(%L::jsonb)$q$, jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'product', jsonb_build_object('name', 'Jeans'),
    'lines', jsonb_build_array(jsonb_build_object('manufacturer_id', tests.get('mfr_alpha'), 'uniform_pricing', false,
      'variants', jsonb_build_array(jsonb_build_object('size', '32', 'quantity', 1)))))),
    'Enter purchase and selling price', 'new item requires prices');
  perform tests.as_superuser();
  perform tests.ok((select count(*) from public.products where name = 'Jeans') = 0,
                   'failed entries roll back completely (no half-created product)');
end $$;

-- ---------------------------------------------- generic: product without size ----
do $$
declare v_res jsonb;
begin
  perform tests.as_user(tests.get('staff_a'));
  v_res := public.create_stock_entry(jsonb_build_object(
    'idempotency_key', gen_random_uuid(),
    'product', jsonb_build_object('name', 'LED Bulb 9W'),
    'lines', jsonb_build_array(jsonb_build_object('manufacturer_id', tests.get('mfr_beta'), 'uniform_pricing', false,
      'variants', jsonb_build_array(jsonb_build_object('size', null, 'quantity', 25,
                                                       'purchase_price', 60, 'selling_price', 99.50))))));
  perform tests.ok((v_res -> 'items' -> 0 ->> 'size') is null and v_res -> 'items' -> 0 ->> 'sku' like 'LED-NS-%',
                   'products without a size are supported (any retail business)');
  perform tests.as_superuser();
end $$;

-- ------------------------------------------------------ tenant isolation ----
do $$
begin
  perform tests.as_user(tests.get('owner_b'));
  perform tests.ok((select count(*) from public.products) = 0, 'shop B sees no shop A products');
  perform tests.ok((select count(*) from public.product_variants) = 0, 'shop B sees no shop A variants');
  perform tests.ok((select count(*) from public.barcodes) = 0, 'shop B sees no shop A barcodes');
  perform tests.ok((select count(*) from public.stock_balances) = 0, 'shop B sees no shop A stock');
  perform tests.ok((select count(*) from public.stock_movements) = 0, 'shop B sees no shop A movements');
  perform tests.throws(format('select public.get_product_entry_context(%L)', tests.get('product_shirt')),
                       'Product not found', 'shop B cannot load shop A product context');
  perform tests.throws(format($q$select public.create_stock_entry(%L::jsonb)$q$, jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'product', jsonb_build_object('id', tests.get('product_shirt')),
    'lines', jsonb_build_array(jsonb_build_object('manufacturer_id', tests.get('mfr_b'), 'uniform_pricing', true,
      'purchase_price', 1, 'selling_price', 2, 'variants', jsonb_build_array(jsonb_build_object('size', 'M')))))),
    'Product not found', 'shop B cannot add stock to shop A product');
  perform tests.throws(format($q$select public.record_stock_movement(%L, 'sale', 1)$q$, tests.get('v_alpha_m')),
                       'Item not found', 'shop B cannot move shop A stock');
  perform tests.as_superuser();
end $$;

-- --------------------------------------------------- cost price visibility ----
do $$
declare v_ctx jsonb;
begin
  perform tests.as_user(tests.get('staff_a'));
  v_ctx := public.get_product_entry_context(tests.get('product_shirt'));
  perform tests.ok(jsonb_array_length(v_ctx -> 'lines') = 2, 'context lists both manufacturer lines');
  perform tests.ok((select bool_and(l -> 'purchase_price' = 'null'::jsonb) from jsonb_array_elements(v_ctx -> 'lines') l),
                   'staff do not see purchase prices');
  perform tests.as_user(tests.get('owner_a'));
  v_ctx := public.get_product_entry_context(tests.get('product_shirt'));
  perform tests.ok((select (l ->> 'purchase_price')::numeric from jsonb_array_elements(v_ctx -> 'lines') l
                     where l ->> 'manufacturer_name' = 'Alpha Mills') = 260, 'owner sees purchase prices');
  perform tests.as_superuser();
end $$;

-- ------------------------------------------------- record_stock_movement ----
do $$
declare v_mov public.stock_movements; v_mov2 public.stock_movements;
begin
  perform tests.as_user(tests.get('staff_a'));
  v_mov := public.record_stock_movement(tests.get('v_alpha_m'), 'sale', 5, null, 'INV-1',
                                        'bbbbbbbb-0000-0000-0000-000000000001');
  perform tests.ok(v_mov.previous_balance = 13 and v_mov.new_balance = 8 and v_mov.quantity_delta = -5,
                   'sale of 5 recorded: 13 → 8 with previous/new balance');
  v_mov2 := public.record_stock_movement(tests.get('v_alpha_m'), 'sale', 5, null, 'INV-1',
                                         'bbbbbbbb-0000-0000-0000-000000000001');
  perform tests.ok(v_mov2.id = v_mov.id and tests.balance(tests.get('v_alpha_m')) = 8,
                   'same idempotency key does not deduct twice');
  perform tests.throws(format($q$select public.record_stock_movement(%L, 'sale', 100)$q$, tests.get('v_alpha_m')),
                       'Not enough stock', 'negative stock is blocked');
  perform tests.throws(format($q$select public.record_stock_movement(%L, 'adjustment', -1, 'count')$q$, tests.get('v_alpha_m')),
                       'Only the owner or a manager', 'staff cannot make adjustments');
  perform tests.throws(format($q$select public.record_stock_movement(%L, 'opening', 5)$q$, tests.get('v_alpha_m')),
                       'Opening stock is recorded', 'opening stock cannot be added later');
  v_mov := public.record_stock_movement(tests.get('v_alpha_m'), 'damaged', 1, 'torn');
  perform tests.ok(v_mov.new_balance = 7 and v_mov.quantity_delta = -1, 'damaged stock reduces balance');
  v_mov := public.record_stock_movement(tests.get('v_alpha_m'), 'return', 2);
  perform tests.ok(v_mov.new_balance = 9, 'customer return increases balance');

  perform tests.as_user(tests.get('owner_a'));
  perform tests.throws(format($q$select public.record_stock_movement(%L, 'adjustment', -2)$q$, tests.get('v_alpha_m')),
                       'reason', 'adjustment requires a reason');
  v_mov := public.record_stock_movement(tests.get('v_alpha_m'), 'adjustment', -2, 'Physical count');
  perform tests.ok(v_mov.new_balance = 7 and v_mov.performed_by = tests.get('owner_a'),
                   'owner adjustment recorded with acting user');

  perform tests.throws($q$delete from public.stock_movements$q$, 'permission denied', 'owner cannot delete stock history');
  perform tests.as_service();
  perform tests.throws($q$update public.stock_movements set quantity_delta = 1$q$, 'append-only',
                       'even service role cannot rewrite stock history');
  perform tests.as_superuser();

  perform tests.ok(not exists (
    select 1 from public.stock_balances b
    where b.quantity <> coalesce((select sum(m.quantity_delta) from public.stock_movements m where m.variant_id = b.variant_id), 0)
  ), 'every balance equals the sum of its ledger movements');
  perform tests.ok((select count(*) from public.audit_logs where action like 'stock.%') =
                   (select count(*) from public.stock_movements),
                   'every stock movement is audited');
end $$;

rollback;
