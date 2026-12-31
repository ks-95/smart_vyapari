-- =============================================================================
-- Tenancy, role and audit tests (Phase 1)
-- =============================================================================
begin;
\ir _helpers.sql

-- ---------------------------------------------------------------- setup users
do $$
begin
  perform tests.set('owner_a',  tests.create_user('owner.a@test.local',  'Owner A'));
  perform tests.set('owner_b',  tests.create_user('owner.b@test.local',  'Owner B'));
  perform tests.set('emp_a1',   tests.create_user('emp.a1@test.local',   'Employee A1'));
  perform tests.set('outsider', tests.create_user('outsider@test.local', 'Outsider'));
  perform tests.ok((select count(*) from public.profiles) = 4, 'profiles are auto-created for new auth users');
  perform tests.ok(
    (select full_name from public.profiles where id = tests.get('emp_a1')) = 'Employee A1',
    'profile takes full_name from user metadata');
end $$;

-- ------------------------------------------------------------------ anon role
do $$
begin
  perform tests.as_anon();
  perform tests.throws('select * from public.shops', 'permission denied', 'anon cannot read shops');
  perform tests.throws('select * from public.profiles', 'permission denied', 'anon cannot read profiles');
  perform tests.throws($q$select public.create_shop('X shop')$q$, 'permission denied', 'anon cannot call create_shop');
  perform tests.as_superuser();
end $$;

-- --------------------------------------------------------------- create shops
do $$
declare v_shop public.shops;
begin
  perform tests.as_user(tests.get('owner_a'));
  v_shop := public.create_shop('Shop A Garments', 'Asha Owner', '9876543210', 'a@shop.in',
                               'MG Road', 'Pune', 'Maharashtra', '411001', null);
  perform tests.set('shop_a', v_shop.id);
  perform tests.ok(v_shop.shop_code ~ '^[A-HJ-NP-Z2-9]{6}$', 'shop code generated with safe alphabet');
  perform tests.ok(
    (select role from public.shop_members where user_id = tests.get('owner_a')) = 'owner',
    'creator becomes owner');
  perform tests.ok(
    (select full_name from public.profiles where id = tests.get('owner_a')) = 'Asha Owner',
    'owner name updated from setup form');
  perform tests.throws($q$select public.create_shop('Second Shop')$q$, 'already belongs to a shop',
                       'owner cannot create a second shop');

  perform tests.as_user(tests.get('owner_b'));
  v_shop := public.create_shop('Shop B Fashion');
  perform tests.set('shop_b', v_shop.id);

  perform tests.as_user(tests.get('outsider'));
  perform tests.throws($q$select public.create_shop('X')$q$, 'between 2 and 120', 'shop name length validated');
  perform tests.throws($q$select public.create_shop('Valid Name', p_gstin => 'BADGSTIN')$q$,
                       'shops_gstin_format', 'GSTIN format validated');
  perform tests.throws($q$select public.create_shop('Valid Name', p_pincode => '012345')$q$,
                       'shops_pincode_format', 'pincode format validated');
  perform tests.as_superuser();
end $$;

-- ----------------------------------------------------------- tenant isolation
do $$
declare v_count int;
begin
  perform tests.as_user(tests.get('owner_a'));
  perform tests.ok((select count(*) from public.shops) = 1, 'owner A sees exactly one shop');
  perform tests.ok((select id from public.shops) = tests.get('shop_a'), 'owner A sees only shop A');
  perform tests.ok((select count(*) from public.profiles where id = tests.get('owner_b')) = 0,
                   'owner A cannot see owner B profile');
  perform tests.ok((select count(*) from public.shop_members where shop_id = tests.get('shop_b')) = 0,
                   'owner A cannot see shop B members');
  perform tests.ok((select count(*) from public.audit_logs where shop_id = tests.get('shop_b')) = 0,
                   'owner A cannot see shop B audit logs');

  update public.shops set name = 'Hacked' where id = tests.get('shop_b');
  get diagnostics v_count = row_count;
  perform tests.ok(v_count = 0, 'owner A cannot update shop B');

  update public.shops set name = 'Shop A Garments & Co' where id = tests.get('shop_a');
  get diagnostics v_count = row_count;
  perform tests.ok(v_count = 1, 'owner A can update own shop profile');

  perform tests.throws($q$update public.shops set shop_code = 'ZZZZZZ'$q$, 'permission denied',
                       'shop_code is immutable for clients');
  perform tests.throws($q$insert into public.shops (name, shop_code, created_by) values ('x', 'ABCDEF', auth.uid())$q$,
                       'permission denied', 'shops cannot be inserted directly');
  perform tests.throws($q$delete from public.shops$q$, 'permission denied', 'shops cannot be deleted');
  perform tests.throws(
    format('insert into public.shop_members (shop_id, user_id, role) values (%L, %L, %L)',
           tests.get('shop_a'), tests.get('outsider'), 'staff'),
    'permission denied', 'members cannot be inserted directly');
  perform tests.throws(
    format('update public.shop_members set role = %L', 'owner'),
    'permission denied', 'members cannot be updated directly');

  perform tests.as_user(tests.get('owner_b'));
  perform tests.ok((select count(*) from public.shops) = 1 and (select id from public.shops) = tests.get('shop_b'),
                   'owner B sees only shop B');

  perform tests.as_user(tests.get('outsider'));
  perform tests.ok((select count(*) from public.shops) = 0, 'user without shop sees no shops');
  perform tests.ok((select count(*) from public.shop_members) = 0, 'user without shop sees no memberships');
  perform tests.as_superuser();
end $$;

-- ---------------------------------------------------------- employee creation
do $$
declare v_member public.shop_members;
begin
  perform tests.as_user(tests.get('owner_a'));
  perform tests.throws(
    format('select public.admin_add_shop_member(%L, %L, %L, %L)',
           tests.get('shop_a'), tests.get('emp_a1'), 'staff', tests.get('owner_a')),
    'permission denied', 'authenticated users cannot call admin_add_shop_member');

  perform tests.as_service();
  perform tests.throws(
    format('select public.admin_add_shop_member(%L, %L, %L, %L)',
           tests.get('shop_a'), tests.get('emp_a1'), 'staff', tests.get('owner_b')),
    'Only the shop owner', 'service call re-verifies the actor is the shop owner');
  perform tests.throws(
    format('select public.admin_add_shop_member(%L, %L, %L, %L)',
           tests.get('shop_a'), tests.get('emp_a1'), 'owner', tests.get('owner_a')),
    'owner role', 'employees cannot be made owner');

  v_member := public.admin_add_shop_member(tests.get('shop_a'), tests.get('emp_a1'), 'staff',
                                           tests.get('owner_a'), '9123456780');
  perform tests.set('member_a1', v_member.id);
  perform tests.ok(v_member.role = 'staff' and v_member.is_active, 'owner adds staff employee');

  perform tests.throws(
    format('select public.admin_add_shop_member(%L, %L, %L, %L)',
           tests.get('shop_b'), tests.get('emp_a1'), 'staff', tests.get('owner_b')),
    'shop_members_one_shop_per_user', 'a user cannot join a second shop');
  perform tests.as_superuser();
end $$;

-- ------------------------------------------------------------- staff abilities
do $$
declare v_count int;
begin
  perform tests.as_user(tests.get('emp_a1'));
  perform tests.ok((select count(*) from public.shops) = 1, 'staff sees own shop');
  perform tests.ok((select count(*) from public.profiles where id = tests.get('owner_a')) = 1,
                   'staff can see colleague (owner) profile');
  perform tests.ok((select count(*) from public.audit_logs) = 0, 'staff cannot read audit logs');

  update public.shops set name = 'Staff edit' where id = tests.get('shop_a');
  get diagnostics v_count = row_count;
  perform tests.ok(v_count = 0, 'staff cannot edit shop profile');

  perform tests.throws(
    format('select public.set_member_role(%L, %L)', tests.get('member_a1'), 'manager'),
    'Employee not found', 'staff cannot change roles (even own)');

  update public.profiles set full_name = 'Emp A1 Renamed' where id = tests.get('emp_a1');
  get diagnostics v_count = row_count;
  perform tests.ok(v_count = 1, 'user can edit own profile name');
  update public.profiles set full_name = 'Hijack' where id = tests.get('owner_a');
  get diagnostics v_count = row_count;
  perform tests.ok(v_count = 0, 'user cannot edit another profile');

  perform tests.as_user(tests.get('owner_b'));
  perform tests.ok((select count(*) from public.profiles where id = tests.get('emp_a1')) = 0,
                   'other tenant cannot see shop A employee');
  perform tests.throws(
    format('select public.set_member_role(%L, %L)', tests.get('member_a1'), 'manager'),
    'Employee not found', 'other tenant owner cannot change shop A roles');
  perform tests.throws(
    format('select public.set_member_active(%L, false)', tests.get('member_a1')),
    'Employee not found', 'other tenant owner cannot deactivate shop A employee');
  perform tests.as_superuser();
end $$;

-- ------------------------------------------------------ role change + manager
do $$
declare v_member public.shop_members;
begin
  perform tests.as_user(tests.get('owner_a'));
  v_member := public.set_member_role(tests.get('member_a1'), 'manager');
  perform tests.ok(v_member.role = 'manager', 'owner promotes staff to manager');
  perform tests.throws(
    format('select public.set_member_role(%L, %L)', tests.get('member_a1'), 'owner'),
    'only have one owner', 'cannot assign owner role');
  perform tests.throws(
    format('select public.set_member_active(id, false) from public.shop_members where user_id = %L',
           tests.get('owner_a')),
    'cannot be deactivated', 'owner cannot deactivate themselves');

  perform tests.as_user(tests.get('emp_a1'));
  perform tests.ok((select count(*) from public.audit_logs) > 0, 'manager can read audit logs');
  perform tests.ok(
    (select count(*) from public.audit_logs where action = 'employee.role_changed'
       and details ->> 'to' = 'manager') = 1,
    'role change is audited');
  perform tests.as_superuser();
end $$;

-- ------------------------------------------------------------ deactivation
do $$
declare v_member public.shop_members;
begin
  perform tests.as_user(tests.get('owner_a'));
  v_member := public.set_member_active(tests.get('member_a1'), false);
  perform tests.ok(not v_member.is_active and v_member.deactivated_at is not null, 'owner deactivates employee');

  perform tests.as_user(tests.get('emp_a1'));
  perform tests.ok((select count(*) from public.shops) = 0, 'deactivated employee loses shop access immediately');
  perform tests.ok((select count(*) from public.profiles where id = tests.get('owner_a')) = 0,
                   'deactivated employee cannot see colleagues');
  perform tests.ok((select count(*) from public.audit_logs) = 0, 'deactivated manager cannot read audit logs');
  perform tests.ok(
    (select is_active from public.shop_members where user_id = tests.get('emp_a1')) = false,
    'deactivated employee can still read own membership status');

  perform tests.as_user(tests.get('owner_a'));
  v_member := public.set_member_active(tests.get('member_a1'), true);
  perform tests.ok(v_member.is_active and v_member.deactivated_at is null, 'owner reactivates employee');
  perform tests.ok(
    (select count(*) from public.audit_logs
      where action in ('employee.deactivated', 'employee.activated')) = 2,
    'activation changes are audited');
  perform tests.as_superuser();
end $$;

-- ------------------------------------------------------------ audit integrity
do $$
declare v_count int;
begin
  perform tests.as_user(tests.get('owner_a'));
  perform public.log_login();
  perform tests.ok(
    (select count(*) from public.audit_logs where action = 'auth.login'
       and actor_id = tests.get('owner_a') and actor_name = 'Asha Owner') = 1,
    'login is audited with actor name snapshot');
  perform tests.ok(
    (select count(*) from public.audit_logs where action = 'shop.updated') = 1,
    'shop profile update is audited');

  perform tests.throws($q$delete from public.audit_logs$q$, 'permission denied', 'owner cannot delete audit logs');
  perform tests.throws($q$update public.audit_logs set action = 'x.y'$q$, 'permission denied',
                       'owner cannot update audit logs');
  perform tests.throws($q$insert into public.audit_logs (shop_id, action) values (auth.uid(), 'fake.entry')$q$,
                       'permission denied', 'owner cannot forge audit logs');

  perform tests.as_service();
  perform tests.throws($q$delete from public.audit_logs$q$, 'append-only', 'even service role cannot delete audit logs');
  perform tests.throws($q$update public.audit_logs set action = 'x.y'$q$, 'append-only',
                       'even service role cannot update audit logs');

  perform tests.as_user(tests.get('outsider'));
  perform public.log_login();  -- must be a no-op for users without a shop
  perform tests.as_superuser();
  perform tests.ok((select count(*) from public.audit_logs where actor_id = tests.get('outsider')) = 0,
                   'login of user without shop writes nothing');
end $$;

rollback;
