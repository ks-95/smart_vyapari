-- =============================================================================
-- Smart-Vyapari migration 0002: core tenancy
-- shops, profiles, shop_members
-- =============================================================================

-- -----------------------------------------------------------------------------
-- shops: one row per retail business (tenant)
-- -----------------------------------------------------------------------------
create table public.shops (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null,
  -- 6-char code embedded in every barcode; alphabet excludes ambiguous 0/O/1/I.
  shop_code           text not null,
  phone               text,
  email               text,
  address_line        text,
  city                text,
  state               text,
  pincode             text,
  gstin               text,
  low_stock_threshold integer not null default 5,
  created_by          uuid not null references auth.users (id) on delete restrict,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint shops_shop_code_key unique (shop_code),
  constraint shops_name_len check (char_length(btrim(name)) between 2 and 120),
  constraint shops_shop_code_format check (shop_code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  constraint shops_phone_format check (phone is null or phone ~ '^\+?[0-9][0-9 \-]{6,18}$'),
  constraint shops_email_format check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint shops_address_len check (address_line is null or char_length(address_line) <= 300),
  constraint shops_city_len check (city is null or char_length(city) <= 80),
  constraint shops_state_len check (state is null or char_length(state) <= 80),
  constraint shops_pincode_format check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  constraint shops_gstin_format check (
    gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  ),
  constraint shops_low_stock_range check (low_stock_threshold between 0 and 100000)
);

create trigger shops_set_updated_at
  before update on public.shops
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- profiles: public user profile, 1:1 with auth.users
-- -----------------------------------------------------------------------------
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null,
  email      text,
  phone      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint profiles_full_name_len check (char_length(btrim(full_name)) between 1 and 120),
  constraint profiles_phone_format check (phone is null or phone ~ '^\+?[0-9][0-9 \-]{6,18}$')
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Create a profile automatically whenever an auth user is created
-- (owner self-registration, or employee created by the manage-employee function).
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');
  if v_name is null then
    v_name := coalesce(split_part(new.email, '@', 1), 'User');
  end if;

  insert into public.profiles (id, full_name, email)
  values (new.id, left(v_name, 120), new.email)
  on conflict (id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- Keep profile email in sync when the auth email changes.
create or replace function private.handle_auth_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function private.handle_auth_user_email_change();

-- -----------------------------------------------------------------------------
-- shop_members: which user belongs to which shop, with which role
-- -----------------------------------------------------------------------------
create table public.shop_members (
  id             uuid primary key default gen_random_uuid(),
  shop_id        uuid not null references public.shops (id) on delete restrict,
  user_id        uuid not null references public.profiles (id) on delete restrict,
  role           public.member_role not null,
  is_active      boolean not null default true,
  invited_by     uuid references public.profiles (id) on delete set null,
  deactivated_at timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  constraint shop_members_shop_user_key unique (shop_id, user_id),
  -- v1 business rule: one login belongs to exactly one shop.
  -- Drop this constraint later to support multi-shop users.
  constraint shop_members_one_shop_per_user unique (user_id),
  constraint shop_members_deactivated_consistency check (
    (is_active and deactivated_at is null) or (not is_active and deactivated_at is not null)
  )
);

-- Exactly one owner per shop.
create unique index shop_members_one_owner_per_shop
  on public.shop_members (shop_id) where role = 'owner';

create index shop_members_shop_id_idx on public.shop_members (shop_id);

create trigger shop_members_set_updated_at
  before update on public.shop_members
  for each row execute function private.set_updated_at();
