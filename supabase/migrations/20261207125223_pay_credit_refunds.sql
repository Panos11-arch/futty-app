-- C1: refunds and disputes on bought credit (docs/specs/13-payments-bookings.md,
-- "Refunds and disputes on bought credit", decided by Panos, 7 December).
-- Until now (R7b) a refund or dispute of a credit purchase only raised an
-- admin alert. Now:
--
--   * A refund (charge.refunded; Futty refunds in the Stripe dashboard).
--     Stripe sends the total refunded so far; only what is new since the
--     last refund applied (credit_purchases.refunded_cents) is applied, so a
--     repeated or older event changes nothing. The purchase's credit loses
--     the new amount, up to what is left of it (unspent; credit set aside for
--     a payment in progress counts as spent). What couldn't be taken back is
--     an admin alert and sits on Futty's side (unrecovered_cents) until the
--     founders settle it by hand: the ledger records the real Stripe refund.
--   * The venue pays back what was taken back. Paid out already (its payout
--     sent or pending): a venue payable (credit_purchase_refunded) off its
--     next payout. Not paid out yet: the payout still to come is reduced; if
--     that leaves Stripe's fee (a full refund), the fee is owed as its own
--     payable (credit_purchase_stripe_fee), so the venue ends at -€1.00 as
--     when paid out (Panos, 7 December).
--   * A dispute opens (charge.dispute.created): the credit's unspent part is
--     frozen (venue_credits.frozen_at). Frozen credit can't be spent and
--     doesn't expire. Credit set aside for a payment in progress stays set
--     aside; if it comes back, it comes back frozen (my call, approved).
--   * A dispute ends (charge.dispute.closed): won (or an inquiry closed), the
--     credit is unfrozen and its expiry moves later by exactly the time it
--     was frozen (Panos, 7 December); lost, the disputed amount is handled
--     as a refund (the venue's part as credit_dispute_lost) and Stripe's
--     dispute fee, read from the dispute's balance transactions, is owed by
--     the venue (credit_dispute_fee).
--   * Every step is a ledger row with its reason; credit_purchase_balance
--     checks that the purchase still balances (money and credit).
--   * The player and the venue's staff are told, always sent, the server
--     writing the amounts: what was actually taken back; nothing taken back
--     sends nothing (Panos, 7 December).
--
-- Functions re-created from their latest definitions, changing only what C1
-- needs (marked C1; diffs in the PR): reserve_share_credit,
-- venue_credit_available_cents, share_payment_plan, booking_quote_modes,
-- my_credit, my_payments_overview, credit_purchase_options,
-- credit_purchase_venues, my_credit_purchase, expire_venue_credits,
-- payment_movements, payout_sent, payout_reversed,
-- credit_purchase_money_alert, venue_payouts_overview; credit_purchase_balance
-- is dropped and re-created (more columns).

-- ---- 1. Tables ----------------------------------------------------------------------------------

alter table public.credit_purchases
  -- Stripe's total refunded on the purchase's charge that has been applied.
  add column refunded_cents integer not null default 0 constraint credit_purchases_refunded_check
    check (refunded_cents >= 0 and refunded_cents <= amount_cents),
  -- Credit taken back by refunds and a lost dispute.
  add column taken_back_cents integer not null default 0 constraint credit_purchases_taken_back_check
    check (taken_back_cents >= 0 and taken_back_cents <= amount_cents),
  -- Refunded (or lost in a dispute) but already spent: on Futty's side until
  -- the founders settle it by hand.
  add column unrecovered_cents integer not null default 0 constraint credit_purchases_unrecovered_check
    check (unrecovered_cents >= 0),
  -- The card dispute on the purchase's charge (Stripe allows one per charge).
  add column dispute_id text,
  add column dispute_status text constraint credit_purchases_dispute_status_check
    check (dispute_status in ('open', 'won', 'lost')),
  add column dispute_amount_cents integer constraint credit_purchases_dispute_amount_check
    check (dispute_amount_cents > 0),
  add column dispute_fee_cents integer constraint credit_purchases_dispute_fee_check check (dispute_fee_cents >= 0),
  add column dispute_opened_at timestamptz,
  add column dispute_closed_at timestamptz,
  add constraint credit_purchases_dispute_check
    check ((dispute_id is null) = (dispute_status is null)
           and (dispute_status = 'lost') = (dispute_fee_cents is not null)
           and (dispute_status in ('won', 'lost')) = (dispute_closed_at is not null));

-- Frozen while a card dispute on its purchase is open: can't be spent and
-- doesn't expire.
alter table public.venue_credits add column frozen_at timestamptz;
comment on column public.venue_credits.frozen_at is
  'C1: set while a card dispute on the credit''s purchase is open; the credit can''t be spent and doesn''t expire.';

-- What a venue owes back for credit bought there: owned by the purchase.
alter table public.venue_payables alter column booking_id drop not null;
alter table public.venue_payables add column credit_purchase_id uuid
  references public.credit_purchases (id) on delete restrict;
alter table public.venue_payables drop constraint venue_payables_reason_check;
alter table public.venue_payables add constraint venue_payables_reason_check
  check (reason in ('venue_cancelled_stripe_fee', 'venue_settled_debt_fee', 'venue_app_fee',
                    'credit_purchase_refunded', 'credit_purchase_stripe_fee', 'credit_dispute_lost',
                    'credit_dispute_fee'));
alter table public.venue_payables add constraint venue_payables_owner_check
  check (num_nonnulls(booking_id, credit_purchase_id) = 1
         and (credit_purchase_id is not null) = (reason in ('credit_purchase_refunded', 'credit_purchase_stripe_fee',
                                                            'credit_dispute_lost', 'credit_dispute_fee')));
create index venue_payables_purchase_idx on public.venue_payables (credit_purchase_id)
  where credit_purchase_id is not null;

-- ---- 2. The ledger ------------------------------------------------------------------------------

-- New kinds, on a credit purchase only:
--   purchase_refund    money back to the card: a refund (stripe_id
--                      <charge>:refunded:<total>) or a lost dispute (the
--                      dispute's id). The venue's part (a payout not yet
--                      sent is reduced) and Futty's (what a payable doesn't
--                      cover: unrecovered).
--   credit_taken_back  the purchase's credit taken back (credit -X)
--   credit_frozen      the credit frozen by a dispute (moves nothing)
--   credit_released    the credit unfrozen when the dispute ends (moves nothing)
--   dispute_fee        Stripe's dispute fee, paid by Futty; the venue owes it
--                      (venue_payable)
alter table public.money_ledger drop constraint money_ledger_kind_check;
alter table public.money_ledger add constraint money_ledger_kind_check check (kind in (
  'hold', 'capture', 'cancel', 'refund', 'credit_issued', 'credit_returned', 'credit_spent', 'credit_expired',
  'venue_payable', 'transfer', 'debt_created', 'debt_settled', 'cash_received', 'counter_paid',
  'debt_cash_received', 'payout', 'payout_reversed', 'venue_payable_cancelled',
  'purchase_refund', 'credit_taken_back', 'credit_frozen', 'credit_released', 'dispute_fee'));

-- As in 20261202222121_pay_r7a_credit_pays_fee.sql, and (C1) the new kinds.
alter table public.money_ledger drop constraint money_ledger_split_check;
alter table public.money_ledger add constraint money_ledger_split_check check (
  (kind in ('hold', 'cancel') and stripe_intent_id is not null and stripe_id = stripe_intent_id and ref is null
     and venue_cents = 0 and futty_cents = 0 and stripe_fee_cents = 0 and credit_cents = 0)
  or (kind = 'capture' and stripe_intent_id is not null and stripe_id = stripe_intent_id and ref is null
     and venue_cents >= 0 and stripe_fee_cents >= 0 and credit_cents = 0
     and venue_cents + futty_cents + stripe_fee_cents = amount_cents)
  or (kind = 'refund' and stripe_intent_id is not null and stripe_id is not null and ref is null
     and venue_cents <= 0 and stripe_fee_cents = 0 and credit_cents = 0 and venue_cents + futty_cents = -amount_cents)
  or (kind in ('credit_issued', 'credit_returned') and ref is not null and stripe_id is null
     and credit_cents = amount_cents and venue_cents = 0 and futty_cents = 0 and stripe_fee_cents = 0)
  or (kind in ('credit_spent', 'credit_expired') and ref is not null and stripe_id is null
     and credit_cents = -amount_cents and venue_cents = 0 and futty_cents = 0 and stripe_fee_cents = 0)
  or (kind = 'venue_payable' and ref is not null and stripe_id is null
     and venue_cents = -amount_cents and futty_cents = amount_cents and credit_cents = 0 and stripe_fee_cents = 0)
  or (kind = 'venue_payable_cancelled' and ref is not null and stripe_id is null and amount_cents > 0
     and venue_cents = amount_cents and futty_cents = -amount_cents and credit_cents = 0 and stripe_fee_cents = 0)
  or (kind = 'transfer' and ref is not null and stripe_id is null and amount_cents > 0
     and venue_cents + futty_cents = 0 and abs(futty_cents) = amount_cents and credit_cents = 0 and stripe_fee_cents = 0)
  or (kind in ('debt_created', 'debt_settled') and ref is not null and stripe_id is null and debt_id is not null
     and amount_cents > 0 and venue_cents = 0 and futty_cents = 0 and credit_cents = 0 and stripe_fee_cents = 0)
  or (kind = 'cash_received' and ref is not null and stripe_id is null and stripe_intent_id is null
     and share_id is not null and amount_cents > 0
     and abs(venue_cents) = amount_cents and futty_cents = 0 and credit_cents = 0 and stripe_fee_cents = 0)
  or (kind = 'counter_paid' and ref is not null and stripe_id is null and stripe_intent_id is null
     and share_id is null and amount_cents > 0
     and abs(venue_cents) = amount_cents and futty_cents = 0 and credit_cents = 0 and stripe_fee_cents = 0)
  or (kind = 'debt_cash_received' and ref is not null and stripe_id is null and stripe_intent_id is null
     and share_id is null and debt_id is not null and amount_cents > 0
     and venue_cents = amount_cents and futty_cents = 0 and credit_cents = 0 and stripe_fee_cents = 0)
  or (kind = 'payout' and ref is not null and stripe_id like 'tr\_%' and stripe_intent_id is null
     and share_id is null and amount_cents > 0
     and venue_cents = 0 and futty_cents = 0 and credit_cents = 0 and stripe_fee_cents = 0)
  or (kind = 'payout_reversed' and ref is not null and stripe_id like 'trr\_%' and stripe_intent_id is null
     and share_id is null and amount_cents > 0
     and venue_cents = 0 and futty_cents = 0 and credit_cents = 0 and stripe_fee_cents = 0)
  or (kind = 'purchase_refund' and stripe_intent_id is not null and stripe_id is not null and ref is null
     and amount_cents > 0 and venue_cents <= 0 and stripe_fee_cents = 0 and credit_cents = 0
     and venue_cents + futty_cents = -amount_cents)
  or (kind = 'credit_taken_back' and ref is not null and stripe_id is null and amount_cents > 0
     and credit_cents = -amount_cents and venue_cents = 0 and futty_cents = 0 and stripe_fee_cents = 0)
  or (kind in ('credit_frozen', 'credit_released') and ref is not null and stripe_id is null
     and credit_cents = 0 and venue_cents = 0 and futty_cents = 0 and stripe_fee_cents = 0)
  or (kind = 'dispute_fee' and stripe_intent_id is not null and stripe_id is not null and ref is null
     and amount_cents > 0 and stripe_fee_cents = amount_cents and futty_cents = -amount_cents
     and venue_cents = 0 and credit_cents = 0)
);

-- As in 20261205145932_pay_r7b_add_credit.sql, and (C1) a purchase's
-- refunds, credit taken back, frozen and released, its dispute fee and what
-- the venue owes back. Futty has a part only in those that move money back.
alter table public.money_ledger drop constraint money_ledger_credit_purchase_check;
alter table public.money_ledger add constraint money_ledger_credit_purchase_check
  check (credit_purchase_id is null
         or (share_id is null
             and ((kind in ('capture', 'credit_issued', 'credit_expired', 'payout', 'payout_reversed',
                            'credit_taken_back', 'credit_frozen', 'credit_released') and futty_cents = 0)
                  or kind in ('purchase_refund', 'venue_payable', 'dispute_fee'))));
alter table public.money_ledger add constraint money_ledger_purchase_kinds_check
  check (kind not in ('purchase_refund', 'credit_taken_back', 'credit_frozen', 'credit_released', 'dispute_fee')
         or credit_purchase_id is not null);

-- ---- 3. Notifications ---------------------------------------------------------------------------

-- Money notices: always sent (Panos, 7 December, for the venue's two too).
insert into public.notification_types (type, always_sent) values
  ('credit_refunded', true),
  ('credit_on_hold', true),
  ('credit_released', true),
  ('credit_dispute_lost', true),
  ('venue_credit_refunded', true),
  ('venue_credit_dispute_lost', true)
on conflict (type) do nothing;

-- The player who bought the credit (none if their account is gone), and the
-- venue's staff once each per Stripe event (p_event_key). The server writes
-- every word and amount.
create function public.credit_purchase_notify(
  p_purchase public.credit_purchases,
  p_player_type text,
  p_player_title text,
  p_player_body text,
  p_staff_type text,
  p_staff_title text,
  p_staff_body text,
  p_event_key text,
  p_amount_cents integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_data jsonb := jsonb_build_object('venueId', p_purchase.venue_id, 'creditPurchaseId', p_purchase.id,
                                     'amountCents', p_amount_cents);
  v_staff uuid;
begin
  if p_player_type is not null and p_purchase.profile_id is not null then
    perform public.send_notification(p_purchase.profile_id, p_player_type,
      v_data || jsonb_build_object('title', p_player_title, 'body', p_player_body));
  end if;
  if p_staff_type is not null then
    for v_staff in select public.venue_staff_profiles(p_purchase.venue_id) loop
      perform public.venue_staff_notify_once(p_purchase.venue_id, v_staff, p_staff_type, p_event_key,
        v_data || jsonb_build_object('title', p_staff_title, 'body', p_staff_body));
    end loop;
  end if;
end;
$$;

-- ---- 4. Refunds, disputes: the shared steps -----------------------------------------------------

-- The purchase's money is in a payout (sent, or made and waiting to be sent:
-- its amount is fixed). Approved by Panos, 7 December.
create function public.credit_purchase_paid_out(p_purchase_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.money_ledger l
    join public.venue_payout_items i on i.ledger_id = l.id and i.released_at is null
    where l.credit_purchase_id = p_purchase_id and l.kind = 'capture');
$$;

-- The venue owes p_amount for the purchase: a payable and its ledger row
-- (the venue -X, Futty +X), taken from its next payout.
create function public.credit_purchase_owe(p_purchase public.credit_purchases, p_amount_cents integer, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.venue_payables (venue_id, booking_id, share_id, debt_id, credit_purchase_id, amount_cents, reason)
  values (p_purchase.venue_id, null, null, null, p_purchase.id, p_amount_cents, p_reason)
  returning id into v_id;
  insert into public.money_ledger (credit_purchase_id, kind, amount_cents, ref, reason,
                                   venue_cents, futty_cents, credit_cents)
  values (p_purchase.id, 'venue_payable', p_amount_cents, 'venue-payable-credit-' || v_id, p_reason,
          -p_amount_cents, p_amount_cents, 0);
end;
$$;

-- p_amount went back to the player's card (a refund, or a lost dispute):
-- take back as much of the purchase's credit as is left, up to p_amount;
-- the venue pays back what was taken back (its payout to come reduced, else
-- a payable); the rest is unrecovered, with an admin alert. The caller holds
-- the purchase's row lock and has checked the event is new. Returns the
-- credit taken back.
create function public.credit_purchase_take_back(p_purchase_id uuid, p_stripe_id text, p_amount_cents integer,
                                                 p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
  v_credit public.venue_credits;
  v_take integer := 0;
  v_reduce integer := 0;
  v_unpaid integer;
  v_paid_out boolean;
begin
  if p_reason not in ('credit_purchase_refunded', 'credit_dispute_lost') or p_amount_cents is null
     or p_amount_cents <= 0 then
    raise exception 'invalid_take_back';
  end if;
  select * into v_purchase from public.credit_purchases where id = p_purchase_id;
  if v_purchase.credit_id is not null then
    select * into v_credit from public.venue_credits where id = v_purchase.credit_id for update;
    v_take := least(p_amount_cents, greatest(coalesce(v_credit.remaining_cents, 0), 0));
  end if;

  v_paid_out := public.credit_purchase_paid_out(v_purchase.id);
  if not v_paid_out then
    -- The purchase's part of the venue's next payout, not yet in a payout.
    select coalesce(sum(l.venue_cents), 0)::integer into v_unpaid
    from public.money_ledger l
    where l.credit_purchase_id = v_purchase.id and l.kind not in ('payout', 'payout_reversed')
      and not exists (select 1 from public.venue_payout_items i where i.ledger_id = l.id and i.released_at is null);
    v_reduce := least(v_take, greatest(v_unpaid, 0));
  end if;

  insert into public.money_ledger (credit_purchase_id, kind, amount_cents, stripe_intent_id, stripe_id, reason,
                                   venue_cents, futty_cents, stripe_fee_cents, credit_cents)
  values (v_purchase.id, 'purchase_refund', p_amount_cents, v_purchase.stripe_payment_intent_id, p_stripe_id, p_reason,
          -v_reduce, -(p_amount_cents - v_reduce), 0, 0);

  if v_take > 0 then
    update public.venue_credits set remaining_cents = remaining_cents - v_take where id = v_credit.id;
    insert into public.money_ledger (credit_purchase_id, credit_id, kind, amount_cents, ref, reason,
                                     venue_cents, futty_cents, credit_cents)
    values (v_purchase.id, v_credit.id, 'credit_taken_back', v_take, 'credit-taken-back-' || p_stripe_id, p_reason,
            0, 0, -v_take);
  end if;

  -- Taken back but not off a payout to come: owed from the next one. Paid
  -- out: all of it. Not yet: only what the payout couldn't cover, which is
  -- Stripe's fee on the purchase (a full refund).
  if v_take > v_reduce then
    perform public.credit_purchase_owe(v_purchase, v_take - v_reduce,
      case when not v_paid_out then 'credit_purchase_stripe_fee' else p_reason end);
  end if;

  update public.credit_purchases
  set taken_back_cents = taken_back_cents + v_take,
      unrecovered_cents = unrecovered_cents + (p_amount_cents - v_take)
  where id = v_purchase.id
  returning * into v_purchase;

  if p_amount_cents > v_take then
    perform public.credit_purchase_money_alert(v_purchase.stripe_payment_intent_id,
      case when p_reason = 'credit_dispute_lost' then 'dispute' else 'refund' end,
      jsonb_build_object('stripe_id', p_stripe_id, 'not_taken_back_cents', p_amount_cents - v_take,
                         'unrecovered_cents', v_purchase.unrecovered_cents,
                         'taken_back_cents', v_purchase.taken_back_cents));
  end if;
  return v_take;
end;
$$;

-- A Stripe event on a purchase that isn't paid in our books yet: if its
-- payment was refused as a mismatch, only the alert (as R7b); otherwise the
-- event is retried (payment_intent.succeeded comes first).
create function public.credit_purchase_not_paid(p_purchase public.credit_purchases, p_what text, p_details jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.admin_alerts a where a.kind = 'credit_purchase_mismatch'
             and a.details ->> 'credit_purchase_id' = p_purchase.id::text) then
    perform public.credit_purchase_money_alert(p_purchase.stripe_payment_intent_id, p_what, p_details);
    return jsonb_build_object('result', 'alerted');
  end if;
  raise exception 'purchase_not_paid';
end;
$$;

-- ---- 5. The three Stripe events -----------------------------------------------------------------

-- charge.refunded on a purchase's charge (stripe-webhook): p_refunded_total
-- is Stripe's amount_refunded, the total so far. Only what's new is applied.
create function public.credit_purchase_refunded(p_intent_id text, p_charge_id text, p_refunded_total_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
  v_new integer;
  v_take integer;
  v_venue text;
  v_amount text;
  v_key text;
begin
  select * into v_purchase from public.credit_purchases where stripe_payment_intent_id = p_intent_id for update;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_purchase.status <> 'paid' then
    return public.credit_purchase_not_paid(v_purchase, 'refund',
      jsonb_build_object('charge_id', p_charge_id, 'refunded_cents', p_refunded_total_cents));
  end if;
  if p_charge_id is null or p_refunded_total_cents is null or p_refunded_total_cents < 0
     or p_refunded_total_cents > v_purchase.amount_cents then
    raise exception 'invalid_refund';
  end if;
  v_new := p_refunded_total_cents - v_purchase.refunded_cents;
  if v_new <= 0 then
    return jsonb_build_object('result', 'duplicate');
  end if;

  update public.credit_purchases set refunded_cents = p_refunded_total_cents where id = v_purchase.id;
  v_key := p_charge_id || ':refunded:' || p_refunded_total_cents;
  v_take := public.credit_purchase_take_back(v_purchase.id, v_key, v_new, 'credit_purchase_refunded');

  if v_take > 0 then
    v_venue := (select name from public.venues where id = v_purchase.venue_id);
    v_amount := public.money_format_euros(v_take);
    perform public.credit_purchase_notify(v_purchase,
      'credit_refunded', 'Credit refunded',
      format('%s of your credit at %s was refunded to your card.', v_amount, v_venue),
      'venue_credit_refunded', 'Credit refunded',
      format('A %s credit purchase was refunded. It comes off your next payout.', v_amount),
      v_key, v_take);
  end if;
  return jsonb_build_object('result', 'refunded', 'refunded_cents', v_new, 'taken_back_cents', v_take);
end;
$$;

-- charge.dispute.created on a purchase's charge: its credit's unspent part is
-- frozen. A dispute already known (repeated, or arriving after it closed)
-- changes nothing.
create function public.credit_purchase_dispute_opened(p_intent_id text, p_dispute_id text, p_amount_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
  v_credit public.venue_credits;
  v_held integer := 0;
begin
  select * into v_purchase from public.credit_purchases where stripe_payment_intent_id = p_intent_id for update;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_purchase.status <> 'paid' then
    return public.credit_purchase_not_paid(v_purchase, 'dispute',
      jsonb_build_object('dispute_id', p_dispute_id, 'dispute_cents', p_amount_cents));
  end if;
  if p_dispute_id is null or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid_dispute';
  end if;
  if v_purchase.dispute_id is not null then
    if v_purchase.dispute_id <> p_dispute_id then
      perform public.credit_purchase_money_alert(p_intent_id, 'dispute',
        jsonb_build_object('dispute_id', p_dispute_id, 'problem', 'second_dispute'));
      return jsonb_build_object('result', 'ignored');
    end if;
    return jsonb_build_object('result', 'duplicate');
  end if;

  update public.credit_purchases
  set dispute_id = p_dispute_id, dispute_status = 'open', dispute_amount_cents = p_amount_cents,
      dispute_opened_at = now()
  where id = v_purchase.id;

  if v_purchase.credit_id is not null then
    select * into v_credit from public.venue_credits where id = v_purchase.credit_id for update;
    v_held := greatest(v_credit.remaining_cents, 0);
    update public.venue_credits set frozen_at = now() where id = v_credit.id and frozen_at is null;
    insert into public.money_ledger (credit_purchase_id, credit_id, kind, amount_cents, ref, reason,
                                     venue_cents, futty_cents, credit_cents)
    values (v_purchase.id, v_credit.id, 'credit_frozen', v_held, 'credit-frozen-' || p_dispute_id,
            'credit_dispute_opened', 0, 0, 0);
  end if;

  if v_held > 0 then
    perform public.credit_purchase_notify(v_purchase,
      'credit_on_hold', 'Credit on hold',
      format('%s of your credit at %s is on hold while your bank reviews a payment.',
             public.money_format_euros(v_held), (select name from public.venues where id = v_purchase.venue_id)),
      null, null, null, p_dispute_id || ':opened', v_held);
  end if;
  return jsonb_build_object('result', 'frozen', 'on_hold_cents', v_held);
end;
$$;

-- charge.dispute.closed on a purchase's charge. p_status is Stripe's: lost,
-- or won / warning_closed (an inquiry that ended: the money stayed). The
-- credit is unfrozen and its expiry moves later by the time it was frozen.
-- Lost: the disputed amount is handled as a refund, and Stripe's fee (from
-- the dispute's balance transactions, read by stripe-webhook) is owed by the
-- venue. A second event changes nothing. It may arrive before the opening
-- one, which then changes nothing.
create function public.credit_purchase_dispute_closed(p_intent_id text, p_dispute_id text, p_status text,
                                                      p_amount_cents integer, p_fee_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
  v_credit public.venue_credits;
  v_lost boolean := p_status = 'lost';
  v_was_frozen boolean := false;
  v_left integer := 0;
  v_take integer;
  v_venue text;
begin
  select * into v_purchase from public.credit_purchases where stripe_payment_intent_id = p_intent_id for update;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_purchase.status <> 'paid' then
    return public.credit_purchase_not_paid(v_purchase, 'dispute',
      jsonb_build_object('dispute_id', p_dispute_id, 'dispute_status', p_status, 'dispute_cents', p_amount_cents));
  end if;
  if p_dispute_id is null or p_status not in ('won', 'lost', 'warning_closed')
     or p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > v_purchase.amount_cents
     or (v_lost and (p_fee_cents is null or p_fee_cents < 0)) then
    raise exception 'invalid_dispute';
  end if;
  if v_purchase.dispute_id is not null and v_purchase.dispute_id <> p_dispute_id then
    perform public.credit_purchase_money_alert(p_intent_id, 'dispute',
      jsonb_build_object('dispute_id', p_dispute_id, 'problem', 'second_dispute'));
    return jsonb_build_object('result', 'ignored');
  end if;
  if v_purchase.dispute_status in ('won', 'lost') then
    return jsonb_build_object('result', 'duplicate');
  end if;

  update public.credit_purchases
  set dispute_id = p_dispute_id, dispute_status = case when v_lost then 'lost' else 'won' end,
      dispute_amount_cents = p_amount_cents, dispute_opened_at = coalesce(dispute_opened_at, now()),
      dispute_closed_at = now(), dispute_fee_cents = case when v_lost then p_fee_cents end
  where id = v_purchase.id;

  -- Unfrozen, won or lost: the expiry moves later by the time it was frozen.
  if v_purchase.credit_id is not null then
    select * into v_credit from public.venue_credits where id = v_purchase.credit_id for update;
    if v_credit.frozen_at is not null then
      v_was_frozen := true;
      update public.venue_credits
      set expires_at = expires_at + (now() - frozen_at), frozen_at = null
      where id = v_credit.id
      returning * into v_credit;
      v_left := greatest(v_credit.remaining_cents, 0);
      insert into public.money_ledger (credit_purchase_id, credit_id, kind, amount_cents, ref, reason,
                                       venue_cents, futty_cents, credit_cents)
      values (v_purchase.id, v_credit.id, 'credit_released', v_left, 'credit-released-' || p_dispute_id,
              case when v_lost then 'credit_dispute_lost' else 'credit_dispute_won' end, 0, 0, 0);
    end if;
  end if;

  v_venue := (select name from public.venues where id = v_purchase.venue_id);
  if not v_lost then
    if v_was_frozen and v_left > 0 then
      perform public.credit_purchase_notify(v_purchase,
        'credit_released', 'Credit released',
        format('Your %s credit at %s can be used again.', public.money_format_euros(v_left), v_venue),
        null, null, null, p_dispute_id || ':closed', v_left);
    end if;
    return jsonb_build_object('result', 'won', 'released_cents', v_left);
  end if;

  v_take := public.credit_purchase_take_back(v_purchase.id, p_dispute_id, p_amount_cents, 'credit_dispute_lost');
  select * into v_purchase from public.credit_purchases where id = v_purchase.id;
  if p_fee_cents > 0 then
    insert into public.money_ledger (credit_purchase_id, kind, amount_cents, stripe_intent_id, stripe_id, reason,
                                     venue_cents, futty_cents, stripe_fee_cents, credit_cents)
    values (v_purchase.id, 'dispute_fee', p_fee_cents, v_purchase.stripe_payment_intent_id, p_dispute_id,
            'credit_dispute_fee', 0, -p_fee_cents, p_fee_cents, 0);
    perform public.credit_purchase_owe(v_purchase, p_fee_cents, 'credit_dispute_fee');
  end if;
  if v_take > 0 then
    perform public.credit_purchase_notify(v_purchase,
      'credit_dispute_lost', 'Credit removed',
      format('%s of your credit at %s was removed after your bank''s decision.', public.money_format_euros(v_take), v_venue),
      'venue_credit_dispute_lost', 'Dispute lost',
      format('A %s credit purchase was lost in a card dispute. %s and Stripe''s %s fee come off your next payout.',
             public.money_format_euros(p_amount_cents), public.money_format_euros(v_take),
             public.money_format_euros(p_fee_cents)),
      p_dispute_id || ':closed', v_take);
  end if;
  return jsonb_build_object('result', 'lost', 'taken_back_cents', v_take, 'dispute_fee_cents', p_fee_cents);
end;
$$;

-- ---- 6. The purchase's books (re-created) -------------------------------------------------------

-- As in 20261205145932_pay_r7b_add_credit.sql, and (C1, decision 5):
--   money: venue + Futty + Stripe + refunds = taken, Futty's part being
--          exactly what couldn't be taken back (unrecovered);
--   credit: what the player paid = spent + taken back + expired + still held
--           (left, frozen or not, and set aside for a payment in progress).
drop function public.credit_purchase_balance(uuid);
create function public.credit_purchase_balance(p_purchase_id uuid)
returns table (taken_cents integer, refunded_cents integer, venue_cents integer, futty_cents integer,
               stripe_fee_cents integer, credit_cents integer, unrecovered_cents integer,
               credit_issued_cents integer, credit_spent_cents integer, credit_taken_back_cents integer,
               credit_expired_cents integer, credit_held_cents integer, balanced boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select t.taken, t.refunded, t.venue, t.futty, t.stripe, t.credit, p.unrecovered_cents,
         t.issued, s.spent, t.taken_back, t.expired, s.held,
         t.venue + t.futty + t.stripe + t.refunded = t.taken
           and t.futty = -p.unrecovered_cents
           and t.issued = s.spent + t.taken_back + t.expired + s.held
  from public.credit_purchases p
  cross join lateral (
    select coalesce(sum(l.amount_cents) filter (where l.kind = 'capture'), 0)::integer as taken,
           coalesce(sum(l.amount_cents) filter (where l.kind in ('refund', 'purchase_refund')), 0)::integer as refunded,
           coalesce(sum(l.venue_cents), 0)::integer as venue,
           coalesce(sum(l.futty_cents), 0)::integer as futty,
           coalesce(sum(l.stripe_fee_cents), 0)::integer as stripe,
           coalesce(sum(l.credit_cents), 0)::integer as credit,
           coalesce(sum(l.amount_cents) filter (where l.kind = 'credit_issued'), 0)::integer as issued,
           coalesce(sum(l.amount_cents) filter (where l.kind = 'credit_taken_back'), 0)::integer as taken_back,
           coalesce(sum(l.amount_cents) filter (where l.kind = 'credit_expired'), 0)::integer as expired
    from public.money_ledger l
    where l.credit_purchase_id = p.id
  ) t
  cross join lateral (
    select coalesce((select sum(sp.amount_cents) from public.venue_credit_spends sp
                     where sp.credit_id = p.credit_id and sp.status = 'spent'), 0)::integer as spent,
           (coalesce((select c.remaining_cents from public.venue_credits c where c.id = p.credit_id), 0)
            + coalesce((select sum(sp.amount_cents) from public.venue_credit_spends sp
                        where sp.credit_id = p.credit_id and sp.status = 'reserved'), 0))::integer as held
  ) s
  where p.id = p_purchase_id;
$$;

-- ---- 7. Frozen credit is never spent (re-created) -----------------------------------------------

-- reserve_share_credit: as in 20261109180831_pay_cancellations_credit.sql, and (C1) the changes marked C1.
create or replace function public.reserve_share_credit(p_share_id uuid, p_amount_cents integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
  v_venue uuid;
  v_left integer := p_amount_cents;
  v_credit public.venue_credits;
  v_take integer;
begin
  select * into v_share from public.booking_payment_shares where id = p_share_id;
  select venue_id into v_venue from public.venue_bookings where id = v_share.booking_id;
  perform public.return_share_credit(p_share_id, 'payment_replaced');
  for v_credit in
    select * from public.venue_credits
    where profile_id = v_share.profile_id and venue_id = v_venue and expires_at > now() and remaining_cents > 0
      and frozen_at is null  -- C1: frozen credit can't be spent
    order by expires_at, issued_at, id
    for update
  loop
    exit when v_left = 0;
    v_take := least(v_left, v_credit.remaining_cents);
    update public.venue_credits set remaining_cents = remaining_cents - v_take where id = v_credit.id;
    insert into public.venue_credit_spends (credit_id, share_id, booking_id, amount_cents)
    values (v_credit.id, p_share_id, v_share.booking_id, v_take);
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then
    raise exception 'credit_changed';
  end if;
end;
$$;


-- venue_credit_available_cents: as in 20261109180831_pay_cancellations_credit.sql, and (C1) the changes marked C1.
create or replace function public.venue_credit_available_cents(p_profile_id uuid, p_venue_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(remaining_cents), 0)::integer
  from public.venue_credits
  where profile_id = p_profile_id and venue_id = p_venue_id and expires_at > now() and remaining_cents > 0
    and frozen_at is null;  -- C1: frozen credit can't be spent
$$;


-- share_payment_plan: as in 20261202222121_pay_r7a_credit_pays_fee.sql, and (C1) the changes marked C1.
create or replace function public.share_payment_plan(p_share booking_payment_shares, p_profile_id uuid, p_method text, p_accept_non_refundable boolean, p_use_credit boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_amounts record;
  v_paid record;
  v_available integer;
  v_credit integer := 0;
  v_fee integer;
  v_credit_fee integer := 0;  -- R7a: the part of the fee paid from credit
  v_card integer;
  v_non_refundable boolean := false;
  v_needs_card boolean := false;
  v_customer text;
  v_hold boolean := p_share.gipedo_side is not null;
  v_side public.booking_sides;  -- B1b
  v_mode text;                  -- B1b: the share's way to pay (its side's, on a half pitch)
begin
  if p_share.id is null then
    raise exception 'share_not_found';
  end if;
  if p_share.profile_id is distinct from p_profile_id then
    raise exception 'not_your_share';
  end if;
  if p_share.status <> 'pending' then
    raise exception 'share_not_pending';
  end if;
  select * into v_booking from public.venue_bookings where id = p_share.booking_id;
  if public.venue_is_demo(v_booking.venue_id) then
    raise exception 'demo_not_available';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  select stripe_customer_id into v_customer from public.profiles where id = p_profile_id;

  if v_booking.payment_mode is null then
    if coalesce(p_use_credit, false) then
      raise exception 'credit_not_allowed_legacy';
    end if;
    return jsonb_build_object(
      'share_id', p_share.id, 'booking_id', p_share.booking_id, 'is_booker', p_share.is_booker,
      'payment_mode', null, 'status', p_share.status, 'payment_method', p_share.payment_method,
      'amount_cents', p_share.amount_cents, 'stripe_payment_intent_id', p_share.stripe_payment_intent_id,
      'stripe_customer_id', v_customer, 'needs_saved_card', false, 'credit_cents', 0, 'credit_fee_cents', 0);
  end if;

  if public.collection_is_due(v_booking)
     or exists (select 1 from public.booking_collections c where c.booking_id = v_booking.id) then
    raise exception 'collection_started';
  end if;
  if p_method = 'cash' and public.profile_has_debt(p_profile_id) then
    raise exception 'player_in_debt';
  end if;

  if p_share.is_booker and v_booking.status = 'pending_payment'
     and now() > public.booking_payment_window_ends_at(v_booking) then
    raise exception 'payment_window_closed';
  end if;

  if v_hold then
    if coalesce(p_use_credit, false) then
      raise exception 'credit_not_allowed';
    end if;
    -- Side B's captain's payment window (a Losers pay side B's other players have none).
    if p_share.gipedo_side = 'b' and now() > public.money_payment_window_ends_at(p_share.created_at)
       and (not v_booking.losers_pay
            or p_share.profile_id = (select s.captain_id from public.booking_sides s
                                     where s.booking_id = v_booking.id and s.side = 'b')) then
      raise exception 'payment_window_closed';
    end if;
  end if;

  -- B1b: on a half pitch a share comes from its side: the side's half, its
  -- players, its way to pay and its captain. Cash is whole pitch only.
  v_mode := v_booking.payment_mode;
  if v_booking.booking_kind = 'half' then
    if p_method = 'cash' then
      raise exception 'cash_whole_pitch_only';
    end if;
    select * into v_side from public.booking_sides where booking_id = v_booking.id and side = p_share.side;
    if v_side.booking_id is null then
      raise exception 'side_not_found';
    end if;
    v_mode := v_side.payment_mode;
    if v_booking.losers_pay and v_hold then
      -- B1d: a Losers pay hold.
      select x.pitch_cents, x.fee_cents, x.card_cents, 0 as cash_cents into v_amounts
      from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, v_side.payment_mode,
        p_share.profile_id = v_side.captain_id, exists (select 1 from public.profiles where id = p_profile_id and is_premium)) x;
    else
      select * into v_amounts from public.money_share(
        v_side.pitch_cents, v_side.players, v_side.payment_mode, p_share.profile_id = v_side.captain_id,
        exists (select 1 from public.profiles where id = p_profile_id and is_premium), p_method);
    end if;
  else
    select * into v_amounts from public.money_share(
      v_booking.amount_cents, v_booking.capacity,
      case when v_hold then 'gipedo_pano' else v_booking.payment_mode end,
      p_share.is_booker or v_hold,
      exists (select 1 from public.profiles where id = p_profile_id and is_premium), p_method);
  end if;
  v_fee := v_amounts.fee_cents;
  v_card := v_amounts.card_cents;

  if coalesce(p_use_credit, false) then
    if p_method <> 'card' then
      raise exception 'credit_needs_card';
    end if;
    v_available := public.venue_credit_available_cents(p_profile_id, v_booking.venue_id)
      + coalesce((select sum(sp.amount_cents) from public.venue_credit_spends sp
                  join public.venue_credits c on c.id = sp.credit_id
                  where sp.share_id = p_share.id and sp.status = 'reserved' and c.expires_at > now()
                    and c.frozen_at is null), 0);  -- C1
    if v_available <= 0 then
      raise exception 'no_credit_at_venue';
    end if;
    select * into v_paid from public.money_credit_payment(v_amounts.pitch_cents, v_amounts.fee_cents, v_available);
    v_credit := v_paid.credit_cents;
    -- R7a: credit pays the pitch part first, the card pays the fee first.
    v_credit_fee := v_paid.credit_fee_cents;
    v_fee := v_paid.fee_cents - v_paid.credit_fee_cents;
    v_card := v_paid.card_cents;
  end if;

  v_non_refundable := public.money_is_non_refundable(now(), public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time));
  if v_non_refundable and not coalesce(p_accept_non_refundable, false) then
    raise exception 'non_refundable_not_accepted';
  end if;

  if v_card = 0 then
    if not (v_mode in ('each_pays_responsible', 'each_pays_own_spot') or v_credit > 0) then
      raise exception 'saved_card_required';
    end if;
    v_needs_card := true;
  end if;

  return jsonb_build_object(
    'share_id', p_share.id,
    'booking_id', p_share.booking_id,
    'is_booker', p_share.is_booker,
    'payment_mode', v_mode,
    'status', p_share.status,
    'payment_method', p_method,
    'amount_cents', v_card,
    'pitch_cents', v_amounts.pitch_cents,
    'fee_cents', v_fee,
    'cash_cents', v_amounts.cash_cents,
    'credit_cents', v_credit,
    'credit_fee_cents', v_credit_fee,
    'capture_method', case when v_non_refundable and not v_hold then 'immediate' else 'manual' end,
    'non_refundable', v_non_refundable,
    'stripe_payment_intent_id', p_share.stripe_payment_intent_id,
    'stripe_customer_id', v_customer,
    'needs_saved_card', v_needs_card
  );
end;
$function$;


-- booking_quote_modes: as in 20261115190000_pay_app_rules.sql, and (C1) the changes marked C1.
create or replace function public.booking_quote_modes(p_venue_id uuid, p_day date, p_start time without time zone, p_end time without time zone, p_format text, p_players_per_side integer DEFAULT 5)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_premium boolean;
  v_players integer;
  v_price integer;
  v_kickoff timestamptz;
  v_credit integer;
  v_in_debt boolean;
  v_all record;
  v_mine record;
  v_each record;
  v_cash record;
  v_all_credit jsonb;
  v_mine_credit jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if not public.venue_visible(p_venue_id) then
    raise exception 'venue_not_found';
  end if;
  v_premium := coalesce((select is_premium from public.profiles where id = v_uid), false);
  v_players := public.booking_slot_checked(p_venue_id, p_day, p_start, p_end, p_format, p_players_per_side, v_premium);

  v_price := public.slot_price_cents(p_venue_id, p_day, p_start, p_end, p_format);
  if v_price is null then
    raise exception 'price_not_set';
  end if;
  if public.pick_pitches(p_venue_id, p_day, p_start, p_end, p_format,
                         p_players_per_side = 6 and p_format = '5-a-side') is null then
    raise exception 'slot_full';
  end if;

  select * into v_all from public.money_share(v_price, v_players, 'pay_all', true, v_premium, 'card');
  select * into v_mine from public.money_share(v_price, v_players, 'each_pays_own_spot', true, v_premium, 'card');
  select * into v_each from public.money_share(v_price, v_players, 'each_pays_own_spot', false, false, 'card');
  select * into v_cash from public.money_share(v_price, v_players, 'each_pays_own_spot', true, v_premium, 'cash');

  v_credit := public.venue_credit_available_cents(v_uid, p_venue_id);
  if v_credit > 0 then
    select jsonb_build_object('credit_cents', c.credit_cents, 'fee_cents', c.fee_cents, 'card_cents', c.card_cents)
      into v_all_credit from public.money_credit_payment(v_all.pitch_cents, v_all.fee_cents, v_credit) c;
    select jsonb_build_object('credit_cents', c.credit_cents, 'fee_cents', c.fee_cents, 'card_cents', c.card_cents)
      into v_mine_credit from public.money_credit_payment(v_mine.pitch_cents, v_mine.fee_cents, v_credit) c;
  end if;

  v_in_debt := public.profile_has_debt(v_uid);
  v_kickoff := public.booking_kickoff_at(p_day, p_start);

  return jsonb_build_object(
    'venue_id', p_venue_id,
    'day', p_day,
    'start_time', p_start,
    'end_time', p_end,
    'format', p_format,
    'players_per_side', p_players_per_side,
    'players', v_players,
    'pitch_cents', v_price,
    'is_premium', v_premium,
    'kickoff_at', v_kickoff,
    'refunds_stop_at', v_kickoff - public.rule_refund_cutoff(),
    'non_refundable', public.money_is_non_refundable(now(), v_kickoff),
    'pay_all', jsonb_build_object(
      'pitch_cents', v_all.pitch_cents, 'fee_cents', v_all.fee_cents, 'card_cents', v_all.card_cents,
      'with_credit', v_all_credit),
    'each_pays', jsonb_build_object(
      'player_cents', v_each.card_cents, 'player_pitch_cents', v_each.pitch_cents, 'player_fee_cents', v_each.fee_cents,
      'mine', jsonb_build_object('pitch_cents', v_mine.pitch_cents, 'fee_cents', v_mine.fee_cents,
                                 'card_cents', v_mine.card_cents, 'with_credit', v_mine_credit),
      'cash', jsonb_build_object('card_cents', v_cash.card_cents, 'cash_cents', v_cash.cash_cents)),
    'credit', jsonb_build_object(
      'available_cents', v_credit,
      'expires_at', (select min(c.expires_at) from public.venue_credits c
                     where c.profile_id = v_uid and c.venue_id = p_venue_id and c.expires_at > now() and c.remaining_cents > 0
                       and c.frozen_at is null)),  -- C1
    'in_debt', v_in_debt,
    'cash_allowed', not v_in_debt,
    'cancellation', public.cancellation_terms()
  );
end;
$function$;


-- my_credit: as in 20261112090000_pay_booking_screens.sql, and (C1) the changes marked C1.
create or replace function public.my_credit()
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
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'venue_id', t.venue_id, 'venue_name', t.venue_name, 'available_cents', t.available_cents,
             'credits', t.credits)
           order by t.soonest, t.venue_name)
    from (
      select c.venue_id, v.name as venue_name, sum(c.remaining_cents)::integer as available_cents,
             min(c.expires_at) as soonest,
             jsonb_agg(jsonb_build_object('credit_id', c.id, 'remaining_cents', c.remaining_cents,
                                          'expires_at', c.expires_at)
                       order by c.expires_at, c.id) as credits
      from public.venue_credits c
      join public.venues v on v.id = c.venue_id
      where c.profile_id = auth.uid() and c.expires_at > now() and c.remaining_cents > 0
        and c.frozen_at is null  -- C1: credit on hold isn't spendable
      group by c.venue_id, v.name
    ) t), '[]'::jsonb);
end;
$$;


-- credit_purchase_options: as in 20261205145932_pay_r7b_add_credit.sql, and (C1) the changes marked C1.
create or replace function public.credit_purchase_options(p_venue_id uuid default null)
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
                            and c.expires_at > now() and c.remaining_cents > 0
                            and c.frozen_at is null)) end);  -- C1
end;
$$;


-- credit_purchase_venues: as in 20261205145932_pay_r7b_add_credit.sql, and (C1) the changes marked C1.
create or replace function public.credit_purchase_venues(p_query text default null)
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
              where c.profile_id = v_me and c.venue_id = v.id and c.expires_at > now() and c.remaining_cents > 0
                and c.frozen_at is null)  -- C1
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


-- my_credit_purchase: as in 20261205145932_pay_r7b_add_credit.sql, and (C1) the changes marked C1.
create or replace function public.my_credit_purchase(p_purchase_id uuid)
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
                          and c.expires_at > now() and c.remaining_cents > 0
                          and c.frozen_at is null));  -- C1
end;
$$;


-- expire_venue_credits: as in 20261205145932_pay_r7b_add_credit.sql, and (C1) the changes marked C1.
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
    -- C1: frozen credit doesn't expire while frozen.
    select * from public.venue_credits where expires_at <= now() and remaining_cents > 0 and frozen_at is null
    for update skip locked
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



-- ---- 8. What the player sees (re-created) -------------------------------------------------------

-- As in 20261204074048_pay_r6_payments_read.sql, and (C1) credit on hold:
-- each venue's on_hold_cents, each credit's on_hold, and only credit that
-- can be spent in available_cents, the soonest expiry and the total. Frozen
-- credit is listed even past its date (it doesn't expire while frozen); a
-- venue with only credit on hold has no soonest expiry (null).
create or replace function public.my_payments_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_venues jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'venue_id', t.venue_id, 'venue_name', t.venue_name, 'available_cents', t.available_cents,
           'on_hold_cents', t.on_hold_cents,
           'soonest_expires_at', t.soonest, 'soonest_expiring_cents', t.soonest_cents, 'credits', t.credits)
         order by t.soonest, t.venue_name), '[]'::jsonb)
  into v_venues
  from (
    select c.venue_id, v.name as venue_name,
           coalesce(sum(c.remaining_cents) filter (where c.frozen_at is null), 0)::integer as available_cents,
           coalesce(sum(c.remaining_cents) filter (where c.frozen_at is not null), 0)::integer as on_hold_cents,
           min(c.expires_at) filter (where c.frozen_at is null) as soonest,
           coalesce(sum(c.remaining_cents) filter (
             where c.frozen_at is null
               and (c.expires_at at time zone 'Asia/Nicosia')::date
                   = (select (min(c2.expires_at) at time zone 'Asia/Nicosia')::date
                      from public.venue_credits c2
                      where c2.profile_id = auth.uid() and c2.venue_id = c.venue_id
                        and c2.expires_at > now() and c2.remaining_cents > 0 and c2.frozen_at is null)), 0)::integer
             as soonest_cents,
           jsonb_agg(jsonb_build_object('credit_id', c.id, 'remaining_cents', c.remaining_cents,
                                        'expires_at', c.expires_at, 'on_hold', c.frozen_at is not null)
                     order by c.expires_at, c.id) as credits
    from public.venue_credits c
    join public.venues v on v.id = c.venue_id
    where c.profile_id = auth.uid() and (c.expires_at > now() or c.frozen_at is not null) and c.remaining_cents > 0
    group by c.venue_id, v.name
  ) t;
  return jsonb_build_object(
    'total_credit_cents', coalesce((select sum((x ->> 'available_cents')::integer) from jsonb_array_elements(v_venues) x), 0),
    'venue_count', jsonb_array_length(v_venues),
    'venues', v_venues);
end;
$$;

-- payment_movements: as in 20261205145932_pay_r7b_add_credit.sql, and (C1) the changes marked C1.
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
    union all
    -- C1: bought credit taken back by a refund or a lost card dispute.
    select 'credit_refunded:' || l.id, 'credit_refunded', l.created_at, c.venue_id, null,
           -l.amount_cents, 'credit', case when l.reason = 'credit_dispute_lost' then 'removed' else 'refunded' end,
           true, null, null, jsonb_build_object('reason', l.reason)
    from my_credits c
    join public.money_ledger l on l.kind = 'credit_taken_back' and l.credit_id = c.id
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



-- ---- 9. Payouts and alerts (re-created) ---------------------------------------------------------

-- payout_sent: as in 20261205145932_pay_r7b_add_credit.sql, and (C1) the changes marked C1.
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
                                'venue-payable-credit-' || vp.id)  -- C1
                  and (vp.reason = 'venue_app_fee') = (l.reason = 'venue_app_fee'));
  return jsonb_build_object('result', 'sent');
end;
$$;


-- payout_reversed: as in 20261205145932_pay_r7b_add_credit.sql, and (C1) the changes marked C1.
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
                                'venue-payable-credit-' || vp.id)  -- C1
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


-- credit_purchase_money_alert: as in 20261205145932_pay_r7b_add_credit.sql, and (C1) the changes marked C1.
create or replace function public.credit_purchase_money_alert(p_intent_id text, p_what text, p_details jsonb)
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
  -- C1: an open alert gets the newer details (what couldn't be taken back so far).
  update public.admin_alerts a set details = a.details || coalesce(p_details, '{}'::jsonb)
  where a.kind = v_kind and a.details ->> 'credit_purchase_id' = v_purchase.id::text and a.resolved_at is null;
  if not found then
    insert into public.admin_alerts (kind, details)
    values (v_kind, coalesce(p_details, '{}'::jsonb) || jsonb_build_object(
      'credit_purchase_id', v_purchase.id, 'intent_id', p_intent_id, 'venue_id', v_purchase.venue_id,
      'profile_id', v_purchase.profile_id, 'amount_cents', v_purchase.amount_cents, 'status', v_purchase.status));
  end if;
  return true;
end;
$$;


-- venue_payouts_overview: as in 20261205145932_pay_r7b_add_credit.sql, and (C1) the changes marked C1.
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
    -- C1: what the venue owes back for credit bought there (a refund, a lost
    -- card dispute and its fee), until a payout takes it.
    'owed', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', vp.id, 'reason', vp.reason, 'amount_cents', vp.amount_cents, 'created_at', vp.created_at,
               'credit_purchase_id', vp.credit_purchase_id,
               'label', 'Credit bought by ' || public.profile_display_name(cp.profile_id))
             order by vp.created_at, vp.id)
      from public.venue_payables vp
      join public.credit_purchases cp on cp.id = vp.credit_purchase_id
      where vp.venue_id = p_venue_id and vp.settled_at is null), '[]'::jsonb),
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



-- ---- 10. Grants ---------------------------------------------------------------------------------

revoke all on function public.credit_purchase_notify(public.credit_purchases, text, text, text, text, text, text, text, integer)
  from public, anon, authenticated;
revoke all on function public.credit_purchase_paid_out(uuid) from public, anon, authenticated;
revoke all on function public.credit_purchase_owe(public.credit_purchases, integer, text) from public, anon, authenticated;
revoke all on function public.credit_purchase_take_back(uuid, text, integer, text) from public, anon, authenticated;
revoke all on function public.credit_purchase_not_paid(public.credit_purchases, text, jsonb) from public, anon, authenticated;
revoke all on function public.credit_purchase_refunded(text, text, integer) from public, anon, authenticated;
revoke all on function public.credit_purchase_dispute_opened(text, text, integer) from public, anon, authenticated;
revoke all on function public.credit_purchase_dispute_closed(text, text, text, integer, integer)
  from public, anon, authenticated;
revoke all on function public.credit_purchase_balance(uuid) from public, anon, authenticated;
grant execute on function public.credit_purchase_notify(public.credit_purchases, text, text, text, text, text, text, text, integer)
  to service_role;
grant execute on function public.credit_purchase_paid_out(uuid) to service_role;
grant execute on function public.credit_purchase_owe(public.credit_purchases, integer, text) to service_role;
grant execute on function public.credit_purchase_take_back(uuid, text, integer, text) to service_role;
grant execute on function public.credit_purchase_not_paid(public.credit_purchases, text, jsonb) to service_role;
grant execute on function public.credit_purchase_refunded(text, text, integer) to service_role;
grant execute on function public.credit_purchase_dispute_opened(text, text, integer) to service_role;
grant execute on function public.credit_purchase_dispute_closed(text, text, text, integer, integer) to service_role;
grant execute on function public.credit_purchase_balance(uuid) to service_role;
