-- =============================================================================
-- Test helpers (plain SQL, no pgTAP dependency). Loaded inside each test
-- transaction; everything is rolled back at the end of the file.
-- =============================================================================

create schema if not exists tests;
grant usage on schema tests to anon, authenticated, service_role;

create table if not exists tests.ctx (key text primary key, val uuid);
grant all on tests.ctx to anon, authenticated, service_role;

create or replace function tests.set(p_key text, p_val uuid) returns void language sql as $$
  insert into tests.ctx values (p_key, p_val) on conflict (key) do update set val = excluded.val;
$$;

create or replace function tests.get(p_key text) returns uuid language sql stable as $$
  select val from tests.ctx where key = p_key;
$$;

create or replace function tests.create_user(p_email text, p_name text) returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  insert into auth.users (email, raw_user_meta_data)
  values (p_email, jsonb_build_object('full_name', p_name))
  returning id into v_id;
  return v_id;
end $$;

-- Impersonate an authenticated user (like a request carrying their JWT).
create or replace function tests.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function tests.as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('role', 'anon', true);
end $$;

create or replace function tests.as_service() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  perform set_config('role', 'service_role', true);
end $$;

create or replace function tests.as_superuser() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create or replace function tests.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is distinct from true then
    raise exception 'FAIL: %', p_msg;
  end if;
  raise notice 'PASS: %', p_msg;
end $$;

-- Assert that executing p_sql raises an error whose message contains p_fragment.
create or replace function tests.throws(p_sql text, p_fragment text, p_msg text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if position(lower(p_fragment) in lower(sqlerrm)) > 0 then
      raise notice 'PASS: % (error: %)', p_msg, sqlerrm;
      return;
    end if;
    raise exception 'FAIL: % - unexpected error: %', p_msg, sqlerrm;
  end;
  raise exception 'FAIL: % - expected an error containing "%" but none was raised', p_msg, p_fragment;
end $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;
