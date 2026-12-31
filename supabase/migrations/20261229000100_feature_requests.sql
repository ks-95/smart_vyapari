-- =============================================================================
-- Smart-Vyapari migration 0012: feature requests
--
-- Lets shop owners, managers and staff submit feature requests directly from
-- the app. Persisted per shop with RLS and audited in audit_logs.
-- =============================================================================

create table public.feature_requests (
  id                uuid primary key default gen_random_uuid(),
  shop_id           uuid not null references public.shops (id) on delete restrict,
  submitted_by      uuid not null references public.profiles (id) on delete restrict,
  submitted_by_name text,
  title             text not null,
  description       text not null,
  priority          text not null default 'medium',
  contact           text,
  status            text not null default 'submitted',
  created_at        timestamptz not null default now(),

  constraint feature_requests_title_len check (char_length(btrim(title)) between 3 and 120),
  constraint feature_requests_desc_len check (char_length(btrim(description)) between 5 and 1500),
  constraint feature_requests_priority_valid check (priority in ('low', 'medium', 'high')),
  constraint feature_requests_contact_len check (contact is null or char_length(btrim(contact)) <= 120),
  constraint feature_requests_status_valid check (status in ('submitted', 'reviewed', 'planned', 'done'))
);

create index feature_requests_shop_created_idx on public.feature_requests (shop_id, created_at desc);

revoke all on public.feature_requests from anon, authenticated;
grant select on public.feature_requests to authenticated;

alter table public.feature_requests enable row level security;

create policy feature_requests_select_members
  on public.feature_requests for select to authenticated
  using ((select private.is_shop_member(shop_id)));

create or replace function public.submit_feature_request(
  p_title       text,
  p_description text,
  p_priority    text default 'medium',
  p_contact     text default null
)
returns public.feature_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_shop  uuid := private.current_shop_id();
  v_title text := btrim(coalesce(p_title, ''));
  v_desc  text := btrim(coalesce(p_description, ''));
  v_prio  text := lower(btrim(coalesce(p_priority, 'medium')));
  v_row   public.feature_requests;
begin
  if v_uid is null or v_shop is null then
    raise exception 'You must belong to an active shop to submit a feature request' using errcode = '42501';
  end if;
  if char_length(v_title) < 3 or char_length(v_title) > 120 then
    raise exception 'Title must be between 3 and 120 characters' using errcode = '22023';
  end if;
  if char_length(v_desc) < 5 or char_length(v_desc) > 1500 then
    raise exception 'Description must be between 5 and 1500 characters' using errcode = '22023';
  end if;
  if v_prio not in ('low', 'medium', 'high') then
    raise exception 'Priority must be low, medium or high' using errcode = '22023';
  end if;

  insert into public.feature_requests (
    shop_id, submitted_by, submitted_by_name, title, description, priority, contact
  )
  values (
    v_shop,
    v_uid,
    (select p.full_name from public.profiles p where p.id = v_uid),
    v_title,
    v_desc,
    v_prio,
    nullif(btrim(p_contact), '')
  )
  returning * into v_row;

  perform private.write_audit(
    v_shop, v_uid, 'feature.requested', 'feature_request', v_row.id,
    jsonb_build_object('title', v_row.title, 'priority', v_row.priority)
  );

  return v_row;
end;
$$;

revoke all on function public.submit_feature_request(text, text, text, text) from public, anon;
grant execute on function public.submit_feature_request(text, text, text, text) to authenticated;
