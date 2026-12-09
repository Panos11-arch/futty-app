-- P3a: in-app orders from the venue's menu (docs/specs/13-payments-bookings.md,
-- "In-app orders from the venue's menu (decided by Panos, 7 December)").
-- The server, the money and the reads; the screens are P3b.
--
-- A player with a booking at the venue that Cyprus day (his own spot, not
-- cancelled) orders the venue's active menu items, "before kickoff" or
-- "after the match", at the venue's prices from this database (nothing the
-- app sends for a price is read), plus one service fee: the smallest
-- whole-cent amount that covers Stripe's 1.5% + €0.25 on the whole payment
-- (order_service_fee_cents; €5.00 → €0.33). Futty keeps nothing from it. An
-- alcohol item shows on the menu but is refused (alcohol_not_sold_in_app).
--
-- Decided by Panos, 9 December (answers in the P3a session):
--   * window 2: the booking's cancel_fee_cents (€0.50) is kept by Futty,
--     which nets it less Stripe's fee, as for a booking share;
--   * an order's money is the booking's: its ledger rows carry booking_id,
--     so the items total goes out in the booking's payout (payout_ready_at),
--     never on its own;
--   * "before kickoff" can be ordered until kickoff, "after the match" until
--     2 hours after the match ends (as post-match offers), both only on the
--     booking's Cyprus day;
--   * no "non-refundable" acceptance: the quote's cancellation moments show it;
--   * the player is told when an order is refunded (venue_order_refunded).
--
-- The money, every case balancing (money_balance: venue + Futty + Stripe +
-- refunds = what was taken):
--   paid             capture of the total: venue the items, Stripe its real
--                    fee, Futty the service fee less that (normally 0);
--   full refund      (the free hour, the booking or the player's spot
--                    cancelled, the venue's Refund order) the whole total
--                    back: the venue gives the items back and owes Stripe's
--                    fee (venue_payables, venue_order_stripe_fee), from its
--                    next payout; Futty ends at 0;
--   window 2         the total less the booking's cancel fee back: the venue
--                    gives the items back, Futty keeps the fee less Stripe's;
--   after the cutoff nothing back, the venue keeps the items.
--
-- Re-created from their latest definitions, word for word apart from the
-- lines marked P3a (diffs in the PR): payout_sent and payout_reversed
-- (20261207125223_pay_credit_refunds.sql: the order payable's ledger ref),
-- payout_ready_at (20261209120000_pay_la_rouleta.sql: not while an order
-- refund is due), save_menu_item and venue_media
-- (20261117191238_pay_venue_media.sql: the alcohol flag).

-- ---- 1. Tables ----------------------------------------------------------------------------------

alter table public.venue_menu_items add column is_alcohol boolean not null default false;
comment on column public.venue_menu_items.is_alcohol is
  'P3a: alcohol. Shown on the menu, never ordered in the app (Panos, 7 December).';

create table public.venue_orders (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete restrict,
  booking_id uuid not null references public.venue_bookings (id) on delete restrict,
  profile_id uuid references public.profiles (id) on delete set null,
  timing text not null check (timing in ('before_kickoff', 'after_match')),
  items_cents integer not null check (items_cents > 0),
  service_fee_cents integer not null check (service_fee_cents > 0),
  total_cents integer not null,
  status text not null default 'started' check (status in ('started', 'paid', 'failed', 'expired', 'cancelled')),
  livemode boolean not null,
  stripe_payment_intent_id text unique,
  -- Stripe's real fee on the payment, from its balance transaction.
  stripe_fee_cents integer check (stripe_fee_cents >= 0),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  failed_at timestamptz,
  expired_at timestamptz,
  -- Staff marked it done (the venue decides how it gets to the pitch).
  done_at timestamptz,
  done_by uuid references public.profiles (id) on delete set null,
  -- Cancelled by the player, by the booking or his spot going, or refunded by
  -- the venue; what goes back to the card, and why.
  cancelled_at timestamptz,
  refund_reason text check (refund_reason in ('free_hour', 'cancel_fee', 'late', 'booking_cancelled', 'venue_refund')),
  refund_cents integer not null default 0,
  refund_state text check (refund_state in ('due', 'done')),
  refund_attempts integer not null default 0,
  refund_error text,
  stripe_refund_id text,
  refunded_at timestamptz,
  constraint venue_orders_total_check check (total_cents = items_cents + service_fee_cents),
  constraint venue_orders_refund_check check (
    refund_cents >= 0 and refund_cents <= total_cents
    and (status = 'cancelled') = (cancelled_at is not null)
    and (cancelled_at is null) = (refund_reason is null)
    and (refund_state is null) = (refund_cents = 0)
    and (refund_state = 'done') = (refunded_at is not null)
    and (status <> 'cancelled' or paid_at is not null))
);
create index venue_orders_booking_idx on public.venue_orders (booking_id);
create index venue_orders_profile_idx on public.venue_orders (profile_id);
create index venue_orders_refund_due_idx on public.venue_orders (created_at) where refund_state = 'due';
create index venue_orders_started_idx on public.venue_orders (created_at) where status = 'started';

-- What was ordered, with the name and price copied when it was ordered.
create table public.venue_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.venue_orders (id) on delete cascade,
  menu_item_id uuid references public.venue_menu_items (id) on delete set null,
  name text not null,
  price_cents integer not null check (price_cents > 0),
  quantity integer not null check (quantity > 0)
);
create index venue_order_items_order_idx on public.venue_order_items (order_id);

-- A player sees his own orders; that venue's staff see the venue's. Only the
-- server writes.
alter table public.venue_orders enable row level security;
alter table public.venue_order_items enable row level security;
create policy "Players read their own orders, staff their venue's" on public.venue_orders
  for select to authenticated
  using (profile_id = auth.uid() or public.is_venue_staff(venue_id));
create policy "Order lines follow their order" on public.venue_order_items
  for select to authenticated
  using (exists (select 1 from public.venue_orders o where o.id = order_id));
revoke all on public.venue_orders, public.venue_order_items from public, anon, authenticated;
grant select on public.venue_orders, public.venue_order_items to authenticated;
grant all on public.venue_orders, public.venue_order_items to service_role;

-- ---- 2. The ledger and what the venue owes -------------------------------------------------------

-- An order's rows carry its booking (the owner, so they go into the
-- booking's payout and its daily balance check) and the order.
alter table public.money_ledger add column venue_order_id uuid references public.venue_orders (id) on delete restrict;
create index money_ledger_venue_order_idx on public.money_ledger (venue_order_id) where venue_order_id is not null;
alter table public.money_ledger add constraint money_ledger_venue_order_check
  check (venue_order_id is null
         or (booking_id is not null and share_id is null and credit_id is null
             and kind in ('capture', 'refund', 'venue_payable')));

-- Stripe's fee on an order refunded in full: the venue owes it.
alter table public.venue_payables add column venue_order_id uuid references public.venue_orders (id) on delete restrict;
alter table public.venue_payables drop constraint venue_payables_reason_check;
alter table public.venue_payables add constraint venue_payables_reason_check
  check (reason in ('venue_cancelled_stripe_fee', 'venue_settled_debt_fee', 'venue_app_fee',
                    'credit_purchase_refunded', 'credit_purchase_stripe_fee', 'credit_dispute_lost', 'credit_dispute_fee',
                    'cancel_fee_from_cash',
                    'venue_order_stripe_fee'));  -- P3a
alter table public.venue_payables add constraint venue_payables_order_check
  check ((venue_order_id is not null) = (reason = 'venue_order_stripe_fee')
         and (venue_order_id is null or booking_id is not null));
create unique index venue_payables_order_once on public.venue_payables (venue_order_id) where venue_order_id is not null;

alter table public.admin_alerts drop constraint admin_alerts_kind_check;
alter table public.admin_alerts add constraint admin_alerts_kind_check
  check (kind in ('capture_failing', 'cancellation_failing', 'hold_cancelled', 'collection_failing', 'match_sync_failed',
                  'payout_failing', 'payout_reversed', 'payout_missing', 'books_unbalanced', 'connect_deauthorized',
                  'minor_report', 'entry_refund_failing', 'entry_payment_orphan',
                  'credit_purchase_refunded', 'credit_purchase_disputed', 'credit_purchase_mismatch',
                  'tournament_not_premium',
                  -- P3a: an order's payment that doesn't match it, a dispute on
                  -- one, a refund Stripe keeps refusing.
                  'venue_order_mismatch', 'venue_order_refund_failing'));

-- The venue's staff are told of a paid order (they can turn it off, like
-- every venue notice); the player is always told of a refund (money).
insert into public.notification_types (type, always_sent) values
  ('venue_order_paid', false),
  ('venue_order_refunded', true)
on conflict (type) do nothing;

-- ---- 3. The fee and who can order ----------------------------------------------------------------

-- The smallest whole-cent fee that covers Stripe's 1.5% + €0.25 on items +
-- fee, the 1.5% rounded half up as Stripe rounds it. The same as
-- orderServiceFeeCents (supabase/functions/_shared/money.ts): one more cent
-- of fee adds at most a cent of Stripe's fee, so it counts up from a lower
-- bound.
create function public.order_service_fee_cents(p_items_cents integer)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_fee bigint;
begin
  if p_items_cents is null or p_items_cents <= 0 then
    raise exception 'invalid_items';
  end if;
  v_fee := (15::bigint * p_items_cents + 24500) / 985 - 1;
  while v_fee < ((p_items_cents + v_fee) * 15 + 500) / 1000 + 25 loop
    v_fee := v_fee + 1;
  end loop;
  return v_fee::integer;
end;
$$;

-- Whether an order with this timing can be placed at p_now: only on the
-- booking's Cyprus day; before kickoff until kickoff, after the match until
-- 2 hours after it ends (or midnight, whichever first, as post-match offers).
create function public.venue_order_window_open(p_booking public.venue_bookings, p_timing text, p_now timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_now >= (p_booking.booking_day::timestamp at time zone 'Asia/Nicosia')
     and p_now < ((p_booking.booking_day + 1)::timestamp at time zone 'Asia/Nicosia')
     and case p_timing
           when 'before_kickoff' then p_now < public.booking_kickoff_at(p_booking.booking_day, p_booking.start_time)
           when 'after_match' then p_now < least(public.booking_ends_at(p_booking.booking_day, p_booking.end_time)
                                                   + interval '2 hours',
                                                 (p_booking.booking_day + 1)::timestamp at time zone 'Asia/Nicosia')
           else false
         end;
$$;

-- The player's own spot on the booking, not cancelled.
create function public.venue_order_has_spot(p_booking_id uuid, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.booking_payment_shares s
                 where s.booking_id = p_booking_id and s.profile_id = p_profile_id
                   and s.status in ('pending', 'authorized', 'paid', 'covered'));
$$;

-- Why p_profile_id can't order on the booking at p_now (null: he can, for
-- some timing). p_timing null: either.
create function public.venue_order_refusal(p_booking public.venue_bookings, p_profile_id uuid, p_timing text,
                                           p_now timestamptz)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_booking.id is null or p_booking.booking_type <> 'user_booking' or p_booking.status <> 'confirmed'
     or not public.venue_order_has_spot(p_booking.id, p_profile_id)
     or public.cyprus_date(p_now) <> p_booking.booking_day then
    return 'no_booking_today';
  end if;
  if public.venue_is_demo(p_booking.venue_id) then
    return 'demo_not_available';
  end if;
  if public.profile_has_debt(p_profile_id) then
    return 'player_in_debt';
  end if;
  if p_timing is not null and p_timing not in ('before_kickoff', 'after_match') then
    return 'invalid_timing';
  end if;
  if not public.venue_order_window_open(p_booking, coalesce(p_timing, 'before_kickoff'), p_now)
     and (p_timing is not null or not public.venue_order_window_open(p_booking, 'after_match', p_now)) then
    return 'ordering_closed';
  end if;
  return null;
end;
$$;

-- A basket priced from the database: p_items is [{item_id, quantity}];
-- anything else in it (a price) is never read. The same item twice is one
-- line. Refuses another venue's item or one that doesn't exist
-- (item_not_found), an inactive one (item_inactive), one with no price
-- (item_not_priced) and alcohol (alcohol_not_sold_in_app).
create function public.venue_order_lines(p_venue_id uuid, p_items jsonb)
returns table (item_id uuid, name text, price_cents integer, quantity integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_line jsonb;
  v_item public.venue_menu_items;
  v_wanted jsonb := '{}'::jsonb;
  v_id uuid;
  v_quantity integer;
  v_key text;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'invalid_items';
  end if;
  for v_line in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_line) <> 'object' or jsonb_typeof(v_line -> 'item_id') <> 'string'
       or jsonb_typeof(v_line -> 'quantity') <> 'number' or (v_line ->> 'quantity') !~ '^[1-9][0-9]{0,3}$'
       or (v_line ->> 'item_id') !~ '^[0-9a-fA-F-]{36}$' then
      raise exception 'invalid_items';
    end if;
    v_key := lower(v_line ->> 'item_id');
    v_wanted := v_wanted || jsonb_build_object(v_key, coalesce((v_wanted ->> v_key)::integer, 0)
                                                      + (v_line ->> 'quantity')::integer);
  end loop;

  for v_key, v_quantity in select e.key, e.value::text::integer from jsonb_each(v_wanted) e loop
    v_id := v_key::uuid;
    select * into v_item from public.venue_menu_items i where i.id = v_id and i.venue_id = p_venue_id;
    if v_item.id is null then
      raise exception 'item_not_found';
    end if;
    if not v_item.active then
      raise exception 'item_inactive';
    end if;
    if v_item.is_alcohol then
      raise exception 'alcohol_not_sold_in_app';
    end if;
    if coalesce(v_item.price_cents, 0) <= 0 then
      raise exception 'item_not_priced';
    end if;
    item_id := v_item.id;
    name := v_item.name;
    price_cents := v_item.price_cents;
    quantity := v_quantity;
    return next;
  end loop;
end;
$$;

-- The checks and amounts of an order, shared by the quote and
-- start_venue_order: the booking, the player, the window, the lines, the
-- items total, the fee and the total. Refuses anything wrong; a total below
-- Stripe's minimum charge (app_rules.credit_min_card_cents) is
-- order_too_small, above Stripe's maximum order_too_large.
create function public.venue_order_prepare(p_profile_id uuid, p_booking_id uuid, p_timing text, p_items jsonb,
                                           p_now timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_refusal text;
  v_lines jsonb;
  v_items bigint;
  v_fee integer;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  v_refusal := public.venue_order_refusal(v_booking, p_profile_id, coalesce(p_timing, ''), p_now);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;
  select jsonb_agg(jsonb_build_object('item_id', l.item_id, 'name', l.name, 'price_cents', l.price_cents,
                                      'quantity', l.quantity) order by l.name, l.item_id),
         sum(l.price_cents::bigint * l.quantity)
  into v_lines, v_items
  from public.venue_order_lines(v_booking.venue_id, p_items) l;
  if v_items > 99999999 then
    raise exception 'order_too_large';
  end if;
  v_fee := public.order_service_fee_cents(v_items::integer);
  if v_items + v_fee > 99999999 then
    raise exception 'order_too_large';
  end if;
  if v_items + v_fee < (select r.credit_min_card_cents from public.app_rules r where r.id) then
    raise exception 'order_too_small';
  end if;
  return jsonb_build_object('booking_id', v_booking.id, 'venue_id', v_booking.venue_id, 'timing', p_timing,
                            'lines', v_lines, 'items_cents', v_items, 'service_fee_cents', v_fee,
                            'total_cents', v_items + v_fee);
end;
$$;

-- ---- 4. Cancelling: the booking's policy -----------------------------------------------------------

-- The three moments for an order paid at p_paid_at (P1a's
-- cancellation_moments, with the booking's own cutoff and fee): no free hour
-- when paid inside the cutoff.
create function public.venue_order_moments(p_booking public.venue_bookings, p_paid_at timestamptz, p_total_cents integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kickoff timestamptz := public.booking_kickoff_at(p_booking.booking_day, p_booking.start_time);
  v_cutoff interval := make_interval(hours => p_booking.refund_cutoff_hours);
begin
  return public.cancellation_moments(
    v_kickoff, p_booking.refund_cutoff_hours, p_booking.cancel_fee_cents, p_total_cents, 0, 1,
    case when not public.money_is_non_refundable(p_paid_at, v_kickoff, v_cutoff)
         then public.money_capture_due_at(p_paid_at, v_kickoff, v_cutoff) end,
    true);
end;
$$;

-- What a player cancelling an order at p_now gets back (spec 13's three
-- windows, with the booking's cutoff and fee): within the free hour (none if
-- paid inside the cutoff) everything; then until the cutoff (exactly at it
-- included) the total less the fee; after it nothing.
create function public.venue_order_cancel_refund(p_order public.venue_orders, p_now timestamptz,
                                                 out reason text, out refund_cents integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_kickoff timestamptz;
  v_cutoff interval;
begin
  select * into v_booking from public.venue_bookings where id = p_order.booking_id;
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  v_cutoff := make_interval(hours => v_booking.refund_cutoff_hours);
  if public.money_is_non_refundable(p_order.paid_at, v_kickoff, v_cutoff) or p_now > v_kickoff - v_cutoff then
    reason := 'late';
    refund_cents := 0;
  elsif p_now < public.money_capture_due_at(p_order.paid_at, v_kickoff, v_cutoff) then
    reason := 'free_hour';
    refund_cents := p_order.total_cents;
  else
    reason := 'cancel_fee';
    refund_cents := p_order.total_cents - least(v_booking.cancel_fee_cents, p_order.total_cents);
  end if;
end;
$$;

-- Every paid order of the booking (of one player, when p_profile_id is
-- given) goes back in full: the booking was cancelled (by its booker or the
-- venue), or the player's spot went. An order already cancelled after the
-- cutoff, with nothing back, is refunded in full too; one already refunded
-- is left as it is.
create function public.venue_orders_refund_in_full(p_booking_id uuid, p_profile_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.venue_orders o
  set status = 'cancelled', cancelled_at = coalesce(o.cancelled_at, now()), refund_reason = 'booking_cancelled',
      refund_cents = o.total_cents, refund_state = 'due'
  where o.booking_id = p_booking_id
    and (p_profile_id is null or o.profile_id = p_profile_id)
    and o.paid_at is not null
    and (o.status = 'paid' or (o.status = 'cancelled' and o.refund_reason = 'late'));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The booking cancelled: every order on it goes back.
create function public.venue_orders_booking_cancelled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.venue_orders_refund_in_full(new.id, null);
  return null;
end;
$$;

create trigger venue_orders_booking_cancelled
  after update of status on public.venue_bookings
  for each row
  when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function public.venue_orders_booking_cancelled();

-- A player's spot gone (he cancelled it, the booker cancelled the team, a
-- switch removed him, his payment lapsed): his orders on it go back.
create function public.venue_orders_spot_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.profile_id is not null
     and not public.venue_order_has_spot(new.booking_id, new.profile_id) then
    perform public.venue_orders_refund_in_full(new.booking_id, new.profile_id);
  end if;
  return null;
end;
$$;

create trigger venue_orders_spot_gone
  after update of status on public.booking_payment_shares
  for each row
  when (old.status in ('pending', 'authorized', 'paid', 'covered')
        and new.status not in ('pending', 'authorized', 'paid', 'covered'))
  execute function public.venue_orders_spot_gone();

-- ---- 5. Paying ---------------------------------------------------------------------------------------

-- For create-order-payment (service role), after it checked who's calling.
-- p_fee_cents is the fee create-order-payment worked out
-- (orderServiceFeeCents): it must be this database's (fee_mismatch).
-- Returns what the PaymentIntent needs. p_now is for tests only.
create function public.start_venue_order(p_profile_id uuid, p_booking_id uuid, p_timing text, p_items jsonb,
                                         p_fee_cents integer, p_livemode boolean, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order jsonb := public.venue_order_prepare(p_profile_id, p_booking_id, p_timing, p_items, p_now);
  v_id uuid;
begin
  if p_fee_cents is distinct from (v_order ->> 'service_fee_cents')::integer then
    raise exception 'fee_mismatch';
  end if;
  insert into public.venue_orders (venue_id, booking_id, profile_id, timing, items_cents, service_fee_cents, total_cents,
                                   livemode, created_at)
  values ((v_order ->> 'venue_id')::uuid, p_booking_id, p_profile_id, p_timing, (v_order ->> 'items_cents')::integer,
          (v_order ->> 'service_fee_cents')::integer, (v_order ->> 'total_cents')::integer, p_livemode, p_now)
  returning id into v_id;
  insert into public.venue_order_items (order_id, menu_item_id, name, price_cents, quantity)
  select v_id, (l ->> 'item_id')::uuid, l ->> 'name', (l ->> 'price_cents')::integer, (l ->> 'quantity')::integer
  from jsonb_array_elements(v_order -> 'lines') l;
  return v_order || jsonb_build_object(
    'order_id', v_id,
    'venue_name', (select v.name from public.venues v where v.id = (v_order ->> 'venue_id')::uuid),
    'stripe_customer_id', (select p.stripe_customer_id from public.profiles p where p.id = p_profile_id));
end;
$$;

-- The PaymentIntent create-order-payment made for it (once).
create function public.attach_venue_order_intent(p_order_id uuid, p_profile_id uuid, p_intent_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.venue_orders;
begin
  select * into v_order from public.venue_orders where id = p_order_id for update;
  if not found or v_order.profile_id is distinct from p_profile_id then
    raise exception 'order_not_found';
  end if;
  if v_order.stripe_payment_intent_id = p_intent_id then
    return;
  end if;
  if v_order.status <> 'started' or v_order.stripe_payment_intent_id is not null then
    raise exception 'order_not_started';
  end if;
  update public.venue_orders set stripe_payment_intent_id = p_intent_id where id = p_order_id;
end;
$$;

-- The order's lines as staff read them: "2 × Water, 1 × Coke".
create function public.venue_order_items_text(p_order_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select string_agg(format('%s × %s', i.quantity, i.name), ', ' order by i.name, i.id)
  from public.venue_order_items i where i.order_id = p_order_id;
$$;

-- The venue's staff are told of a paid order, once each, in their own
-- language (N4c-1a values; the push is built from push.venue_order_paid in
-- the receiver's profiles.language, English when none is set).
create function public.venue_order_notify_staff(p_order public.venue_orders)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_staff uuid;
  v_pitch text;
  v_name text := public.profile_display_name(p_order.profile_id);
  v_items text := public.venue_order_items_text(p_order.id);
  v_time text;
  v_sent integer := 0;
begin
  select * into v_booking from public.venue_bookings where id = p_order.booking_id;
  v_pitch := public.pitch_choice_label(array(select bp.pitch_id from public.booking_pitches bp
                                             where bp.booking_id = v_booking.id));
  v_time := to_char(v_booking.start_time, 'HH24:MI');
  for v_staff in select public.venue_staff_profiles(p_order.venue_id) loop
    if public.venue_staff_notify_once(p_order.venue_id, v_staff, 'venue_order_paid', p_order.id::text,
         jsonb_build_object(
           'title', 'New order',
           'body', format('%s, %s at %s, %s: %s', v_name, v_pitch, v_time,
                          case p_order.timing when 'before_kickoff' then 'before kickoff' else 'after the match' end,
                          v_items),
           'orderId', p_order.id,
           'bookingId', v_booking.id,
           -- N4c-1a: the values the words are built from.
           'words', 'values', 'variant', p_order.timing, 'name', v_name, 'pitch', v_pitch, 'time', v_time,
           'items', v_items)) then
      v_sent := v_sent + 1;
    end if;
  end loop;
  return v_sent;
end;
$$;

-- The verified webhook's payment_intent.succeeded for an order: the
-- capture, once, with Stripe's real fee (the service fee paid it; Futty has
-- whatever is left, normally nothing); the staff told. Money taken for an
-- order that failed or expired meanwhile still makes it paid. An order whose
-- booking or spot is gone by now goes straight back in full. A wrong amount,
-- or no order: the founders are told. p_now is for tests only.
create function public.venue_order_paid(p_intent_id text, p_amount_cents integer, p_stripe_fee_cents integer,
                                        p_order_id uuid default null, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.venue_orders;
begin
  select * into v_order from public.venue_orders where stripe_payment_intent_id = p_intent_id for update;
  if not found and p_order_id is not null then
    select * into v_order from public.venue_orders
    where id = p_order_id and stripe_payment_intent_id is null
    for update;
    if found then
      update public.venue_orders set stripe_payment_intent_id = p_intent_id where id = v_order.id;
      v_order.stripe_payment_intent_id := p_intent_id;
    end if;
  end if;
  if v_order.id is null then
    if not exists (select 1 from public.admin_alerts a where a.kind = 'venue_order_mismatch'
                   and a.details ->> 'intent_id' = p_intent_id and a.resolved_at is null) then
      insert into public.admin_alerts (kind, details)
      values ('venue_order_mismatch', jsonb_build_object('intent_id', p_intent_id, 'venue_order_id', p_order_id,
                                                         'amount_cents', p_amount_cents, 'problem', 'no_order'));
    end if;
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_order.paid_at is not null then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_stripe_fee_cents is null or p_stripe_fee_cents < 0
     or p_stripe_fee_cents > p_amount_cents then
    raise exception 'invalid_split';
  end if;
  if p_amount_cents <> v_order.total_cents then
    if not exists (select 1 from public.admin_alerts a where a.kind = 'venue_order_mismatch'
                   and a.details ->> 'venue_order_id' = v_order.id::text and a.resolved_at is null) then
      insert into public.admin_alerts (kind, booking_id, details)
      values ('venue_order_mismatch', v_order.booking_id, jsonb_build_object(
        'intent_id', p_intent_id, 'venue_order_id', v_order.id, 'venue_id', v_order.venue_id,
        'amount_cents', p_amount_cents, 'expected_cents', v_order.total_cents, 'problem', 'amount'));
    end if;
    return jsonb_build_object('result', 'mismatch');
  end if;

  insert into public.money_ledger (booking_id, venue_order_id, kind, amount_cents, stripe_intent_id, stripe_id,
                                   venue_cents, futty_cents, stripe_fee_cents, reason)
  values (v_order.booking_id, v_order.id, 'capture', p_amount_cents, p_intent_id, p_intent_id,
          v_order.items_cents, v_order.service_fee_cents - p_stripe_fee_cents, p_stripe_fee_cents, 'venue_order')
  on conflict (kind, stripe_id) do nothing;

  update public.venue_orders
  set status = 'paid', paid_at = p_now, stripe_fee_cents = p_stripe_fee_cents
  where id = v_order.id
  returning * into v_order;

  if not exists (select 1 from public.venue_bookings b where b.id = v_order.booking_id and b.status <> 'cancelled')
     or not public.venue_order_has_spot(v_order.booking_id, v_order.profile_id) then
    perform public.venue_orders_refund_in_full(v_order.booking_id, v_order.profile_id);
    return jsonb_build_object('result', 'refund_due', 'order_id', v_order.id);
  end if;
  perform public.venue_order_notify_staff(v_order);
  return jsonb_build_object('result', 'paid', 'order_id', v_order.id);
end;
$$;

-- payment_intent.payment_failed or .canceled for an order: nothing owed.
create function public.venue_order_failed(p_intent_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.venue_orders;
begin
  select * into v_order from public.venue_orders where stripe_payment_intent_id = p_intent_id for update;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_order.status <> 'started' then
    return jsonb_build_object('result', 'ignored');
  end if;
  update public.venue_orders set status = 'failed', failed_at = now() where id = v_order.id;
  return jsonb_build_object('result', 'failed');
end;
$$;

-- A dispute on an order's payment: the founders are told (spec 13 decides
-- nothing for it yet). False when the payment isn't an order's.
create function public.venue_order_disputed(p_intent_id text, p_dispute_id text, p_amount_cents integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.venue_orders;
begin
  select * into v_order from public.venue_orders where stripe_payment_intent_id = p_intent_id;
  if not found then
    return false;
  end if;
  if not exists (select 1 from public.admin_alerts a where a.kind = 'venue_order_mismatch'
                 and a.details ->> 'dispute_id' = p_dispute_id) then
    insert into public.admin_alerts (kind, booking_id, details)
    values ('venue_order_mismatch', v_order.booking_id, jsonb_build_object(
      'intent_id', p_intent_id, 'venue_order_id', v_order.id, 'venue_id', v_order.venue_id,
      'dispute_id', p_dispute_id, 'amount_cents', p_amount_cents, 'problem', 'dispute'));
  end if;
  return true;
end;
$$;

-- For run-payment-jobs: orders started more than 30 minutes ago and not
-- paid (as credit purchases). It cancels each intent, then marks it expired.
create function public.venue_orders_to_expire()
returns table (order_id uuid, intent_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.stripe_payment_intent_id from public.venue_orders o
  where o.status = 'started' and o.created_at < now() - interval '30 minutes'
  order by o.created_at, o.id
  limit 200;
$$;

create function public.venue_order_expired(p_order_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.venue_orders set status = 'expired', expired_at = now()
  where id = p_order_id and status = 'started';
  return found;
end;
$$;

-- ---- 6. Cancelling and refunding -------------------------------------------------------------------

-- The player cancels his order (cancel-order): what comes back follows the
-- booking's policy (venue_order_cancel_refund). An order staff marked done
-- can't be cancelled (order_done). p_now is for tests only.
create function public.venue_order_cancel(p_profile_id uuid, p_order_id uuid, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.venue_orders;
  v_refund record;
begin
  select * into v_order from public.venue_orders where id = p_order_id for update;
  if not found or v_order.profile_id is distinct from p_profile_id then
    raise exception 'order_not_found';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'order_cancelled';
  end if;
  if v_order.status <> 'paid' then
    raise exception 'order_not_paid';
  end if;
  if v_order.done_at is not null then
    raise exception 'order_done';
  end if;
  select * into v_refund from public.venue_order_cancel_refund(v_order, p_now);
  update public.venue_orders
  set status = 'cancelled', cancelled_at = p_now, refund_reason = v_refund.reason, refund_cents = v_refund.refund_cents,
      refund_state = case when v_refund.refund_cents > 0 then 'due' end
  where id = v_order.id;
  return jsonb_build_object('order_id', v_order.id, 'refund_reason', v_refund.reason,
                            'refund_cents', v_refund.refund_cents);
end;
$$;

-- Whether an order's money is in a payout already (made, sent or waiting).
create function public.venue_order_paid_out(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.money_ledger l
                 join public.venue_payout_items i on i.ledger_id = l.id and i.released_at is null
                 join public.venue_payouts p on p.id = i.payout_id and p.status <> 'reversed'
                 where l.venue_order_id = p_order_id and l.kind = 'capture');
$$;

-- Refund order (refund-order, the venue's staff only): the player gets the
-- whole order back (items and service fee) and the venue owes Stripe's fee.
-- Once per order (order_already_refunded), never after the order's money
-- was paid out (order_paid_out).
create function public.venue_order_refund_by_venue(p_profile_id uuid, p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.venue_orders;
begin
  select * into v_order from public.venue_orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if not public.is_venue_staff(v_order.venue_id, p_profile_id) then
    raise exception 'not_venue_staff';
  end if;
  if v_order.refund_cents > 0 then
    raise exception 'order_already_refunded';
  end if;
  if v_order.paid_at is null then
    raise exception 'order_not_paid';
  end if;
  if public.venue_order_paid_out(v_order.id) then
    raise exception 'order_paid_out';
  end if;
  update public.venue_orders
  set status = 'cancelled', cancelled_at = coalesce(cancelled_at, now()), refund_reason = 'venue_refund',
      refund_cents = total_cents, refund_state = 'due'
  where id = v_order.id;
  return jsonb_build_object('order_id', v_order.id, 'refund_reason', 'venue_refund', 'refund_cents', v_order.total_cents);
end;
$$;

-- For cancel-order, refund-order, cancel-booking and run-payment-jobs: the
-- order refunds still to make at Stripe (of one order or booking, or all).
create function public.venue_order_refunds_due(p_order_id uuid default null, p_booking_id uuid default null)
returns table (order_id uuid, intent_id text, amount_cents integer)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.stripe_payment_intent_id, o.refund_cents from public.venue_orders o
  where o.refund_state = 'due'
    and (p_order_id is null or o.id = p_order_id)
    and (p_booking_id is null or o.booking_id = p_booking_id)
  order by o.cancelled_at, o.id
  limit 200;
$$;

-- Stripe refunded it: the refund in the ledger (the venue gives the items
-- back; Futty the rest of what went back), on a full refund Stripe's fee owed
-- by the venue, and the player told. False when already recorded.
create function public.venue_order_refunded(p_order_id uuid, p_refund_id text, p_amount_cents integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.venue_orders;
  v_venue_name text;
  v_body text;
  v_payable uuid;
begin
  select * into v_order from public.venue_orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.refund_state = 'done' then
    return false;
  end if;
  if v_order.refund_state is distinct from 'due' or p_amount_cents is distinct from v_order.refund_cents then
    raise exception 'amount_mismatch';
  end if;

  insert into public.money_ledger (booking_id, venue_order_id, kind, amount_cents, stripe_intent_id, stripe_id,
                                   venue_cents, futty_cents, reason)
  values (v_order.booking_id, v_order.id, 'refund', v_order.refund_cents, v_order.stripe_payment_intent_id, p_refund_id,
          -v_order.items_cents, v_order.items_cents - v_order.refund_cents,
          case v_order.refund_reason when 'free_hour' then 'order_free_hour'
                                     when 'cancel_fee' then 'order_cancel_fee'
                                     when 'booking_cancelled' then 'order_booking_cancelled'
                                     else 'order_refunded_by_venue' end);

  -- A full refund: Stripe keeps its fee, and the venue owes it.
  if v_order.refund_cents = v_order.total_cents and v_order.stripe_fee_cents > 0 then
    insert into public.venue_payables (venue_id, booking_id, venue_order_id, amount_cents, reason)
    values (v_order.venue_id, v_order.booking_id, v_order.id, v_order.stripe_fee_cents, 'venue_order_stripe_fee')
    on conflict do nothing
    returning id into v_payable;
    if v_payable is not null then
      insert into public.money_ledger (booking_id, venue_order_id, kind, amount_cents, ref, reason,
                                       venue_cents, futty_cents)
      values (v_order.booking_id, v_order.id, 'venue_payable', v_order.stripe_fee_cents,
              'venue-payable-order-' || v_order.id, 'venue_order_stripe_fee',
              -v_order.stripe_fee_cents, v_order.stripe_fee_cents);
    end if;
  end if;

  update public.venue_orders
  set refund_state = 'done', stripe_refund_id = p_refund_id, refunded_at = now(), refund_error = null
  where id = v_order.id;

  if v_order.profile_id is not null then
    select v.name into v_venue_name from public.venues v where v.id = v_order.venue_id;
    v_body := case v_order.refund_reason
      when 'free_hour' then format('%s for your order at %s is going back to your card.',
                                   public.money_format_euros(v_order.refund_cents), v_venue_name)
      when 'cancel_fee' then format('%s for your order at %s is going back to your card. The %s cancellation fee was kept.',
                                    public.money_format_euros(v_order.refund_cents), v_venue_name,
                                    public.money_format_euros(v_order.total_cents - v_order.refund_cents))
      when 'booking_cancelled' then format('You''re no longer in the game at %s, so your order''s %s is going back to your card.',
                                           v_venue_name, public.money_format_euros(v_order.refund_cents))
      else format('%s refunded your order: %s is going back to your card.',
                  v_venue_name, public.money_format_euros(v_order.refund_cents)) end;
    perform public.send_notification(v_order.profile_id, 'venue_order_refunded', jsonb_build_object(
      'title', 'Order refunded',
      'body', v_body,
      'orderId', v_order.id,
      'bookingId', v_order.booking_id,
      -- N4c-1a: the values the words are built from.
      'words', 'values', 'variant', v_order.refund_reason, 'venue', v_venue_name,
      'amount_cents', v_order.refund_cents, 'kept_cents', v_order.total_cents - v_order.refund_cents));
  end if;
  return true;
end;
$$;

-- Stripe refused the refund: tried again on the next run; the founders are
-- told after the third failure.
create function public.venue_order_refund_failed(p_order_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.venue_orders;
begin
  update public.venue_orders
  set refund_attempts = refund_attempts + 1, refund_error = left(p_error, 500)
  where id = p_order_id and refund_state = 'due'
  returning * into v_order;
  if v_order.refund_attempts >= 3
     and not exists (select 1 from public.admin_alerts a where a.kind = 'venue_order_refund_failing'
                     and a.details ->> 'venue_order_id' = p_order_id::text and a.resolved_at is null) then
    insert into public.admin_alerts (kind, booking_id, details)
    values ('venue_order_refund_failing', v_order.booking_id, jsonb_build_object(
      'venue_order_id', v_order.id, 'attempts', v_order.refund_attempts, 'error', left(p_error, 500)));
  end if;
end;
$$;

-- ---- 7. Staff ----------------------------------------------------------------------------------------

-- Staff mark an order done; the venue decides how it gets to the pitch.
create function public.venue_order_mark_done(p_order_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.venue_orders;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_order from public.venue_orders where id = p_order_id for update;
  if not found or not public.is_venue_staff(v_order.venue_id) then
    raise exception 'order_not_found';
  end if;
  if v_order.status <> 'paid' then
    raise exception 'order_not_paid';
  end if;
  if v_order.done_at is null then
    update public.venue_orders set done_at = now(), done_by = auth.uid() where id = v_order.id
    returning * into v_order;
  end if;
  return v_order.done_at;
end;
$$;

-- ---- 8. Reads for the screens (P3b) ------------------------------------------------------------------

-- The menu for a player in a booking: every active item, its price and the
-- alcohol flag, whether it can be ordered (not alcohol, priced), and whether
-- he can order now, before kickoff or after the match (reason: why not).
create function public.venue_order_menu_at(p_booking_id uuid, p_profile_id uuid, p_now timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_refusal text;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null or not exists (select 1 from public.booking_payment_shares s
                                         where s.booking_id = p_booking_id and s.profile_id = p_profile_id) then
    raise exception 'not_in_booking';
  end if;
  v_refusal := public.venue_order_refusal(v_booking, p_profile_id, null, p_now);
  return jsonb_build_object(
    'booking_id', v_booking.id,
    'venue_id', v_booking.venue_id,
    'venue_name', (select v.name from public.venues v where v.id = v_booking.venue_id),
    'can_order_before_kickoff', v_refusal is null and public.venue_order_window_open(v_booking, 'before_kickoff', p_now),
    'can_order_after_match', v_refusal is null and public.venue_order_window_open(v_booking, 'after_match', p_now),
    'reason', v_refusal,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id, 'name', i.name, 'category', i.category, 'description', i.description,
               'price_cents', i.price_cents, 'photo_path', i.photo_path, 'dietary_tags', to_jsonb(i.dietary_tags),
               'is_alcohol', i.is_alcohol, 'orderable', not i.is_alcohol and coalesce(i.price_cents, 0) > 0)
             order by i.category nulls last, i.sort_order, i.name)
      from public.venue_menu_items i where i.venue_id = v_booking.venue_id and i.active
    ), '[]'::jsonb));
end;
$$;

create function public.venue_order_menu(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  return public.venue_order_menu_at(p_booking_id, auth.uid(), now());
end;
$$;

-- A quote for a basket: the items, their total, the service fee, the total,
-- and the order's three cancellation moments if paid now (as for bookings).
-- Refuses as start_venue_order would.
create function public.venue_order_quote_at(p_booking_id uuid, p_profile_id uuid, p_timing text, p_items jsonb,
                                            p_now timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order jsonb := public.venue_order_prepare(p_profile_id, p_booking_id, p_timing, p_items, p_now);
  v_booking public.venue_bookings;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  return v_order || jsonb_build_object(
    'cancellation_moments', public.venue_order_moments(v_booking, p_now, (v_order ->> 'total_cents')::integer));
end;
$$;

create function public.venue_order_quote(p_booking_id uuid, p_timing text, p_items jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  return public.venue_order_quote_at(p_booking_id, auth.uid(), p_timing, p_items, now());
end;
$$;

-- One order as the screens show it.
create function public.venue_order_json(p_order public.venue_orders)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_order.id, 'booking_id', p_order.booking_id, 'venue_id', p_order.venue_id, 'timing', p_order.timing,
    'status', p_order.status, 'items_cents', p_order.items_cents, 'service_fee_cents', p_order.service_fee_cents,
    'total_cents', p_order.total_cents, 'created_at', p_order.created_at, 'paid_at', p_order.paid_at,
    'done_at', p_order.done_at, 'cancelled_at', p_order.cancelled_at, 'refund_reason', p_order.refund_reason,
    'refund_cents', p_order.refund_cents, 'refund_state', p_order.refund_state,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'price_cents', i.price_cents,
                                                           'quantity', i.quantity) order by i.name, i.id)
                       from public.venue_order_items i where i.order_id = p_order.id), '[]'::jsonb));
$$;

-- The calling player's orders for a booking (paid or cancelled), newest
-- first, a paid one with its cancellation moments.
create function public.my_venue_orders(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  return coalesce((
    select jsonb_agg(public.venue_order_json(o)
                     || jsonb_build_object('cancellation_moments',
                          case when o.status = 'paid' and o.done_at is null
                               then public.venue_order_moments(v_booking, o.paid_at, o.total_cents) end)
                     order by o.created_at desc, o.id)
    from public.venue_orders o
    where o.booking_id = p_booking_id and o.profile_id = auth.uid() and o.status in ('paid', 'cancelled')
  ), '[]'::jsonb);
end;
$$;

-- The venue's orders for a Cyprus day (its bookings' day), for its staff:
-- each with the player, the pitch and the time; new_count is the paid ones
-- not yet marked done.
create function public.venue_orders_for_day(p_venue_id uuid, p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;
  return jsonb_build_object(
    'day', p_day,
    'new_count', (select count(*) from public.venue_orders o join public.venue_bookings b on b.id = o.booking_id
                  where o.venue_id = p_venue_id and b.booking_day = p_day and o.status = 'paid' and o.done_at is null),
    'orders', coalesce((
      select jsonb_agg(public.venue_order_json(o) || jsonb_build_object(
               'player_name', public.profile_display_name(o.profile_id),
               'pitch', public.pitch_choice_label(array(select bp.pitch_id from public.booking_pitches bp
                                                        where bp.booking_id = b.id)),
               'start_time', to_char(b.start_time, 'HH24:MI'),
               'paid_out', public.venue_order_paid_out(o.id))
             order by b.start_time, o.paid_at, o.id)
      from public.venue_orders o join public.venue_bookings b on b.id = o.booking_id
      where o.venue_id = p_venue_id and b.booking_day = p_day and o.status in ('paid', 'cancelled')
    ), '[]'::jsonb));
end;
$$;

-- ---- 9. Re-created: payouts --------------------------------------------------------------------------

-- payout_sent: as in 20261207125223_pay_credit_refunds.sql, and (P3a) the order payable's ref.
create or replace function public.payout_sent(p_payout_id uuid, p_transfer_id text, p_amount_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.venue_payouts;
begin
  select * into v_payout from public.venue_payouts where id = p_payout_id for update;
  if v_payout.id is null then
    raise exception 'payout_not_found';
  end if;
  if v_payout.status <> 'pending' and v_payout.stripe_transfer_id = p_transfer_id then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if v_payout.status <> 'pending' then
    raise exception 'payout_not_pending';
  end if;
  if p_amount_cents is distinct from v_payout.amount_cents then
    raise exception 'amount_mismatch';
  end if;

  update public.venue_payouts
  set status = 'sent', stripe_transfer_id = p_transfer_id, sent_at = now(), attempts = attempts + 1, last_error = null,
      waiting_since = null
  where id = p_payout_id;
  insert into public.money_ledger (booking_id, credit_purchase_id, kind, amount_cents, stripe_id, ref, reason)
  values (v_payout.booking_id, v_payout.credit_purchase_id, 'payout', v_payout.amount_cents, p_transfer_id,
          'payout-' || v_payout.id, 'venue_payout')
  on conflict do nothing;

  update public.venue_payables vp set settled_at = now()
  where vp.settled_at is null
    and exists (select 1 from public.venue_payout_items i
                join public.money_ledger l on l.id = i.ledger_id
                where i.payout_id = p_payout_id and i.released_at is null and l.kind = 'venue_payable'
                  and l.ref in ('venue-payable-' || vp.share_id, 'venue-payable-debt-' || vp.debt_id, 'venue-app-fee-' || vp.booking_id,
                                'venue-payable-credit-' || vp.id,  -- C1
                                'venue-payable-order-' || vp.venue_order_id)  -- P3a
                  and (vp.reason = 'venue_app_fee') = (l.reason = 'venue_app_fee'));
  return jsonb_build_object('result', 'sent');
end;
$$;

-- payout_reversed: as in 20261207125223_pay_credit_refunds.sql, and (P3a) the order payable's ref.
create or replace function public.payout_reversed(
  p_transfer_id text,
  p_reversal_id text,
  p_amount_cents integer,
  p_reversed_total_cents integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.venue_payouts;
begin
  select * into v_payout from public.venue_payouts where stripe_transfer_id = p_transfer_id for update;
  if v_payout.id is null then
    return jsonb_build_object('result', 'unknown');
  end if;
  insert into public.money_ledger (booking_id, credit_purchase_id, kind, amount_cents, stripe_id, ref, reason)
  values (v_payout.booking_id, v_payout.credit_purchase_id, 'payout_reversed', p_amount_cents, p_reversal_id,
          'payout-reversal-' || p_reversal_id, 'venue_payout_reversed')
  on conflict do nothing;
  if not found then
    return jsonb_build_object('result', 'duplicate');
  end if;

  if p_reversed_total_cents >= v_payout.amount_cents and v_payout.status = 'sent' then
    update public.venue_payouts set status = 'reversed', reversed_at = now() where id = v_payout.id;
    update public.venue_payables vp set settled_at = null
    where exists (select 1 from public.venue_payout_items i
                  join public.money_ledger l on l.id = i.ledger_id
                  where i.payout_id = v_payout.id and i.released_at is null and l.kind = 'venue_payable'
                    and l.ref in ('venue-payable-' || vp.share_id, 'venue-payable-debt-' || vp.debt_id, 'venue-app-fee-' || vp.booking_id,
                                'venue-payable-credit-' || vp.id,  -- C1
                                'venue-payable-order-' || vp.venue_order_id)  -- P3a
                  and (vp.reason = 'venue_app_fee') = (l.reason = 'venue_app_fee'));
    update public.venue_payout_items set released_at = now() where payout_id = v_payout.id and released_at is null;
  end if;
  insert into public.admin_alerts (kind, booking_id, details)
  values ('payout_reversed', v_payout.booking_id, jsonb_build_object(
    'payout_id', v_payout.id, 'venue_id', v_payout.venue_id, 'transfer_id', p_transfer_id,
    'reversal_id', p_reversal_id, 'amount_cents', p_amount_cents, 'reversed_total_cents', p_reversed_total_cents,
    'credit_purchase_id', v_payout.credit_purchase_id));
  return jsonb_build_object('result', case when p_reversed_total_cents >= v_payout.amount_cents then 'reversed' else 'partial' end);
end;
$$;

-- payout_ready_at: as in 20261209120000_pay_la_rouleta.sql, and (P3a) not
-- while one of the booking's orders still has a refund to make.
create or replace function public.payout_ready_at(p_booking public.venue_bookings)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_at timestamptz;
begin
  if p_booking.id is null or p_booking.booking_type <> 'user_booking' then
    return null;
  end if;
  if exists (select 1 from public.booking_payment_shares s
             where s.booking_id = p_booking.id and s.status in ('authorized', 'refund_due'))
     or exists (select 1 from public.booking_cancellation_lines l
                where l.booking_id = p_booking.id and l.work = 'pending')
     -- P3a: an order refund still to make at Stripe.
     or exists (select 1 from public.venue_orders o
                where o.booking_id = p_booking.id and o.refund_state = 'due') then
    return null;
  end if;

  if p_booking.status = 'cancelled' then
    select max(c.cancelled_at) into v_at from public.booking_cancellations c where c.booking_id = p_booking.id;
    return coalesce(v_at, p_booking.created_at);
  end if;
  if p_booking.status <> 'confirmed' then
    return null;
  end if;

  -- B1c: a half pitch is ready once the match's collection time has passed,
  -- every side paying for myself is collected, and any odd cent is recorded.
  if p_booking.booking_kind = 'half' then
    v_at := public.booking_ends_at(p_booking.booking_day, p_booking.end_time) + public.rule_collection_delay();
    if now() < v_at
       or exists (select 1 from public.booking_sides s
                  where s.booking_id = p_booking.id and s.left_at is null
                    and s.payment_mode in ('each_pays_responsible', 'each_pays_own_spot')
                    and not exists (select 1 from public.booking_collections c
                                    where c.booking_id = p_booking.id and c.side = s.side and c.status = 'done'))
       or (p_booking.amount_cents % 2 = 1
           and not exists (select 1 from public.money_ledger l
                           where l.booking_id = p_booking.id and l.kind = 'transfer' and l.reason = 'odd_cent_absorbed')) then
      return null;
    end if;
    return greatest(v_at, (select max(c.done_at) from public.booking_collections c where c.booking_id = p_booking.id));
  end if;

  -- La Rouleta (P4a): ready once every team still in it is collected.
  if p_booking.booking_kind = 'la_rouleta' then
    v_at := public.booking_ends_at(p_booking.booking_day, p_booking.end_time) + public.rule_collection_delay();
    if now() < v_at
       or exists (select 1 from public.la_rouleta_teams t
                  where t.booking_id = p_booking.id and t.left_at is null
                    and not exists (select 1 from public.booking_collections c
                                    where c.booking_id = p_booking.id and c.side = t.slot::text and c.status = 'done')) then
      return null;
    end if;
    return greatest(v_at, (select max(c.done_at) from public.booking_collections c where c.booking_id = p_booking.id));
  end if;

  if p_booking.payment_mode in ('each_pays_responsible', 'each_pays_own_spot') then
    select c.done_at into v_at from public.booking_collections c
    where c.booking_id = p_booking.id and c.status = 'done';
    return v_at;
  end if;

  if p_booking.payment_mode = 'gipedo_pano' then
    if not exists (select 1 from public.gipedo_settlements g where g.booking_id = p_booking.id)
       or exists (select 1 from public.gipedo_settlements g where g.booking_id = p_booking.id and g.status = 'due') then
      return null;
    end if;
    select max(g.done_at) into v_at from public.gipedo_settlements g where g.booking_id = p_booking.id;
    return greatest(v_at, public.booking_ends_at(p_booking.booking_day, p_booking.end_time));
  end if;

  v_at := public.booking_ends_at(p_booking.booking_day, p_booking.end_time) + public.rule_collection_delay();
  return case when now() >= v_at then v_at end;
end;
$$;

-- ---- 10. Re-created: the menu's alcohol flag -----------------------------------------------------------

-- venue_media: as in 20261117191238_pay_venue_media.sql, and (P3a) each item's is_alcohol.
create or replace function public.venue_media(p_venue_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;

  return jsonb_build_object(
    'max_photos', public.venue_max_photos(),
    'photo_permission', (
      select jsonb_build_object('by', e.photo_permission_by, 'at', e.photo_permission_at)
      from public.venue_media_edits e where e.venue_id = p_venue_id and e.photo_permission_at is not null
    ),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'storage_path', p.storage_path, 'is_cover', p.n = 1) order by p.n)
      from (select ph.*, row_number() over (order by ph.sort_order, ph.storage_path) as n
            from public.venue_photos ph where ph.venue_id = p_venue_id and ph.pitch_id is null) p
    ), '[]'::jsonb),
    'amenities', coalesce((
      select jsonb_agg(jsonb_build_object('kind', a.kind, 'note', a.note) order by a.kind)
      from public.venue_amenities a where a.venue_id = p_venue_id
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id, 'name', i.name, 'category', i.category, 'description', i.description,
               'price_cents', i.price_cents, 'offer_price_cents', i.offer_price_cents,
               'is_post_match_offer', i.is_post_match_offer, 'offer_text', i.offer_text,
               'available_from', left(i.available_from::text, 5), 'available_to', left(i.available_to::text, 5),
               'available_weekdays', to_jsonb(i.available_weekdays), 'dietary_tags', to_jsonb(i.dietary_tags),
               'photo_path', i.photo_path, 'active', i.active, 'sort_order', i.sort_order,
               'is_alcohol', i.is_alcohol)  -- P3a
             order by i.category nulls last, i.sort_order, i.name)
      from public.venue_menu_items i where i.venue_id = p_venue_id
    ), '[]'::jsonb)
  );
end;
$$;

-- save_menu_item: as in 20261117191238_pay_venue_media.sql, and (P3a)
-- p_item.is_alcohol (true or false; left as it is when an edit doesn't send
-- it, so an older app build never clears it).
create or replace function public.save_menu_item(p_venue_id uuid, p_item_id uuid, p_item jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(p_item ->> 'name');
  v_category text := nullif(btrim(p_item ->> 'category'), '');
  v_description text := nullif(btrim(p_item ->> 'description'), '');
  v_price integer := public.venue_media_cents(p_item -> 'price_cents');
  v_offer boolean := coalesce(p_item -> 'is_post_match_offer' = 'true'::jsonb, false);
  v_offer_price integer;
  v_offer_text text;
  v_from text := nullif(p_item ->> 'available_from', '');
  v_to text := nullif(p_item ->> 'available_to', '');
  v_days smallint[];
  v_tags text[];
  v_active boolean := coalesce(p_item -> 'active' <> 'false'::jsonb, true);
  v_alcohol boolean;  -- P3a
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;
  if p_item_id is not null then
    select id into v_id from public.venue_menu_items where id = p_item_id and venue_id = p_venue_id for update;
    if v_id is null then
      raise exception 'item_not_found';
    end if;
  end if;

  if v_name is null or v_name = '' or char_length(v_name) > 60 then
    raise exception 'invalid_name';
  end if;
  if char_length(v_category) > 40 then
    raise exception 'invalid_category';
  end if;
  if char_length(v_description) > 200 then
    raise exception 'invalid_description';
  end if;
  if v_price is null then
    raise exception 'invalid_price';
  end if;
  if v_offer then
    if jsonb_typeof(p_item -> 'offer_price_cents') not in ('null') then
      v_offer_price := public.venue_media_cents(p_item -> 'offer_price_cents');
      if v_offer_price is null or v_offer_price >= v_price then
        raise exception 'invalid_offer_price';
      end if;
    end if;
    v_offer_text := nullif(btrim(p_item ->> 'offer_text'), '');
    if char_length(v_offer_text) > 120 then
      raise exception 'invalid_offer_text';
    end if;
  end if;
  if (v_from is null) <> (v_to is null)
     or (v_from is not null and (v_from !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or v_to !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
                                 or v_to <= v_from)) then
    raise exception 'invalid_window';
  end if;
  if jsonb_typeof(p_item -> 'available_weekdays') = 'array' then
    if exists (select 1 from jsonb_array_elements(p_item -> 'available_weekdays') d
               where jsonb_typeof(d) <> 'number' or d::text !~ '^[1-7]$') then
      raise exception 'invalid_weekdays';
    end if;
    select array_agg(distinct d::text::smallint order by d::text::smallint) into v_days
    from jsonb_array_elements(p_item -> 'available_weekdays') d;
  elsif jsonb_typeof(p_item -> 'available_weekdays') is not null and jsonb_typeof(p_item -> 'available_weekdays') <> 'null' then
    raise exception 'invalid_weekdays';
  end if;
  if jsonb_typeof(p_item -> 'dietary_tags') = 'array' then
    select array_agg(btrim(t)) into v_tags from jsonb_array_elements_text(p_item -> 'dietary_tags') t;
    if cardinality(v_tags) > 6 or exists (select 1 from unnest(v_tags) t where t = '' or char_length(t) > 20) then
      raise exception 'invalid_dietary_tags';
    end if;
  elsif jsonb_typeof(p_item -> 'dietary_tags') is not null and jsonb_typeof(p_item -> 'dietary_tags') <> 'null' then
    raise exception 'invalid_dietary_tags';
  end if;
  -- P3a: the alcohol flag, true or false.
  if p_item ? 'is_alcohol' then
    if jsonb_typeof(p_item -> 'is_alcohol') <> 'boolean' then
      raise exception 'invalid_alcohol';
    end if;
    v_alcohol := (p_item -> 'is_alcohol')::text::boolean;
  end if;

  if exists (select 1 from public.venue_menu_items
             where venue_id = p_venue_id and lower(name) = lower(v_name) and id is distinct from p_item_id) then
    raise exception 'item_name_taken';
  end if;

  if p_item_id is null then
    insert into public.venue_menu_items (venue_id, name, category, description, price_cents, offer_price_cents,
                                         is_post_match_offer, offer_text, available_from, available_to,
                                         available_weekdays, dietary_tags, active, sort_order,
                                         is_alcohol)  -- P3a
    values (p_venue_id, v_name, v_category, v_description, v_price, v_offer_price, v_offer, v_offer_text,
            v_from::time, v_to::time, v_days, v_tags, v_active,
            coalesce((select max(sort_order) + 1 from public.venue_menu_items where venue_id = p_venue_id), 0),
            coalesce(v_alcohol, false))  -- P3a
    returning id into v_id;
  else
    update public.venue_menu_items set
      name = v_name, category = v_category, description = v_description, price_cents = v_price,
      offer_price_cents = v_offer_price, is_post_match_offer = v_offer, offer_text = v_offer_text,
      available_from = v_from::time, available_to = v_to::time, available_weekdays = v_days,
      dietary_tags = v_tags, active = v_active,
      is_alcohol = coalesce(v_alcohol, is_alcohol)  -- P3a
    where id = p_item_id;
  end if;
  perform public.venue_media_touch(p_venue_id, 'menu');
  return v_id;
end;
$$;

-- ---- 11. Grants --------------------------------------------------------------------------------------

-- Pure: anyone may work out the fee.
revoke all on function public.order_service_fee_cents(integer) from public, anon;
grant execute on function public.order_service_fee_cents(integer) to authenticated, service_role;

-- Internal: the service role only.
revoke all on function public.venue_order_window_open(public.venue_bookings, text, timestamptz) from public, anon, authenticated;
revoke all on function public.venue_order_has_spot(uuid, uuid) from public, anon, authenticated;
revoke all on function public.venue_order_refusal(public.venue_bookings, uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.venue_order_lines(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.venue_order_prepare(uuid, uuid, text, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.venue_order_moments(public.venue_bookings, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.venue_order_cancel_refund(public.venue_orders, timestamptz) from public, anon, authenticated;
revoke all on function public.venue_orders_refund_in_full(uuid, uuid) from public, anon, authenticated;
revoke all on function public.venue_orders_booking_cancelled() from public, anon, authenticated;
revoke all on function public.venue_orders_spot_gone() from public, anon, authenticated;
revoke all on function public.start_venue_order(uuid, uuid, text, jsonb, integer, boolean, timestamptz) from public, anon, authenticated;
revoke all on function public.attach_venue_order_intent(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.venue_order_items_text(uuid) from public, anon, authenticated;
revoke all on function public.venue_order_notify_staff(public.venue_orders) from public, anon, authenticated;
revoke all on function public.venue_order_paid(text, integer, integer, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.venue_order_failed(text) from public, anon, authenticated;
revoke all on function public.venue_order_disputed(text, text, integer) from public, anon, authenticated;
revoke all on function public.venue_orders_to_expire() from public, anon, authenticated;
revoke all on function public.venue_order_expired(uuid) from public, anon, authenticated;
revoke all on function public.venue_order_cancel(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.venue_order_paid_out(uuid) from public, anon, authenticated;
revoke all on function public.venue_order_refund_by_venue(uuid, uuid) from public, anon, authenticated;
revoke all on function public.venue_order_refunds_due(uuid, uuid) from public, anon, authenticated;
revoke all on function public.venue_order_refunded(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.venue_order_refund_failed(uuid, text) from public, anon, authenticated;
revoke all on function public.venue_order_menu_at(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.venue_order_quote_at(uuid, uuid, text, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.venue_order_json(public.venue_orders) from public, anon, authenticated;
grant execute on function public.venue_order_window_open(public.venue_bookings, text, timestamptz) to service_role;
grant execute on function public.venue_order_has_spot(uuid, uuid) to service_role;
grant execute on function public.venue_order_refusal(public.venue_bookings, uuid, text, timestamptz) to service_role;
grant execute on function public.venue_order_lines(uuid, jsonb) to service_role;
grant execute on function public.venue_order_prepare(uuid, uuid, text, jsonb, timestamptz) to service_role;
grant execute on function public.venue_order_moments(public.venue_bookings, timestamptz, integer) to service_role;
grant execute on function public.venue_order_cancel_refund(public.venue_orders, timestamptz) to service_role;
grant execute on function public.venue_orders_refund_in_full(uuid, uuid) to service_role;
grant execute on function public.start_venue_order(uuid, uuid, text, jsonb, integer, boolean, timestamptz) to service_role;
grant execute on function public.attach_venue_order_intent(uuid, uuid, text) to service_role;
grant execute on function public.venue_order_items_text(uuid) to service_role;
grant execute on function public.venue_order_notify_staff(public.venue_orders) to service_role;
grant execute on function public.venue_order_paid(text, integer, integer, uuid, timestamptz) to service_role;
grant execute on function public.venue_order_failed(text) to service_role;
grant execute on function public.venue_order_disputed(text, text, integer) to service_role;
grant execute on function public.venue_orders_to_expire() to service_role;
grant execute on function public.venue_order_expired(uuid) to service_role;
grant execute on function public.venue_order_cancel(uuid, uuid, timestamptz) to service_role;
grant execute on function public.venue_order_paid_out(uuid) to service_role;
grant execute on function public.venue_order_refund_by_venue(uuid, uuid) to service_role;
grant execute on function public.venue_order_refunds_due(uuid, uuid) to service_role;
grant execute on function public.venue_order_refunded(uuid, text, integer) to service_role;
grant execute on function public.venue_order_refund_failed(uuid, text) to service_role;
grant execute on function public.venue_order_menu_at(uuid, uuid, timestamptz) to service_role;
grant execute on function public.venue_order_quote_at(uuid, uuid, text, jsonb, timestamptz) to service_role;
grant execute on function public.venue_order_json(public.venue_orders) to service_role;

-- The app's reads and staff's done (each checks the caller itself).
revoke all on function public.venue_order_menu(uuid) from public, anon;
revoke all on function public.venue_order_quote(uuid, text, jsonb) from public, anon;
revoke all on function public.my_venue_orders(uuid) from public, anon;
revoke all on function public.venue_orders_for_day(uuid, date) from public, anon;
revoke all on function public.venue_order_mark_done(uuid) from public, anon;
grant execute on function public.venue_order_menu(uuid) to authenticated, service_role;
grant execute on function public.venue_order_quote(uuid, text, jsonb) to authenticated, service_role;
grant execute on function public.my_venue_orders(uuid) to authenticated, service_role;
grant execute on function public.venue_orders_for_day(uuid, date) to authenticated, service_role;
grant execute on function public.venue_order_mark_done(uuid) to authenticated, service_role;
