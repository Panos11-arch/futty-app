-- R7b: adding credit (docs/specs/13-payments-bookings.md, "Credit pays the
-- service fee; adding credit", decided by Panos on 2 December, and "Venue
-- credit", "Debt", "Payouts").
--
--   * A player buys credit at one venue, €10 to €200 (app_rules), by card,
--     Apple Pay or Google Pay through Stripe. No service fee, no Premium
--     discount. It is spent only at that venue, never cashed out, and
--     expires credit_expiry_months (12) after it's bought.
--   * Every live venue that can receive payouts sells credit, except the
--     demo venue. A player who owes anything can't buy (player_in_debt).
--   * app_rules.credit_purchase_enabled is false until Panos turns it on; while
--     it's false, every purchase is refused. Never set it to true here.
--   * The credit is issued only by the verified webhook
--     (credit_purchase_paid), once. The money in is a capture owned by the
--     purchase whose split charges Stripe's real fee to the venue: €50 with
--     a €1.00 fee is €49.00 for the venue, paid as the purchase's own payout
--     in the next run (Panos, 5 December: a payout belongs to a booking or a
--     credit purchase, never both).
--   * A failed or cancelled payment marks the purchase failed; a purchase
--     not paid within 30 minutes expires (run-payment-jobs cancels its intent
--     first). Neither issues credit. A payment that succeeds anyway always
--     issues the credit: money is never taken without it.
--   * Refunds and disputes of a purchase are not handled here: the founders
--     get an alert, nothing else changes.
--
-- Functions re-created from their latest definitions, changing only what
-- this step needs (diffs in the PR): payout_rows, prepare_payouts,
-- payouts_due, payout_sent, payout_reversed, payout_errored, reconcile_money,
-- venue_payouts_overview, venue_payout_bookings, venue_payouts_export,
-- venue_credit_list, expire_venue_credits, payment_movements.

-- ---- 1. The rules ----------------------------------------------------------------------------

alter table public.app_rules
  add column credit_purchase_enabled boolean not null default false,
  add column credit_purchase_min_cents integer not null default 1000,
  add column credit_purchase_max_cents integer not null default 20000,
  add column credit_purchase_presets integer[] not null default '{1000,2000,5000,10000}';
alter table public.app_rules add constraint app_rules_credit_purchase_check check (
  credit_purchase_min_cents >= 1
  and credit_purchase_max_cents >= credit_purchase_min_cents
  and cardinality(credit_purchase_presets) between 1 and 6
  and array_position(credit_purchase_presets, null) is null
  and credit_purchase_min_cents <= all (credit_purchase_presets)
  and credit_purchase_max_cents >= all (credit_purchase_presets));
comment on column public.app_rules.credit_purchase_enabled is
  'R7b: players can add credit. False until the legal check (Panos); set by hand, never in a migration.';

-- ---- 2. Credit purchases -----------------------------------------------------------------------

create table public.credit_purchases (
  id uuid primary key default gen_random_uuid(),
  -- Kept when the player deletes their account: the money stays on the books.
  profile_id uuid references public.profiles (id) on delete set null,
  venue_id uuid not null references public.venues (id) on delete restrict,
  amount_cents integer not null constraint credit_purchases_amount_check check (amount_cents > 0),
  status text not null default 'started' constraint credit_purchases_status_check
    check (status in ('started', 'paid', 'failed', 'expired')),
  -- The Stripe mode of the key that started it (run-payouts pays it in the same mode).
  livemode boolean not null,
  stripe_payment_intent_id text unique,
  -- Stripe's real fee on the payment, from its balance transaction: the venue's.
  stripe_fee_cents integer constraint credit_purchases_fee_check
    check (stripe_fee_cents >= 0 and stripe_fee_cents <= amount_cents),
  credit_id uuid unique references public.venue_credits (id) on delete set null,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  failed_at timestamptz,
  expired_at timestamptz,
  constraint credit_purchases_paid_check
    check ((status = 'paid') = (paid_at is not null) and (status <> 'paid' or stripe_fee_cents is not null))
);
create index credit_purchases_profile_idx on public.credit_purchases (profile_id, created_at desc);
create index credit_purchases_venue_idx on public.credit_purchases (venue_id, created_at desc);
create index credit_purchases_started_idx on public.credit_purchases (created_at) where status = 'started';
comment on table public.credit_purchases is
  'R7b: credit a player bought at one venue. Written only by the service role (create-credit-purchase, stripe-webhook, run-payment-jobs).';

alter table public.credit_purchases enable row level security;
revoke all on public.credit_purchases from public, anon, authenticated;
grant select on public.credit_purchases to authenticated;
grant all on public.credit_purchases to service_role;
create policy "Players read their credit purchases" on public.credit_purchases
  for select to authenticated using (profile_id = auth.uid());

-- Bought credit: no booking, the purchase instead.
alter table public.venue_credits alter column source_booking_id drop not null;
alter table public.venue_credits add column credit_purchase_id uuid
  references public.credit_purchases (id) on delete restrict;
alter table public.venue_credits drop constraint venue_credits_source_check;
alter table public.venue_credits add constraint venue_credits_source_check
  check (source in ('player_cancelled', 'booking_cancelled', 'venue_cancelled', 'format_switch', 'purchased'));
alter table public.venue_credits add constraint venue_credits_purchase_check
  check ((source = 'purchased') = (credit_purchase_id is not null)
         and (source = 'purchased') = (source_booking_id is null));
create unique index venue_credits_one_per_purchase_idx on public.venue_credits (credit_purchase_id)
  where credit_purchase_id is not null;

-- ---- 3. The ledger and payouts: a third owner -------------------------------------------------

alter table public.money_ledger add column credit_purchase_id uuid
  references public.credit_purchases (id) on delete restrict;
alter table public.money_ledger drop constraint money_ledger_owner_check;
-- Exactly one owner: a booking, a tournament entry payment or a credit purchase.
alter table public.money_ledger add constraint money_ledger_owner_check
  check (num_nonnulls(booking_id, tournament_payment_id, credit_purchase_id) = 1);
-- A purchase's rows: the money in, the credit issued and expired, its payout.
alter table public.money_ledger add constraint money_ledger_credit_purchase_check
  check (credit_purchase_id is null
         or (kind in ('capture', 'credit_issued', 'credit_expired', 'payout', 'payout_reversed') and futty_cents = 0
             and share_id is null));
create index money_ledger_credit_purchase_idx on public.money_ledger (credit_purchase_id)
  where credit_purchase_id is not null;

alter table public.venue_payouts alter column booking_id drop not null;
alter table public.venue_payouts add column credit_purchase_id uuid references public.credit_purchases (id);
alter table public.venue_payouts add constraint venue_payouts_owner_check
  check (num_nonnulls(booking_id, credit_purchase_id) = 1);
alter table public.venue_payout_items alter column booking_id drop not null;
alter table public.venue_payout_items add column credit_purchase_id uuid references public.credit_purchases (id);
alter table public.venue_payout_items add constraint venue_payout_items_owner_check
  check (num_nonnulls(booking_id, credit_purchase_id) = 1);
create index venue_payout_items_purchase_idx on public.venue_payout_items (credit_purchase_id)
  where credit_purchase_id is not null;

alter table public.admin_alerts drop constraint admin_alerts_kind_check;
alter table public.admin_alerts add constraint admin_alerts_kind_check
  check (kind in ('capture_failing', 'cancellation_failing', 'hold_cancelled', 'collection_failing', 'match_sync_failed',
                  'payout_failing', 'payout_reversed', 'payout_missing', 'books_unbalanced', 'connect_deauthorized',
                  'minor_report', 'entry_refund_failing', 'entry_payment_orphan',
                  'credit_purchase_refunded', 'credit_purchase_disputed', 'credit_purchase_mismatch'));

-- ---- 4. Who sells credit, and starting a purchase ---------------------------------------------

-- A venue sells credit when it's live, not the demo venue, and can receive
-- payouts in the mode payouts run in (as the Payouts screen judges it).
create function public.venue_sells_credit(p_venue_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.venues v
    join public.venue_stripe_accounts a on a.venue_id = v.id
    where v.id = p_venue_id and v.is_live and not v.is_demo
      and public.venue_can_receive_payouts(v.id, coalesce(public.payouts_livemode(), a.livemode)));
$$;

-- For create-credit-purchase (service role), after it checked who's
-- calling: the rules, the amount, the venue (for the Stripe key's mode) and
-- the player's debts. Nothing here comes from the app but the venue and the
-- amount the player chose, both checked.
create function public.start_credit_purchase(p_profile_id uuid, p_venue_id uuid, p_amount_cents integer,
                                             p_livemode boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rules public.app_rules;
  v_venue public.venues;
  v_id uuid;
begin
  select * into v_rules from public.app_rules where id;
  if not v_rules.credit_purchase_enabled then
    raise exception 'credit_purchase_disabled';
  end if;
  if p_amount_cents is null or p_amount_cents < v_rules.credit_purchase_min_cents
     or p_amount_cents > v_rules.credit_purchase_max_cents then
    raise exception 'credit_amount_invalid';
  end if;
  select * into v_venue from public.venues where id = p_venue_id;
  if v_venue.id is null then
    raise exception 'venue_not_found';
  end if;
  if v_venue.is_demo or not public.venue_can_receive_payouts(p_venue_id, p_livemode) then
    raise exception 'venue_not_selling_credit';
  end if;
  if p_profile_id is null or public.profile_has_debt(p_profile_id) then
    raise exception 'player_in_debt';
  end if;
  insert into public.credit_purchases (profile_id, venue_id, amount_cents, livemode)
  values (p_profile_id, p_venue_id, p_amount_cents, p_livemode)
  returning id into v_id;
  return jsonb_build_object('purchase_id', v_id, 'amount_cents', p_amount_cents, 'venue_id', v_venue.id,
                            'venue_name', v_venue.name,
                            'stripe_customer_id', (select stripe_customer_id from public.profiles where id = p_profile_id));
end;
$$;

-- The PaymentIntent create-credit-purchase made for it (once).
create function public.attach_credit_purchase_intent(p_purchase_id uuid, p_profile_id uuid, p_intent_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
begin
  select * into v_purchase from public.credit_purchases where id = p_purchase_id for update;
  if not found or v_purchase.profile_id is distinct from p_profile_id then
    raise exception 'purchase_not_found';
  end if;
  if v_purchase.stripe_payment_intent_id = p_intent_id then
    return;
  end if;
  if v_purchase.status <> 'started' or v_purchase.stripe_payment_intent_id is not null then
    raise exception 'purchase_not_started';
  end if;
  update public.credit_purchases set stripe_payment_intent_id = p_intent_id where id = p_purchase_id;
end;
$$;

-- ---- 5. Paid, failed, expired ------------------------------------------------------------------

-- The verified webhook's payment_intent.succeeded (stripe-webhook): the
-- credit, once, expiring credit_expiry_months after now; the capture, with
-- Stripe's real fee charged to the venue; the credit issued. A second event
-- changes nothing. A failed or expired purchase still gets its credit (the
-- money was taken). A wrong amount, or no purchase: the founders are told.
create function public.credit_purchase_paid(p_intent_id text, p_amount_cents integer, p_stripe_fee_cents integer,
                                            p_purchase_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
  v_credit uuid;
  v_now timestamptz := now();
begin
  select * into v_purchase from public.credit_purchases where stripe_payment_intent_id = p_intent_id for update;
  if not found and p_purchase_id is not null then
    select * into v_purchase from public.credit_purchases
    where id = p_purchase_id and stripe_payment_intent_id is null
    for update;
    if found then
      update public.credit_purchases set stripe_payment_intent_id = p_intent_id where id = v_purchase.id;
      v_purchase.stripe_payment_intent_id := p_intent_id;
    end if;
  end if;
  if v_purchase.id is null then
    if not exists (select 1 from public.admin_alerts a where a.kind = 'credit_purchase_mismatch'
                   and a.details ->> 'intent_id' = p_intent_id and a.resolved_at is null) then
      insert into public.admin_alerts (kind, details)
      values ('credit_purchase_mismatch', jsonb_build_object('intent_id', p_intent_id, 'credit_purchase_id', p_purchase_id,
                                                             'amount_cents', p_amount_cents, 'problem', 'no_purchase'));
    end if;
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_purchase.status = 'paid' then
    return jsonb_build_object('result', 'duplicate', 'credit_id', v_purchase.credit_id);
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_stripe_fee_cents is null or p_stripe_fee_cents < 0
     or p_stripe_fee_cents > p_amount_cents then
    raise exception 'invalid_split';
  end if;
  if p_amount_cents <> v_purchase.amount_cents or v_purchase.profile_id is null then
    if not exists (select 1 from public.admin_alerts a where a.kind = 'credit_purchase_mismatch'
                   and a.details ->> 'credit_purchase_id' = v_purchase.id::text and a.resolved_at is null) then
      insert into public.admin_alerts (kind, details)
      values ('credit_purchase_mismatch', jsonb_build_object(
        'intent_id', p_intent_id, 'credit_purchase_id', v_purchase.id, 'venue_id', v_purchase.venue_id,
        'amount_cents', p_amount_cents, 'expected_cents', v_purchase.amount_cents,
        'problem', case when v_purchase.profile_id is null then 'player_deleted' else 'amount' end));
    end if;
    return jsonb_build_object('result', 'mismatch');
  end if;

  insert into public.money_ledger (credit_purchase_id, kind, amount_cents, stripe_intent_id, stripe_id,
                                   venue_cents, futty_cents, stripe_fee_cents, reason)
  values (v_purchase.id, 'capture', p_amount_cents, p_intent_id, p_intent_id,
          p_amount_cents - p_stripe_fee_cents, 0, p_stripe_fee_cents, 'credit_purchase')
  on conflict (kind, stripe_id) do nothing;

  insert into public.venue_credits (profile_id, venue_id, amount_cents, remaining_cents, source, source_booking_id,
                                    source_share_id, credit_purchase_id, issued_at, expires_at)
  values (v_purchase.profile_id, v_purchase.venue_id, p_amount_cents, p_amount_cents, 'purchased', null, null,
          v_purchase.id, v_now, v_now + public.rule_credit_expiry())
  returning id into v_credit;
  insert into public.money_ledger (credit_purchase_id, credit_id, kind, amount_cents, ref, reason,
                                   venue_cents, futty_cents, credit_cents)
  values (v_purchase.id, v_credit, 'credit_issued', p_amount_cents, 'credit-issued-' || v_credit, 'purchased',
          0, 0, p_amount_cents);

  update public.credit_purchases
  set status = 'paid', paid_at = v_now, stripe_fee_cents = p_stripe_fee_cents, credit_id = v_credit
  where id = v_purchase.id;
  return jsonb_build_object('result', 'paid', 'credit_id', v_credit);
end;
$$;

-- payment_intent.payment_failed or .canceled for a purchase.
create function public.credit_purchase_failed(p_intent_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
begin
  select * into v_purchase from public.credit_purchases where stripe_payment_intent_id = p_intent_id for update;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_purchase.status <> 'started' then
    return jsonb_build_object('result', 'ignored');
  end if;
  update public.credit_purchases set status = 'failed', failed_at = now() where id = v_purchase.id;
  return jsonb_build_object('result', 'failed');
end;
$$;

-- For run-payment-jobs: purchases started more than 30 minutes ago and not
-- paid (the step's rule). It cancels each intent, then marks it expired.
create function public.credit_purchases_to_expire()
returns table (purchase_id uuid, intent_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.stripe_payment_intent_id from public.credit_purchases p
  where p.status = 'started' and p.created_at < now() - interval '30 minutes'
  order by p.created_at, p.id
  limit 200;
$$;

create function public.credit_purchase_expired(p_purchase_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.credit_purchases set status = 'expired', expired_at = now()
  where id = p_purchase_id and status = 'started';
  return found;
end;
$$;

-- charge.refunded and charge.dispute.created on a purchase's payment: out
-- of scope for R7b, so only an alert (one open per purchase and kind).
-- False when the payment isn't a purchase's.
create function public.credit_purchase_money_alert(p_intent_id text, p_what text, p_details jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
  v_kind text := case p_what when 'refund' then 'credit_purchase_refunded'
                             when 'dispute' then 'credit_purchase_disputed' end;
begin
  if v_kind is null then
    raise exception 'invalid_alert';
  end if;
  select * into v_purchase from public.credit_purchases where stripe_payment_intent_id = p_intent_id;
  if not found then
    return false;
  end if;
  if not exists (select 1 from public.admin_alerts a where a.kind = v_kind
                 and a.details ->> 'credit_purchase_id' = v_purchase.id::text and a.resolved_at is null) then
    insert into public.admin_alerts (kind, details)
    values (v_kind, coalesce(p_details, '{}'::jsonb) || jsonb_build_object(
      'credit_purchase_id', v_purchase.id, 'intent_id', p_intent_id, 'venue_id', v_purchase.venue_id,
      'profile_id', v_purchase.profile_id, 'amount_cents', v_purchase.amount_cents, 'status', v_purchase.status));
  end if;
  return true;
end;
$$;

-- One purchase's books: venue + Futty + Stripe + refunds = taken; Futty has
-- no part. Credit is reported (issued less expired), as for bookings.
create function public.credit_purchase_balance(p_purchase_id uuid)
returns table (taken_cents integer, refunded_cents integer, venue_cents integer, futty_cents integer,
               stripe_fee_cents integer, credit_cents integer, balanced boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select t.taken, t.refunded, t.venue, t.futty, t.stripe, t.credit,
         t.futty = 0 and t.venue + t.futty + t.stripe + t.refunded = t.taken
  from (
    select coalesce(sum(l.amount_cents) filter (where l.kind = 'capture'), 0)::integer as taken,
           coalesce(sum(l.amount_cents) filter (where l.kind = 'refund'), 0)::integer as refunded,
           coalesce(sum(l.venue_cents), 0)::integer as venue,
           coalesce(sum(l.futty_cents), 0)::integer as futty,
           coalesce(sum(l.stripe_fee_cents), 0)::integer as stripe,
           coalesce(sum(l.credit_cents), 0)::integer as credit
    from public.money_ledger l
    where l.credit_purchase_id = p_purchase_id
  ) t;
$$;

-- ---- 6. What the app reads ---------------------------------------------------------------------

-- Add credit's rules for the signed-in player, from the server: on or off,
-- the limits, the presets, the expiry date of credit bought today (Cyprus
-- date), any debt, and (with a venue) whether it's the demo venue, whether
-- it sells credit and the player's credit there now.
create function public.credit_purchase_options(p_venue_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_rules public.app_rules;
  v_venue public.venues;
  v_owed integer;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_rules from public.app_rules where id;
  select coalesce(sum(d.amount_cents), 0)::integer into v_owed
  from public.venue_debts d where d.profile_id = v_me and d.settled_at is null;
  if p_venue_id is not null then
    select * into v_venue from public.venues where id = p_venue_id;
    if v_venue.id is null then
      raise exception 'venue_not_found';
    end if;
  end if;
  return jsonb_build_object(
    'enabled', v_rules.credit_purchase_enabled,
    'min_cents', v_rules.credit_purchase_min_cents,
    'max_cents', v_rules.credit_purchase_max_cents,
    'presets', to_jsonb(v_rules.credit_purchase_presets),
    'expires_on', ((now() + public.rule_credit_expiry()) at time zone 'Asia/Nicosia')::date,
    'in_debt', public.profile_has_debt(v_me),
    'owed_cents', v_owed,
    'venue', case when v_venue.id is null then 'null'::jsonb else jsonb_build_object(
      'venue_id', v_venue.id, 'venue_name', v_venue.name, 'is_demo', v_venue.is_demo,
      'sells_credit', public.venue_sells_credit(v_venue.id),
      'available_cents', (select coalesce(sum(c.remaining_cents), 0)::integer from public.venue_credits c
                          where c.profile_id = v_me and c.venue_id = v_venue.id
                            and c.expires_at > now() and c.remaining_cents > 0)) end);
end;
$$;

-- Add credit's venue picker: venues selling credit, those the player has
-- credit at first (most credit first), then by name; searched by name.
create function public.credit_purchase_venues(p_query text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('venue_id', x.id, 'venue_name', x.name, 'city', x.city,
                                        'available_cents', x.available_cents)
                     order by x.available_cents > 0 desc, x.available_cents desc, lower(x.name), x.id)
    from (
      select v.id, v.name, v.city,
             (select coalesce(sum(c.remaining_cents), 0)::integer from public.venue_credits c
              where c.profile_id = v_me and c.venue_id = v.id and c.expires_at > now() and c.remaining_cents > 0)
               as available_cents
      from public.venues v
      where v.is_live and not v.is_demo and public.venue_sells_credit(v.id)
        and (v_query is null
             or v.name ilike '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%')
      order by v.name, v.id
      limit 100
    ) x), '[]'::jsonb);
end;
$$;

-- One of the caller's purchases, for Add credit to wait for the webhook.
create function public.my_credit_purchase(p_purchase_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_purchase public.credit_purchases;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_purchase from public.credit_purchases where id = p_purchase_id and profile_id = v_me;
  if v_purchase.id is null then
    raise exception 'purchase_not_found';
  end if;
  return jsonb_build_object(
    'purchase_id', v_purchase.id, 'status', v_purchase.status, 'amount_cents', v_purchase.amount_cents,
    'venue_id', v_purchase.venue_id, 'venue_name', (select name from public.venues where id = v_purchase.venue_id),
    'credit_expires_at', (select c.expires_at from public.venue_credits c where c.id = v_purchase.credit_id),
    'available_cents', (select coalesce(sum(c.remaining_cents), 0)::integer from public.venue_credits c
                        where c.profile_id = v_me and c.venue_id = v_purchase.venue_id
                          and c.expires_at > now() and c.remaining_cents > 0));
end;
$$;

-- ---- 7. Payouts (re-created) -------------------------------------------------------------------

-- As in 20261116151505_pay_payouts_live.sql, and (R7b) a paid purchase's
-- rows too: ready when it's paid. Each row has its owner, a booking or a
-- purchase.
drop function public.payout_rows(uuid);
create function public.payout_rows(p_venue_id uuid)
returns table (ledger_id uuid, booking_id uuid, venue_cents integer, ready_at timestamptz, due_at timestamptz,
               credit_purchase_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with unpaid as (
    select l.id, l.booking_id, l.venue_cents, l.created_at
    from public.money_ledger l
    join public.venue_bookings b on b.id = l.booking_id
    join public.venues v on v.id = b.venue_id
    where b.venue_id = p_venue_id
      and v.payouts_from is not null and b.created_at >= v.payouts_from
      and l.kind not in ('cash_received', 'counter_paid', 'debt_cash_received', 'payout', 'payout_reversed')
      and l.venue_cents <> 0
      and not exists (select 1 from public.venue_payout_items i where i.ledger_id = l.id and i.released_at is null)
  ),
  ready as (
    select b.id, public.payout_ready_at(b) as ready_at
    from public.venue_bookings b
    where b.id in (select u.booking_id from unpaid u)
  ),
  bought as (
    select l.id, p.id as purchase_id, l.venue_cents, l.created_at, p.paid_at
    from public.money_ledger l
    join public.credit_purchases p on p.id = l.credit_purchase_id
    join public.venues v on v.id = p.venue_id
    where p.venue_id = p_venue_id and p.status = 'paid'
      and v.payouts_from is not null and p.created_at >= v.payouts_from
      and l.kind not in ('payout', 'payout_reversed')
      and l.venue_cents <> 0
      and not exists (select 1 from public.venue_payout_items i where i.ledger_id = l.id and i.released_at is null)
  )
  select u.id, u.booking_id, u.venue_cents, r.ready_at, greatest(r.ready_at, u.created_at), null::uuid
  from unpaid u
  join ready r on r.id = u.booking_id
  where r.ready_at is not null
  union all
  select b.id, null::uuid, b.venue_cents, b.paid_at, greatest(b.paid_at, b.created_at), b.purchase_id
  from bought b;
$$;

-- As in 20261205085622_pay_f1_fees.sql, and (R7b) grouped by owner: a
-- purchase is its own payout, like a booking.
create or replace function public.prepare_payouts(p_livemode boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run uuid;
  v_account public.venue_stripe_accounts;
  v_owner record;
  v_total integer;
  v_rows uuid[];
  v_payout uuid;
begin
  insert into public.payout_runs (livemode) values (p_livemode) returning id into v_run;

  -- F1: the venue's fee for each booking whose money is final, before its
  -- transfer is built (once per booking).
  perform public.record_venue_app_fee(b.id)
  from public.venue_bookings b
  join public.venues v on v.id = b.venue_id
  where b.booking_type = 'user_booking' and b.status = 'confirmed' and b.venue_fee_per_player_cents > 0
    and v.payouts_from is not null and b.created_at >= v.payouts_from
    and public.venue_can_receive_payouts(b.venue_id, p_livemode)
    and not exists (select 1 from public.venue_payables vp where vp.booking_id = b.id and vp.reason = 'venue_app_fee')
    and public.payout_ready_at(b) is not null;

  for v_account in
    select a.* from public.venue_stripe_accounts a
    where public.venue_can_receive_payouts(a.venue_id, p_livemode)
    order by a.venue_id
    for update skip locked
  loop
    v_total := 0;
    v_rows := '{}';
    for v_owner in
      select r.booking_id, r.credit_purchase_id, min(r.ready_at) as ready_at, sum(r.venue_cents)::integer as cents,
             array_agg(r.ledger_id) as ids
      from public.payout_rows(v_account.venue_id) r
      group by r.booking_id, r.credit_purchase_id
      order by sum(r.venue_cents) > 0, min(r.ready_at), r.booking_id, r.credit_purchase_id
    loop
      v_total := v_total + v_owner.cents;
      v_rows := v_rows || v_owner.ids;
      if v_owner.cents > 0 and v_total > 0 then
        insert into public.venue_payouts (venue_id, booking_id, credit_purchase_id, amount_cents, stripe_account_id)
        values (v_account.venue_id, v_owner.booking_id, v_owner.credit_purchase_id, v_total, v_account.stripe_account_id)
        returning id into v_payout;
        insert into public.venue_payout_items (payout_id, ledger_id, booking_id, credit_purchase_id, venue_cents)
        select v_payout, l.id, l.booking_id, l.credit_purchase_id, l.venue_cents
        from public.money_ledger l where l.id = any (v_rows);
        v_total := 0;
        v_rows := '{}';
      end if;
    end loop;
  end loop;
  return v_run;
end;
$$;

-- As in 20261116151505_pay_payouts_live.sql, and (R7b) the purchase a
-- payout is for (run-payouts puts it in the transfer's group and metadata).
drop function public.payouts_due(boolean);
create function public.payouts_due(p_livemode boolean)
returns table (payout_id uuid, venue_id uuid, booking_id uuid, amount_cents integer, stripe_account_id text,
               attempts integer, credit_purchase_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.venue_id, p.booking_id, p.amount_cents, p.stripe_account_id, p.attempts, p.credit_purchase_id
  from public.venue_payouts p
  join public.venue_stripe_accounts a on a.venue_id = p.venue_id and a.stripe_account_id = p.stripe_account_id
  where p.status = 'pending' and p.next_attempt_at <= now()
    and public.venue_can_receive_payouts(p.venue_id, p_livemode)
  order by p.created_at, p.id;
$$;

-- As in 20261205085622_pay_f1_fees.sql, and (R7b) the payout row's owner
-- is the payout's, a booking or a purchase.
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
                  and l.ref in ('venue-payable-' || vp.share_id, 'venue-payable-debt-' || vp.debt_id, 'venue-app-fee-' || vp.booking_id)
                  and (vp.reason = 'venue_app_fee') = (l.reason = 'venue_app_fee'));
  return jsonb_build_object('result', 'sent');
end;
$$;

-- As in 20261205085622_pay_f1_fees.sql, and (R7b) the reversal's owner is
-- the payout's; the founders' alert names the purchase.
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
                    and l.ref in ('venue-payable-' || vp.share_id, 'venue-payable-debt-' || vp.debt_id, 'venue-app-fee-' || vp.booking_id)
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

-- As in 20261116151505_pay_payouts_live.sql, and (R7b) the alert names the purchase.
create or replace function public.payout_errored(p_payout_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.venue_payouts;
begin
  update public.venue_payouts
  set attempts = attempts + 1, last_error = p_error, next_attempt_at = public.money_backoff_at(attempts + 1),
      waiting_since = null
  where id = p_payout_id and status = 'pending'
  returning * into v_payout;
  if v_payout.attempts = 3 then
    insert into public.admin_alerts (kind, booking_id, details)
    values ('payout_failing', v_payout.booking_id, jsonb_build_object(
      'payout_id', v_payout.id, 'venue_id', v_payout.venue_id, 'amount_cents', v_payout.amount_cents,
      'attempts', v_payout.attempts, 'last_error', p_error, 'credit_purchase_id', v_payout.credit_purchase_id));
  end if;
end;
$$;

-- As in 20261129120000_pay_s10b_tournament_entry.sql, and (R7b) each credit
-- purchase's books are checked, and a purchase never sent is missing too.
create or replace function public.reconcile_money()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_checked integer := 0;
  v_unbalanced integer := 0;
  v_missing integer := 0;
  v_entries integer := 0;
  v_entries_unbalanced integer := 0;
  v_purchases integer := 0;
  v_purchases_unbalanced integer := 0;
  v_booking uuid;
  v_payment uuid;
  v_balance record;
  v_last_run public.payout_runs;
  v_venue uuid;
  v_oldest public.venue_payouts;
begin
  for v_booking in select distinct l.booking_id from public.money_ledger l where l.booking_id is not null loop
    v_checked := v_checked + 1;
    select * into v_balance from public.money_balance(v_booking);
    if not v_balance.balanced then
      v_unbalanced := v_unbalanced + 1;
      if not exists (select 1 from public.admin_alerts a
                     where a.kind = 'books_unbalanced' and a.booking_id = v_booking and a.resolved_at is null) then
        insert into public.admin_alerts (kind, booking_id, details) values ('books_unbalanced', v_booking, to_jsonb(v_balance));
      end if;
    end if;
  end loop;

  for v_payment in select distinct l.tournament_payment_id from public.money_ledger l where l.tournament_payment_id is not null loop
    v_entries := v_entries + 1;
    select * into v_balance from public.tournament_entry_balance(v_payment);
    if not v_balance.balanced then
      v_entries_unbalanced := v_entries_unbalanced + 1;
      v_unbalanced := v_unbalanced + 1;
      if not exists (select 1 from public.admin_alerts a
                     where a.kind = 'books_unbalanced' and a.details ->> 'tournament_payment_id' = v_payment::text
                       and a.resolved_at is null) then
        insert into public.admin_alerts (kind, booking_id, details)
        values ('books_unbalanced', null, to_jsonb(v_balance) || jsonb_build_object('tournament_payment_id', v_payment));
      end if;
    end if;
  end loop;

  for v_payment in select distinct l.credit_purchase_id from public.money_ledger l where l.credit_purchase_id is not null loop
    v_purchases := v_purchases + 1;
    select * into v_balance from public.credit_purchase_balance(v_payment);
    if not v_balance.balanced then
      v_purchases_unbalanced := v_purchases_unbalanced + 1;
      v_unbalanced := v_unbalanced + 1;
      if not exists (select 1 from public.admin_alerts a
                     where a.kind = 'books_unbalanced' and a.details ->> 'credit_purchase_id' = v_payment::text
                       and a.resolved_at is null) then
        insert into public.admin_alerts (kind, booking_id, details)
        values ('books_unbalanced', null, to_jsonb(v_balance) || jsonb_build_object('credit_purchase_id', v_payment));
      end if;
    end if;
  end loop;

  select * into v_last_run from public.payout_runs r where r.finished_at is not null
  order by r.started_at desc, r.id limit 1;
  if v_last_run.id is not null then
    for v_venue in
      select a.venue_id from public.venue_stripe_accounts a
      where public.venue_can_receive_payouts(a.venue_id, coalesce(v_last_run.livemode, a.livemode))
    loop
      if (select coalesce(sum(r.venue_cents), 0) from public.payout_rows(v_venue) r where r.due_at < v_last_run.started_at) > 0 then
        for v_booking in
          select r.booking_id from public.payout_rows(v_venue) r
          where r.due_at < v_last_run.started_at and r.booking_id is not null
          group by r.booking_id having sum(r.venue_cents) > 0
        loop
          v_missing := v_missing + 1;
          if not exists (select 1 from public.admin_alerts a
                         where a.kind = 'payout_missing' and a.booking_id = v_booking and a.resolved_at is null) then
            insert into public.admin_alerts (kind, booking_id, details)
            values ('payout_missing', v_booking, jsonb_build_object('venue_id', v_venue,
              'unpaid_cents', (select sum(r.venue_cents) from public.payout_rows(v_venue) r where r.booking_id = v_booking)));
          end if;
        end loop;
        for v_payment in
          select r.credit_purchase_id from public.payout_rows(v_venue) r
          where r.due_at < v_last_run.started_at and r.credit_purchase_id is not null
          group by r.credit_purchase_id having sum(r.venue_cents) > 0
        loop
          v_missing := v_missing + 1;
          if not exists (select 1 from public.admin_alerts a
                         where a.kind = 'payout_missing' and a.details ->> 'credit_purchase_id' = v_payment::text
                           and a.resolved_at is null) then
            insert into public.admin_alerts (kind, booking_id, details)
            values ('payout_missing', null, jsonb_build_object('venue_id', v_venue, 'credit_purchase_id', v_payment,
              'unpaid_cents', (select sum(r.venue_cents) from public.payout_rows(v_venue) r
                               where r.credit_purchase_id = v_payment)));
          end if;
        end loop;
      end if;
    end loop;
  end if;

  select * into v_oldest from public.venue_payouts p
  where p.status = 'pending' and p.waiting_since is not null
  order by p.created_at, p.id limit 1;

  return jsonb_build_object(
    'checked', v_checked,
    'unbalanced', v_unbalanced,
    'tournament_entries_checked', v_entries,
    'tournament_entries_unbalanced', v_entries_unbalanced,
    'credit_purchases_checked', v_purchases,
    'credit_purchases_unbalanced', v_purchases_unbalanced,
    'missing_transfers', v_missing,
    'waiting_for_balance_cents', (select coalesce(sum(p.amount_cents), 0) from public.venue_payouts p
                                  where p.status = 'pending' and p.waiting_since is not null),
    'oldest_waiting', case when v_oldest.id is null then null else jsonb_build_object(
      'payout_id', v_oldest.id, 'venue_id', v_oldest.venue_id, 'booking_id', v_oldest.booking_id,
      'credit_purchase_id', v_oldest.credit_purchase_id,
      'amount_cents', v_oldest.amount_cents, 'created_at', v_oldest.created_at, 'waiting_since', v_oldest.waiting_since) end);
end;
$$;

-- ---- 8. The venue's screens and CSV (re-created) --------------------------------------------------

-- As in 20261116151505_pay_payouts_live.sql, and (R7b) a purchase's payout:
-- labelled "Credit bought by <player>", with how many purchases it covered.
create or replace function public.venue_payouts_overview(p_venue_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_venue public.venues;
  v_account public.venue_stripe_accounts;
  v_mode boolean;
  v_ready integer;
  v_status text;
begin
  select * into v_venue from public.venues where id = p_venue_id;
  if v_venue.id is null then
    raise exception 'venue_not_found';
  end if;
  if not public.is_venue_staff(p_venue_id, auth.uid()) then
    raise exception 'not_venue_staff';
  end if;
  select * into v_account from public.venue_stripe_accounts where venue_id = p_venue_id;
  v_mode := coalesce(public.payouts_livemode(), v_account.livemode);
  v_status := case
    when v_account.venue_id is null or v_account.livemode is distinct from v_mode then 'not_started'
    when v_account.deauthorized_at is not null then 'disconnected'
    when v_account.payouts_enabled then 'ready'
    when v_account.details_submitted and (v_account.requirements_due > 0 or v_account.disabled_reason is not null)
      then 'needs_information'
    else 'in_progress' end;
  select coalesce(sum(r.venue_cents), 0) into v_ready from public.payout_rows(p_venue_id) r;

  return jsonb_build_object(
    'account', jsonb_build_object('status', v_status, 'venue_live', v_venue.is_live,
                                  'requirements_due', coalesce(v_account.requirements_due, 0)),
    'payouts_from', v_venue.payouts_from,
    'can_receive', coalesce(public.venue_can_receive_payouts(p_venue_id, v_mode), false),
    'ready_cents', greatest(v_ready, 0),
    'owed_to_futty_cents', greatest(-v_ready, 0),
    'sending_cents', (select coalesce(sum(p.amount_cents), 0) from public.venue_payouts p
                      where p.venue_id = p_venue_id and p.status = 'pending'),
    'waiting_for_balance_cents', (select coalesce(sum(p.amount_cents), 0) from public.venue_payouts p
                                  where p.venue_id = p_venue_id and p.status = 'pending' and p.waiting_since is not null),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'booking_id', p.booking_id, 'credit_purchase_id', p.credit_purchase_id,
               'label', case when p.credit_purchase_id is not null
                             then 'Credit bought by ' || public.profile_display_name(cp.profile_id)
                             else public.booking_label(b) end,
               'amount_cents', p.amount_cents, 'status', p.status, 'created_at', p.created_at, 'sent_at', p.sent_at,
               'waiting', p.waiting_since is not null,
               'bookings', (select count(distinct i.booking_id) from public.venue_payout_items i where i.payout_id = p.id),
               'purchases', (select count(distinct i.credit_purchase_id) from public.venue_payout_items i
                             where i.payout_id = p.id))
             order by p.created_at desc, p.id)
      from (select * from public.venue_payouts where venue_id = p_venue_id order by created_at desc, id limit 50) p
      left join public.venue_bookings b on b.id = p.booking_id
      left join public.credit_purchases cp on cp.id = p.credit_purchase_id), '[]'::jsonb),
    -- Bookings with money in the app from before Futty payouts started here
    -- (all of them while payouts haven't started): never transferred.
    'before_payouts', coalesce((
      select jsonb_agg(jsonb_build_object('booking_id', x.id, 'label', x.label, 'venue_cents', x.cents)
                       order by x.created_at desc, x.id)
      from (select b.id, b.created_at, public.booking_label(b) as label, (select coalesce(sum(l.venue_cents), 0)::integer from public.money_ledger l
                         where l.booking_id = b.id
                           and l.kind not in ('cash_received', 'counter_paid', 'debt_cash_received', 'payout', 'payout_reversed')) as cents
            from public.venue_bookings b
            where b.venue_id = p_venue_id and (v_venue.payouts_from is null or b.created_at < v_venue.payouts_from)
              and exists (select 1 from public.money_ledger l where l.booking_id = b.id and l.venue_cents <> 0
                          and l.kind not in ('cash_received', 'counter_paid', 'debt_cash_received', 'payout', 'payout_reversed'))
            order by b.created_at desc, b.id limit 20) x), '[]'::jsonb));
end;
$$;

-- As in 20261116144010_pay_payouts_functions.sql, and (R7b) the credit
-- purchases a payout covered: the amount bought, Stripe's fee, the venue's
-- part and what this payout sent for it.
create or replace function public.venue_payout_bookings(p_venue_id uuid, p_payout_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payout public.venue_payouts;
begin
  if not public.is_venue_staff(p_venue_id, auth.uid()) then
    raise exception 'not_venue_staff';
  end if;
  select * into v_payout from public.venue_payouts where id = p_payout_id and venue_id = p_venue_id;
  if v_payout.id is null then
    raise exception 'payout_not_found';
  end if;
  return jsonb_build_object(
    'id', v_payout.id, 'amount_cents', v_payout.amount_cents, 'status', v_payout.status,
    'created_at', v_payout.created_at, 'sent_at', v_payout.sent_at,
    'bookings', coalesce((
      select jsonb_agg(public.booking_money_breakdown(x.booking_id) || jsonb_build_object('this_payout_cents', x.cents)
                       order by x.first_row)
      from (select i.booking_id, sum(i.venue_cents)::integer as cents, min(i.id::text) as first_row
            from public.venue_payout_items i where i.payout_id = p_payout_id and i.booking_id is not null
            group by i.booking_id) x), '[]'::jsonb),
    'purchases', coalesce((
      select jsonb_agg(jsonb_build_object(
               'credit_purchase_id', cp.id, 'name', public.profile_display_name(cp.profile_id),
               'paid_at', cp.paid_at, 'amount_cents', cp.amount_cents, 'stripe_fee_cents', cp.stripe_fee_cents,
               'venue_cents', cp.amount_cents - cp.stripe_fee_cents, 'this_payout_cents', x.cents)
             order by x.first_row)
      from (select i.credit_purchase_id, sum(i.venue_cents)::integer as cents, min(i.id::text) as first_row
            from public.venue_payout_items i where i.payout_id = p_payout_id and i.credit_purchase_id is not null
            group by i.credit_purchase_id) x
      join public.credit_purchases cp on cp.id = x.credit_purchase_id), '[]'::jsonb));
end;
$$;

-- As in 20261205085622_pay_f1_fees.sql, and (R7b) a row per credit purchase
-- in a payout too: no booking, the amount bought and Stripe's fee
-- (credit_purchase_id, purchase_cents, stripe_fee_cents; null on a booking's row).
create or replace function public.venue_payouts_export(p_venue_id uuid, p_period text, p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from date;
  v_to date;
  v_from_ts timestamptz;
  v_to_ts timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;
  select r.from_day, r.to_day into v_from, v_to from public.revenue_period(p_period, p_day) r;
  -- Cyprus midnight at the start of the first day, and after the last.
  v_from_ts := v_from::timestamp at time zone 'Asia/Nicosia';
  v_to_ts := (v_to + 1)::timestamp at time zone 'Asia/Nicosia';

  return (
    with payouts as (
      select p.id, p.status, p.amount_cents, p.stripe_transfer_id, p.sent_at,
             row_number() over (order by p.sent_at, p.id) as ord
      from public.venue_payouts p
      where p.venue_id = p_venue_id
        and p.status in ('sent', 'reversed')
        and p.sent_at >= v_from_ts and p.sent_at < v_to_ts
    ),
    booking_rows as (
      select p.id as payout_id,
             (p.sent_at at time zone 'Asia/Nicosia')::date as sent_on,
             to_char(p.sent_at at time zone 'Asia/Nicosia', 'HH24:MI') as sent_at,
             p.stripe_transfer_id,
             p.status,
             b.id as booking_id,
             b.booking_day,
             b.start_time,
             sum(i.venue_cents)::integer as venue_cents,
             -- F1: the venue's fee in that payout for that booking.
             coalesce(-sum(i.venue_cents) filter (where l.kind = 'venue_payable' and l.reason = 'venue_app_fee'), 0)::integer
               as app_fee_cents,
             max(vp.players) filter (where l.kind = 'venue_payable' and l.reason = 'venue_app_fee') as app_fee_players,
             null::uuid as credit_purchase_id,
             null::integer as purchase_cents,
             null::integer as stripe_fee_cents,
             p.ord as payout_ord,
             b.booking_day as sort_day,
             b.start_time as sort_time,
             b.id as sort_id
      from payouts p
      join public.venue_payout_items i on i.payout_id = p.id
      join public.venue_bookings b on b.id = i.booking_id
      join public.money_ledger l on l.id = i.ledger_id
      left join public.venue_payables vp on vp.booking_id = b.id and vp.reason = 'venue_app_fee'
      group by p.id, p.ord, p.sent_at, p.stripe_transfer_id, p.status, b.id, b.booking_day, b.start_time
    ),
    purchase_rows as (
      select p.id as payout_id,
             (p.sent_at at time zone 'Asia/Nicosia')::date as sent_on,
             to_char(p.sent_at at time zone 'Asia/Nicosia', 'HH24:MI') as sent_at,
             p.stripe_transfer_id,
             p.status,
             null::uuid as booking_id,
             null::date as booking_day,
             null::time as start_time,
             sum(i.venue_cents)::integer as venue_cents,
             0 as app_fee_cents,
             null::integer as app_fee_players,
             cp.id as credit_purchase_id,
             cp.amount_cents as purchase_cents,
             cp.stripe_fee_cents,
             p.ord as payout_ord,
             (cp.paid_at at time zone 'Asia/Nicosia')::date as sort_day,
             (cp.paid_at at time zone 'Asia/Nicosia')::time as sort_time,
             cp.id as sort_id
      from payouts p
      join public.venue_payout_items i on i.payout_id = p.id
      join public.credit_purchases cp on cp.id = i.credit_purchase_id
      group by p.id, p.ord, p.sent_at, p.stripe_transfer_id, p.status, cp.id, cp.amount_cents, cp.stripe_fee_cents, cp.paid_at
    ),
    rows as (
      select r.*, row_number() over (order by r.payout_ord, r.sort_day, r.sort_time, r.sort_id) as ord
      from (select * from booking_rows union all select * from purchase_rows) r
    )
    select jsonb_build_object(
      'period', p_period,
      'from', v_from,
      'to', v_to,
      'rows', coalesce((select jsonb_agg(to_jsonb(r) - 'ord' - 'payout_ord' - 'sort_day' - 'sort_time' - 'sort_id'
                                         order by r.ord) from rows r), '[]'::jsonb),
      'payouts', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'payout_id', p.id,
                 'status', p.status,
                 'amount_cents', p.amount_cents,
                 'rows', (select count(*) from rows r where r.payout_id = p.id)::integer)
               order by p.ord)
        from payouts p), '[]'::jsonb),
      'totals', jsonb_build_object(
        'sent_cents', (select coalesce(sum(p.amount_cents) filter (where p.status = 'sent'), 0) from payouts p)::integer,
        'reversed_cents', (select coalesce(sum(p.amount_cents) filter (where p.status = 'reversed'), 0) from payouts p)::integer,
        'rows', (select count(*) from rows)::integer))
  );
end;
$$;

-- As in 20261113235806_pay_dashboard_people.sql, and (R7b) each credit says
-- where it came from (bought, or a cancellation), how much it was and when.
create or replace function public.venue_credit_list(p_venue_id uuid)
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

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'profile_id', t.profile_id,
             'name', t.name,
             'available_cents', t.available_cents,
             'credits', t.credits)
           order by lower(t.name), t.profile_id)
    from (
      select c.profile_id, public.profile_display_name(c.profile_id) as name,
             sum(c.remaining_cents)::integer as available_cents,
             jsonb_agg(jsonb_build_object('credit_id', c.id, 'remaining_cents', c.remaining_cents,
                                          'expires_at', c.expires_at, 'source', c.source,
                                          'amount_cents', c.amount_cents, 'issued_at', c.issued_at)
                       order by c.expires_at, c.id) as credits
      from public.venue_credits c
      where c.venue_id = p_venue_id and c.expires_at > now() and c.remaining_cents > 0
      group by c.profile_id
    ) t), '[]'::jsonb);
end;
$$;

-- ---- 9. Credit (re-created) ----------------------------------------------------------------------

-- As in 20261110124905_pay_cancellations_fixes.sql, and (R7b) bought
-- credit's expiry is in its purchase's books (it has no booking).
create or replace function public.expire_venue_credits()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_credit public.venue_credits;
  v_count integer := 0;
  v_n integer;
begin
  for v_credit in
    select * from public.venue_credits where expires_at <= now() and remaining_cents > 0 for update skip locked
  loop
    select count(*) + 1 into v_n from public.money_ledger where credit_id = v_credit.id and kind = 'credit_expired';
    if v_credit.credit_purchase_id is null then
      perform public.record_ledger_entry(v_credit.source_booking_id, v_credit.source_share_id, v_credit.id,
        'credit_expired', v_credit.remaining_cents, format('credit-expired-%s-%s', v_credit.id, v_n), 'credit_expired',
        0, 0, -v_credit.remaining_cents);
    else
      insert into public.money_ledger (credit_purchase_id, credit_id, kind, amount_cents, ref, reason,
                                       venue_cents, futty_cents, credit_cents)
      values (v_credit.credit_purchase_id, v_credit.id, 'credit_expired', v_credit.remaining_cents,
              format('credit-expired-%s-%s', v_credit.id, v_n), 'credit_expired', 0, 0, -v_credit.remaining_cents)
      on conflict (kind, ref) where ref is not null do nothing;
    end if;
    update public.venue_credits set remaining_cents = 0, expired_at = now() where id = v_credit.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- As in 20261204074048_pay_r6_payments_read.sql, and (R7b) bought credit is
-- "Credit added" (kind credit_added, status added) under the Credit filter.
create or replace function public.payment_movements(p_profile uuid)
returns table (
  id text,
  kind text,
  at timestamptz,
  venue_id uuid,
  booking_id uuid,
  amount_cents integer,      -- signed: negative = the player paid, positive = came back
  method text,               -- card, credit, cash or null
  status text,
  counts boolean,            -- money (or credit) actually moved
  share_id uuid,
  intent_id text,            -- the card payment's intent, for its refunds
  extra jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with shares as (
    select s.*,
           case when s.pitch_cents is null and s.fee_cents is null then s.amount_cents
                when s.payment_method = 'cash' then coalesce(s.fee_cents, 0)
                else coalesce(s.pitch_cents, 0) + coalesce(s.fee_cents, 0) + s.credit_fee_cents - s.credit_cents
           end as card_cents
    from public.booking_payment_shares s
    where s.profile_id = p_profile
  ),
  my_credits as (
    select c.* from public.venue_credits c where c.profile_id = p_profile
  ),
  my_guarantees as (
    select g.* from public.booking_guarantees g where g.profile_id = p_profile
  ),
  paid as (
    -- Card payments: the share's own intent, held or taken.
    select 'share:' || s.id as id, 'share_card' as kind,
           coalesce(s.held_at, s.created_at) as at, null::uuid as venue_id, s.booking_id,
           -s.card_cents as amount_cents, 'card' as method, 'held' as status, false as counts,
           s.id as share_id, s.stripe_payment_intent_id as intent_id, '{}'::jsonb as extra
    from shares s
    where s.status = 'authorized' and s.card_cents > 0
    union all
    select 'share:' || s.id, 'share_card', coalesce(s.paid_at, l.created_at), null, s.booking_id,
           -l.amount_cents, 'card', 'paid', true, s.id, l.stripe_intent_id, '{}'::jsonb
    from shares s
    join public.money_ledger l
      on l.kind = 'capture' and l.share_id = s.id and l.stripe_intent_id = s.stripe_payment_intent_id
    where s.status <> 'authorized' and l.amount_cents > 0
    union all
    -- Paid before the ledger recorded captures.
    select 'share:' || s.id, 'share_card', coalesce(s.paid_at, s.created_at), null, s.booking_id,
           -s.card_cents, 'card', 'paid', true, s.id, s.stripe_payment_intent_id, '{}'::jsonb
    from shares s
    where s.status = 'paid' and s.card_cents > 0
      and not exists (select 1 from public.money_ledger l
                      where l.kind = 'capture' and l.share_id = s.id and l.stripe_intent_id = s.stripe_payment_intent_id)
    union all
    select 'cash_card:' || l.id, 'cash_card', l.created_at, null, s.booking_id,
           -l.amount_cents, 'card', 'paid', true, s.id, l.stripe_intent_id, '{}'::jsonb
    from shares s
    join public.money_ledger l on l.kind = 'capture' and l.share_id = s.id and l.reason = 'cash_paid_by_card'
    union all
    select 'top_up:' || i.id, 'top_up', coalesce(i.done_at, i.created_at), null, i.booking_id,
           -i.amount_cents, 'card', i.status, i.status = 'paid', i.share_id,
           case when i.status = 'paid' then i.stripe_payment_intent_id end,
           jsonb_build_object('joined_players', col.joined_players, 'capacity', b.capacity)
    from public.booking_collection_items i
    join public.booking_collections col on col.id = i.collection_id
    join public.venue_bookings b on b.id = i.booking_id
    where i.profile_id = p_profile and i.kind = 'top_up'
    union all
    select case when l.reason = 'collection_guarantee' then 'unpaid_spots:' else 'losers_pay:' end || l.id,
           case when l.reason = 'collection_guarantee' then 'unpaid_spots' else 'losers_pay' end,
           l.created_at, null, g.booking_id, -l.amount_cents, 'card', 'paid', true, null, l.stripe_intent_id,
           '{}'::jsonb
    from my_guarantees g
    join public.money_ledger l on l.kind = 'capture' and l.guarantee_id = g.id
    union all
    select 'debt:' || d.id, 'debt', coalesce(d.settled_at, d.created_at), d.venue_id, d.booking_id,
           -d.amount_cents,
           case when d.settled_at is null then null when d.settled_by = 'payment' then 'card' else 'cash' end,
           case when d.settled_at is null then 'owed' when d.settled_by = 'payment' then 'paid' else 'paid_at_venue' end,
           d.settled_at is not null, null, case when d.settled_by = 'payment' then d.paid_intent_id end,
           jsonb_build_object('reason', d.reason, 'owed_to', d.owed_to)
    from public.venue_debts d
    where d.profile_id = p_profile
    union all
    select 'other_half:' || o.id, 'other_half', coalesce(o.paid_at, o.created_at), null, o.booking_id,
           -o.amount_cents, 'card', 'paid', true, null, o.stripe_payment_intent_id, '{}'::jsonb
    from public.booking_other_half_payments o
    where o.profile_id = p_profile and o.status = 'paid'
    union all
    select 'cancellation_fee:' || f.id, 'cancellation_fee', coalesce(f.paid_at, f.created_at), null, f.booking_id,
           -f.amount_cents, 'card', 'paid', true, null, f.paid_intent_id, '{}'::jsonb
    from public.booking_cancellation_fees f
    where f.profile_id = p_profile and f.status = 'paid'
      and not exists (select 1 from public.venue_debts d where d.cancellation_fee_id = f.id)
  ),
  credit as (
    select 'credit_spent:' || sp.id as id, 'credit_spent' as kind, coalesce(sp.spent_at, sp.created_at) as at,
           c.venue_id, sp.booking_id, -sp.amount_cents as amount_cents, 'credit' as method,
           case when sp.status = 'reserved' then 'reserved' else 'spent' end as status,
           sp.status <> 'reserved' as counts, sp.share_id, null::text as intent_id, '{}'::jsonb as extra
    from public.venue_credit_spends sp
    join my_credits c on c.id = sp.credit_id
    where sp.status in ('reserved', 'spent') or (sp.status = 'returned' and sp.spent_at is not null)
    union all
    select 'credit_returned:' || sp.id, 'credit_returned', coalesce(sp.returned_at, sp.created_at), c.venue_id,
           sp.booking_id, sp.amount_cents, 'credit', 'returned', true, sp.share_id, null, '{}'::jsonb
    from public.venue_credit_spends sp
    join my_credits c on c.id = sp.credit_id
    where sp.status = 'returned' and sp.spent_at is not null
    union all
    select case when c.source = 'purchased' then 'credit_added:' else 'credit_issued:' end || c.id,
           case when c.source = 'purchased' then 'credit_added' else 'credit_issued' end,
           c.issued_at, c.venue_id, c.source_booking_id,
           c.amount_cents, 'credit', case when c.source = 'purchased' then 'added' else 'issued' end, true,
           c.source_share_id, null,
           jsonb_build_object('source', c.source)
    from my_credits c
    union all
    select 'credit_expired:' || l.id, 'credit_expired', l.created_at, c.venue_id, null,
           -l.amount_cents, 'credit', 'expired', true, null, null, '{}'::jsonb
    from my_credits c
    join public.money_ledger l on l.kind = 'credit_expired' and l.credit_id = c.id
  ),
  refunds as (
    -- Refunds on a counted card payment's intent: the money came back.
    select 'refund:' || l.id as id, 'refund' as kind, l.created_at as at, null::uuid as venue_id, p.booking_id,
           l.amount_cents as amount_cents, 'card' as method, 'refunded' as status, true as counts,
           p.share_id, l.stripe_intent_id as intent_id, '{}'::jsonb as extra
    from (select distinct on (intent_id) * from paid where counts and intent_id is not null order by intent_id, id) p
    join public.money_ledger l on l.kind = 'refund' and l.stripe_intent_id = p.intent_id
  ),
  cash as (
    -- Cash ticked at the venue, less any the venue handed back.
    select 'cash:' || s.id as id, 'cash' as kind, max(l.created_at) as at, null::uuid as venue_id, s.booking_id,
           -sum(l.venue_cents)::integer as amount_cents, 'cash' as method, 'paid' as status, true as counts,
           s.id as share_id, null::text as intent_id, '{}'::jsonb as extra
    from shares s
    join public.money_ledger l on l.kind = 'cash_received' and l.share_id = s.id
    group by s.id, s.booking_id
    having sum(l.venue_cents) > 0
  ),
  everything as (
    select * from paid union all select * from credit union all select * from refunds union all select * from cash
  )
  select e.id, e.kind, e.at, coalesce(e.venue_id, b.venue_id), e.booking_id, e.amount_cents, e.method, e.status,
         e.counts, e.share_id, e.intent_id, e.extra
  from everything e
  left join public.venue_bookings b on b.id = e.booking_id;
$$;

-- ---- 10. Grants -----------------------------------------------------------------------------------

revoke all on function public.venue_sells_credit(uuid) from public, anon, authenticated;
revoke all on function public.start_credit_purchase(uuid, uuid, integer, boolean) from public, anon, authenticated;
revoke all on function public.attach_credit_purchase_intent(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.credit_purchase_paid(text, integer, integer, uuid) from public, anon, authenticated;
revoke all on function public.credit_purchase_failed(text) from public, anon, authenticated;
revoke all on function public.credit_purchases_to_expire() from public, anon, authenticated;
revoke all on function public.credit_purchase_expired(uuid) from public, anon, authenticated;
revoke all on function public.credit_purchase_money_alert(text, text, jsonb) from public, anon, authenticated;
revoke all on function public.credit_purchase_balance(uuid) from public, anon, authenticated;
revoke all on function public.payout_rows(uuid) from public, anon, authenticated;
revoke all on function public.payouts_due(boolean) from public, anon, authenticated;
grant execute on function public.venue_sells_credit(uuid) to service_role;
grant execute on function public.start_credit_purchase(uuid, uuid, integer, boolean) to service_role;
grant execute on function public.attach_credit_purchase_intent(uuid, uuid, text) to service_role;
grant execute on function public.credit_purchase_paid(text, integer, integer, uuid) to service_role;
grant execute on function public.credit_purchase_failed(text) to service_role;
grant execute on function public.credit_purchases_to_expire() to service_role;
grant execute on function public.credit_purchase_expired(uuid) to service_role;
grant execute on function public.credit_purchase_money_alert(text, text, jsonb) to service_role;
grant execute on function public.credit_purchase_balance(uuid) to service_role;
grant execute on function public.payout_rows(uuid) to service_role;
grant execute on function public.payouts_due(boolean) to service_role;

revoke all on function public.credit_purchase_options(uuid) from public, anon;
revoke all on function public.credit_purchase_venues(text) from public, anon;
revoke all on function public.my_credit_purchase(uuid) from public, anon;
grant execute on function public.credit_purchase_options(uuid) to authenticated, service_role;
grant execute on function public.credit_purchase_venues(text) to authenticated, service_role;
grant execute on function public.my_credit_purchase(uuid) to authenticated, service_role;
