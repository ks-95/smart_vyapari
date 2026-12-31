-- =============================================================================
-- Smart-Vyapari migration 0003: audit log
-- Append-only. Written ONLY by SECURITY DEFINER functions / triggers.
-- =============================================================================

create table public.audit_logs (
  id          bigint generated always as identity primary key,
  shop_id     uuid not null references public.shops (id) on delete restrict,
  actor_id    uuid references public.profiles (id) on delete set null,
  -- Snapshot of the actor's name at the time of the action, so history stays
  -- readable even if the profile name changes later.
  actor_name  text,
  action      text not null,
  entity_type text,
  entity_id   uuid,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),

  constraint audit_logs_action_format check (action ~ '^[a-z_]+\.[a-z_]+$'),
  constraint audit_logs_details_object check (jsonb_typeof(details) = 'object')
);

create index audit_logs_shop_created_idx on public.audit_logs (shop_id, created_at desc);
create index audit_logs_shop_actor_idx on public.audit_logs (shop_id, actor_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_id) where entity_id is not null;

create trigger audit_logs_no_update
  before update or delete on public.audit_logs
  for each row execute function private.prevent_modification();

create trigger audit_logs_no_truncate
  before truncate on public.audit_logs
  for each statement execute function private.prevent_modification();

-- Internal writer used by every audited operation.
create or replace function private.write_audit(
  p_shop_id     uuid,
  p_actor_id    uuid,
  p_action      text,
  p_entity_type text default null,
  p_entity_id   uuid default null,
  p_details     jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (shop_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    p_shop_id,
    p_actor_id,
    (select p.full_name from public.profiles p where p.id = p_actor_id),
    p_action,
    p_entity_type,
    p_entity_id,
    coalesce(p_details, '{}'::jsonb)
  );
end;
$$;

revoke all on function private.write_audit(uuid, uuid, text, text, uuid, jsonb) from public;
