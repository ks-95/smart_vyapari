-- =============================================================================
-- Smart-Vyapari migration 0005: tenancy RPC functions
-- All privileged writes are validated server-side and audited.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Shop code generator (unique 6-char code, ambiguity-free alphabet)
-- -----------------------------------------------------------------------------
create or replace function private.generate_shop_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * 32)::int, 1);
    end loop;
    exit when not exists (select 1 from public.shops s where s.shop_code = v_code);
    if v_attempt > 50 then
      raise exception 'Could not allocate a unique shop code';
    end if;
  end loop;
  return v_code;
end;
$$;

revoke all on function private.generate_shop_code() from public;

-- -----------------------------------------------------------------------------
-- create_shop: called once by a newly registered owner.
-- Creates the shop, the owner membership and an audit entry atomically.
-- -----------------------------------------------------------------------------
create or replace function public.create_shop(
  p_name         text,
  p_owner_name   text default null,
  p_phone        text default null,
  p_email        text default null,
  p_address_line text default null,
  p_city         text default null,
  p_state        text default null,
  p_pincode      text default null,
  p_gstin        text default null
)
returns public.shops
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_shop public.shops;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if v_uid is null then
    raise exception 'You must be signed in to create a shop' using errcode = '28000';
  end if;

  if exists (select 1 from public.shop_members m where m.user_id = v_uid) then
    raise exception 'This account already belongs to a shop' using errcode = 'P0001';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Shop name must be between 2 and 120 characters' using errcode = '22023';
  end if;

  insert into public.shops (
    name, shop_code, phone, email, address_line, city, state, pincode, gstin, created_by
  )
  values (
    v_name,
    private.generate_shop_code(),
    nullif(btrim(p_phone), ''),
    lower(nullif(btrim(p_email), '')),
    nullif(btrim(p_address_line), ''),
    nullif(btrim(p_city), ''),
    nullif(btrim(p_state), ''),
    nullif(btrim(p_pincode), ''),
    upper(nullif(btrim(p_gstin), '')),
    v_uid
  )
  returning * into v_shop;

  insert into public.shop_members (shop_id, user_id, role, invited_by)
  values (v_shop.id, v_uid, 'owner', v_uid);

  if nullif(btrim(p_owner_name), '') is not null then
    update public.profiles set full_name = left(btrim(p_owner_name), 120) where id = v_uid;
  end if;

  perform private.write_audit(
    v_shop.id, v_uid, 'shop.created', 'shop', v_shop.id,
    jsonb_build_object('name', v_shop.name, 'shop_code', v_shop.shop_code)
  );

  return v_shop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Audit shop profile changes (owner edits via direct UPDATE, RLS-protected)
-- -----------------------------------------------------------------------------
create or replace function private.audit_shop_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed text[];
begin
  select array_agg(n.key order by n.key)
    into v_changed
  from jsonb_each(to_jsonb(new)) n
  join jsonb_each(to_jsonb(old)) o using (key)
  where n.value is distinct from o.value
    and n.key not in ('updated_at');

  if v_changed is not null then
    perform private.write_audit(
      new.id, auth.uid(), 'shop.updated', 'shop', new.id,
      jsonb_build_object('changed_fields', to_jsonb(v_changed))
    );
  end if;
  return new;
end;
$$;

create trigger shops_audit_update
  after update on public.shops
  for each row execute function private.audit_shop_update();

-- -----------------------------------------------------------------------------
-- log_login: called by the client right after a successful sign-in.
-- The actor is always auth.uid() (cannot be spoofed). No-op for users
-- without an active membership.
-- -----------------------------------------------------------------------------
create or replace function public.log_login()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_shop uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  v_shop := private.current_shop_id();
  if v_shop is not null then
    perform private.write_audit(v_shop, v_uid, 'auth.login', 'user', v_uid, '{}'::jsonb);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- set_member_role: owner changes an employee's role (manager <-> staff).
-- -----------------------------------------------------------------------------
create or replace function public.set_member_role(p_member_id uuid, p_role public.member_role)
returns public.shop_members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_member public.shop_members;
  v_old    public.member_role;
begin
  select * into v_member from public.shop_members where id = p_member_id for update;

  if v_member.id is null
     or not private.has_shop_role(v_member.shop_id, array['owner']::public.member_role[]) then
    -- Same message for "not found" and "not yours" to avoid leaking tenant data.
    raise exception 'Employee not found' using errcode = '42501';
  end if;
  if v_member.role = 'owner' then
    raise exception 'The owner role cannot be changed' using errcode = '42501';
  end if;
  if p_role = 'owner' then
    raise exception 'A shop can only have one owner' using errcode = '42501';
  end if;

  v_old := v_member.role;
  if v_old = p_role then
    return v_member;
  end if;

  update public.shop_members set role = p_role where id = p_member_id returning * into v_member;

  perform private.write_audit(
    v_member.shop_id, v_uid, 'employee.role_changed', 'user', v_member.user_id,
    jsonb_build_object('from', v_old, 'to', p_role)
  );
  return v_member;
end;
$$;

-- -----------------------------------------------------------------------------
-- set_member_active: owner activates/deactivates an employee.
-- Deactivation removes all data access immediately (RLS checks is_active).
-- The manage-employee edge function additionally bans the auth user.
-- -----------------------------------------------------------------------------
create or replace function public.set_member_active(p_member_id uuid, p_active boolean)
returns public.shop_members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_member public.shop_members;
begin
  select * into v_member from public.shop_members where id = p_member_id for update;

  if v_member.id is null
     or not private.has_shop_role(v_member.shop_id, array['owner']::public.member_role[]) then
    raise exception 'Employee not found' using errcode = '42501';
  end if;
  if v_member.role = 'owner' then
    raise exception 'The shop owner cannot be deactivated' using errcode = '42501';
  end if;
  if v_member.is_active = p_active then
    return v_member;
  end if;

  update public.shop_members
     set is_active = p_active,
         deactivated_at = case when p_active then null else now() end
   where id = p_member_id
  returning * into v_member;

  perform private.write_audit(
    v_member.shop_id, v_uid,
    case when p_active then 'employee.activated' else 'employee.deactivated' end,
    'user', v_member.user_id, jsonb_build_object('role', v_member.role)
  );
  return v_member;
end;
$$;

-- -----------------------------------------------------------------------------
-- admin_add_shop_member: SERVICE ROLE ONLY (called by manage-employee edge
-- function after it created the auth user). Re-verifies that the acting user
-- is the active owner of the shop.
-- -----------------------------------------------------------------------------
create or replace function public.admin_add_shop_member(
  p_shop_id  uuid,
  p_user_id  uuid,
  p_role     public.member_role,
  p_actor_id uuid,
  p_phone    text default null
)
returns public.shop_members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member public.shop_members;
begin
  if not exists (
    select 1 from public.shop_members m
    where m.shop_id = p_shop_id and m.user_id = p_actor_id and m.role = 'owner' and m.is_active
  ) then
    raise exception 'Only the shop owner can add employees' using errcode = '42501';
  end if;
  if p_role = 'owner' then
    raise exception 'Employees cannot be given the owner role' using errcode = '42501';
  end if;

  if nullif(btrim(p_phone), '') is not null then
    update public.profiles set phone = btrim(p_phone) where id = p_user_id;
  end if;

  insert into public.shop_members (shop_id, user_id, role, invited_by)
  values (p_shop_id, p_user_id, p_role, p_actor_id)
  returning * into v_member;

  perform private.write_audit(
    p_shop_id, p_actor_id, 'employee.created', 'user', p_user_id,
    jsonb_build_object('role', p_role)
  );
  return v_member;
end;
$$;

-- -----------------------------------------------------------------------------
-- admin_write_audit: SERVICE ROLE ONLY, for actions performed in edge
-- functions against Supabase Auth (e.g. password reset by owner).
-- -----------------------------------------------------------------------------
create or replace function public.admin_write_audit(
  p_shop_id     uuid,
  p_actor_id    uuid,
  p_action      text,
  p_entity_type text,
  p_entity_id   uuid,
  p_details     jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.write_audit(p_shop_id, p_actor_id, p_action, p_entity_type, p_entity_id, p_details);
end;
$$;

-- -----------------------------------------------------------------------------
-- Function privileges. Supabase grants EXECUTE to anon by default; tighten.
-- -----------------------------------------------------------------------------
revoke all on function public.create_shop(text, text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.log_login() from public, anon;
revoke all on function public.set_member_role(uuid, public.member_role) from public, anon;
revoke all on function public.set_member_active(uuid, boolean) from public, anon;
revoke all on function public.admin_add_shop_member(uuid, uuid, public.member_role, uuid, text) from public, anon, authenticated;
revoke all on function public.admin_write_audit(uuid, uuid, text, text, uuid, jsonb) from public, anon, authenticated;

grant execute on function public.create_shop(text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.log_login() to authenticated;
grant execute on function public.set_member_role(uuid, public.member_role) to authenticated;
grant execute on function public.set_member_active(uuid, boolean) to authenticated;
grant execute on function public.admin_add_shop_member(uuid, uuid, public.member_role, uuid, text) to service_role;
grant execute on function public.admin_write_audit(uuid, uuid, text, text, uuid, jsonb) to service_role;
