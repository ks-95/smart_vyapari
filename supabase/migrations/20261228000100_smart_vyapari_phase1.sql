-- =============================================================================
-- Smart-Vyapari migration 0011: Phase 1
--
--   1. shops.business_type  – the app serves every kind of retail business
--   2. shops.enabled_modules – per-shop feature toggles (mandatory modules locked)
--   3. Professional brand / supplier fields on manufacturers
--   4. Return & Relaxation module (mandatory):
--        bills · bill_items · bill_adjustments (immutable payment/return/relaxation ledger)
--        create_bill · record_bill_return · apply_bill_relaxation · record_bill_payment · get_bill
--
-- Money invariants (enforced by CHECK constraints, never by the client):
--   net_amount  = gross_amount - returned_amount - relaxation_amount   (>= 0)
--   balance_due = net_amount - paid_amount                              (>= 0)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Business type
-- -----------------------------------------------------------------------------
create or replace function private.business_type_ids()
returns text[]
language sql
immutable
set search_path = ''
as $$
  -- Mirrors src/config/businessTypes.ts – keep in sync.
  select array[
    'general_store', 'grocery_kirana', 'apparel_fashion', 'footwear', 'electronics_mobile',
    'pharmacy_medical', 'cosmetics_beauty', 'hardware_sanitary', 'stationery_books',
    'furniture_home', 'jewellery_accessories', 'sports_toys', 'auto_parts', 'bakery_sweets', 'other'
  ]::text[]
$$;

alter table public.shops
  add column business_type text not null default 'general_store',
  add constraint shops_business_type_valid check (business_type = any (private.business_type_ids()));

-- -----------------------------------------------------------------------------
-- 2. Module toggles
-- -----------------------------------------------------------------------------
create or replace function private.mandatory_modules()
returns text[]
language sql
immutable
set search_path = ''
as $$
  -- Mirrors the `mandatory: true` entries in src/modules/registry.ts – keep in sync.
  select array[
    'dashboard', 'inventory', 'stock_entry', 'barcode', 'brands', 'categories',
    'employees', 'reports', 'settings', 'returns_relaxation'
  ]::text[]
$$;

alter table public.shops
  add column enabled_modules jsonb not null default '{}'::jsonb,
  add constraint shops_enabled_modules_object check (jsonb_typeof(enabled_modules) = 'object');

create or replace function private.validate_enabled_modules()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_key text;
  v_val jsonb;
begin
  for v_key, v_val in select e.key, e.value from jsonb_each(new.enabled_modules) e loop
    if v_key !~ '^[a-z][a-z0-9_]{1,39}$' then
      raise exception 'Invalid module key "%"', v_key using errcode = '22023';
    end if;
    if jsonb_typeof(v_val) <> 'boolean' then
      raise exception 'Module setting for "%" must be true or false', v_key using errcode = '22023';
    end if;
    if v_key = any (private.mandatory_modules()) and v_val = 'false'::jsonb then
      raise exception 'Module "%" is mandatory and cannot be turned off', v_key using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;

create trigger shops_validate_enabled_modules
  before insert or update of enabled_modules on public.shops
  for each row execute function private.validate_enabled_modules();

-- Server-side gate for optional modules (mandatory modules are always on;
-- optional modules are OFF unless the owner enabled them).
create or replace function private.module_enabled(p_shop_id uuid, p_module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_module = any (private.mandatory_modules())
      or coalesce((select (s.enabled_modules ->> p_module)::boolean from public.shops s where s.id = p_shop_id), false)
$$;
revoke all on function private.module_enabled(uuid, text) from public;

-- Owners may now also edit business type and module toggles (RLS: owner only).
grant update (business_type, enabled_modules) on public.shops to authenticated;

-- create_shop gains p_business_type (old 9-arg signature removed to avoid overload ambiguity).
drop function if exists public.create_shop(text, text, text, text, text, text, text, text, text);

create or replace function public.create_shop(
  p_name          text,
  p_owner_name    text default null,
  p_phone         text default null,
  p_email         text default null,
  p_address_line  text default null,
  p_city          text default null,
  p_state         text default null,
  p_pincode       text default null,
  p_gstin         text default null,
  p_business_type text default 'general_store'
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
  v_type text := coalesce(nullif(btrim(p_business_type), ''), 'general_store');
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

  if not (v_type = any (private.business_type_ids())) then
    raise exception 'Please choose a valid type of business' using errcode = '22023';
  end if;

  insert into public.shops (
    name, shop_code, phone, email, address_line, city, state, pincode, gstin, business_type, created_by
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
    v_type,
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
    jsonb_build_object('name', v_shop.name, 'shop_code', v_shop.shop_code, 'business_type', v_shop.business_type)
  );

  return v_shop;
end;
$$;

revoke all on function public.create_shop(text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.create_shop(text, text, text, text, text, text, text, text, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Brands & suppliers: professional contact fields
-- -----------------------------------------------------------------------------
alter table public.manufacturers
  add column contact_person text,
  add column email          text,
  add column gstin          text,
  add column address        text,
  add constraint manufacturers_contact_person_len check (contact_person is null or char_length(contact_person) <= 120),
  add constraint manufacturers_email_format check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add constraint manufacturers_gstin_format check (
    gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  ),
  add constraint manufacturers_address_len check (address is null or char_length(address) <= 300);

grant insert (contact_person, email, gstin, address) on public.manufacturers to authenticated;
grant update (contact_person, email, gstin, address) on public.manufacturers to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Return & Relaxation: bills ledger
-- -----------------------------------------------------------------------------
alter table private.shop_sequences add column if not exists next_bill bigint not null default 1;

create table public.bills (
  id                uuid primary key default gen_random_uuid(),
  shop_id           uuid not null references public.shops (id) on delete restrict,
  bill_number       text not null,
  customer_name     text,
  customer_phone    text,
  notes             text,
  gross_amount      numeric(12, 2) not null,
  returned_amount   numeric(12, 2) not null default 0,
  relaxation_amount numeric(12, 2) not null default 0,
  paid_amount       numeric(12, 2) not null default 0,
  net_amount        numeric(12, 2) generated always as (gross_amount - returned_amount - relaxation_amount) stored,
  balance_due       numeric(12, 2) generated always as (gross_amount - returned_amount - relaxation_amount - paid_amount) stored,
  idempotency_key   uuid,
  created_by        uuid not null references public.profiles (id) on delete restrict,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint bills_id_shop_key unique (id, shop_id),
  constraint bills_shop_number_key unique (shop_id, bill_number),
  constraint bills_shop_idempotency_key unique (shop_id, idempotency_key),
  constraint bills_amounts_non_negative check (
    gross_amount >= 0 and returned_amount >= 0 and relaxation_amount >= 0 and paid_amount >= 0
  ),
  constraint bills_net_non_negative check (gross_amount - returned_amount - relaxation_amount >= 0),
  constraint bills_no_overpayment check (paid_amount <= gross_amount - returned_amount - relaxation_amount),
  constraint bills_customer_name_len check (customer_name is null or char_length(customer_name) <= 120),
  constraint bills_customer_phone_format check (customer_phone is null or customer_phone ~ '^\+?[0-9][0-9 \-]{6,18}$'),
  constraint bills_notes_len check (notes is null or char_length(notes) <= 500)
);
create index bills_shop_created_idx on public.bills (shop_id, created_at desc);
create index bills_shop_due_idx on public.bills (shop_id) where balance_due > 0;
create trigger bills_set_updated_at before update on public.bills
  for each row execute function private.set_updated_at();

create table public.bill_items (
  id                uuid primary key default gen_random_uuid(),
  shop_id           uuid not null,
  bill_id           uuid not null,
  line_no           integer not null,
  variant_id        uuid not null,
  description       text not null,          -- snapshot: product · brand · variant
  sku               text not null,
  quantity          integer not null,
  unit_price        numeric(12, 2) not null,
  discount_amount   numeric(12, 2) not null default 0,
  line_total        numeric(12, 2) not null,
  returned_quantity integer not null default 0,
  constraint bill_items_bill_fk foreign key (bill_id, shop_id) references public.bills (id, shop_id) on delete restrict,
  constraint bill_items_variant_fk foreign key (variant_id, shop_id)
    references public.product_variants (id, shop_id) on delete restrict,
  constraint bill_items_bill_line_key unique (bill_id, line_no),
  constraint bill_items_quantity_range check (quantity between 1 and 100000),
  constraint bill_items_price_non_negative check (unit_price >= 0),
  constraint bill_items_discount_range check (discount_amount >= 0 and discount_amount <= quantity * unit_price),
  constraint bill_items_line_total_math check (line_total = quantity * unit_price - discount_amount),
  constraint bill_items_returned_range check (returned_quantity between 0 and quantity)
);
create index bill_items_bill_idx on public.bill_items (bill_id);
create index bill_items_variant_idx on public.bill_items (variant_id);

do $$
begin
  if not exists (select 1 from pg_type where typname = 'bill_adjustment_kind' and typnamespace = 'public'::regnamespace) then
    create type public.bill_adjustment_kind as enum ('payment', 'return', 'relaxation');
  end if;
end
$$;

-- Immutable ledger of everything that changes a bill after (or at) creation.
create table public.bill_adjustments (
  id                uuid primary key default gen_random_uuid(),
  seq               bigint generated always as identity,
  shop_id           uuid not null,
  bill_id           uuid not null,
  kind              public.bill_adjustment_kind not null,
  -- payment: cash received · return: credit applied to the bill · relaxation: amount waived
  amount            numeric(12, 2) not null,
  -- return only: billed value of the returned goods (credit may be capped at the net amount)
  goods_value       numeric(12, 2),
  dues_applied      numeric(12, 2) not null default 0,
  refund_amount     numeric(12, 2) not null default 0,
  items             jsonb,
  reason            text,
  balance_due_after numeric(12, 2) not null,
  performed_by      uuid not null references public.profiles (id) on delete restrict,
  idempotency_key   uuid,
  created_at        timestamptz not null default now(),
  constraint bill_adjustments_bill_fk foreign key (bill_id, shop_id) references public.bills (id, shop_id) on delete restrict,
  constraint bill_adjustments_shop_idempotency_key unique (shop_id, idempotency_key),
  constraint bill_adjustments_amount_rule check (
    (kind = 'return' and amount >= 0) or (kind in ('payment', 'relaxation') and amount > 0)
  ),
  constraint bill_adjustments_return_shape check (
    kind <> 'return' or (
      goods_value is not null and goods_value >= amount and items is not null
      and dues_applied >= 0 and refund_amount >= 0 and dues_applied + refund_amount = amount
    )
  ),
  constraint bill_adjustments_relaxation_reason check (kind <> 'relaxation' or nullif(btrim(reason), '') is not null),
  constraint bill_adjustments_reason_len check (reason is null or char_length(reason) <= 200),
  constraint bill_adjustments_due_non_negative check (balance_due_after >= 0)
);
create index bill_adjustments_bill_idx on public.bill_adjustments (bill_id, seq);

create trigger bill_adjustments_no_update
  before update or delete on public.bill_adjustments
  for each row execute function private.prevent_modification();
create trigger bill_adjustments_no_truncate
  before truncate on public.bill_adjustments
  for each statement execute function private.prevent_modification();

-- Read access: every active member of the shop. Writes only through RPCs below.
revoke all on public.bills            from anon, authenticated;
revoke all on public.bill_items       from anon, authenticated;
revoke all on public.bill_adjustments from anon, authenticated;
grant select on public.bills            to authenticated;
grant select on public.bill_items       to authenticated;
grant select on public.bill_adjustments to authenticated;

alter table public.bills            enable row level security;
alter table public.bill_items       enable row level security;
alter table public.bill_adjustments enable row level security;

create policy bills_select on public.bills for select to authenticated
  using ((select private.is_shop_member(shop_id)));
create policy bill_items_select on public.bill_items for select to authenticated
  using ((select private.is_shop_member(shop_id)));
create policy bill_adjustments_select on public.bill_adjustments for select to authenticated
  using ((select private.is_shop_member(shop_id)));

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function private.next_bill_number(p_shop_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seq bigint;
begin
  insert into private.shop_sequences (shop_id) values (p_shop_id) on conflict (shop_id) do nothing;
  update private.shop_sequences set next_bill = next_bill + 1
   where shop_id = p_shop_id
  returning next_bill - 1 into v_seq;
  return 'INV-' || lpad(v_seq::text, 6, '0');
end;
$$;
revoke all on function private.next_bill_number(uuid) from public;

-- Rejects NULL, negative and sub-paisa amounts.
create or replace function private.assert_money(p_value numeric, p_label text, p_allow_zero boolean default true)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or p_value < 0 or (not p_allow_zero and p_value = 0) then
    raise exception '% must be % 0', p_label, case when p_allow_zero then 'at least' else 'more than' end
      using errcode = '22023';
  end if;
  if round(p_value, 2) <> p_value then
    raise exception '% cannot have more than 2 decimal places', p_label using errcode = '22023';
  end if;
  if p_value > 9999999999.99 then
    raise exception '% is too large', p_label using errcode = '22023';
  end if;
  return p_value;
end;
$$;
revoke all on function private.assert_money(numeric, text, boolean) from public;

create or replace function private.bill_json(p_bill_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(b) || jsonb_build_object(
    'created_by_name', (select p.full_name from public.profiles p where p.id = b.created_by),
    'items', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.line_no) from public.bill_items i where i.bill_id = b.id
    ), '[]'::jsonb),
    'adjustments', coalesce((
      select jsonb_agg(to_jsonb(a) || jsonb_build_object('performed_by_name', p.full_name) order by a.seq)
        from public.bill_adjustments a
        left join public.profiles p on p.id = a.performed_by
       where a.bill_id = b.id
    ), '[]'::jsonb)
  )
  from public.bills b
  where b.id = p_bill_id
$$;
revoke all on function private.bill_json(uuid) from public;

-- Locks and returns a bill of the caller's shop (or raises).
create or replace function private.lock_bill(p_bill_id uuid, p_shop_id uuid)
returns public.bills
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill public.bills;
begin
  select * into v_bill from public.bills where id = p_bill_id and shop_id = p_shop_id for update;
  if not found then
    raise exception 'Bill not found' using errcode = '42501';
  end if;
  return v_bill;
end;
$$;
revoke all on function private.lock_bill(uuid, uuid) from public;

-- -----------------------------------------------------------------------------
-- create_bill: sells items (stock OUT), optional relaxation + payment, atomically.
--   { "idempotency_key": uuid, "customer_name"?, "customer_phone"?, "notes"?,
--     "items": [{ "variant_id": uuid, "quantity": int, "discount_amount"?: number }],
--     "relaxation"?: { "amount": number, "reason": text },
--     "paid_amount"?: number   -- defaults to the full net amount }
-- Unit prices are always the server-side selling price.
-- -----------------------------------------------------------------------------
create or replace function public.create_bill(p_bill jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_shop      uuid := private.current_shop_id();
  v_key       uuid;
  v_existing  uuid;
  v_bill      public.bills;
  v_items     jsonb := p_bill -> 'items';
  v_item      jsonb;
  v_line_no   integer := 0;
  v_variant   record;
  v_qty       integer;
  v_discount  numeric;
  v_line      numeric;
  v_gross     numeric := 0;
  v_relax     numeric := 0;
  v_reason    text;
  v_paid      numeric;
  v_net       numeric;
  v_privileged boolean;
  v_seen      uuid[] := array[]::uuid[];
begin
  if v_uid is null or v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;
  v_privileged := private.has_shop_role(v_shop, array['owner', 'manager']::public.member_role[]);

  begin
    v_key := nullif(p_bill ->> 'idempotency_key', '')::uuid;
  exception when others then
    raise exception 'Invalid request key' using errcode = '22023';
  end;
  if v_key is null then
    raise exception 'Request key is required' using errcode = '22023';
  end if;
  select id into v_existing from public.bills where shop_id = v_shop and idempotency_key = v_key;
  if found then
    return private.bill_json(v_existing);
  end if;

  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'Add at least one item to the bill' using errcode = '22023';
  end if;
  if jsonb_array_length(v_items) > 200 then
    raise exception 'A bill can have at most 200 items' using errcode = '22023';
  end if;

  insert into public.bills (
    shop_id, bill_number, customer_name, customer_phone, notes, gross_amount, idempotency_key, created_by
  )
  values (
    v_shop, private.next_bill_number(v_shop),
    nullif(btrim(p_bill ->> 'customer_name'), ''),
    nullif(btrim(p_bill ->> 'customer_phone'), ''),
    nullif(btrim(p_bill ->> 'notes'), ''),
    0, v_key, v_uid
  )
  returning * into v_bill;

  for v_item in select * from jsonb_array_elements(v_items) loop
    v_line_no := v_line_no + 1;

    select pv.id, pv.sku, pv.selling_price, pv.size, pv.is_active, p.name as product_name, m.name as brand_name
      into v_variant
      from public.product_variants pv
      join public.product_lines pl on pl.id = pv.line_id
      join public.products p on p.id = pl.product_id
      join public.manufacturers m on m.id = pl.manufacturer_id
     where pv.id = nullif(v_item ->> 'variant_id', '')::uuid and pv.shop_id = v_shop;
    if not found then
      raise exception 'Item % was not found in this shop', v_line_no using errcode = '42501';
    end if;
    if not v_variant.is_active then
      raise exception '"%" is archived and cannot be billed', v_variant.product_name using errcode = '22023';
    end if;
    if v_variant.id = any (v_seen) then
      raise exception '"%" is added twice – change the quantity instead', v_variant.product_name using errcode = '22023';
    end if;
    v_seen := v_seen || v_variant.id;

    begin
      v_qty := (v_item ->> 'quantity')::integer;
    exception when others then
      v_qty := null;
    end;
    if v_qty is null or v_qty < 1 or v_qty > 100000 then
      raise exception 'Quantity for "%" must be between 1 and 100000', v_variant.product_name using errcode = '22023';
    end if;

    v_discount := private.assert_money(coalesce((v_item ->> 'discount_amount')::numeric, 0), 'Discount');
    if v_discount > 0 and not v_privileged then
      raise exception 'Only the owner or a manager can give discounts' using errcode = '42501';
    end if;
    if v_discount > v_qty * v_variant.selling_price then
      raise exception 'Discount on "%" cannot exceed its amount', v_variant.product_name using errcode = '22023';
    end if;
    v_line := v_qty * v_variant.selling_price - v_discount;

    insert into public.bill_items (
      shop_id, bill_id, line_no, variant_id, description, sku, quantity, unit_price, discount_amount, line_total
    )
    values (
      v_shop, v_bill.id, v_line_no, v_variant.id,
      left(v_variant.product_name || ' · ' || v_variant.brand_name || coalesce(' · ' || v_variant.size, ''), 300),
      v_variant.sku, v_qty, v_variant.selling_price, v_discount, v_line
    );

    -- Stock OUT through the immutable ledger (blocks negative stock).
    perform private.apply_stock_movement(
      v_shop, v_variant.id, 'sale', -v_qty, v_uid, null, v_bill.bill_number, null, null
    );
    v_gross := v_gross + v_line;
  end loop;

  update public.bills set gross_amount = v_gross where id = v_bill.id returning * into v_bill;

  -- Optional relaxation at the counter (e.g. ₹3230 → ₹3200).
  if p_bill ? 'relaxation' and jsonb_typeof(p_bill -> 'relaxation') = 'object' then
    v_relax := private.assert_money(coalesce((p_bill -> 'relaxation' ->> 'amount')::numeric, 0), 'Relaxation');
    v_reason := nullif(btrim(p_bill -> 'relaxation' ->> 'reason'), '');
    if v_relax > 0 then
      if not v_privileged then
        raise exception 'Only the owner or a manager can apply a relaxation' using errcode = '42501';
      end if;
      if v_relax > v_gross then
        raise exception 'Relaxation cannot be more than the bill amount' using errcode = '22023';
      end if;
      if v_reason is null then
        raise exception 'Please enter a reason for the relaxation' using errcode = '22023';
      end if;
      update public.bills set relaxation_amount = v_relax where id = v_bill.id returning * into v_bill;
      insert into public.bill_adjustments (shop_id, bill_id, kind, amount, reason, balance_due_after, performed_by)
      values (v_shop, v_bill.id, 'relaxation', v_relax, left(v_reason, 200), v_bill.balance_due, v_uid);
    end if;
  end if;

  v_net := v_bill.net_amount;
  v_paid := private.assert_money(coalesce((p_bill ->> 'paid_amount')::numeric, v_net), 'Amount paid');
  if v_paid > v_net then
    raise exception 'Amount paid cannot be more than the bill total' using errcode = '22023';
  end if;
  if v_paid > 0 then
    update public.bills set paid_amount = v_paid where id = v_bill.id returning * into v_bill;
    insert into public.bill_adjustments (shop_id, bill_id, kind, amount, reason, balance_due_after, performed_by)
    values (v_shop, v_bill.id, 'payment', v_paid, 'Paid at billing', v_bill.balance_due, v_uid);
  end if;

  perform private.write_audit(
    v_shop, v_uid, 'bill.created', 'bill', v_bill.id,
    jsonb_build_object('bill_number', v_bill.bill_number, 'gross_amount', v_bill.gross_amount,
                       'relaxation_amount', v_bill.relaxation_amount, 'paid_amount', v_bill.paid_amount)
  );
  return private.bill_json(v_bill.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- record_bill_return: returns goods to stock and credits the bill.
--   p_items: [{ "bill_item_id": uuid, "quantity": int }]
-- Value of k units = round(L·(r+k)/q, 2) − round(L·r/q, 2) (cumulative rounding,
-- so returning every unit always credits exactly the line total).
-- Credit = min(goods value, current net) → applied to dues first, rest refunded.
-- -----------------------------------------------------------------------------
create or replace function public.record_bill_return(
  p_bill_id         uuid,
  p_items           jsonb,
  p_reason          text default null,
  p_idempotency_key uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_shop    uuid := private.current_shop_id();
  v_bill    public.bills;
  v_entry   jsonb;
  v_bi      public.bill_items;
  v_qty     integer;
  v_value   numeric;
  v_goods   numeric := 0;
  v_credit  numeric;
  v_dues    numeric;
  v_refund  numeric;
  v_mov     public.stock_movements;
  v_lines   jsonb := '[]'::jsonb;
  v_seen    uuid[] := array[]::uuid[];
  v_reason  text := left(coalesce(nullif(btrim(p_reason), ''), 'Customer return'), 200);
begin
  if v_uid is null or v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;

  if p_idempotency_key is not null
     and exists (select 1 from public.bill_adjustments where shop_id = v_shop and idempotency_key = p_idempotency_key) then
    return private.bill_json(p_bill_id);
  end if;

  v_bill := private.lock_bill(p_bill_id, v_shop);

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Select at least one item to return' using errcode = '22023';
  end if;

  for v_entry in select * from jsonb_array_elements(p_items) loop
    select * into v_bi from public.bill_items
     where id = nullif(v_entry ->> 'bill_item_id', '')::uuid and bill_id = v_bill.id
     for update;
    if not found then
      raise exception 'Returned item does not belong to bill %', v_bill.bill_number using errcode = '22023';
    end if;
    if v_bi.id = any (v_seen) then
      raise exception 'Item "%" is listed twice', v_bi.description using errcode = '22023';
    end if;
    v_seen := v_seen || v_bi.id;

    begin
      v_qty := (v_entry ->> 'quantity')::integer;
    exception when others then
      v_qty := null;
    end;
    if v_qty is null or v_qty < 1 then
      raise exception 'Return quantity for "%" must be at least 1', v_bi.description using errcode = '22023';
    end if;
    if v_qty > v_bi.quantity - v_bi.returned_quantity then
      raise exception 'Only % unit(s) of "%" can still be returned',
        v_bi.quantity - v_bi.returned_quantity, v_bi.description using errcode = '22023';
    end if;

    v_value := round(v_bi.line_total * (v_bi.returned_quantity + v_qty) / v_bi.quantity, 2)
             - round(v_bi.line_total * v_bi.returned_quantity / v_bi.quantity, 2);

    v_mov := private.apply_stock_movement(
      v_shop, v_bi.variant_id, 'return', v_qty, v_uid, v_reason, v_bill.bill_number, null, null
    );
    update public.bill_items set returned_quantity = returned_quantity + v_qty where id = v_bi.id;

    v_goods := v_goods + v_value;
    v_lines := v_lines || jsonb_build_object(
      'bill_item_id', v_bi.id, 'description', v_bi.description, 'quantity', v_qty,
      'value', v_value, 'stock_movement_id', v_mov.id
    );
  end loop;

  v_credit := least(v_goods, v_bill.net_amount);
  v_dues   := least(v_credit, v_bill.balance_due);
  v_refund := v_credit - v_dues;

  update public.bills
     set returned_amount = returned_amount + v_credit,
         paid_amount     = paid_amount - v_refund
   where id = v_bill.id
  returning * into v_bill;

  insert into public.bill_adjustments (
    shop_id, bill_id, kind, amount, goods_value, dues_applied, refund_amount, items, reason,
    balance_due_after, performed_by, idempotency_key
  )
  values (
    v_shop, v_bill.id, 'return', v_credit, v_goods, v_dues, v_refund, v_lines, v_reason,
    v_bill.balance_due, v_uid, p_idempotency_key
  );

  perform private.write_audit(
    v_shop, v_uid, 'bill.return', 'bill', v_bill.id,
    jsonb_build_object('bill_number', v_bill.bill_number, 'goods_value', v_goods, 'credit', v_credit,
                       'dues_applied', v_dues, 'refund', v_refund)
  );
  return private.bill_json(v_bill.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- apply_bill_relaxation: waive part of the outstanding dues (owner/manager),
-- optionally collecting the remaining payment in the same transaction.
-- -----------------------------------------------------------------------------
create or replace function public.apply_bill_relaxation(
  p_bill_id         uuid,
  p_amount          numeric,
  p_reason          text,
  p_payment_amount  numeric default 0,
  p_idempotency_key uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_shop   uuid := private.current_shop_id();
  v_bill   public.bills;
  v_amount numeric;
  v_pay    numeric;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if v_uid is null or v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;
  if not private.has_shop_role(v_shop, array['owner', 'manager']::public.member_role[]) then
    raise exception 'Only the owner or a manager can apply a relaxation' using errcode = '42501';
  end if;

  if p_idempotency_key is not null
     and exists (select 1 from public.bill_adjustments where shop_id = v_shop and idempotency_key = p_idempotency_key) then
    return private.bill_json(p_bill_id);
  end if;

  v_bill := private.lock_bill(p_bill_id, v_shop);
  v_amount := private.assert_money(p_amount, 'Relaxation', false);
  v_pay := private.assert_money(coalesce(p_payment_amount, 0), 'Payment');

  if v_reason is null then
    raise exception 'Please enter a reason for the relaxation' using errcode = '22023';
  end if;
  if v_amount > v_bill.balance_due then
    raise exception 'Relaxation cannot exceed the balance due (%)', v_bill.balance_due using errcode = '22023';
  end if;
  if v_pay > v_bill.balance_due - v_amount then
    raise exception 'Payment cannot exceed the balance due after relaxation (%)', v_bill.balance_due - v_amount
      using errcode = '22023';
  end if;

  update public.bills set relaxation_amount = relaxation_amount + v_amount
   where id = v_bill.id returning * into v_bill;
  insert into public.bill_adjustments (shop_id, bill_id, kind, amount, reason, balance_due_after, performed_by, idempotency_key)
  values (v_shop, v_bill.id, 'relaxation', v_amount, left(v_reason, 200), v_bill.balance_due, v_uid, p_idempotency_key);

  if v_pay > 0 then
    update public.bills set paid_amount = paid_amount + v_pay where id = v_bill.id returning * into v_bill;
    insert into public.bill_adjustments (shop_id, bill_id, kind, amount, reason, balance_due_after, performed_by)
    values (v_shop, v_bill.id, 'payment', v_pay, 'Settlement after relaxation', v_bill.balance_due, v_uid);
  end if;

  perform private.write_audit(
    v_shop, v_uid, 'bill.relaxation', 'bill', v_bill.id,
    jsonb_build_object('bill_number', v_bill.bill_number, 'amount', v_amount, 'payment', v_pay, 'reason', v_reason)
  );
  return private.bill_json(v_bill.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- record_bill_payment: collect outstanding dues (any active member).
-- -----------------------------------------------------------------------------
create or replace function public.record_bill_payment(
  p_bill_id         uuid,
  p_amount          numeric,
  p_note            text default null,
  p_idempotency_key uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_shop   uuid := private.current_shop_id();
  v_bill   public.bills;
  v_amount numeric;
begin
  if v_uid is null or v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;
  if p_idempotency_key is not null
     and exists (select 1 from public.bill_adjustments where shop_id = v_shop and idempotency_key = p_idempotency_key) then
    return private.bill_json(p_bill_id);
  end if;

  v_bill := private.lock_bill(p_bill_id, v_shop);
  v_amount := private.assert_money(p_amount, 'Payment', false);
  if v_amount > v_bill.balance_due then
    raise exception 'Payment cannot exceed the balance due (%)', v_bill.balance_due using errcode = '22023';
  end if;

  update public.bills set paid_amount = paid_amount + v_amount where id = v_bill.id returning * into v_bill;
  insert into public.bill_adjustments (shop_id, bill_id, kind, amount, reason, balance_due_after, performed_by, idempotency_key)
  values (v_shop, v_bill.id, 'payment', v_amount, left(coalesce(nullif(btrim(p_note), ''), 'Dues collected'), 200),
          v_bill.balance_due, v_uid, p_idempotency_key);

  perform private.write_audit(
    v_shop, v_uid, 'bill.payment', 'bill', v_bill.id,
    jsonb_build_object('bill_number', v_bill.bill_number, 'amount', v_amount)
  );
  return private.bill_json(v_bill.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- get_bill: full bill with items and adjustment ledger (tenant-isolated).
-- -----------------------------------------------------------------------------
create or replace function public.get_bill(p_bill_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.current_shop_id();
begin
  if auth.uid() is null or v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;
  if not exists (select 1 from public.bills where id = p_bill_id and shop_id = v_shop) then
    raise exception 'Bill not found' using errcode = '42501';
  end if;
  return private.bill_json(p_bill_id);
end;
$$;

revoke all on function public.create_bill(jsonb) from public, anon;
revoke all on function public.record_bill_return(uuid, jsonb, text, uuid) from public, anon;
revoke all on function public.apply_bill_relaxation(uuid, numeric, text, numeric, uuid) from public, anon;
revoke all on function public.record_bill_payment(uuid, numeric, text, uuid) from public, anon;
revoke all on function public.get_bill(uuid) from public, anon;
grant execute on function public.create_bill(jsonb) to authenticated;
grant execute on function public.record_bill_return(uuid, jsonb, text, uuid) to authenticated;
grant execute on function public.apply_bill_relaxation(uuid, numeric, text, numeric, uuid) to authenticated;
grant execute on function public.record_bill_payment(uuid, numeric, text, uuid) to authenticated;
grant execute on function public.get_bill(uuid) to authenticated;
