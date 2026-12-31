-- =============================================================================
-- Barcode lookup & printable catalog tests (Phase 3)
-- =============================================================================
begin;
\ir _helpers.sql

do $$
declare
  v_shop_a public.shops;
  v_shop_b public.shops;
  v_mfr_a  uuid;
  v_mfr_b  uuid;
  v_res_a  jsonb;
  v_res_b  jsonb;
  v_bar_a  text;
  v_bar_b  text;
  v_found  jsonb;
  v_cat    jsonb;
begin
  perform tests.set('owner_a', tests.create_user('bc.owner.a@test.local', 'Owner A'));
  perform tests.set('staff_a', tests.create_user('bc.staff.a@test.local', 'Staff A'));
  perform tests.set('owner_b', tests.create_user('bc.owner.b@test.local', 'Owner B'));

  perform tests.as_user(tests.get('owner_a'));
  v_shop_a := public.create_shop('Shop A Retail');
  insert into public.manufacturers (name) values ('Alpha Co') returning id into v_mfr_a;
  v_res_a := public.create_stock_entry(jsonb_build_object(
    'idempotency_key', gen_random_uuid(),
    'product', jsonb_build_object('name', 'Running Shoe'),
    'lines', jsonb_build_array(jsonb_build_object(
      'manufacturer_id', v_mfr_a, 'uniform_pricing', true,
      'purchase_price', 800, 'selling_price', 1499, 'mrp', 1999,
      'variants', jsonb_build_array(
        jsonb_build_object('size', '9', 'quantity', 6),
        jsonb_build_object('size', '10', 'quantity', 3))))));
  v_bar_a := v_res_a -> 'items' -> 0 ->> 'barcode';

  perform tests.as_user(tests.get('owner_b'));
  v_shop_b := public.create_shop('Shop B Retail');
  insert into public.manufacturers (name) values ('Beta Co') returning id into v_mfr_b;
  v_res_b := public.create_stock_entry(jsonb_build_object(
    'idempotency_key', gen_random_uuid(),
    'product', jsonb_build_object('name', 'Leather Belt'),
    'lines', jsonb_build_array(jsonb_build_object(
      'manufacturer_id', v_mfr_b, 'uniform_pricing', true,
      'purchase_price', 200, 'selling_price', 499,
      'variants', jsonb_build_array(jsonb_build_object('size', '34', 'quantity', 8))))));
  v_bar_b := v_res_b -> 'items' -> 0 ->> 'barcode';

  perform tests.as_service();
  perform public.admin_add_shop_member(v_shop_a.id, tests.get('staff_a'), 'staff', tests.get('owner_a'));

  -- Staff in Shop A can look up Shop A barcode without seeing purchase price
  perform tests.as_user(tests.get('staff_a'));
  v_found := public.lookup_variant_by_barcode('  ' || v_bar_a || '  ');
  perform tests.ok(v_found is not null, 'staff finds own shop barcode (whitespace trimmed)');
  perform tests.ok(v_found ->> 'product_name' = 'Running Shoe', 'lookup returns product name');
  perform tests.ok(v_found ->> 'manufacturer_name' = 'Alpha Co', 'lookup returns manufacturer name');
  perform tests.ok((v_found ->> 'selling_price')::numeric = 1499, 'lookup returns selling price');
  perform tests.ok((v_found ->> 'quantity')::int = 6, 'lookup returns current stock balance');
  perform tests.ok(not (v_found ? 'purchase_price'), 'lookup never exposes purchase price');

  -- Tenant isolation: Shop A cannot look up Shop B barcode
  perform tests.ok(public.lookup_variant_by_barcode(v_bar_b) is null,
                   'other shop barcode returns null (tenant isolated)');
  perform tests.ok(public.lookup_variant_by_barcode('999999999999') is null,
                   'unknown barcode returns null');

  -- Blank input returns null
  perform tests.ok(public.lookup_variant_by_barcode('   ') is null, 'blank barcode returns null');

  -- Catalog listing & search
  v_cat := public.list_barcode_catalog(null, 50);
  perform tests.ok(jsonb_array_length(v_cat) = 2, 'catalog lists only own shop active variants');
  v_cat := public.list_barcode_catalog('alpha', 50);
  perform tests.ok(jsonb_array_length(v_cat) = 2, 'catalog searches by manufacturer name');
  v_cat := public.list_barcode_catalog(v_bar_a, 50);
  perform tests.ok(jsonb_array_length(v_cat) = 1, 'catalog searches by exact barcode');
  v_cat := public.list_barcode_catalog('leather', 50);
  perform tests.ok(jsonb_array_length(v_cat) = 0, 'catalog never leaks other shop products');

  -- Anon blocked
  perform tests.as_anon();
  perform tests.throws($q$select public.lookup_variant_by_barcode('200000000001')$q$,
                       'permission denied', 'anon cannot call lookup_variant_by_barcode');
  perform tests.throws($q$select public.list_barcode_catalog(null, 10)$q$,
                       'permission denied', 'anon cannot call list_barcode_catalog');
  perform tests.as_superuser();
end $$;

rollback;
