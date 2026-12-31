-- =============================================================================
-- Smart-Vyapari migration 0001: foundation
-- Schemas, enums and generic helper functions.
--
-- `private` schema: internal helpers used by RLS policies and triggers.
-- It is NOT exposed through the Supabase Data API (PostgREST only exposes the
-- schemas listed in the project's API settings, `public` by default), so these
-- functions cannot be called directly by clients.
-- =============================================================================

create schema if not exists private;

revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- Supabase Auth inserts into auth.users as supabase_auth_admin; our profile
-- trigger function lives in `private`.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    execute 'grant usage on schema private to supabase_auth_admin';
  end if;
end
$$;

-- Roles a user can hold inside a shop.
do $$
begin
  if not exists (select 1 from pg_type where typname = 'member_role' and typnamespace = 'public'::regnamespace) then
    create type public.member_role as enum ('owner', 'manager', 'staff');
  end if;
end
$$;

-- Generic trigger: keep updated_at current.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Generic trigger: block UPDATE / DELETE on append-only tables
-- (audit logs, stock ledger). Applies to every role, including service_role.
create or replace function private.prevent_modification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Records in % are append-only and cannot be modified or deleted', tg_table_name
    using errcode = '42501';
end;
$$;
