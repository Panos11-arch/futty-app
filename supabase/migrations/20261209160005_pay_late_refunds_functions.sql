-- P1d: the refund for a filled late-cancelled spot, and the venue's
-- goodwill refund (docs/specs/13-payments-bookings.md, "Venue cancellation
-- policy", Panos, 8 December; Panos's answers of 9 December). New-policy
-- bookings only (no_credit_refunds); old-policy bookings keep today's rules.
--
-- Re-created from their latest definitions, with P1d's changes marked:
--   payout_ready_at          (20261209140500_pay_menu_orders.sql) not while a
--                            late refund still has a card refund to make
--   cancellation_plan_modes  (20261208194656_pay_switch_seven_to_five.sql) a
--                            share's goodwill refund is no longer its money
--                            when the venue then cancels
--   booking_quote_v2         (20261208120005_pay_cancel_policy_functions.sql)
--                            "If you pay now" for a half-pitch share and a
--                            share paid with credit
--   collection_amounts, collection_amounts_side
--                            (20261123014011_pay_b1b_half_pitch.sql) a player
--                            given a goodwill refund pays no top-up

-- ---- What comes back ---------------------------------------------------------------

-- What a share still holds, and what comes back when p_keep is kept: from
-- the card part first, then the credit, then ticked cash, as in window 2
-- (cancellation_plan_modes). The card part is what Stripe took less what was
-- already refunded on it (a switch, say); the credit part what is still
-- spent on it; the cash what the venue still holds for it.
create or replace function public.late_share_refund_amounts(
  p_share public.booking_payment_shares,
  p_keep integer,
  out card_cents integer,
  out credit_cents integer,
  out cash_cents integer,
  out kept_cents integer,
  out card_back_cents integer,
  out credit_back_cents integer,
  out cash_back_cents integer,
  out cash_kept_cents integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kept_card integer;
begin
  select coalesce(max(c.amount_cents), 0)
         - coalesce((select sum(r.amount_cents) from public.money_ledger r
                     where r.kind = 'refund' and r.stripe_intent_id = p_share.stripe_payment_intent_id), 0)
  into card_cents
  from public.money_ledger c
  where c.kind = 'capture' and c.stripe_id = p_share.stripe_payment_intent_id and c.share_id = p_share.id;
  select coalesce(sum(sp.amount_cents), 0) into credit_cents
  from public.venue_credit_spends sp where sp.share_id = p_share.id and sp.status = 'spent';
  select coalesce(sum(m.venue_cents), 0) into cash_cents
  from public.money_ledger m where m.share_id = p_share.id and m.kind = 'cash_received';

  kept_cents := least(card_cents + credit_cents, greatest(coalesce(p_keep, 0), 0));
  v_kept_card := least(kept_cents, card_cents);
  card_back_cents := card_cents - v_kept_card;
  credit_back_cents := credit_cents - (kept_cents - v_kept_card);
  cash_kept_cents := least(cash_cents, greatest(least(card_cents + credit_cents + cash_cents, greatest(coalesce(p_keep, 0), 0))
                                                - kept_cents, 0));
  cash_back_cents := cash_cents - cash_kept_cents;
end;
$$;

revoke all on function public.late_share_refund_amounts(public.booking_payment_shares, integer) from public, anon, authenticated;
grant execute on function public.late_share_refund_amounts(public.booking_payment_shares, integer) to service_role;

-- Gives a share its money back after the cutoff, once: the credit part to
-- the credit it came from (keeping its expiry), ticked cash handed back by
-- the venue, the card part queued for run-payment-jobs. What is kept goes
-- to Futty as in window 2 (cancellation_settle_refund_line): the venue's
-- part of it moves to Futty, and what is kept from ticked cash the venue
-- owes (cancel_fee_from_cash). The player is told. Returns the row, or null
-- when nothing would come back.
create or replace function public.late_share_refund_give(
  p_share_id uuid,
  p_kind text,
  p_keep integer,
  p_filled_by uuid,
  p_staff uuid
)
returns public.late_share_refunds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
  v_amounts record;
  v_row public.late_share_refunds;
  v_venue_name text;
  v_variant text;
  v_type text;
  v_title text;
  v_body text;
  v_reason text := case p_kind when 'filled' then 'late_filled' else 'goodwill' end;
begin
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  select * into v_booking from public.venue_bookings where id = v_share.booking_id;
  select * into v_amounts from public.late_share_refund_amounts(v_share, p_keep);
  if v_amounts.card_back_cents + v_amounts.credit_back_cents + v_amounts.cash_back_cents = 0 then
    return null;
  end if;

  insert into public.late_share_refunds (kind, booking_id, venue_id, share_id, profile_id, filled_by_share_id,
                                         staff_profile_id, stripe_intent_id, kept_cents, card_back_cents,
                                         credit_back_cents, cash_back_cents, cash_kept_cents, work, next_attempt_at,
                                         done_at)
  values (p_kind, v_share.booking_id, v_booking.venue_id, v_share.id, v_share.profile_id, p_filled_by, p_staff,
          v_share.stripe_payment_intent_id, v_amounts.kept_cents, v_amounts.card_back_cents,
          v_amounts.credit_back_cents, v_amounts.cash_back_cents, v_amounts.cash_kept_cents,
          case when v_amounts.card_back_cents > 0 then 'pending' else 'done' end,
          case when v_amounts.card_back_cents > 0 then now() end,
          case when v_amounts.card_back_cents > 0 then null else now() end)
  returning * into v_row;

  if v_row.credit_back_cents > 0 then
    perform public.return_share_credit_part(v_share.id, v_row.credit_back_cents, v_reason || '_credit_back');
  end if;
  if v_row.cash_back_cents > 0 then
    perform public.record_ledger_entry(v_share.booking_id, v_share.id, null, 'cash_received', v_row.cash_back_cents,
      'cash_reversal_' || v_reason || ':' || v_share.id, 'cash_returned', -v_row.cash_back_cents, 0, 0);
    insert into public.venue_cash_hand_backs (venue_id, booking_id, share_id, profile_id, reason, amount_cents)
    values (v_booking.venue_id, v_share.booking_id, v_share.id, v_share.profile_id, v_reason, v_row.cash_back_cents);
  end if;
  -- As window 2: Futty keeps what is kept; the card fee is already its own.
  perform public.record_money_transfer(v_share.booking_id, v_share.id,
    v_row.kept_cents - case when v_amounts.card_cents > 0 then coalesce(v_share.fee_cents, 0) else 0 end,
    v_reason || '-kept-' || v_row.id, v_reason || '_kept');
  if v_row.cash_kept_cents > 0 then
    insert into public.venue_payables (venue_id, booking_id, share_id, amount_cents, reason)
    values (v_booking.venue_id, v_share.booking_id, v_share.id, v_row.cash_kept_cents, 'cancel_fee_from_cash')
    on conflict (share_id, reason) do nothing;
    if found then
      perform public.record_ledger_entry(v_share.booking_id, v_share.id, null, 'venue_payable', v_row.cash_kept_cents,
        v_reason || '-fee-cash-' || v_row.id, 'cancel_fee_from_cash', -v_row.cash_kept_cents, v_row.cash_kept_cents, 0);
    end if;
  end if;

  -- N4c-1a: the player is told, in their language, from these values.
  select v.name into v_venue_name from public.venues v where v.id = v_booking.venue_id;
  v_variant := case
    when v_row.card_back_cents > 0 and v_row.credit_back_cents > 0 then 'card_credit'
    when v_row.card_back_cents > 0 then 'card'
    when v_row.credit_back_cents > 0 then 'credit'
    else 'cash' end;
  if p_kind = 'filled' then
    v_type := 'booking_late_refund_filled';
    v_title := 'Your spot was filled';
    v_body := case v_variant
      when 'card_credit' then format('Spot filled: %s to your card, %s to your credit.',
                                     public.money_format_euros(v_row.card_back_cents),
                                     public.money_format_euros(v_row.credit_back_cents))
      when 'card' then format('Spot filled at %s: %s back to your card.', v_venue_name,
                              public.money_format_euros(v_row.card_back_cents))
      when 'credit' then format('Spot filled at %s: %s back to your credit.', v_venue_name,
                                public.money_format_euros(v_row.credit_back_cents))
      else format('Spot filled at %s: collect %s in cash there.', v_venue_name,
                  public.money_format_euros(v_row.cash_back_cents)) end;
  else
    v_type := 'booking_goodwill_refund';
    v_title := 'The venue refunded you';
    v_body := case v_variant
      when 'card_credit' then format('%s refunded: %s to your card, %s to your credit.', v_venue_name,
                                     public.money_format_euros(v_row.card_back_cents),
                                     public.money_format_euros(v_row.credit_back_cents))
      when 'card' then format('%s refunded your spot: %s back to your card.', v_venue_name,
                              public.money_format_euros(v_row.card_back_cents))
      when 'credit' then format('%s refunded your spot: %s back to your credit.', v_venue_name,
                                public.money_format_euros(v_row.credit_back_cents))
      else format('%s refunded your spot: collect %s in cash there.', v_venue_name,
                  public.money_format_euros(v_row.cash_back_cents)) end;
  end if;
  perform public.send_notification(v_share.profile_id, v_type, jsonb_build_object(
    'title', v_title,
    'body', v_body,
    'bookingId', v_share.booking_id,
    'words', 'values', 'variant', v_variant, 'venue', v_venue_name,
    'card_cents', v_row.card_back_cents, 'credit_cents', v_row.credit_back_cents,
    'cash_cents', v_row.cash_back_cents));
  return v_row;
end;
$$;

revoke all on function public.late_share_refund_give(uuid, text, integer, uuid, uuid) from public, anon, authenticated;
grant execute on function public.late_share_refund_give(uuid, text, integer, uuid, uuid) to service_role;

-- ---- A late canceller whose spot is filled ---------------------------------------

-- Panos, 9 December: the refund only when it makes nobody pay more. True
-- when the players in the booking (or the side, p_side) still cover its
-- pitch price at their normal shares, with the pitch parts kept from late
-- cancels other than p_exclude: what collection_amounts and
-- collection_amounts_side (20261123014011_pay_b1b_half_pitch.sql) count.
create or replace function public.late_fill_covered(p_booking_id uuid, p_side text, p_exclude uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_amount integer;
  v_players integer;
  v_joined integer;
  v_booker_joined boolean;
  v_kept integer;
  v_per integer;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if p_side is null then
    v_amount := v_booking.amount_cents;
    v_players := v_booking.capacity;
  else
    select * into v_side from public.booking_sides where booking_id = p_booking_id and side = p_side;
    v_amount := v_side.pitch_cents;
    v_players := v_side.players;
  end if;
  if v_amount is null or coalesce(v_players, 0) < 1 then
    return false;
  end if;

  select count(*),
         coalesce(bool_or(case when p_side is null then s.is_booker else s.profile_id = v_side.captain_id end), false)
  into v_joined, v_booker_joined
  from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.side is not distinct from p_side and s.status in ('pending', 'authorized', 'paid');

  select coalesce(sum(coalesce(s.pitch_cents, 0) - s.cash_cents
                      + case when s.payment_method = 'cash' and s.cash_received_at is not null
                             then coalesce((select sum(m.venue_cents) from public.money_ledger m
                                            where m.share_id = s.id and m.kind = 'cash_received'), 0)
                             else 0 end
                      - case when s.switch_credit_issued_at is not null
                                  and (s.payment_method = 'card' or s.cash_received_at is not null)
                             then s.switch_credit_cents else 0 end), 0)::integer
  into v_kept
  from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.side is not distinct from p_side and s.status = 'forfeited'
    and s.id <> p_exclude;

  v_per := v_amount / v_players;
  return v_amount - v_kept <= v_joined * v_per + case when v_booker_joined then v_amount % v_players else 0 end;
end;
$$;

revoke all on function public.late_fill_covered(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.late_fill_covered(uuid, text, uuid) to service_role;

-- A new player's payment was taken (p_share): the earliest player who
-- cancelled their own spot after the cutoff before p_share joined, on the
-- same booking (the same side of a half pitch) and not yet given anything
-- back, gets their share back less the booking's fee, as in window 2. One
-- refund per new paying player; nothing when it would make anyone pay more.
-- Whole and half pitches only (not Losers pay, not La Rouleta: Panos, 9
-- December). The canceller's share becomes 'credited' (partly kept, as a
-- window-2 cancel), so collection stops counting its pitch part. Returns
-- the refund, or null.
create or replace function public.late_fill_refund(p_share_id uuid)
returns public.late_share_refunds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new public.booking_payment_shares;
  v_booking public.venue_bookings;
  v_late public.booking_payment_shares;
  v_row public.late_share_refunds;
begin
  select * into v_new from public.booking_payment_shares where id = p_share_id;
  select * into v_booking from public.venue_bookings where id = v_new.booking_id for update;
  if v_booking.id is null or not v_booking.no_credit_refunds or v_booking.status <> 'confirmed'
     or coalesce(v_booking.booking_kind, 'whole') not in ('whole', 'half') or v_booking.losers_pay
     or v_booking.payment_mode is null
     or exists (select 1 from public.late_share_refunds r where r.filled_by_share_id = v_new.id)
     or exists (select 1 from public.venue_payouts p where p.booking_id = v_booking.id and p.status in ('pending', 'sent')) then
    return null;
  end if;

  select s.* into v_late
  from public.booking_payment_shares s
  join lateral (
    select min(c.cancelled_at) as cancelled_at
    from public.booking_cancellation_lines l
    join public.booking_cancellations c on c.id = l.cancellation_id
    where l.share_id = s.id and l."window" = 'late' and c.scope = 'my_spot' and l.work <> 'pending'
  ) lc on lc.cancelled_at is not null
  where s.booking_id = v_new.booking_id and s.status = 'forfeited' and s.id <> v_new.id
    and s.side is not distinct from v_new.side
    and lc.cancelled_at < v_new.created_at
    and not exists (select 1 from public.late_share_refunds r where r.share_id = s.id)
  order by lc.cancelled_at, s.id
  limit 1;
  if v_late.id is null or not public.late_fill_covered(v_new.booking_id, v_new.side, v_late.id) then
    return null;
  end if;

  v_row := public.late_share_refund_give(v_late.id, 'filled', v_booking.cancel_fee_cents, v_new.id, null);
  if v_row.id is not null then
    update public.booking_payment_shares set status = 'credited' where id = v_late.id;
  end if;
  return v_row;
end;
$$;

revoke all on function public.late_fill_refund(uuid) from public, anon, authenticated;
grant execute on function public.late_fill_refund(uuid) to service_role;

-- A card or credit payment is taken before kickoff; a cash player's cash is
-- ticked (even after kickoff, until the booking is paid out: Panos, 9
-- December). Named to fire after booking_payment_shares_credit and
-- booking_payment_shares_switch_taken (triggers fire in name order).
create or replace function public.share_paid_fills_late_spot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_method = 'cash' then
    if new.cash_received_at is not null and old.cash_received_at is null
       and new.status in ('pending', 'authorized', 'paid') then
      perform public.late_fill_refund(new.id);
    end if;
  elsif new.status = 'paid' and old.status is distinct from 'paid'
        and now() < (select public.booking_kickoff_at(b.booking_day, b.start_time)
                     from public.venue_bookings b where b.id = new.booking_id) then
    perform public.late_fill_refund(new.id);
  end if;
  return null;
end;
$$;

revoke all on function public.share_paid_fills_late_spot() from public, anon, authenticated;

create trigger booking_shares_late_filled
  after update of status, cash_received_at on public.booking_payment_shares
  for each row execute function public.share_paid_fills_late_spot();

-- ---- Goodwill refund for one player ------------------------------------------------

-- Why staff can't give p_share a goodwill refund now, or null if they can.
-- After the booking's cutoff, until it is paid out (a pending payout counts),
-- once per share; a player still in the game (paid, or ticked cash) or one
-- who cancelled late and got nothing back (Panos, 9 December).
create or replace function public.goodwill_refusal(p_share public.booking_payment_shares)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_amounts record;
begin
  select * into v_booking from public.venue_bookings where id = p_share.booking_id;
  if v_booking.id is null then
    return 'not_found';
  end if;
  if not v_booking.no_credit_refunds then
    return 'old_policy';
  end if;
  -- Panos, 9 December: whole and half pitches only for now, like the
  -- filled-spot refund.
  if coalesce(v_booking.booking_kind, 'whole') not in ('whole', 'half') or v_booking.losers_pay then
    return 'goodwill_not_available';
  end if;
  if v_booking.status <> 'confirmed' then
    return 'booking_cancelled';
  end if;
  if now() < public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time)
             - make_interval(hours => v_booking.refund_cutoff_hours) then
    return 'before_cutoff';
  end if;
  if exists (select 1 from public.venue_payouts p where p.booking_id = v_booking.id and p.status in ('pending', 'sent')) then
    return 'paid_out';
  end if;
  if exists (select 1 from public.late_share_refunds r where r.share_id = p_share.id) then
    return 'already_refunded';
  end if;
  -- A ticked cash player is 'paid' (the card fee); unticked, nothing comes
  -- back (nothing_to_refund below).
  if not (p_share.status = 'paid'
          or (p_share.status = 'forfeited'
              and exists (select 1 from public.booking_cancellation_lines l
                          join public.booking_cancellations c on c.id = l.cancellation_id
                          where l.share_id = p_share.id and l."window" = 'late' and c.scope = 'my_spot'
                            and l.work <> 'pending'))) then
    return 'not_refundable';
  end if;
  select * into v_amounts
  from public.late_share_refund_amounts(p_share, coalesce(p_share.fee_cents, 0) + coalesce(p_share.credit_fee_cents, 0));
  if v_amounts.card_back_cents + v_amounts.credit_back_cents + v_amounts.cash_back_cents = 0 then
    return 'nothing_to_refund';
  end if;
  return null;
end;
$$;

revoke all on function public.goodwill_refusal(public.booking_payment_shares) from public, anon, authenticated;
grant execute on function public.goodwill_refusal(public.booking_payment_shares) to service_role;

-- "Refund this player" on the venue dashboard (P1d screens, Dimitris): the
-- player's part of the pitch goes back (the card part to the card, the
-- credit part to its credit, ticked cash handed back); Futty keeps the
-- service fee, which already paid Stripe's fee, so the venue owes nothing
-- else and simply gets that much less. The other shares don't change.
-- The card refund is made by run-payment-jobs.
create or replace function public.refund_player_goodwill(p_share_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
  v_venue_id uuid;
  v_refusal text;
  v_row public.late_share_refunds;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_share from public.booking_payment_shares where id = p_share_id;
  select b.venue_id into v_venue_id from public.venue_bookings b where b.id = v_share.booking_id for update;
  if v_share.id is null or v_venue_id is null or not public.is_venue_staff(v_venue_id, auth.uid()) then
    raise exception 'not_venue_staff';
  end if;
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  v_refusal := public.goodwill_refusal(v_share);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;
  v_row := public.late_share_refund_give(v_share.id, 'goodwill',
    coalesce(v_share.fee_cents, 0) + coalesce(v_share.credit_fee_cents, 0), null, auth.uid());
  return jsonb_build_object(
    'refund_id', v_row.id, 'share_id', v_row.share_id,
    'card_back_cents', v_row.card_back_cents, 'credit_back_cents', v_row.credit_back_cents,
    'cash_back_cents', v_row.cash_back_cents,
    'total_cents', v_row.card_back_cents + v_row.credit_back_cents + v_row.cash_back_cents);
end;
$$;

revoke all on function public.refund_player_goodwill(uuid) from public, anon;
grant execute on function public.refund_player_goodwill(uuid) to authenticated, service_role;

-- For the dashboard's "Refund this player": the booking's shares that can
-- get a goodwill refund now, and what each would get back. Empty before the
-- cutoff and once the booking is paid out. Staff of the venue only.
create or replace function public.venue_goodwill_refund_options(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_venue_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select b.venue_id into v_venue_id from public.venue_bookings b where b.id = p_booking_id;
  if v_venue_id is null or not public.is_venue_staff(v_venue_id, auth.uid()) then
    raise exception 'not_venue_staff';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'share_id', s.id, 'profile_id', s.profile_id,
             'player_name', coalesce(nullif(trim(p.full_name), ''), p.username, 'Player'),
             'cancelled', s.status = 'forfeited',
             'card_back_cents', a.card_back_cents, 'credit_back_cents', a.credit_back_cents,
             'cash_back_cents', a.cash_back_cents,
             'total_cents', a.card_back_cents + a.credit_back_cents + a.cash_back_cents)
           order by s.is_booker desc, s.created_at, s.id)
    from public.booking_payment_shares s
    left join public.profiles p on p.id = s.profile_id
    cross join lateral public.late_share_refund_amounts(s, coalesce(s.fee_cents, 0) + coalesce(s.credit_fee_cents, 0)) a
    where s.booking_id = p_booking_id and public.goodwill_refusal(s) is null), '[]'::jsonb);
end;
$$;

revoke all on function public.venue_goodwill_refund_options(uuid) from public, anon;
grant execute on function public.venue_goodwill_refund_options(uuid) to authenticated, service_role;

-- ---- The card refunds (run-payment-jobs) ---------------------------------------------

-- Late refunds with a card part still to refund, keyed
-- late-share-refund-<row id>. A share whose card part is still being taken
-- waits: its amount was worked out from what was taken.
create or replace function public.late_share_refunds_due()
returns table (refund_id uuid, booking_id uuid, share_id uuid, kind text, stripe_intent_id text, amount_cents integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.booking_id, r.share_id, r.kind, r.stripe_intent_id, r.card_back_cents
  from public.late_share_refunds r
  where r.work = 'pending' and r.next_attempt_at <= now() and r.stripe_intent_id is not null
  order by r.created_at, r.id;
$$;

-- The card refund went through (p_refund_id): in the ledger with its
-- reason, the venue's part first, once.
create or replace function public.late_share_refund_done(p_refund_id uuid, p_stripe_refund_id text, p_amount_cents integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.late_share_refunds;
begin
  select * into v_row from public.late_share_refunds where id = p_refund_id for update;
  if v_row.id is null or v_row.card_back_cents = 0 then
    raise exception 'late_refund_not_found';
  end if;
  if v_row.work = 'done' then
    return false;
  end if;
  if p_amount_cents is distinct from v_row.card_back_cents then
    raise exception 'amount_mismatch';
  end if;
  perform public.record_intent_refund(v_row.stripe_intent_id, p_stripe_refund_id, p_amount_cents,
    case v_row.kind when 'filled' then 'late_filled_refund' else 'goodwill_refund' end);
  update public.late_share_refunds
  set work = 'done', done_at = now(), stripe_refund_id = p_stripe_refund_id, last_error = null
  where id = p_refund_id;
  return true;
end;
$$;

-- Stripe refused it: tried again later (money_backoff_at), as cancellation
-- lines are; the founders are told after the third failure.
create or replace function public.late_share_refund_failed(p_refund_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.late_share_refunds;
begin
  update public.late_share_refunds
  set attempts = attempts + 1, last_error = p_error, next_attempt_at = public.money_backoff_at(attempts + 1)
  where id = p_refund_id and work = 'pending'
  returning * into v_row;
  if v_row.attempts = 3 then
    insert into public.admin_alerts (kind, booking_id, share_id, details)
    values ('late_refund_failing', v_row.booking_id, v_row.share_id, jsonb_build_object(
      'refund_id', v_row.id, 'kind', v_row.kind, 'attempts', v_row.attempts, 'last_error', p_error,
      'stripe_intent_id', v_row.stripe_intent_id))
    on conflict do nothing;
  end if;
end;
$$;

revoke all on function public.late_share_refunds_due() from public, anon, authenticated;
revoke all on function public.late_share_refund_done(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.late_share_refund_failed(uuid, text) from public, anon, authenticated;
grant execute on function public.late_share_refunds_due() to service_role;
grant execute on function public.late_share_refund_done(uuid, text, integer) to service_role;
grant execute on function public.late_share_refund_failed(uuid, text) to service_role;

-- ---- The venue cancels after a goodwill refund -------------------------------------

-- As in 20261208194656_pay_switch_seven_to_five.sql, with P1d's change marked:
-- what a goodwill refund gave back is not the player's any more, so the
-- venue cancelling gives back only the rest (the service fee), never twice.
CREATE OR REPLACE FUNCTION public.cancellation_plan_modes(p_booking_id uuid, p_scope text, p_profile_id uuid, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_kickoff timestamptz;
  v_own public.booking_payment_shares;
  v_share public.booking_payment_shares;
  v_guarantee public.booking_guarantees;
  v_late_team boolean;
  v_lines jsonb := '[]'::jsonb;
  v_has_money boolean;
  v_value integer;
  v_paid integer;
  v_card_taken boolean;
  v_window text;
  v_action text;
  v_kept integer;
  v_credit integer;
  v_refund integer;
  v_capture boolean;
  v_keep_unit integer;
  v_taken integer;
  v_fee jsonb := null;
  v_cash integer;
  v_cash_back integer;
  v_cash_credit integer;
  v_cash_share public.booking_payment_shares;
  v_cash_window text;
  v_switch_back integer;
  v_switch_new integer;
  v_card_left integer;
  v_credit_left integer;
  v_side public.booking_sides;                 -- B1c: on a half pitch, the side its captain cancels
  v_both boolean := false;                     -- B1c: he captains both sides (he paid the whole pitch)
  v_lone boolean := true;                      -- B1c: no other side left, so the booking goes
  v_team_players integer;                      -- B1c: the players a "pay for everyone" payment covered
  v_other public.booking_other_half_payments;  -- B1c: "Pay the whole pitch and play"
  v_captain_window text;
  v_new boolean;                               -- P1a: the booking is under the 7 December policy
  v_cutoff interval;                           -- P1a: the booking's own cutoff
  v_kept_card integer;                         -- P1a: the fee kept from the card part
  v_cash_kept integer;                         -- P1a: the fee kept from ticked cash
begin
  if p_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  if p_scope is null or p_scope not in ('my_spot', 'whole_team', 'venue') then
    raise exception 'invalid_scope';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  if v_booking.payment_mode is null then
    raise exception 'legacy_booking';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'already_cancelled';
  end if;
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  if p_at >= v_kickoff then
    raise exception 'booking_started';
  end if;

  -- B1c: on a half pitch each captain is the booker of his own half: his
  -- "whole team" is his side (both sides, once he paid the whole pitch).
  if v_booking.booking_kind = 'half' and p_scope = 'whole_team' then
    select * into v_side from public.booking_sides
    where booking_id = p_booking_id and captain_id = p_profile_id and left_at is null
    order by side limit 1;
    if v_side.booking_id is null then
      raise exception 'not_your_booking';
    end if;
    v_both := (select count(*) from public.booking_sides
               where booking_id = p_booking_id and captain_id = p_profile_id and left_at is null) = 2;
    v_lone := v_both or (select count(*) from public.booking_sides
                         where booking_id = p_booking_id and left_at is null) = 1;
  end if;
  if p_scope = 'whole_team' and v_booking.created_by is distinct from p_profile_id and v_side.booking_id is null then
    raise exception 'not_your_booking';
  end if;
  if p_scope = 'venue' and not exists (
    select 1 from public.venues where id = v_booking.venue_id and owner_profile_id = p_profile_id
  ) then
    raise exception 'not_your_venue';
  end if;
  if p_scope = 'my_spot' then
    select * into v_own from public.booking_payment_shares
    where booking_id = p_booking_id and profile_id = p_profile_id
      and status in ('pending', 'authorized', 'paid', 'covered');
    if v_own.id is null then
      raise exception 'not_in_booking';
    end if;
    if v_own.is_booker and v_booking.payment_mode = 'pay_all' then
      raise exception 'use_whole_team';
    end if;
    -- B1c: a captain whose side paid for everyone cancels his side.
    if v_booking.booking_kind = 'half' and exists (
         select 1 from public.booking_sides s
         where s.booking_id = p_booking_id and s.captain_id = p_profile_id and s.payment_mode = 'pay_all' and s.left_at is null) then
      raise exception 'use_whole_team';
    end if;
  end if;

  -- P1a: the booking's own cutoff and fee, and its policy.
  v_new := v_booking.no_credit_refunds;
  v_cutoff := make_interval(hours => v_booking.refund_cutoff_hours);
  v_late_team := p_at > v_kickoff - v_cutoff;
  v_keep_unit := v_booking.cancel_fee_cents;
  -- €1 for each player a "pay for everyone" payment covered: the booking's,
  -- or on a half pitch the captain's side's (B1c). One for a player's spot.
  v_team_players := case
    when v_side.booking_id is not null then case when v_side.payment_mode = 'pay_all' then v_side.players else 1 end
    when v_booking.booking_kind = 'half' then 1
    when v_booking.payment_mode = 'pay_all' then coalesce(v_booking.booked_capacity, v_booking.capacity)
    else 1 end;

  for v_share in
    select s.* from public.booking_payment_shares s
    where s.booking_id = p_booking_id
      and (s.status in ('pending', 'authorized', 'paid', 'covered')
           -- Q1: forfeited by a late cancellation of the player's own spot
           -- (not the €1 of a middle-window one).
           or (p_scope = 'venue' and s.status = 'forfeited'
               and exists (select 1 from public.booking_cancellation_lines l
                           where l.share_id = s.id and l."window" = 'late')))
      and (p_scope <> 'my_spot' or s.id = v_own.id)
      and (v_side.booking_id is null or v_both or s.side = v_side.side)
    order by s.is_booker desc, s.created_at, s.id
  loop
    v_kept := 0;
    v_credit := 0;
    v_refund := 0;
    v_capture := false;
    v_window := null;
    -- P12: what a switch to more players already gave back is not the
    -- player's any more. Its credit came back to the credit that paid for
    -- the share first; the rest came out of the card part (or the cash).
    v_switch_back := case when v_share.switch_credit_issued_at is not null then v_share.switch_credit_back_cents else 0 end;
    v_switch_new := case when v_share.switch_credit_issued_at is not null
                         then v_share.switch_credit_cents - v_share.switch_credit_back_cents else 0 end;
    v_card_left := v_share.amount_cents - case when v_share.payment_method = 'card' then v_switch_new else 0 end;
    v_credit_left := v_share.credit_cents - v_switch_back;
    -- P1d: what a goodwill refund gave back (its cash went back as a
    -- reversing cash_received row, already out of the cash below).
    select v_card_left - coalesce(sum(r.card_back_cents), 0), v_credit_left - coalesce(sum(r.credit_back_cents), 0)
    into v_card_left, v_credit_left
    from public.late_share_refunds r where r.share_id = v_share.id;

    if v_share.status = 'forfeited' then
      v_card_taken := v_share.amount_cents > 0 and v_share.stripe_payment_intent_id is not null
        and exists (select 1 from public.money_ledger m
                    where m.kind = 'capture' and m.stripe_id = v_share.stripe_payment_intent_id);
      v_window := 'venue';
      if v_share.amount_cents > 0 and v_share.stripe_payment_intent_id is not null and not v_card_taken then
        -- The card part was never taken: whatever hold is left is released.
        v_paid := v_share.amount_cents;
        v_value := v_paid + v_credit_left;
        v_action := 'release';
      else
        v_paid := case when v_card_taken then v_card_left else 0 end;
        v_value := v_paid + v_credit_left;
        -- P1a: under the new policy back at once, with no choice.
        v_action := case when v_value = 0 then 'none' when v_new then 'refund' else 'refund_choice' end;
        if v_value = 0 then
          v_window := null;
        end if;
      end if;
      v_refund := v_value;
      v_has_money := v_value > 0;
    else
      v_has_money := v_share.status in ('authorized', 'paid') and v_share.amount_cents + v_share.credit_cents > 0;
      v_value := case when v_has_money then v_card_left + v_credit_left else 0 end;
      v_paid := case when v_has_money then v_card_left else 0 end;

      if not v_has_money then
        v_action := case when v_share.stripe_payment_intent_id is not null and v_share.status = 'pending'
                         then 'release' else 'none' end;
      elsif p_scope = 'venue' then
        v_window := 'venue';
        v_action := case when v_share.status = 'authorized' then 'release' when v_new then 'refund' else 'refund_choice' end;
        v_refund := v_value;
      elsif p_scope = 'my_spot' or v_share.is_booker or v_share.profile_id = v_side.captain_id then
        v_window := public.cancellation_window(v_share, v_kickoff, p_at);
        if v_window = 'free' then
          v_action := 'release';
          v_refund := v_value;
        elsif v_window = 'middle' and v_new then
          -- P1a: the fee is kept from the card part first, then the credit;
          -- the rest of the card part goes back to the card, the rest of the
          -- credit to the credit it came from.
          v_kept := least(v_value, v_keep_unit * v_team_players);
          v_kept_card := least(v_kept, v_paid);
          v_refund := v_paid - v_kept_card;
          v_credit := v_credit_left - (v_kept - v_kept_card);
          v_action := case when v_refund + v_credit > 0 then 'keep_and_refund' else 'keep' end;
          v_capture := v_share.status = 'authorized';
        elsif v_window = 'middle' then
          v_kept := least(v_value, v_keep_unit * v_team_players);
          v_credit := v_value - v_kept;
          v_action := case when v_credit > 0 then 'keep_and_credit' else 'keep' end;
          v_capture := v_share.status = 'authorized';
        else
          v_action := 'keep';
          v_kept := v_value;
          v_capture := v_share.status = 'authorized';
        end if;
      else
        v_window := 'other';
        if v_late_team then
          v_action := 'keep';
          v_kept := v_value;
          v_capture := v_share.status = 'authorized';
        elsif v_share.status = 'authorized' then
          v_action := 'release';
          v_refund := v_value;
        else
          v_action := case when v_new then 'refund' else 'refund_choice' end;   -- P1a
          v_refund := v_value;
        end if;
      end if;
    end if;

    -- Ticked cash (decided 13 November, Dimitris; for Panos to confirm)
    -- follows the cancellation rules as if it had been paid by card, beside
    -- the card amounts above, which alone reach Stripe: it goes back where a
    -- card player gets money back (the venue cancelling, a cancel in the
    -- free hour, a whole-team cancel more than 6 hours before kickoff); in
    -- the middle window the €1 is kept over card and cash together and the
    -- rest of the cash becomes credit at the venue; a late cancel keeps it.
    v_cash := coalesce((select sum(m.venue_cents) from public.money_ledger m
                        where m.share_id = v_share.id and m.kind = 'cash_received'), 0)
              -- P1a: under the new policy the switch's cash went back as a
              -- reversing cash_received row, already in the sum.
              -- P2: after 7 v 7 -> 5 v 5 too, on any booking.
              - case when v_share.payment_method = 'cash' and not v_new and v_booking.booked_amount_cents is null
                     then v_switch_new else 0 end;
    v_cash_back := 0;
    v_cash_credit := 0;
    v_cash_kept := 0;
    if v_cash > 0 then
      if p_scope = 'venue' then
        v_cash_back := v_cash;
      elsif p_scope = 'my_spot' or v_share.is_booker or v_share.profile_id = v_side.captain_id then
        -- The window a card player who paid then would be in; with nothing
        -- paid in the app, the cash is the payment.
        v_cash_share := v_share;
        if v_cash_share.held_at is null and v_cash_share.paid_at is null then
          v_cash_share.held_at := v_cash_share.cash_received_at;
          v_cash_share.capture_due_at := null;
        end if;
        v_cash_window := public.cancellation_window(v_cash_share, v_kickoff, p_at);
        if v_cash_window = 'free' then
          v_cash_back := v_cash;
        elsif v_cash_window = 'middle' and v_new then
          -- P1a (Panos, 7 December): the fee comes from the card first, then
          -- the cash; the venue owes Futty what it kept from the cash, and
          -- hands the rest back in cash.
          v_cash_kept := least(v_cash, greatest(least(v_value + v_cash, v_keep_unit * v_team_players) - v_kept, 0));
          v_cash_back := v_cash - v_cash_kept;
          if v_cash_back > 0 and v_action in ('keep', 'none') then
            v_action := 'keep_and_refund';
          end if;
        elsif v_cash_window = 'middle' then
          v_cash_credit := v_cash - (least(v_value + v_cash,
                                           v_keep_unit * v_team_players)
                                     - v_kept);
          if v_cash_credit > 0 and v_action in ('keep', 'none') then
            v_action := 'keep_and_credit';
          end if;
        end if;
        v_window := coalesce(v_window, v_cash_window);
      elsif not v_late_team then
        v_cash_back := v_cash;
      end if;
    end if;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'share_id', v_share.id,
      'guarantee_id', null,
      'profile_id', v_share.profile_id,
      'is_booker', v_share.is_booker,
      'window', v_window,
      'action', v_action,
      'paid_cents', v_paid,
      'fee_cents', case when v_paid > 0 then coalesce(v_share.fee_cents, 0) else 0 end,
      'credit_used_cents', case when v_has_money then v_credit_left else 0 end,
      'value_cents', v_value,
      'kept_cents', v_kept,
      'credit_cents', v_credit,
      'refund_cents', v_refund,
      'needs_capture', v_capture,
      'stripe_intent_id', v_share.stripe_payment_intent_id,
      'cash_cents', v_cash,
      'cash_back_cents', v_cash_back,
      'cash_credit_cents', v_cash_credit,
      'cash_kept_cents', v_cash_kept
    ));
  end loop;

  -- B1c: a booking can have a guarantee per captain; a captain cancelling
  -- his side releases his own.
  if p_scope <> 'my_spot' then
    for v_guarantee in
      select * from public.booking_guarantees
      where booking_id = p_booking_id and status <> 'cancelled'
        and (v_side.booking_id is null or profile_id = v_side.captain_id)
      order by created_at, id
    loop
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'share_id', null, 'guarantee_id', v_guarantee.id, 'profile_id', v_guarantee.profile_id, 'is_booker', true,
        'window', null, 'action', 'release', 'paid_cents', 0, 'fee_cents', 0, 'credit_used_cents', 0,
        'value_cents', 0, 'kept_cents', 0, 'credit_cents', 0, 'refund_cents', 0, 'needs_capture', false,
        'stripe_intent_id', v_guarantee.stripe_payment_intent_id,
        'cash_cents', 0, 'cash_back_cents', 0, 'cash_credit_cents', 0));
    end loop;
  end if;

  -- B1c: after "Pay the whole pitch and play", his two payments are one
  -- "pay for everyone" booking (decided 23 November): the other half
  -- follows his first payment's window, €1 for each of its players kept in
  -- the middle window and the rest credit at the venue.
  if v_side.booking_id is not null then
    select * into v_other from public.booking_other_half_payments
    where booking_id = p_booking_id and profile_id = p_profile_id and status = 'paid';
    if v_other.id is not null then
      select public.cancellation_window(s, v_kickoff, p_at) into v_captain_window
      from public.booking_payment_shares s where s.booking_id = p_booking_id and s.profile_id = p_profile_id;
      v_kept := case v_captain_window
        when 'free' then 0
        when 'middle' then least(v_other.amount_cents, v_keep_unit * (v_booking.capacity / 2))
        else v_other.amount_cents end;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'share_id', null, 'guarantee_id', null, 'other_half_id', v_other.id, 'profile_id', p_profile_id, 'is_booker', true,
        'window', v_captain_window,
        -- P1a: under the new policy the card gets it back, never credit.
        'action', case
          when v_captain_window = 'free' then case when v_new then 'refund' else 'refund_choice' end
          when v_captain_window = 'middle' and v_other.amount_cents > v_kept
            then case when v_new then 'keep_and_refund' else 'keep_and_credit' end
          else 'keep' end,
        'paid_cents', v_other.amount_cents, 'fee_cents', v_other.fee_cents, 'credit_used_cents', 0,
        'value_cents', v_other.amount_cents, 'kept_cents', v_kept,
        'credit_cents', case when v_captain_window = 'middle' and not v_new then v_other.amount_cents - v_kept else 0 end,
        'refund_cents', case when v_captain_window = 'free' then v_other.amount_cents
                             when v_captain_window = 'middle' and v_new then v_other.amount_cents - v_kept
                             else 0 end,
        'needs_capture', false, 'stripe_intent_id', v_other.stripe_payment_intent_id,
        'cash_cents', 0, 'cash_back_cents', 0, 'cash_credit_cents', 0, 'cash_kept_cents', 0));
    end if;
  end if;

  -- B1c: on a half pitch, his side's players and his own charge.
  if p_scope = 'whole_team' and coalesce(v_side.payment_mode, v_booking.payment_mode) <> 'pay_all' and not v_late_team then
    select count(*) into v_taken from public.booking_payment_shares
    where booking_id = p_booking_id and not is_booker and status = 'paid' and amount_cents > 0
      and (v_side.booking_id is null or (profile_id <> v_side.captain_id and (v_both or side = v_side.side)));
    if v_taken > 0 then
      v_fee := jsonb_build_object('profile_id', coalesce(v_side.captain_id, v_booking.created_by), 'players', v_taken,
                                  'amount_cents', v_keep_unit * v_taken);   -- P1a: the booking's fee
    end if;
  end if;

  return jsonb_build_object(
    'booking_id', p_booking_id,
    'scope', p_scope,
    'payment_mode', v_booking.payment_mode,
    'kickoff_at', v_kickoff,
    'refunds_stop_at', v_kickoff - v_cutoff,   -- P1a: the booking's cutoff
    'cancels_booking', p_scope <> 'my_spot' and v_lone,
    'side', v_side.side,
    'lines', v_lines,
    'booker_fee', v_fee,
    'quote', md5(jsonb_build_object('booking_id', p_booking_id, 'scope', p_scope, 'lines', v_lines,
                                    'booker_fee', v_fee)::text)
  );
end;
$function$;

-- ---- Payouts ------------------------------------------------------------------------

-- payout_ready_at: as in 20261209140500_pay_menu_orders.sql, and (P1d) not
-- while a late refund still has a card refund to make.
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
                where o.booking_id = p_booking.id and o.refund_state = 'due')
     -- P1d: a late refund's card part still to make at Stripe.
     or exists (select 1 from public.late_share_refunds r
                where r.booking_id = p_booking.id and r.work = 'pending') then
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

-- ---- Checkout: "If you pay now" (Panos, 8 December) --------------------------------------

-- The window-2 amounts for a payment by card and credit if made now at
-- p_venue_id (its cutoff, today's €0.50): what is kept and what goes back
-- to the card and to the credit, as cancellation_moments works them out.
create or replace function public.cancellation_back_if_paid_now(p_venue_id uuid, p_kickoff timestamptz,
                                                                p_card_cents integer, p_credit_cents integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('fee_cents', m -> 'fee_cents', 'card_back_cents', m -> 'card_back_cents',
                            'credit_back_cents', m -> 'credit_back_cents')
  from (select public.cancellation_moments(
          p_kickoff,
          coalesce((select v.refund_cutoff_hours from public.venues v where v.id = p_venue_id),
                   (select r.refund_cutoff_default_hours from public.app_rules r where r.id)),
          (select r.cancel_fee_cents from public.app_rules r where r.id),
          p_card_cents, p_credit_cents, 1, null, true) as m) x;
$$;

revoke all on function public.cancellation_back_if_paid_now(uuid, timestamptz, integer, integer)
  from public, anon, authenticated;
grant execute on function public.cancellation_back_if_paid_now(uuid, timestamptz, integer, integer) to service_role;

-- As in 20261208120005_pay_cancel_policy_functions.sql, with P1d's change
-- marked: "If you pay now" also carries the window-2 amounts for a
-- half-pitch share (half) and for the caller's own whole-pitch share paid
-- with their credit at the venue (with_credit, split as booking_quote's
-- each_pays.mine.with_credit). Losers pay keeps the times and the fee per
-- player only (at checkout its money is a hold).
CREATE OR REPLACE FUNCTION public.booking_quote_v2(p_venue_id uuid, p_day date, p_start time without time zone, p_end time without time zone, p_format text, p_players_per_side integer DEFAULT 5)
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
  v_half integer;
  v_kickoff timestamptz;
  v_in_debt boolean;
  w_all record; w_mine record; w_each record; w_cash record;
  h_all record; h_mine record; h_each record;
  l_all record; l_mine record; l_spot record;  -- B1d
  v_quote jsonb;
  v_credit integer;                            -- P1d: the caller's credit at the venue
  v_with_credit record;                        -- P1d: their own share paid with it
  v_credit_back jsonb;                         -- P1d: and what window 2 gives back then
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
  v_half := v_price / 2;

  select * into w_all from public.money_share(v_price, v_players, 'pay_all', true, v_premium, 'card');
  select * into w_mine from public.money_share(v_price, v_players, 'each_pays_responsible', true, v_premium, 'card');
  select * into w_each from public.money_share(v_price, v_players, 'each_pays_responsible', false, false, 'card');
  select * into w_cash from public.money_share(v_price, v_players, 'each_pays_responsible', true, v_premium, 'cash');
  select * into h_all from public.money_share(v_half, v_players / 2, 'pay_all', true, v_premium, 'card');
  select * into h_mine from public.money_share(v_half, v_players / 2, 'each_pays_responsible', true, v_premium, 'card');
  select * into h_each from public.money_share(v_half, v_players / 2, 'each_pays_responsible', false, false, 'card');

  -- B1d: Losers pay holds (the whole pitch's price and players).
  select * into l_all from public.money_losers_pay_hold(v_price, v_players, 'pay_all', true, v_premium);
  select * into l_mine from public.money_losers_pay_hold(v_price, v_players, 'each_pays_responsible', true, v_premium);
  select * into l_spot from public.money_losers_pay_hold(v_price, v_players, 'each_pays_responsible', false, false);

  v_in_debt := public.profile_has_debt(v_uid);
  v_kickoff := public.booking_kickoff_at(p_day, p_start);

  v_quote := jsonb_build_object(
    'venue_id', p_venue_id, 'day', p_day, 'start_time', p_start, 'end_time', p_end, 'format', p_format,
    'players_per_side', p_players_per_side, 'players', v_players, 'pitch_cents', v_price, 'is_premium', v_premium,
    'kickoff_at', v_kickoff,
    'refunds_stop_at', v_kickoff - make_interval(hours => (select v.refund_cutoff_hours from public.venues v where v.id = p_venue_id)),  -- P1a: the venue's cutoff
    'non_refundable', public.money_is_non_refundable(now(), v_kickoff, make_interval(hours => (select v.refund_cutoff_hours from public.venues v where v.id = p_venue_id))),
    'whole', jsonb_build_object(
      'pay_all', jsonb_build_object('pitch_cents', w_all.pitch_cents, 'fee_cents', w_all.fee_cents,
                                    'card_cents', w_all.card_cents),
      'pay_for_myself', jsonb_build_object('card_cents', w_mine.card_cents, 'pitch_cents', w_mine.pitch_cents,
                                           'fee_cents', w_mine.fee_cents, 'player_cents', w_each.card_cents,
                                           'guarantee_cents', v_price),
      'cash', jsonb_build_object('card_cents', w_cash.card_cents, 'cash_cents', w_cash.cash_cents,
                                 'guarantee_cents', v_price)),
    'half', jsonb_build_object(
      'available', public.half_pitch_enabled(),
      'side_pitch_cents', v_half,
      'pay_all', jsonb_build_object('pitch_cents', h_all.pitch_cents, 'fee_cents', h_all.fee_cents,
                                    'card_cents', h_all.card_cents),
      'pay_for_myself', jsonb_build_object('card_cents', h_mine.card_cents, 'pitch_cents', h_mine.pitch_cents,
                                           'fee_cents', h_mine.fee_cents, 'player_cents', h_each.card_cents,
                                           'guarantee_cents', v_half),
      'losers_pay', jsonb_build_object(
        'available', public.half_pitch_enabled() and v_kickoff <= now() + public.rule_gipedo_max_ahead()
                     and v_kickoff >= now() + public.rule_gipedo_opponent_lead(),  -- 24 November: 24 hours to 5 days ahead
        'pay_all', jsonb_build_object('pitch_cents', l_all.pitch_cents, 'fee_cents', l_all.fee_cents,
                                      'card_cents', l_all.card_cents),
        'pay_for_myself', jsonb_build_object('card_cents', l_mine.card_cents, 'pitch_cents', l_mine.pitch_cents,
                                             'fee_cents', l_mine.fee_cents, 'spot_cents', l_spot.card_cents))),
    'in_debt', v_in_debt,
    'cash_allowed', not v_in_debt,
    'cancellation', public.cancellation_terms(p_venue_id),
    -- P1a: the three moments if the player pays now (their own share), and
    -- what paying for everyone would keep.
    'cancellation_moments', public.cancellation_moments_if_paid_now(p_venue_id, v_kickoff, w_mine.card_cents, w_all.card_cents, v_players)
  );
  -- P1d (Panos, 8 December): window 2 for a half-pitch share, and for the
  -- caller's own whole-pitch share paid with their credit (as booking_quote
  -- splits it, money_credit_payment), card and credit apart.
  v_credit := public.venue_credit_available_cents(v_uid, p_venue_id);
  if v_credit > 0 then
    select * into v_with_credit from public.money_credit_payment(w_mine.pitch_cents, w_mine.fee_cents, v_credit);
    v_credit_back := public.cancellation_back_if_paid_now(p_venue_id, v_kickoff, v_with_credit.card_cents,
                                                          v_with_credit.credit_cents);
  end if;
  v_quote := jsonb_set(v_quote, '{cancellation_moments}', (v_quote -> 'cancellation_moments') || jsonb_build_object(
    'half', public.cancellation_back_if_paid_now(p_venue_id, v_kickoff, h_mine.card_cents, 0),
    'with_credit', v_credit_back));
  -- Demo venue (spec 13 "Demo venue"): each player's pitch part at the
  -- venue; nothing by card, no fee, no guarantee, never non-refundable.
  if public.venue_is_demo(p_venue_id) then
    v_quote := v_quote
      || jsonb_build_object('demo', true, 'non_refundable', false)
      || jsonb_build_object('whole', jsonb_build_object(
           'pay_all', jsonb_build_object('pitch_cents', w_all.pitch_cents, 'fee_cents', 0, 'card_cents', 0),
           'pay_for_myself', jsonb_build_object('card_cents', 0, 'pitch_cents', w_cash.cash_cents, 'fee_cents', 0,
                                                'player_cents', 0, 'guarantee_cents', 0),
           'cash', jsonb_build_object('card_cents', 0, 'cash_cents', w_cash.cash_cents, 'guarantee_cents', 0)))
      || jsonb_build_object('half', jsonb_set(jsonb_set(v_quote -> 'half', '{available}', 'false'),
                                              '{losers_pay,available}', 'false'));
  else
    v_quote := v_quote || jsonb_build_object('demo', false);
  end if;
  return v_quote;
end;
$function$
;

-- ---- Collection: no top-up after a goodwill refund ----------------------------------

-- As in 20261123014011_pay_b1b_half_pitch.sql, with P1d's change marked.
create or replace function public.collection_amounts_side(p_booking_id uuid, p_side text)
returns table (
  share_id uuid,
  profile_id uuid,
  is_booker boolean,
  payment_method text,
  share_status text,
  due_pitch_cents integer,
  normal_pitch_cents integer,
  paid_pitch_cents integer,
  fee_cents integer,
  fee_paid boolean,
  cash_received boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_booking public.venue_bookings;
  v_joined integer;
  v_booker_joined boolean;
  v_kept integer;
  v_per integer;
  v_normal integer;
  v_due integer;
  v_leftover_share uuid;
  v_side public.booking_sides;
begin
  select * into v_booking from public.venue_bookings b where b.id = p_booking_id;
  select * into v_side from public.booking_sides sd where sd.booking_id = p_booking_id and sd.side = p_side;
  if v_booking.id is null or v_side.booking_id is null or v_side.payment_mode <> 'each_pays_responsible' then
    return;
  end if;

  select count(*), coalesce(bool_or(s.profile_id = v_side.captain_id), false) into v_joined, v_booker_joined
  from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.side = p_side and s.status in ('pending', 'authorized', 'paid');
  if v_joined = 0 then
    return;
  end if;

  -- The pitch part a late cancellation kept: an unticked cash player's
  -- pitch part was never paid, so it keeps none; ticked cash the venue
  -- keeps counts like a card payment (decided 10 November, "A late
  -- cancellation's kept money"): what was ticked, less any of it handed
  -- back. P12: less the switch credit the share was given before it was
  -- cancelled.
  select coalesce(sum(coalesce(s.pitch_cents, 0) - s.cash_cents
                      + case when s.payment_method = 'cash' and s.cash_received_at is not null
                             then coalesce((select sum(m.venue_cents) from public.money_ledger m
                                            where m.share_id = s.id and m.kind = 'cash_received'), 0)
                             else 0 end
                      - case when s.switch_credit_issued_at is not null
                                  and (s.payment_method = 'card' or s.cash_received_at is not null)
                             then s.switch_credit_cents else 0 end), 0)::integer into v_kept
  from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.side = p_side and s.status = 'forfeited';

  v_per := v_side.pitch_cents / v_side.players;
  v_normal := v_joined * v_per + case when v_booker_joined then v_side.pitch_cents % v_side.players else 0 end;
  v_due := greatest(v_side.pitch_cents - v_kept, v_normal);
  if not v_booker_joined then
    select s.id into v_leftover_share from public.booking_payment_shares s
    where s.booking_id = p_booking_id and s.side = p_side and s.status in ('pending', 'authorized', 'paid')
    order by s.created_at, s.id limit 1;
  end if;

  -- P1d (Panos, 9 December): a player given a goodwill refund who stays in
  -- the booking pays no top-up; his part is collected from nobody, so the
  -- venue gets that much less and nobody else pays more.
  return query
  select x.share_id, x.profile_id, x.is_booker, x.payment_method, x.share_status,
         (case when x.goodwill then x.paid_pitch_cents else x.due_pitch_cents end)::integer,
         x.normal_pitch_cents, x.paid_pitch_cents, x.fee_cents, x.fee_paid, x.cash_received
  from (
  select s.id, s.profile_id, s.is_booker, s.payment_method, s.status,
         (case when v_due = v_normal
               then v_per + case when s.profile_id = v_side.captain_id then v_side.pitch_cents % v_side.players else 0 end
               else v_due / v_joined
                    + case when s.profile_id = v_side.captain_id or s.id = v_leftover_share then v_due % v_joined else 0 end
          end)::integer,
         (v_per + case when s.profile_id = v_side.captain_id then v_side.pitch_cents % v_side.players else 0 end)::integer,
         -- P12: less the credit a switch to more players gives it.
         (case when s.payment_method = 'cash' and s.cash_received_at is not null
               -- Decided 16 November: ticked cash counts as paid, so a
               -- ticked cash player is topped up like everyone else. Staff
               -- ticked the share's cash part; a player who paid it by card
               -- after the match paid what was due then.
               then (case when s.cash_received_by is null and s.cash_intent_id is not null
                          then coalesce((select m.amount_cents from public.money_ledger m
                                         where m.kind = 'capture' and m.stripe_id = s.cash_intent_id
                                           and m.share_id = s.id),
                                        s.cash_cents)
                          else s.cash_cents end)
                    - s.switch_credit_cents
               when s.status in ('authorized', 'paid')
               then coalesce(s.pitch_cents, 0) - s.cash_cents
                    - case when s.payment_method = 'card' then s.switch_credit_cents else 0 end
               else 0 end)::integer,
         coalesce(s.fee_cents, 0),
         s.status in ('authorized', 'paid'),
         s.cash_received_at is not null,
         exists (select 1 from public.late_share_refunds g where g.share_id = s.id and g.kind = 'goodwill'),
         row_number() over (order by (s.profile_id = v_side.captain_id) desc, s.created_at, s.id)
  from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.side = p_side and s.status in ('pending', 'authorized', 'paid')
  ) x (share_id, profile_id, is_booker, payment_method, share_status, due_pitch_cents, normal_pitch_cents,
         paid_pitch_cents, fee_cents, fee_paid, cash_received, goodwill, ord)
  order by x.ord;
end;
$$;


-- As in 20261123014011_pay_b1b_half_pitch.sql, with P1d's change marked.
create or replace function public.collection_amounts(p_booking_id uuid)
returns table (
  share_id uuid,
  profile_id uuid,
  is_booker boolean,
  payment_method text,
  share_status text,
  due_pitch_cents integer,
  normal_pitch_cents integer,
  paid_pitch_cents integer,
  fee_cents integer,
  fee_paid boolean,
  cash_received boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_booking public.venue_bookings;
  v_joined integer;
  v_booker_joined boolean;
  v_kept integer;
  v_per integer;
  v_normal integer;
  v_due integer;
  v_leftover_share uuid;
begin
  select * into v_booking from public.venue_bookings b where b.id = p_booking_id;
  -- B1b: a half pitch is two sides, each counted on its own half, players
  -- and captain (collection_amounts_side).
  if v_booking.booking_kind = 'half' then
    return query select * from public.collection_amounts_side(p_booking_id, 'a')
                 union all
                 select * from public.collection_amounts_side(p_booking_id, 'b');
    return;
  end if;
  if v_booking.id is null or v_booking.payment_mode is null
     or v_booking.payment_mode not in ('each_pays_responsible', 'each_pays_own_spot') then
    return;
  end if;

  select count(*), coalesce(bool_or(s.is_booker), false) into v_joined, v_booker_joined
  from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.status in ('pending', 'authorized', 'paid');
  if v_joined = 0 then
    return;
  end if;

  -- The pitch part a late cancellation kept: an unticked cash player's
  -- pitch part was never paid, so it keeps none; ticked cash the venue
  -- keeps counts like a card payment (decided 10 November, "A late
  -- cancellation's kept money"): what was ticked, less any of it handed
  -- back. P12: less the switch credit the share was given before it was
  -- cancelled.
  select coalesce(sum(coalesce(s.pitch_cents, 0) - s.cash_cents
                      + case when s.payment_method = 'cash' and s.cash_received_at is not null
                             then coalesce((select sum(m.venue_cents) from public.money_ledger m
                                            where m.share_id = s.id and m.kind = 'cash_received'), 0)
                             else 0 end
                      - case when s.switch_credit_issued_at is not null
                                  and (s.payment_method = 'card' or s.cash_received_at is not null)
                             then s.switch_credit_cents else 0 end), 0)::integer into v_kept
  from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.status = 'forfeited';

  v_per := v_booking.amount_cents / v_booking.capacity;
  v_normal := v_joined * v_per + case when v_booker_joined then v_booking.amount_cents % v_booking.capacity else 0 end;
  v_due := greatest(v_booking.amount_cents - v_kept, v_normal);
  if not v_booker_joined then
    select s.id into v_leftover_share from public.booking_payment_shares s
    where s.booking_id = p_booking_id and s.status in ('pending', 'authorized', 'paid')
    order by s.created_at, s.id limit 1;
  end if;

  -- P1d (Panos, 9 December): a player given a goodwill refund who stays in
  -- the booking pays no top-up; his part is collected from nobody, so the
  -- venue gets that much less and nobody else pays more.
  return query
  select x.share_id, x.profile_id, x.is_booker, x.payment_method, x.share_status,
         (case when x.goodwill then x.paid_pitch_cents else x.due_pitch_cents end)::integer,
         x.normal_pitch_cents, x.paid_pitch_cents, x.fee_cents, x.fee_paid, x.cash_received
  from (
  select s.id, s.profile_id, s.is_booker, s.payment_method, s.status,
         (case when v_due = v_normal
               then v_per + case when s.is_booker then v_booking.amount_cents % v_booking.capacity else 0 end
               else v_due / v_joined
                    + case when s.is_booker or s.id = v_leftover_share then v_due % v_joined else 0 end
          end)::integer,
         (v_per + case when s.is_booker then v_booking.amount_cents % v_booking.capacity else 0 end)::integer,
         -- P12: less the credit a switch to more players gives it.
         (case when s.payment_method = 'cash' and s.cash_received_at is not null
               -- Decided 16 November: ticked cash counts as paid, so a
               -- ticked cash player is topped up like everyone else. Staff
               -- ticked the share's cash part; a player who paid it by card
               -- after the match paid what was due then.
               then (case when s.cash_received_by is null and s.cash_intent_id is not null
                          then coalesce((select m.amount_cents from public.money_ledger m
                                         where m.kind = 'capture' and m.stripe_id = s.cash_intent_id
                                           and m.share_id = s.id),
                                        s.cash_cents)
                          else s.cash_cents end)
                    - s.switch_credit_cents
               when s.status in ('authorized', 'paid')
               then coalesce(s.pitch_cents, 0) - s.cash_cents
                    - case when s.payment_method = 'card' then s.switch_credit_cents else 0 end
               else 0 end)::integer,
         coalesce(s.fee_cents, 0),
         s.status in ('authorized', 'paid'),
         s.cash_received_at is not null,
         exists (select 1 from public.late_share_refunds g where g.share_id = s.id and g.kind = 'goodwill'),
         row_number() over (order by s.is_booker desc, s.created_at, s.id)
  from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.status in ('pending', 'authorized', 'paid')
  ) x (share_id, profile_id, is_booker, payment_method, share_status, due_pitch_cents, normal_pitch_cents,
         paid_pitch_cents, fee_cents, fee_paid, cash_received, goodwill, ord)
  order by x.ord;
end;
$$;
