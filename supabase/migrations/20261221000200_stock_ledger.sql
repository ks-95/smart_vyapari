-- =============================================================================
-- Smart-Vyapari migration 0007: stock balances + immutable stock movement ledger
--
-- Every stock change goes through private.apply_stock_movement(), which locks
-- the balance row, validates, writes the ledger entry, updates the balance and
-- writes the audit log in ONE transaction. Clients cannot write these tables.
-- =============================================================================

do $$
begin
  if not exists (select 1 from pg_type where typname = 'movement_type' and typnamespace = 'public'::regnamespace) then
    create type public.movement_type as enum ('opening', 'purchase', 'sale', 'return', 'damaged', 'adjustment');
  end if;
end
$$;

create table public.stock_balances (
  variant_id uuid primary key,
  shop_id    uuid not null,
  quantity   integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint stock_balances_variant_fk foreign key (variant_id, shop_id)
    references public.product_variants (id, shop_id) on delete restrict,
  -- Business rule: negative stock is never allowed.
  constraint stock_balances_non_negative check (quantity >= 0)
);
create index stock_balances_shop_idx on public.stock_balances (shop_id, quantity);

create table public.stock_movements (
  id                uuid primary key default gen_random_uuid(),
  shop_id           uuid not null,
  variant_id        uuid not null,
  movement_type     public.movement_type not null,
  quantity_delta    integer not null,
  previous_balance  integer not null,
  new_balance       integer not null,
  performed_by      uuid not null references public.profiles (id) on delete restrict,
  notes             text,
  reference         text,
  idempotency_key   uuid,
  client_created_at timestamptz,
  created_at        timestamptz not null default now(),
  constraint stock_movements_variant_fk foreign key (variant_id, shop_id)
    references public.product_variants (id, shop_id) on delete restrict,
  constraint stock_movements_shop_idempotency_key unique (shop_id, idempotency_key),
  constraint stock_movements_delta_nonzero check (quantity_delta <> 0),
  constraint stock_movements_balance_math check (new_balance = previous_balance + quantity_delta),
  constraint stock_movements_non_negative check (previous_balance >= 0 and new_balance >= 0),
  constraint stock_movements_sign_rule check (
    (movement_type in ('opening', 'purchase', 'return') and quantity_delta > 0)
    or (movement_type in ('sale', 'damaged') and quantity_delta < 0)
    or movement_type = 'adjustment'
  ),
  constraint stock_movements_notes_len check (notes is null or char_length(notes) <= 500),
  constraint stock_movements_reference_len check (reference is null or char_length(reference) <= 100)
);
create index stock_movements_shop_created_idx on public.stock_movements (shop_id, created_at desc);
create index stock_movements_variant_created_idx on public.stock_movements (variant_id, created_at desc);

create trigger stock_movements_no_update
  before update or delete on public.stock_movements
  for each row execute function private.prevent_modification();
create trigger stock_movements_no_truncate
  before truncate on public.stock_movements
  for each statement execute function private.prevent_modification();

-- -----------------------------------------------------------------------------
-- Core ledger writer (internal)
-- -----------------------------------------------------------------------------
create or replace function private.apply_stock_movement(
  p_shop_id           uuid,
  p_variant_id        uuid,
  p_type              public.movement_type,
  p_delta             integer,
  p_actor_id          uuid,
  p_notes             text default null,
  p_reference         text default null,
  p_idempotency_key   uuid default null,
  p_client_created_at timestamptz default null
)
returns public.stock_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.stock_movements;
  v_prev     integer;
  v_new      integer;
  v_mov      public.stock_movements;
begin
  -- Idempotency: replaying the same request returns the original movement.
  if p_idempotency_key is not null then
    select * into v_existing from public.stock_movements
     where shop_id = p_shop_id and idempotency_key = p_idempotency_key;
    if found then
      if v_existing.variant_id <> p_variant_id then
        raise exception 'Duplicate request key used for a different item' using errcode = '22023';
      end if;
      return v_existing;
    end if;
  end if;

  if p_delta is null or p_delta = 0 then
    raise exception 'Quantity must not be zero' using errcode = '22023';
  end if;

  insert into public.stock_balances (variant_id, shop_id, quantity)
  values (p_variant_id, p_shop_id, 0)
  on conflict (variant_id) do nothing;

  -- Row lock serialises concurrent movements for the same item.
  select quantity into v_prev from public.stock_balances
   where variant_id = p_variant_id and shop_id = p_shop_id
   for update;
  if not found then
    raise exception 'Item not found' using errcode = '42501';
  end if;

  if p_type = 'opening' and exists (select 1 from public.stock_movements m where m.variant_id = p_variant_id) then
    raise exception 'Opening stock can only be recorded once per item' using errcode = '22023';
  end if;

  v_new := v_prev + p_delta;
  if v_new < 0 then
    raise exception 'Not enough stock: % available, % requested', v_prev, abs(p_delta) using errcode = '22023';
  end if;

  insert into public.stock_movements (
    shop_id, variant_id, movement_type, quantity_delta, previous_balance, new_balance,
    performed_by, notes, reference, idempotency_key, client_created_at
  )
  values (
    p_shop_id, p_variant_id, p_type, p_delta, v_prev, v_new,
    p_actor_id, nullif(btrim(p_notes), ''), nullif(btrim(p_reference), ''), p_idempotency_key, p_client_created_at
  )
  returning * into v_mov;

  update public.stock_balances set quantity = v_new, updated_at = now() where variant_id = p_variant_id;

  perform private.write_audit(
    p_shop_id, p_actor_id, 'stock.' || p_type::text, 'variant', p_variant_id,
    jsonb_build_object('quantity_delta', p_delta, 'previous_balance', v_prev, 'new_balance', v_new,
                       'movement_id', v_mov.id, 'reference', v_mov.reference)
  );
  return v_mov;
end;
$$;

revoke all on function private.apply_stock_movement(uuid, uuid, public.movement_type, integer, uuid, text, text, uuid, timestamptz) from public;

-- -----------------------------------------------------------------------------
-- Public RPC: record a stock movement on an EXISTING item.
-- p_quantity is a positive count for purchase/sale/return/damaged; the sign is
-- derived from the movement type. For 'adjustment' p_quantity is signed (+/-).
-- -----------------------------------------------------------------------------
create or replace function public.record_stock_movement(
  p_variant_id        uuid,
  p_movement_type     public.movement_type,
  p_quantity          integer,
  p_notes             text default null,
  p_reference         text default null,
  p_idempotency_key   uuid default null,
  p_client_created_at timestamptz default null
)
returns public.stock_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_shop   uuid := private.current_shop_id();
  v_active boolean;
  v_delta  integer;
begin
  if v_uid is null or v_shop is null then
    raise exception 'You do not have access to this shop' using errcode = '42501';
  end if;

  select is_active into v_active from public.product_variants
   where id = p_variant_id and shop_id = v_shop;
  if not found then
    raise exception 'Item not found' using errcode = '42501';
  end if;
  if not v_active then
    raise exception 'This item is archived' using errcode = '22023';
  end if;

  if p_movement_type = 'opening' then
    raise exception 'Opening stock is recorded when the item is created' using errcode = '22023';
  end if;

  if p_quantity is null or p_quantity = 0 or abs(p_quantity) > 100000 then
    raise exception 'Quantity must be between 1 and 100000' using errcode = '22023';
  end if;

  if p_movement_type = 'adjustment' then
    if not private.has_shop_role(v_shop, array['owner', 'manager']::public.member_role[]) then
      raise exception 'Only the owner or a manager can make stock adjustments' using errcode = '42501';
    end if;
    if nullif(btrim(p_notes), '') is null then
      raise exception 'Please enter a reason for the adjustment' using errcode = '22023';
    end if;
    v_delta := p_quantity;
  else
    if p_quantity < 0 then
      raise exception 'Quantity must be a positive number' using errcode = '22023';
    end if;
    v_delta := case when p_movement_type in ('sale', 'damaged') then -p_quantity else p_quantity end;
  end if;

  return private.apply_stock_movement(
    v_shop, p_variant_id, p_movement_type, v_delta, v_uid,
    p_notes, p_reference, p_idempotency_key, p_client_created_at
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges + RLS
-- -----------------------------------------------------------------------------
revoke all on public.stock_balances  from anon, authenticated;
revoke all on public.stock_movements from anon, authenticated;
grant select on public.stock_balances  to authenticated;
grant select on public.stock_movements to authenticated;

alter table public.stock_balances  enable row level security;
alter table public.stock_movements enable row level security;

create policy stock_balances_select on public.stock_balances for select to authenticated
  using ((select private.is_shop_member(shop_id)));
create policy stock_movements_select on public.stock_movements for select to authenticated
  using ((select private.is_shop_member(shop_id)));

revoke all on function public.record_stock_movement(uuid, public.movement_type, integer, text, text, uuid, timestamptz) from public, anon;
grant execute on function public.record_stock_movement(uuid, public.movement_type, integer, text, text, uuid, timestamptz) to authenticated;
