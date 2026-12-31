-- =============================================================================
-- Smart-Vyapari migration 0004: tenant isolation (RLS helpers, grants, policies)
--
-- Model:
--   * Every tenant table carries shop_id.
--   * Access is granted only through ACTIVE membership in shop_members.
--   * Helper functions are SECURITY DEFINER so policies can consult
--     shop_members without recursive RLS evaluation.
--   * `(select auth.uid())` is used so Postgres evaluates it once per query.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helper functions
-- -----------------------------------------------------------------------------

-- Shop id of the current user's ACTIVE membership (NULL if none / deactivated).
create or replace function private.current_shop_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.shop_id
  from public.shop_members m
  where m.user_id = (select auth.uid())
    and m.is_active
  limit 1;
$$;

-- Is the current user an ACTIVE member of the given shop?
create or replace function private.is_shop_member(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.shop_members m
    where m.shop_id = p_shop_id
      and m.user_id = (select auth.uid())
      and m.is_active
  );
$$;

-- Does the current user hold one of the given roles (actively) in the shop?
create or replace function private.has_shop_role(p_shop_id uuid, p_roles public.member_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.shop_members m
    where m.shop_id = p_shop_id
      and m.user_id = (select auth.uid())
      and m.is_active
      and m.role = any (p_roles)
  );
$$;

-- Does the current user actively share a shop with the given user?
create or replace function private.shares_shop_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.shop_members me
    join public.shop_members them on them.shop_id = me.shop_id
    where me.user_id = (select auth.uid())
      and me.is_active
      and them.user_id = p_user_id
  );
$$;

revoke all on function private.current_shop_id() from public;
revoke all on function private.is_shop_member(uuid) from public;
revoke all on function private.has_shop_role(uuid, public.member_role[]) from public;
revoke all on function private.shares_shop_with(uuid) from public;
grant execute on function private.current_shop_id() to authenticated, service_role;
grant execute on function private.is_shop_member(uuid) to authenticated, service_role;
grant execute on function private.has_shop_role(uuid, public.member_role[]) to authenticated, service_role;
grant execute on function private.shares_shop_with(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Table privileges (defence in depth on top of RLS).
-- Supabase grants ALL on new public tables to anon/authenticated by default;
-- we tighten that to exactly what the app needs. Writes that must be
-- validated/audited go through SECURITY DEFINER RPC functions instead.
-- -----------------------------------------------------------------------------
revoke all on public.shops        from anon, authenticated;
revoke all on public.profiles     from anon, authenticated;
revoke all on public.shop_members from anon, authenticated;
revoke all on public.audit_logs   from anon, authenticated;

grant select on public.shops to authenticated;
-- Owners may edit profile fields only; shop_code / created_by are immutable.
grant update (name, phone, email, address_line, city, state, pincode, gstin, low_stock_threshold)
  on public.shops to authenticated;

grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

grant select on public.shop_members to authenticated;  -- writes only via RPC / edge function
grant select on public.audit_logs to authenticated;    -- writes only via private.write_audit

-- -----------------------------------------------------------------------------
-- Enable RLS. (Not FORCEd: SECURITY DEFINER functions owned by the table owner
-- must be able to perform their validated writes.)
-- -----------------------------------------------------------------------------
alter table public.shops        enable row level security;
alter table public.profiles     enable row level security;
alter table public.shop_members enable row level security;
alter table public.audit_logs   enable row level security;

-- -----------------------------------------------------------------------------
-- Policies
-- -----------------------------------------------------------------------------

-- shops ---------------------------------------------------------------------
create policy shops_select_members
  on public.shops for select to authenticated
  using ((select private.is_shop_member(id)));

create policy shops_update_owner
  on public.shops for update to authenticated
  using ((select private.has_shop_role(id, array['owner']::public.member_role[])))
  with check ((select private.has_shop_role(id, array['owner']::public.member_role[])));

-- profiles ------------------------------------------------------------------
create policy profiles_select_self_or_colleague
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.shares_shop_with(id)));

create policy profiles_update_self
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- shop_members --------------------------------------------------------------
-- Users can always see their own membership row (even when deactivated, so the
-- app can show an "account deactivated" screen). Active members can see
-- colleagues of their own shop.
create policy shop_members_select
  on public.shop_members for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_shop_member(shop_id)));

-- audit_logs ----------------------------------------------------------------
-- Only owners and managers may read audit history. Nobody may write directly.
create policy audit_logs_select_owner_manager
  on public.audit_logs for select to authenticated
  using ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])));
