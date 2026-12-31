-- =============================================================================
-- Smart-Vyapari migration 0006: generic retail catalog
--
-- Industry-neutral model (clothing, footwear, cosmetics, hardware, grocery…):
--
--   products            "Cotton Shirt", "Face Cream", "LED Bulb"
--     └ product_lines   product × manufacturer (a product can come from many
--                       manufacturers). Holds the optional "same price for
--                       all sizes" setting.
--         └ product_variants   one per size (size is free text defined by the
--                              business: "M", "42", "500 ml", "9W"; or none).
--               └ barcodes     globally unique, identifies exactly one variant.
--
--   categories   optional grouping for filters/reports (business-defined)
--   manufacturers, size_options (reusable size suggestions per shop)
--
-- Tenant consistency is enforced with composite (id, shop_id) foreign keys,
-- so a row can never reference a parent belonging to another shop.
-- =============================================================================

create extension if not exists pg_trgm with schema extensions;

-- -----------------------------------------------------------------------------
-- categories (optional)
-- -----------------------------------------------------------------------------
create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null default private.current_shop_id() references public.shops (id) on delete restrict,
  name       text not null,
  is_active  boolean not null default true,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_name_len check (char_length(btrim(name)) between 1 and 60),
  constraint categories_id_shop_key unique (id, shop_id)
);
create unique index categories_shop_name_key on public.categories (shop_id, lower(btrim(name)));
create trigger categories_set_updated_at before update on public.categories
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- manufacturers
-- -----------------------------------------------------------------------------
create table public.manufacturers (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null default private.current_shop_id() references public.shops (id) on delete restrict,
  name       text not null,
  phone      text,
  notes      text,
  is_active  boolean not null default true,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint manufacturers_name_len check (char_length(btrim(name)) between 1 and 120),
  constraint manufacturers_phone_format check (phone is null or phone ~ '^\+?[0-9][0-9 \-]{6,18}$'),
  constraint manufacturers_notes_len check (notes is null or char_length(notes) <= 500),
  constraint manufacturers_id_shop_key unique (id, shop_id)
);
create unique index manufacturers_shop_name_key on public.manufacturers (shop_id, lower(btrim(name)));
create index manufacturers_name_trgm on public.manufacturers using gin (name extensions.gin_trgm_ops);
create trigger manufacturers_set_updated_at before update on public.manufacturers
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- size_options: the shop's reusable size suggestions
-- -----------------------------------------------------------------------------
create table public.size_options (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null default private.current_shop_id() references public.shops (id) on delete restrict,
  name       text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint size_options_name_len check (char_length(btrim(name)) between 1 and 40)
);
create unique index size_options_shop_name_key on public.size_options (shop_id, lower(btrim(name)));

-- -----------------------------------------------------------------------------
-- products
-- -----------------------------------------------------------------------------
create table public.products (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops (id) on delete restrict,
  name        text not null,
  category_id uuid,
  description text,
  attributes  jsonb not null default '{}'::jsonb,
  is_active   boolean not null default true,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint products_name_len check (char_length(btrim(name)) between 1 and 120),
  constraint products_description_len check (description is null or char_length(description) <= 500),
  constraint products_attributes_object check (jsonb_typeof(attributes) = 'object'),
  constraint products_id_shop_key unique (id, shop_id),
  constraint products_category_fk foreign key (category_id, shop_id)
    references public.categories (id, shop_id) on delete restrict
);
create unique index products_shop_name_key on public.products (shop_id, lower(btrim(name)));
create index products_name_trgm on public.products using gin (name extensions.gin_trgm_ops);
create index products_category_idx on public.products (shop_id, category_id);
create trigger products_set_updated_at before update on public.products
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- product_lines: product × manufacturer
-- -----------------------------------------------------------------------------
create table public.product_lines (
  id              uuid primary key default gen_random_uuid(),
  shop_id         uuid not null,
  product_id      uuid not null,
  manufacturer_id uuid not null,
  -- When true, every size of this product+manufacturer shares the prices below.
  uniform_pricing boolean not null default false,
  purchase_price  numeric(12, 2),
  selling_price   numeric(12, 2),
  mrp             numeric(12, 2),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint product_lines_product_manufacturer_key unique (product_id, manufacturer_id),
  constraint product_lines_id_shop_key unique (id, shop_id),
  constraint product_lines_product_fk foreign key (product_id, shop_id)
    references public.products (id, shop_id) on delete restrict,
  constraint product_lines_manufacturer_fk foreign key (manufacturer_id, shop_id)
    references public.manufacturers (id, shop_id) on delete restrict,
  constraint product_lines_uniform_prices check (
    not uniform_pricing or (purchase_price is not null and selling_price is not null)
  ),
  constraint product_lines_prices_non_negative check (
    coalesce(purchase_price, 0) >= 0 and coalesce(selling_price, 0) >= 0 and coalesce(mrp, 0) >= 0
  ),
  constraint product_lines_selling_le_mrp check (mrp is null or selling_price is null or selling_price <= mrp)
);
create index product_lines_shop_idx on public.product_lines (shop_id);
create index product_lines_manufacturer_idx on public.product_lines (manufacturer_id);
create trigger product_lines_set_updated_at before update on public.product_lines
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- product_variants: one sellable/stockable item (product × manufacturer × size)
-- -----------------------------------------------------------------------------
create table public.product_variants (
  id             uuid primary key default gen_random_uuid(),
  shop_id        uuid not null,
  line_id        uuid not null,
  size           text,                                -- NULL = product has no size
  attributes     jsonb not null default '{}'::jsonb,  -- future: colour, fabric, …
  sku            text not null,
  purchase_price numeric(12, 2) not null,
  selling_price  numeric(12, 2) not null,
  mrp            numeric(12, 2),
  is_active      boolean not null default true,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint product_variants_id_shop_key unique (id, shop_id),
  constraint product_variants_shop_sku_key unique (shop_id, sku),
  constraint product_variants_line_fk foreign key (line_id, shop_id)
    references public.product_lines (id, shop_id) on delete restrict,
  constraint product_variants_size_len check (size is null or char_length(btrim(size)) between 1 and 40),
  constraint product_variants_attributes_object check (jsonb_typeof(attributes) = 'object'),
  constraint product_variants_sku_format check (sku ~ '^[A-Z0-9][A-Z0-9\-]{2,39}$'),
  constraint product_variants_prices_non_negative check (
    purchase_price >= 0 and selling_price >= 0 and coalesce(mrp, 0) >= 0
  ),
  constraint product_variants_selling_le_mrp check (mrp is null or selling_price <= mrp)
);
-- One variant per line + size (+ future attributes).
create unique index product_variants_line_size_key
  on public.product_variants (line_id, lower(coalesce(btrim(size), '')), attributes);
create index product_variants_shop_idx on public.product_variants (shop_id, created_at desc);
create trigger product_variants_set_updated_at before update on public.product_variants
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- barcodes
-- -----------------------------------------------------------------------------
create table public.barcodes (
  id            uuid primary key default gen_random_uuid(),
  shop_id       uuid not null,
  variant_id    uuid not null,
  barcode_value text not null,
  symbology     text not null default 'CODE128',
  is_primary    boolean not null default true,
  created_at    timestamptz not null default now(),
  -- Globally unique across ALL shops: a scan can never be ambiguous.
  constraint barcodes_value_key unique (barcode_value),
  constraint barcodes_variant_fk foreign key (variant_id, shop_id)
    references public.product_variants (id, shop_id) on delete restrict,
  constraint barcodes_value_format check (barcode_value ~ '^[\x21-\x7E]{4,48}$'),
  constraint barcodes_symbology check (symbology in ('CODE128', 'EAN13', 'UPCA'))
);
create unique index barcodes_one_primary_per_variant on public.barcodes (variant_id) where is_primary;
create index barcodes_shop_idx on public.barcodes (shop_id);

-- -----------------------------------------------------------------------------
-- Price sync for "same price for all sizes"
-- -----------------------------------------------------------------------------
create or replace function private.variant_apply_line_pricing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.product_lines;
begin
  select * into v_line from public.product_lines where id = new.line_id;
  if v_line.uniform_pricing then
    new.purchase_price := v_line.purchase_price;
    new.selling_price  := v_line.selling_price;
    new.mrp            := v_line.mrp;
  end if;
  return new;
end;
$$;

create trigger product_variants_apply_line_pricing
  before insert or update on public.product_variants
  for each row execute function private.variant_apply_line_pricing();

create or replace function private.line_propagate_pricing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.uniform_pricing then
    -- The BEFORE trigger on product_variants copies the line prices.
    update public.product_variants
       set updated_at = now()
     where line_id = new.id
       and (purchase_price, selling_price, mrp)
           is distinct from (new.purchase_price, new.selling_price, new.mrp);
  end if;
  return new;
end;
$$;

create trigger product_lines_propagate_pricing
  after insert or update of uniform_pricing, purchase_price, selling_price, mrp on public.product_lines
  for each row execute function private.line_propagate_pricing();

-- -----------------------------------------------------------------------------
-- Audit triggers for directly-edited catalog tables
-- -----------------------------------------------------------------------------
create or replace function private.audit_catalog_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entity text := tg_argv[0];
  v_changed text[];
begin
  if tg_op = 'INSERT' then
    perform private.write_audit(new.shop_id, auth.uid(), v_entity || '.created', v_entity, new.id,
      jsonb_build_object('name', to_jsonb(new) ->> 'name'));
  elsif tg_op = 'UPDATE' then
    select array_agg(n.key order by n.key) into v_changed
    from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o using (key)
    where n.value is distinct from o.value and n.key <> 'updated_at';
    if v_changed is not null then
      perform private.write_audit(new.shop_id, auth.uid(), v_entity || '.updated', v_entity, new.id,
        jsonb_build_object('name', to_jsonb(new) ->> 'name', 'changed_fields', to_jsonb(v_changed)));
    end if;
  end if;
  return new;
end;
$$;

create trigger categories_audit after insert or update on public.categories
  for each row execute function private.audit_catalog_change('category');
create trigger manufacturers_audit after insert or update on public.manufacturers
  for each row execute function private.audit_catalog_change('manufacturer');
create trigger products_audit_update after update on public.products
  for each row execute function private.audit_catalog_change('product');

-- -----------------------------------------------------------------------------
-- SKU + barcode generators
-- -----------------------------------------------------------------------------
create table private.shop_sequences (
  shop_id  uuid primary key references public.shops (id) on delete restrict,
  next_sku bigint not null default 1
);

-- Platform-wide barcode sequence. Barcodes are 12 digits: '2' + 11-digit number.
-- All-numeric, even length => Code 128 set C (most compact; prints well on
-- small A4 stickers). Contains no price; never changes when prices change.
create sequence private.barcode_seq as bigint start 1 minvalue 1 maxvalue 99999999999;

create or replace function private.next_sku(p_shop_id uuid, p_product_name text, p_size text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seq    bigint;
  v_prefix text;
  v_size   text;
begin
  insert into private.shop_sequences (shop_id) values (p_shop_id) on conflict (shop_id) do nothing;
  update private.shop_sequences set next_sku = next_sku + 1
   where shop_id = p_shop_id
  returning next_sku - 1 into v_seq;

  v_prefix := upper(left(regexp_replace(coalesce(p_product_name, ''), '[^A-Za-z0-9]', '', 'g'), 3));
  if v_prefix = '' then v_prefix := 'ITM'; end if;
  v_size := upper(left(regexp_replace(coalesce(p_size, ''), '[^A-Za-z0-9]', '', 'g'), 4));
  if v_size = '' then v_size := 'NS'; end if;

  return v_prefix || '-' || v_size || '-' || lpad(v_seq::text, 6, '0');
end;
$$;

create or replace function private.next_barcode()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  loop
    v_code := '2' || lpad(nextval('private.barcode_seq')::text, 11, '0');
    exit when not exists (select 1 from public.barcodes b where b.barcode_value = v_code);
  end loop;
  return v_code;
end;
$$;

revoke all on function private.next_sku(uuid, text, text) from public;
revoke all on function private.next_barcode() from public;
revoke all on table private.shop_sequences from public;
revoke all on sequence private.barcode_seq from public;

-- -----------------------------------------------------------------------------
-- Privileges + RLS
-- -----------------------------------------------------------------------------
revoke all on public.categories       from anon, authenticated;
revoke all on public.manufacturers    from anon, authenticated;
revoke all on public.size_options     from anon, authenticated;
revoke all on public.products         from anon, authenticated;
revoke all on public.product_lines    from anon, authenticated;
revoke all on public.product_variants from anon, authenticated;
revoke all on public.barcodes         from anon, authenticated;

-- shop_id / created_by are filled by defaults and can never be chosen by clients.
grant select on public.categories to authenticated;
grant insert (name) on public.categories to authenticated;
grant update (name, is_active) on public.categories to authenticated;

grant select on public.manufacturers to authenticated;
grant insert (name, phone, notes) on public.manufacturers to authenticated;
grant update (name, phone, notes, is_active) on public.manufacturers to authenticated;

grant select on public.size_options to authenticated;
grant insert (name, sort_order) on public.size_options to authenticated;
grant update (name, sort_order) on public.size_options to authenticated;
grant delete on public.size_options to authenticated;

grant select on public.products to authenticated;
grant update (name, category_id, description, is_active) on public.products to authenticated;

-- Cost (purchase) prices are NOT readable directly: staff must not see margins.
-- Owners/managers read them through public.get_product_costs().
grant select (id, shop_id, product_id, manufacturer_id, uniform_pricing, selling_price, mrp, created_at, updated_at)
  on public.product_lines to authenticated;
grant select (id, shop_id, line_id, size, attributes, sku, selling_price, mrp, is_active, created_by, created_at, updated_at)
  on public.product_variants to authenticated;
grant select on public.barcodes to authenticated;

alter table public.categories       enable row level security;
alter table public.manufacturers    enable row level security;
alter table public.size_options     enable row level security;
alter table public.products         enable row level security;
alter table public.product_lines    enable row level security;
alter table public.product_variants enable row level security;
alter table public.barcodes         enable row level security;

-- Read: every active member of the shop.
create policy categories_select on public.categories for select to authenticated
  using ((select private.is_shop_member(shop_id)));
create policy manufacturers_select on public.manufacturers for select to authenticated
  using ((select private.is_shop_member(shop_id)));
create policy size_options_select on public.size_options for select to authenticated
  using ((select private.is_shop_member(shop_id)));
create policy products_select on public.products for select to authenticated
  using ((select private.is_shop_member(shop_id)));
create policy product_lines_select on public.product_lines for select to authenticated
  using ((select private.is_shop_member(shop_id)));
create policy product_variants_select on public.product_variants for select to authenticated
  using ((select private.is_shop_member(shop_id)));
create policy barcodes_select on public.barcodes for select to authenticated
  using ((select private.is_shop_member(shop_id)));

-- Categories & sizes: owner/manager manage.
create policy categories_insert on public.categories for insert to authenticated
  with check ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])));
create policy categories_update on public.categories for update to authenticated
  using ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])))
  with check ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])));

create policy size_options_insert on public.size_options for insert to authenticated
  with check ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])));
create policy size_options_update on public.size_options for update to authenticated
  using ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])))
  with check ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])));
create policy size_options_delete on public.size_options for delete to authenticated
  using ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])));

-- Manufacturers: any active member may add (during stock entry); owner/manager edit.
create policy manufacturers_insert on public.manufacturers for insert to authenticated
  with check ((select private.is_shop_member(shop_id)));
create policy manufacturers_update on public.manufacturers for update to authenticated
  using ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])))
  with check ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])));

-- Products: created only through create_stock_entry(); owner/manager may edit.
create policy products_update on public.products for update to authenticated
  using ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])))
  with check ((select private.has_shop_role(shop_id, array['owner', 'manager']::public.member_role[])));
