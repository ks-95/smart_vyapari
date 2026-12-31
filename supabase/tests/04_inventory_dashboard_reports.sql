-- =============================================================================
-- Inventory, Dashboard & Reports tests (Phase 4)
-- =============================================================================
begin;
\ir _helpers.sql

do $$
declare
  v_shop_a  public.shops;
  v_shop_b  public.shops;
  v_mfr_a   uuid;
  v_cat_a   uuid;
  v_res     jsonb;
  v_var_m   uuid;
  v_var_l   uuid;
  v_inv     jsonb;
  v_dash    jsonb;
  v_movs    jsonb;
  v_rep     jsonb;
  v_aud     jsonb;
begin
  perform tests.set('owner_a', tests.create_user('p4.owner.a@test.local', 'Owner A'));
  perform tests.set('staff_a', tests.create_user('p4.staff.a@test.local', 'Staff A'));
  perform tests.set('owner_b', tests.create_user('p4.owner.b@test.local', 'Owner B'));

  perform tests.as_user(tests.get('owner_a'));
  v_shop_a := public.create_shop('Shop A Fashion');
  insert into public.categories (name) values ('Apparel') returning id into v_cat_a;
  insert into public.manufacturers (name) values ('Arvind Mills') returning id into v_mfr_a;

  v_res := public.create_stock_entry(jsonb_build_object(
    'idempotency_key', gen_random_uuid(),
    'product', jsonb_build_object('name', 'Linen Shirt', 'category_id', v_cat_a),
    'lines', jsonb_build_array(jsonb_build_object(
      'manufacturer_id', v_mfr_a, 'uniform_pricing', true,
      'purchase_price', 300, 'selling_price', 600,
      'variants', jsonb_build_array(
        jsonb_build_object('size', 'M', 'quantity', 10),
        jsonb_build_object('size', 'L', 'quantity', 2))))));
  v_var_m := (v_res -> 'items' -> 0 ->> 'variant_id')::uuid;
  v_var_l := (v_res -> 'items' -> 1 ->> 'variant_id')::uuid;

  perform public.record_stock_movement(v_var_m, 'sale', 3, null, 'INV-401');

  perform tests.as_user(tests.get('owner_b'));
  v_shop_b := public.create_shop('Shop B Store');

  perform tests.as_service();
  perform public.admin_add_shop_member(v_shop_a.id, tests.get('staff_a'), 'staff', tests.get('owner_a'));

  -- Owner A sees full inventory + cost prices + valuation
  perform tests.as_user(tests.get('owner_a'));
  v_inv := public.list_inventory(null, null, null, null, false, 100);
  perform tests.ok(jsonb_array_length(v_inv) = 2, 'owner A sees 2 inventory items');
  perform tests.ok((v_inv -> 0 ->> 'purchase_price')::numeric = 300, 'owner sees purchase_price in inventory');
  v_inv := public.list_inventory(null, null, null, null, true, 100);
  perform tests.ok(jsonb_array_length(v_inv) = 1 and (v_inv -> 0 ->> 'size') = 'L',
                   'low_stock_only filters items <= threshold (2 <= 5)');

  v_movs := public.get_variant_movements(v_var_m, 20);
  perform tests.ok(jsonb_array_length(v_movs) = 2, 'variant movement ledger has opening + sale');

  v_dash := public.get_dashboard_summary(30);
  perform tests.ok((v_dash ->> 'total_variants')::int = 2, 'dashboard counts 2 variants');
  perform tests.ok((v_dash ->> 'total_units')::int = 9, 'dashboard sums 9 units (7 + 2)');
  perform tests.ok((v_dash ->> 'total_cost_value')::numeric = 2700, 'dashboard computes cost value (9 * 300)');
  perform tests.ok((v_dash ->> 'total_selling_value')::numeric = 5400, 'dashboard computes selling value (9 * 600)');
  perform tests.ok((v_dash ->> 'sales_units')::int = 3, 'dashboard sums 3 sold units');
  perform tests.ok((v_dash ->> 'sales_revenue')::numeric = 1800, 'dashboard sums 1800 sales revenue');

  v_rep := public.get_stock_movements_report(30, null, 100);
  perform tests.ok(jsonb_array_length(v_rep) = 3, 'movement report returns all 3 movements');
  v_aud := public.get_audit_logs_report(null, 100);
  perform tests.ok(jsonb_array_length(v_aud) > 0, 'audit log report returns shop audit rows');

  -- Staff A sees inventory & dashboard counts, NEVER cost/valuation or reports/audit
  perform tests.as_user(tests.get('staff_a'));
  v_inv := public.list_inventory(null, null, null, null, false, 100);
  perform tests.ok((v_inv -> 0 -> 'purchase_price') = 'null'::jsonb, 'staff does not see purchase_price in inventory');
  v_dash := public.get_dashboard_summary(30);
  perform tests.ok((v_dash -> 'total_cost_value') = 'null'::jsonb, 'staff does not see cost valuation');
  perform tests.ok((v_dash -> 'total_selling_value') = 'null'::jsonb, 'staff does not see selling valuation');
  perform tests.throws($q$select public.get_stock_movements_report(30, null, 50)$q$,
                       'Only the owner or a manager', 'staff cannot view movement reports');
  perform tests.throws($q$select public.get_audit_logs_report(null, 50)$q$,
                       'Only the owner or a manager', 'staff cannot view audit logs');

  -- Tenant isolation: Owner B sees zero Shop A items
  perform tests.as_user(tests.get('owner_b'));
  perform tests.ok(jsonb_array_length(public.list_inventory(null, null, null, null, false, 100)) = 0,
                   'shop B sees zero shop A inventory');
  perform tests.throws(format('select public.get_variant_movements(%L, 10)', v_var_m),
                       'Item not found', 'shop B cannot view shop A variant movements');
  perform tests.as_superuser();
end $$;

rollback;
