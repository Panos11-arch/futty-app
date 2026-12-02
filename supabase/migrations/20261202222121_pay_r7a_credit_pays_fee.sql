-- R7a: credit pays the service fee (docs/specs/13-payments-bookings.md,
-- "Credit pays the service fee; adding credit", decided by Panos on
-- 2 December). It replaces "credit pays the pitch part with no service fee"
-- and the 10 November credit bullets that follow from it.
--
--   - Paying with credit costs the same as paying by card: credit pays the
--     share and its service fee (€0.80 a share, €0.55 a player when the
--     booker pays for everyone, nothing on a Premium player's own spot); a
--     shortfall is paid by card with no second fee.
--   - The card pays at least €0.50 (Stripe's minimum): as much credit as
--     leaves that much (€6.50 credit on €6.80 → €6.30 credit + €0.50 card,
--     €0.20 stays). app_rules.credit_min_card_cents; a Premium shortfall too.
--   - Credit pays the pitch part first, the card pays the fee first. A share
--     keeps the card's part of the fee in fee_cents, as before (so every
--     capture and cancellation reads Futty's card fee as it always has), and
--     the part paid from credit in the new credit_fee_cents.
--   - That fee part is Futty's money the venue holds (credit is the venue's
--     money from the moment it's issued): when the credit is spent, the
--     ledger records it as owed by the venue (venue_payable, reason
--     credit_service_fee), and it comes off the venue's next transfer like
--     every other amount owed; the Payouts screen shows it as owed.
--   - When that spent credit goes back (any undo, a cancellation that gives
--     credit back), the owed fee is cancelled (venue_payable_cancelled), so
--     in the middle window the venue owes Futty exactly the €1 kept. A late
--     cancellation gives nothing back and the fee stays owed; a 5 v 5 → 6 v 6
--     switch gives €1 of pitch back but the fee stays owed.
--
-- Re-created from their latest definitions (the diffs are in the PR):
--   share_payment_plan        20261201170000_pay_demo_venue
--   attach_share_intent       20261109180831_pay_cancellations_credit
--   attach_share_setup        20261110124905_pay_cancellations_fixes
--   return_share_credit_part  20261110124905_pay_cancellations_fixes
--   spend_share_credit        20261110124905_pay_cancellations_fixes
--   money_ledger checks       20261116144007_pay_payouts_tables
--   booking_money_breakdown   20261116151505_pay_payouts_live
--   revenue_rows              20261113235802_pay_dashboard_revenue
-- money_credit_payment (20261109180831_pay_cancellations_credit) is
-- replaced: it gains credit_fee_cents and reads the card minimum.

-- ---- The rule -------------------------------------------------------------------------------

alter table public.app_rules
  add column credit_min_card_cents integer not null default 50 check (credit_min_card_cents between 0 and 1000);
comment on column public.app_rules.credit_min_card_cents is
  'R7a: the least a card pays beside venue credit (Stripe''s minimum charge): credit is used only up to the share''s total less this, unless it covers the whole total.';

create function public.rule_credit_min_card_cents()
returns integer language sql stable security definer set search_path = ''
as $$ select credit_min_card_cents from public.app_rules where id $$;

-- ---- The share ------------------------------------------------------------------------------

-- The part of the service fee paid from credit (fee_cents stays the card's
-- part). Never more than the credit; cleared whenever the credit is.
alter table public.booking_payment_shares
  add column credit_fee_cents integer not null default 0,
  add constraint booking_payment_shares_credit_fee_check
    check (credit_fee_cents >= 0 and credit_fee_cents <= credit_cents);

-- Every path that prices a share again without credit sets credit_cents to
-- 0 (share_drop_credit, an offer withdrawn, a share reset): the fee part
-- goes with it.
create function public.share_credit_fee_follows_credit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.credit_cents = 0 then
    new.credit_fee_cents := 0;
  end if;
  return new;
end;
$$;

create trigger booking_payment_shares_credit_fee
  before update of credit_cents on public.booking_payment_shares
  for each row when (new.credit_cents = 0)
  execute function public.share_credit_fee_follows_credit();

-- ---- The split --------------------------------------------------------------------------------

-- Paying a share (p_pitch_cents + p_fee_cents) with credit: credit pays the
-- share and its fee; the card pays the rest, at least the card minimum
-- (€0.50), unless credit covers it all. Credit pays the pitch part first,
-- so the fee part paid from credit is whatever it pays above the pitch.
--   credit_cents      taken from credit (pitch and fee)
--   fee_cents         the whole service fee, as the quote shows it
--   card_cents        by card
--   credit_fee_cents  the part of the fee paid from credit
drop function public.money_credit_payment(integer, integer, integer);
create function public.money_credit_payment(
  p_pitch_cents integer,
  p_fee_cents integer,
  p_credit_available_cents integer,
  out credit_cents integer,
  out fee_cents integer,
  out card_cents integer,
  out credit_fee_cents integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_total integer;
  v_min integer := public.rule_credit_min_card_cents();
begin
  if p_pitch_cents is null or p_pitch_cents < 0 or p_fee_cents is null or p_fee_cents < 0
     or p_credit_available_cents is null or p_credit_available_cents < 0 then
    raise exception 'invalid_money_input';
  end if;
  v_total := p_pitch_cents + p_fee_cents;
  credit_cents := least(v_total, p_credit_available_cents);
  if credit_cents < v_total and v_total - credit_cents < v_min then
    credit_cents := greatest(v_total - v_min, 0);
  end if;
  fee_cents := p_fee_cents;
  card_cents := v_total - credit_cents;
  credit_fee_cents := greatest(credit_cents - p_pitch_cents, 0);
end;
$$;

-- ---- What the venue owes for the fee paid from credit -------------------------------------------

-- What the venue owes Futty now for a share's fee paid from credit.
create function public.credit_fee_owed_cents(p_share_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (coalesce(sum(amount_cents) filter (where kind = 'venue_payable' and reason = 'credit_service_fee'), 0)
          - coalesce(sum(amount_cents) filter (where kind = 'venue_payable_cancelled'), 0))::integer
  from public.money_ledger
  where share_id = p_share_id;
$$;

-- The share's credit was spent: the fee part of it is owed by the venue to
-- Futty and comes off its next transfer. Once per payment: a share paid
-- again after an undo owes it again (the n-th payment, its own ref).
create function public.credit_fee_payable(p_share_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
  v_n integer;
begin
  select * into v_share from public.booking_payment_shares where id = p_share_id;
  if v_share.id is null or v_share.credit_fee_cents = 0 or public.credit_fee_owed_cents(p_share_id) > 0 then
    return;
  end if;
  select count(*) + 1 into v_n from public.money_ledger
  where share_id = p_share_id and kind = 'venue_payable' and reason = 'credit_service_fee';
  perform public.record_ledger_entry(v_share.booking_id, p_share_id, null, 'venue_payable', v_share.credit_fee_cents,
    format('credit-fee-%s-%s', p_share_id, v_n), 'credit_service_fee', -v_share.credit_fee_cents,
    v_share.credit_fee_cents, 0);
end;
$$;

-- The credit that paid a share's fee went back: what the venue owed for it
-- is cancelled, in the ledger, with the reason the credit went back.
create function public.cancel_credit_fee_payable(p_share_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owed integer := public.credit_fee_owed_cents(p_share_id);
  v_n integer;
begin
  if v_owed <= 0 then
    return;
  end if;
  select count(*) + 1 into v_n from public.money_ledger where share_id = p_share_id and kind = 'venue_payable_cancelled';
  perform public.record_ledger_entry((select booking_id from public.booking_payment_shares where id = p_share_id),
    p_share_id, null, 'venue_payable_cancelled', v_owed, format('credit-fee-back-%s-%s', p_share_id, v_n), p_reason,
    v_owed, -v_owed, 0);
end;
$$;

-- ---- The ledger: an owed fee cancelled ------------------------------------------------------

-- venue_payable_cancelled undoes a venue_payable: the venue gets back what
-- it owed Futty (credit_service_fee, when that credit went back).
alter table public.money_ledger drop constraint money_ledger_kind_check;
alter table public.money_ledger add constraint money_ledger_kind_check check (kind in (
  'hold', 'capture', 'cancel', 'refund', 'credit_issued', 'credit_returned', 'credit_spent', 'credit_expired',
  'venue_payable', 'transfer', 'debt_created', 'debt_settled', 'cash_received', 'counter_paid',
  'debt_cash_received', 'payout', 'payout_reversed', 'venue_payable_cancelled'));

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
);

-- ---- Spending and returning credit ---------------------------------------------------------

-- As in 20261110124905_pay_cancellations_fixes, and (R7a) the fee part of
-- the credit spent is owed by the venue (credit_fee_payable).
create or replace function public.spend_share_credit(p_share_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_spend public.venue_credit_spends;
  v_spent boolean := false;  -- R7a
begin
  for v_spend in
    select * from public.venue_credit_spends where share_id = p_share_id and status = 'reserved' for update
  loop
    update public.venue_credit_spends set status = 'spent', spent_at = now() where id = v_spend.id;
    perform public.record_ledger_entry(v_spend.booking_id, p_share_id, v_spend.credit_id, 'credit_spent',
      v_spend.amount_cents, 'credit-spent-' || v_spend.id, 'share_paid_with_credit', 0, 0, -v_spend.amount_cents);
    v_spent := true;
  end loop;
  -- R7a: the fee part of the credit is Futty's money the venue holds.
  if v_spent then
    perform public.credit_fee_payable(p_share_id);
  end if;
end;
$$;

-- As in 20261110124905_pay_cancellations_fixes, and (R7a) spent credit
-- going back cancels the fee the venue owed from it, except after a switch.
create or replace function public.return_share_credit_part(p_share_id uuid, p_amount_cents integer, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_spend public.venue_credit_spends;
  v_left integer := greatest(coalesce(p_amount_cents, 0), 0);
  v_take integer;
  v_id uuid;
  v_spent_back integer := 0;  -- R7a
begin
  for v_spend in
    select sp.* from public.venue_credit_spends sp
    join public.venue_credits c on c.id = sp.credit_id
    where sp.share_id = p_share_id and sp.status in ('reserved', 'spent')
    order by c.expires_at desc, c.issued_at desc, sp.id
    for update of sp
  loop
    exit when v_left = 0;
    v_take := least(v_left, v_spend.amount_cents);
    if v_take = v_spend.amount_cents then
      update public.venue_credit_spends set status = 'returned', returned_at = now() where id = v_spend.id;
      v_id := v_spend.id;
    else
      -- Part of it: the rest stays spent (or set aside).
      update public.venue_credit_spends set amount_cents = amount_cents - v_take where id = v_spend.id;
      insert into public.venue_credit_spends (credit_id, share_id, booking_id, amount_cents, status, created_at,
                                              spent_at, returned_at)
      values (v_spend.credit_id, p_share_id, v_spend.booking_id, v_take, 'returned', v_spend.created_at,
              v_spend.spent_at, now())
      returning id into v_id;
    end if;
    update public.venue_credits set remaining_cents = remaining_cents + v_take where id = v_spend.credit_id;
    if v_spend.status = 'spent' then
      perform public.record_ledger_entry(v_spend.booking_id, p_share_id, v_spend.credit_id, 'credit_returned', v_take,
        'credit-returned-' || v_id, p_reason, 0, 0, v_take);
      v_spent_back := v_spent_back + v_take;
    end if;
    v_left := v_left - v_take;
  end loop;
  -- R7a: spent credit going back undoes the payment it made, so the fee the
  -- venue owed Futty from it is cancelled too, except after a 5 v 5 → 6 v 6
  -- switch, where the share still paid its fee.
  if v_spent_back > 0 and p_reason <> 'format_switch' then
    perform public.cancel_credit_fee_payable(p_share_id, p_reason);
  end if;
  return greatest(coalesce(p_amount_cents, 0), 0) - v_left;
end;
$$;

-- ---- Paying a share ---------------------------------------------------------------------------

-- As in 20261201170000_pay_demo_venue, and (R7a) credit pays the fee too:
-- fee_cents is the card's part of the fee, credit_fee_cents the credit's.
CREATE OR REPLACE FUNCTION public.share_payment_plan(p_share booking_payment_shares, p_profile_id uuid, p_method text, p_accept_non_refundable boolean, p_use_credit boolean DEFAULT false)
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
                  where sp.share_id = p_share.id and sp.status = 'reserved' and c.expires_at > now()), 0);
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

-- As in 20261109180831_pay_cancellations_credit, and (R7a) the share keeps
-- the fee part paid from credit.
create or replace function public.attach_share_intent(
  p_share_id uuid,
  p_profile_id uuid,
  p_method text,
  p_accept_non_refundable boolean,
  p_intent_id text,
  p_intent_amount_cents integer,
  p_intent_capture_method text,
  p_expected_intent_id text,
  p_use_credit boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
  v_plan jsonb;
begin
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  v_plan := public.share_payment_plan(v_share, p_profile_id, p_method, p_accept_non_refundable, p_use_credit);
  if v_plan ->> 'payment_mode' is null then
    raise exception 'legacy_booking';
  end if;
  if v_share.stripe_payment_intent_id is distinct from p_expected_intent_id
     or (v_plan ->> 'needs_saved_card')::boolean
     or (v_plan ->> 'amount_cents')::integer is distinct from p_intent_amount_cents
     or v_plan ->> 'capture_method' is distinct from p_intent_capture_method then
    raise exception 'share_changed';
  end if;

  perform public.reserve_share_credit(p_share_id, (v_plan ->> 'credit_cents')::integer);
  update public.booking_payment_shares
  set stripe_payment_intent_id = p_intent_id,
      stripe_setup_intent_id = null,
      payment_method = p_method,
      pitch_cents = (v_plan ->> 'pitch_cents')::integer,
      fee_cents = (v_plan ->> 'fee_cents')::integer,
      cash_cents = (v_plan ->> 'cash_cents')::integer,
      credit_cents = (v_plan ->> 'credit_cents')::integer,
      credit_fee_cents = (v_plan ->> 'credit_fee_cents')::integer,
      amount_cents = (v_plan ->> 'amount_cents')::integer,
      capture_method = v_plan ->> 'capture_method',
      non_refundable_accepted_at = case when coalesce(p_accept_non_refundable, false) then now() end
  where id = p_share_id;

  return v_plan || jsonb_build_object('stripe_payment_intent_id', p_intent_id);
end;
$$;

-- As in 20261110124905_pay_cancellations_fixes, and (R7a) the share keeps
-- the fee part paid from credit.
create or replace function public.attach_share_setup(
  p_share_id uuid,
  p_profile_id uuid,
  p_method text,
  p_setup_intent_id text,
  p_expected_intent_id text,
  p_use_credit boolean default false,
  p_accept_non_refundable boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
  v_plan jsonb;
begin
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  v_plan := public.share_payment_plan(v_share, p_profile_id, p_method, p_accept_non_refundable, p_use_credit);
  if not coalesce((v_plan ->> 'needs_saved_card')::boolean, false)
     or v_share.stripe_payment_intent_id is distinct from p_expected_intent_id then
    raise exception 'share_changed';
  end if;

  perform public.reserve_share_credit(p_share_id, (v_plan ->> 'credit_cents')::integer);
  update public.booking_payment_shares
  set stripe_payment_intent_id = null,
      stripe_setup_intent_id = p_setup_intent_id,
      payment_method = p_method,
      pitch_cents = (v_plan ->> 'pitch_cents')::integer,
      fee_cents = (v_plan ->> 'fee_cents')::integer,
      cash_cents = (v_plan ->> 'cash_cents')::integer,
      credit_cents = (v_plan ->> 'credit_cents')::integer,
      credit_fee_cents = (v_plan ->> 'credit_fee_cents')::integer,
      amount_cents = 0,
      capture_method = null,
      non_refundable_accepted_at = case when coalesce(p_accept_non_refundable, false) then now() end
  where id = p_share_id;

  return v_plan;
end;
$$;

-- ---- The venue's screens ------------------------------------------------------------------------

-- As in 20261116151505_pay_payouts_live, and (R7a) an owed fee that was
-- cancelled is no longer owed.
create or replace function public.booking_money_breakdown(p_booking_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'booking_id', b.id,
    'label', public.booking_label(b),
    'booking_day', b.booking_day,
    'start_time', b.start_time,
    'status', b.status,
    'ready', public.payout_ready_at(b) is not null,
    'before_payouts', v.payouts_from is null or b.created_at < v.payouts_from,
    'taken_cents', coalesce(sum(l.amount_cents) filter (where l.kind = 'capture'), 0),
    'refunded_cents', coalesce(sum(l.amount_cents) filter (where l.kind = 'refund'), 0),
    'futty_cents', coalesce(sum(l.futty_cents) filter (where l.kind not in ('venue_payable', 'venue_payable_cancelled', 'payout', 'payout_reversed')), 0),
    'stripe_fee_cents', coalesce(sum(l.stripe_fee_cents), 0),
    'owed_to_futty_cents', coalesce(sum(l.amount_cents) filter (where l.kind = 'venue_payable'), 0)
                           - coalesce(sum(l.amount_cents) filter (where l.kind = 'venue_payable_cancelled'), 0),
    'paid_at_venue_cents', coalesce(sum(l.venue_cents) filter (where l.kind in ('cash_received', 'counter_paid', 'debt_cash_received')), 0),
    'venue_cents', coalesce(sum(l.venue_cents) filter (where l.kind not in ('cash_received', 'counter_paid', 'debt_cash_received')), 0),
    'transferred_cents', (select coalesce(sum(i.venue_cents), 0) from public.venue_payout_items i
                          join public.venue_payouts p on p.id = i.payout_id
                          where i.booking_id = b.id and i.released_at is null and p.status = 'sent'),
    'credit_held_cents', coalesce(sum(l.credit_cents), 0))
  from public.venue_bookings b
  join public.venues v on v.id = b.venue_id
  left join public.money_ledger l on l.booking_id = b.id
  where b.id = p_booking_id
  group by b.id, v.payouts_from;
$$;

-- As in 20261113235802_pay_dashboard_revenue, and (R7a) a cancelled owed
-- fee counts in revenue, as the owed fee did.
create or replace function public.revenue_rows(p_venue_id uuid, p_from timestamptz, p_to timestamptz)
returns table (
  ledger_id uuid,
  moved_on date,
  moved_at text,
  source text,
  kind text,
  reason text,
  booking_id uuid,
  booking_day date,
  start_time time,
  who text,
  venue_cents integer,
  futty_cents integer,
  stripe_fee_cents integer,
  venue_price_cents integer,
  charged_cents integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.money_ledger l
             join public.venue_bookings b on b.id = l.booking_id
             where b.venue_id = p_venue_id and l.kind = 'counter_paid'
               and l.created_at >= p_from and l.created_at < p_to
               and not exists (select 1 from public.venue_counter_bookings c where c.booking_id = l.booking_id)) then
    raise exception 'counter_paid_without_source';
  end if;

  return query
  select l.id,
         (l.created_at at time zone 'Asia/Nicosia')::date,
         to_char(l.created_at at time zone 'Asia/Nicosia', 'HH24:MI'),
         case
           when l.kind = 'counter_paid' then c.source
           when l.kind in ('cash_received', 'debt_cash_received') then 'app_cash'
           when l.kind = 'venue_payable' and l.reason = 'venue_settled_debt_fee' then 'app_cash'
           else 'app_card'
         end,
         l.kind,
         l.reason,
         l.booking_id,
         b.booking_day,
         b.start_time,
         case
           when l.kind = 'counter_paid' then ct.name
           when coalesce(s.profile_id, d.profile_id, g.profile_id) is not null
             then public.profile_display_name(coalesce(s.profile_id, d.profile_id, g.profile_id))
         end,
         l.venue_cents,
         l.futty_cents,
         l.stripe_fee_cents,
         case when l.kind = 'counter_paid' then c.venue_price_cents end,
         case when l.kind = 'counter_paid' then c.charged_cents end
  from public.money_ledger l
  join public.venue_bookings b on b.id = l.booking_id
  left join public.venue_counter_bookings c on c.booking_id = l.booking_id
  left join public.venue_contacts ct on ct.id = c.contact_id
  left join public.booking_payment_shares s on s.id = l.share_id
  left join public.venue_debts d on d.id = l.debt_id
  left join public.booking_guarantees g on g.id = l.guarantee_id
  where b.venue_id = p_venue_id
    and l.kind in ('capture', 'refund', 'transfer', 'venue_payable', 'venue_payable_cancelled', 'cash_received', 'counter_paid',
                   'debt_cash_received')
    and l.created_at >= p_from and l.created_at < p_to
  order by l.created_at, l.id;
end;
$$;

-- ---- Grants ---------------------------------------------------------------------------------

revoke all on function public.rule_credit_min_card_cents() from public, anon, authenticated;
grant execute on function public.rule_credit_min_card_cents() to service_role;
revoke all on function public.share_credit_fee_follows_credit() from public, anon, authenticated;
revoke all on function public.money_credit_payment(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.money_credit_payment(integer, integer, integer) to service_role;
revoke all on function public.credit_fee_owed_cents(uuid) from public, anon, authenticated;
grant execute on function public.credit_fee_owed_cents(uuid) to service_role;
revoke all on function public.credit_fee_payable(uuid) from public, anon, authenticated;
grant execute on function public.credit_fee_payable(uuid) to service_role;
revoke all on function public.cancel_credit_fee_payable(uuid, text) from public, anon, authenticated;
grant execute on function public.cancel_credit_fee_payable(uuid, text) to service_role;
