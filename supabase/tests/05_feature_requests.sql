-- =============================================================================
-- Feature requests tests (Smart-Vyapari Phase 2)
-- =============================================================================
begin;
\ir _helpers.sql

do $$
declare
  v_shop_a public.shops;
  v_shop_b public.shops;
  v_req    public.feature_requests;
begin
  perform tests.set('owner_a', tests.create_user('fr.owner.a@test.local', 'Owner A'));
  perform tests.set('staff_a', tests.create_user('fr.staff.a@test.local', 'Staff A'));
  perform tests.set('owner_b', tests.create_user('fr.owner.b@test.local', 'Owner B'));

  perform tests.as_user(tests.get('owner_a'));
  v_shop_a := public.create_shop('Shop A Retail');
  perform tests.as_user(tests.get('owner_b'));
  v_shop_b := public.create_shop('Shop B Retail');

  perform tests.as_service();
  perform public.admin_add_shop_member(v_shop_a.id, tests.get('staff_a'), 'staff', tests.get('owner_a'));

  -- Staff can submit a feature request for their shop
  perform tests.as_user(tests.get('staff_a'));
  v_req := public.submit_feature_request(
    'WhatsApp Bill Sharing',
    'Send customer bill summary directly to WhatsApp after checkout.',
    'high',
    '9876543210'
  );
  perform tests.ok(v_req.shop_id = v_shop_a.id, 'feature request bound to caller shop');
  perform tests.ok(v_req.submitted_by_name = 'Staff A', 'submitter name snapshot stored');
  perform tests.ok(v_req.priority = 'high' and v_req.status = 'submitted', 'priority & status saved');

  -- Validation checks
  perform tests.throws($q$select public.submit_feature_request('Hi', 'Too short title')$q$,
                       'Title must be between 3 and 120', 'short title rejected');
  perform tests.throws($q$select public.submit_feature_request('Valid title', 'abc')$q$,
                       'Description must be between 5 and 1500', 'short description rejected');
  perform tests.throws($q$select public.submit_feature_request('Valid title', 'Valid description', 'urgent')$q$,
                       'Priority must be low, medium or high', 'invalid priority rejected');
  perform tests.throws($q$delete from public.feature_requests$q$,
                       'permission denied', 'clients cannot delete feature requests');

  -- Owner A sees Shop A requests & audit log
  perform tests.as_user(tests.get('owner_a'));
  perform tests.ok((select count(*) from public.feature_requests) = 1, 'owner A sees own shop feature requests');
  perform tests.ok((select count(*) from public.audit_logs where action = 'feature.requested') = 1,
                   'feature request is audited');

  -- Tenant isolation: Owner B sees zero Shop A requests
  perform tests.as_user(tests.get('owner_b'));
  perform tests.ok((select count(*) from public.feature_requests) = 0, 'shop B cannot see shop A feature requests');

  -- Anon blocked
  perform tests.as_anon();
  perform tests.throws($q$select public.submit_feature_request('Test', 'Test description')$q$,
                       'permission denied', 'anon cannot submit feature requests');
  perform tests.as_superuser();
end $$;

rollback;
