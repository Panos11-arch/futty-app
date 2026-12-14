-- iPhone retest, 14 December: the booking's cancel timeline promised more
-- than a cancel gives. After a 7 v 7 -> 5 v 5 switch on a "pay for
-- everyone" booking (€106.30 paid, €40.00 back to the card) the timeline
-- still said "€7.00 fee ... €99.30 back to your card", while cancelling
-- would give €59.30 back.
--
-- booking_cancellation_moments (spec 13, "What players see") now works from
-- exactly what the cancellation quote (cancellation_plan_modes) works from:
--   * cancellation_share_left: what is left of a share's payment once a
--     switch, a goodwill refund and a move to a smaller format gave some
--     back, and a bigger format's difference paid on top (spec 13 worked
--     example I: €99.30 back after E);
--   * cancellation_team_players: the players the fee is counted on (the
--     booking's for "pay for everyone", a half pitch captain's side's).
-- cancellation_plan_modes is re-created from
-- 20261213185703_pay_move_format.sql using both; its amounts don't change.
-- booking_cancellation_moments is re-created from
-- 20261208120005_pay_cancel_policy_functions.sql.
--
-- «Who's playing» said €106.30 Paid after the same switch: booking_detail's
-- roster now shows each player's net paid from cancellation_share_left
-- (Panos, 14 December), re-created from 20261212100000_pay_roster_card_held.sql.

-- What is left of p_share's payment for the cancellation rules: its card
-- part (card_left_cents) and credit part (credit_left_cents) after
--   * P12/P2: a switch gave some back (switch_new_cents, the part that came
--     out of the card part or the cash; its credit went back to the credit
--     that paid first);
--   * P1d: a goodwill or filled-spot refund (late_share_refunds);
--   * a move to a smaller format (move_format_refund), for the booker who
--     paid for everyone, by card;
-- and move_charge_cents, a bigger format's difference he paid on top (a
-- payment of its own, counted with his as one).
create or replace function public.cancellation_share_left(
  p_share public.booking_payment_shares,
  out card_left_cents integer,
  out credit_left_cents integer,
  out move_charge_cents integer,
  out switch_new_cents integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_switch_back integer;
begin
  v_switch_back := case when p_share.switch_credit_issued_at is not null then p_share.switch_credit_back_cents else 0 end;
  switch_new_cents := case when p_share.switch_credit_issued_at is not null
                           then p_share.switch_credit_cents - p_share.switch_credit_back_cents else 0 end;
  card_left_cents := p_share.amount_cents - case when p_share.payment_method = 'card' then switch_new_cents else 0 end;
  credit_left_cents := p_share.credit_cents - v_switch_back;
  select card_left_cents - coalesce(sum(r.card_back_cents), 0), credit_left_cents - coalesce(sum(r.credit_back_cents), 0)
  into card_left_cents, credit_left_cents
  from public.late_share_refunds r where r.share_id = p_share.id;
  move_charge_cents := 0;
  if p_share.is_booker and p_share.status = 'paid' then
    card_left_cents := card_left_cents - coalesce((
      select sum(m.amount_cents) from public.booking_format_moves m
      where m.booking_id = p_share.booking_id and m.direction = 'smaller' and m.status in ('refund_due', 'refunded')), 0);
    move_charge_cents := coalesce((
      select m.amount_cents from public.booking_format_moves m
      where m.booking_id = p_share.booking_id and m.direction = 'bigger' and m.status = 'moved'
        and m.stripe_payment_intent_id is not null), 0);
  end if;
end;
$$;

revoke all on function public.cancellation_share_left(public.booking_payment_shares) from public, anon, authenticated;
grant execute on function public.cancellation_share_left(public.booking_payment_shares) to service_role;

-- The players a cancellation's fee is counted on (€0.50 each in window 2):
-- on a half pitch, the side p_side (its players when it paid for everyone);
-- a whole pitch's "pay for everyone" booking, its booked players; else 1.
create or replace function public.cancellation_team_players(p_booking public.venue_bookings, p_side public.booking_sides)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_side.booking_id is not null then case when p_side.payment_mode = 'pay_all' then p_side.players else 1 end
    when p_booking.booking_kind = 'half' then 1
    when p_booking.payment_mode = 'pay_all' then coalesce(p_booking.booked_capacity, p_booking.capacity)
    else 1 end;
$$;

revoke all on function public.cancellation_team_players(public.venue_bookings, public.booking_sides)
  from public, anon, authenticated;
grant execute on function public.cancellation_team_players(public.venue_bookings, public.booking_sides) to service_role;

-- cancellation_plan_modes: as in 20261213185703_pay_move_format.sql, with
-- what's left of each share and the players from the two functions above
-- (marked "14 December").
create or replace function public.cancellation_plan_modes(p_booking_id uuid, p_scope text, p_profile_id uuid, p_at timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
  v_side_moved boolean := false;               -- 13 December: his side joined before the venue moved the booking
  v_full boolean;                              -- 13 December: this share comes back as if the venue cancelled it
  v_change public.booking_format_moves;        -- format change: a bigger one's difference, paid
  v_mc integer;                                -- format change: the difference on this share's line
  v_paid_o integer;                            -- format change: the original payment
  v_refund_o integer;
  v_refund_m integer;
  v_kept_o integer;
  v_kept_m integer;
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

  -- 13 December (spec 13, "Moving bookings ...", section 3): after the
  -- venue moved the booking, a player who can't make the new time (not the
  -- booker, and on the booking before the move: Panos, 13 December) gets
  -- his whole share back as if the venue cancelled it. On a half pitch the
  -- other side's captain cancelling his side gets the whole side back so.
  v_side_moved := p_scope = 'whole_team' and v_side.booking_id is not null
                  and public.booking_move_full_refund(v_booking, null, v_side);

  -- P1a: the booking's own cutoff and fee, and its policy.
  v_new := v_booking.no_credit_refunds;
  v_cutoff := make_interval(hours => v_booking.refund_cutoff_hours);
  v_late_team := p_at > v_kickoff - v_cutoff;
  v_keep_unit := v_booking.cancel_fee_cents;
  -- €1 for each player a "pay for everyone" payment covered: the booking's,
  -- or on a half pitch the captain's side's (B1c). One for a player's spot.
  -- 14 December: from cancellation_team_players, as the three moments.
  v_team_players := public.cancellation_team_players(v_booking, v_side);

  -- Format change (Panos, 13 December): the booking's normal rules on what
  -- was paid in total. A bigger change's difference is its own payment,
  -- worked as a second line beside the booker's; what a smaller one gave
  -- back is no longer his.
  select * into v_change from public.booking_format_moves
  where booking_id = p_booking_id and direction = 'bigger' and status = 'moved'
    and stripe_payment_intent_id is not null;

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
    v_full := p_scope = 'venue' or v_side_moved
              or (p_scope = 'my_spot' and public.booking_move_full_refund(v_booking, v_share, null));
    v_kept := 0;
    v_credit := 0;
    v_refund := 0;
    v_capture := false;
    v_window := null;
    -- P12: what a switch to more players already gave back is not the
    -- player's any more. Its credit came back to the credit that paid for
    -- the share first; the rest came out of the card part (or the cash).
    -- P1d: what a goodwill refund gave back (its cash went back as a
    -- reversing cash_received row, already out of the cash below).
    -- Format change: what a smaller one gave back, and a bigger one's
    -- difference (the booker paid for everyone, by card).
    -- 14 December: all of it from cancellation_share_left, which the
    -- booking's three moments use too.
    select l.card_left_cents, l.credit_left_cents, l.move_charge_cents, l.switch_new_cents
    into v_card_left, v_credit_left, v_mc, v_switch_new
    from public.cancellation_share_left(v_share) l;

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
      -- Format change: with the difference, counted as one payment.
      v_value := case when v_has_money then v_card_left + v_credit_left + v_mc else 0 end;
      v_paid := case when v_has_money then v_card_left + v_mc else 0 end;

      if not v_has_money then
        v_action := case when v_share.stripe_payment_intent_id is not null and v_share.status = 'pending'
                         then 'release' else 'none' end;
      elsif v_full then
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
      if v_full then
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

    -- Format change: the plan above is for the booker's two payments as
    -- one. What comes back is refunded from the original payment first,
    -- then the difference; what's kept is the rest of each (Panos, 13
    -- December). In window 2 a line's fee is no more than it keeps, so the
    -- ledger's transfer leaves the venue nothing of a payment refunded past
    -- its pitch part.
    if v_mc > 0 and v_has_money then
      v_paid_o := v_paid - v_mc;
      v_refund_o := least(v_refund, v_paid_o + v_credit_left);
      v_refund_m := v_refund - v_refund_o;
      v_kept_o := v_paid_o + v_credit_left - v_credit - v_refund_o;
      v_kept_m := v_mc - v_refund_m;
      v_lines := jsonb_set(v_lines, array[(jsonb_array_length(v_lines) - 1)::text],
        (v_lines -> (jsonb_array_length(v_lines) - 1)) || jsonb_build_object(
          'action', case when v_action = 'keep_and_refund' and v_refund_o = 0 then 'keep' else v_action end,
          'paid_cents', v_paid_o,
          'fee_cents', case when v_window = 'middle' then least(coalesce(v_share.fee_cents, 0), v_kept_o)
                            else coalesce(v_share.fee_cents, 0) end,
          'value_cents', v_value - v_mc,
          'kept_cents', v_kept_o,
          'refund_cents', v_refund_o));
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'share_id', null,
        'guarantee_id', null,
        'move_charge_id', v_change.id,
        'profile_id', v_share.profile_id,
        'is_booker', true,
        'window', v_window,
        'action', case when v_action = 'keep_and_refund' and v_refund_m = 0 then 'keep' else v_action end,
        'paid_cents', v_mc,
        'fee_cents', case when v_window = 'middle' then least(v_change.fee_cents, v_kept_m) else v_change.fee_cents end,
        'credit_used_cents', 0,
        'value_cents', v_mc,
        'kept_cents', v_kept_m,
        'credit_cents', 0,
        'refund_cents', v_refund_m,
        'needs_capture', false,
        'stripe_intent_id', v_change.stripe_payment_intent_id,
        'cash_cents', 0,
        'cash_back_cents', 0,
        'cash_credit_cents', 0,
        'cash_kept_cents', 0));
    end if;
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
  if p_scope = 'whole_team' and coalesce(v_side.payment_mode, v_booking.payment_mode) <> 'pay_all' and not v_late_team
     and not v_side_moved then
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
$$;

revoke all on function public.cancellation_plan_modes(uuid, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.cancellation_plan_modes(uuid, text, uuid, timestamptz) to service_role;

-- P1a: the calling player's three moments on a booking ("What players
-- see"): from what they paid (card and credit) and when, or, before they
-- pay, what they would pay now. Their whole booking's when they paid for
-- everyone. 14 December: from what is left of the payment and the players,
-- as the cancellation quote counts them (cancellation_share_left,
-- cancellation_team_players), so it never promises more than a cancel gives.
create or replace function public.booking_cancellation_moments(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_side public.booking_sides;
  v_left record;
  v_kickoff timestamptz;
  v_cutoff interval;
  v_paid_at timestamptz;
  v_free timestamptz;
  v_card integer;
  v_credit integer;
  v_players integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  select * into v_share from public.booking_payment_shares
  where booking_id = p_booking_id and profile_id = auth.uid()
    and status in ('pending', 'authorized', 'paid', 'covered')
  order by is_booker desc limit 1;
  if v_booking.id is null or v_share.id is null then
    raise exception 'not_in_booking';
  end if;
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  v_cutoff := make_interval(hours => v_booking.refund_cutoff_hours);
  v_paid_at := coalesce(v_share.held_at, v_share.paid_at);
  if v_share.status in ('authorized', 'paid') then
    -- 14 December: what's left, as the cancellation quote counts it.
    select * into v_left from public.cancellation_share_left(v_share);
    v_card := v_left.card_left_cents + v_left.move_charge_cents;
    v_credit := v_left.credit_left_cents;
    v_free := case
      when v_share.capture_method = 'immediate' or public.money_is_non_refundable(v_paid_at, v_kickoff, v_cutoff) then null
      else coalesce(v_share.capture_due_at, public.money_capture_due_at(v_paid_at, v_kickoff, v_cutoff)) end;
  else
    -- Not paid yet: if they pay now.
    v_card := coalesce(v_share.pitch_cents, 0) + coalesce(v_share.fee_cents, 0);
    v_credit := 0;
    v_free := case when not public.money_is_non_refundable(now(), v_kickoff, v_cutoff)
                   then public.money_capture_due_at(now(), v_kickoff, v_cutoff) end;
  end if;
  -- 14 December: the players as the quote counts them. A half pitch's
  -- captain cancels his side ("Cancel the whole team"); anyone else their
  -- own spot.
  if v_booking.booking_kind = 'half' then
    select * into v_side from public.booking_sides
    where booking_id = p_booking_id and captain_id = auth.uid() and left_at is null
    order by side limit 1;
  end if;
  v_players := case
    when v_share.is_booker or v_side.booking_id is not null then public.cancellation_team_players(v_booking, v_side)
    else 1 end;
  return public.cancellation_moments(v_kickoff, v_booking.refund_cutoff_hours, v_booking.cancel_fee_cents,
                                     v_card, v_credit, v_players, v_free, v_booking.no_credit_refunds);
end;
$$;

revoke all on function public.booking_cancellation_moments(uuid) from public, anon;
grant execute on function public.booking_cancellation_moments(uuid) to authenticated, service_role;

-- booking_detail: as in 20261212100000_pay_roster_card_held.sql, with the
-- roster's amounts net (marked "14 December").
CREATE OR REPLACE FUNCTION public.booking_detail(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  -- P12: what switching 5 v 5 / 6 v 6 would do, on every booking.
  v_detail jsonb := public.booking_detail_modes(p_booking_id)
                    || jsonb_build_object('switch', public.booking_switch_info(p_booking_id, auth.uid()));
  v_booking public.venue_bookings;
  v_post public.squad_posts;
  v_mine public.booking_payment_shares;
  v_opponent public.booking_payment_shares;
  v_booker_hold public.booking_payment_shares;
  v_settlement public.gipedo_settlements;
  v_pull jsonb;
  v_roster jsonb;
  v_cash_share public.booking_payment_shares;
  v_cash_plan jsonb;
  v_cash jsonb;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;

  -- Could the caller pay their own share in cash now, and for how much?
  -- Only the planner's refusals (raise exception) mean "no"; any other
  -- error still fails the call.
  select * into v_cash_share from public.booking_payment_shares
  where id = (v_detail -> 'me' ->> 'share_id')::uuid;
  if v_cash_share.id is not null and v_booking.payment_mode in ('each_pays_responsible', 'each_pays_own_spot') then
    begin
      v_cash_plan := public.share_payment_plan(v_cash_share, v_uid, 'cash', true, false);
      v_cash := jsonb_build_object('cash_cents', (v_cash_plan ->> 'cash_cents')::integer,
                                   'card_cents', (v_cash_plan ->> 'amount_cents')::integer);
    exception when raise_exception then
      v_cash := null;
    end;
  end if;
  v_detail := v_detail || jsonb_build_object('cash_allowed', v_cash is not null);
  if jsonb_typeof(v_detail -> 'me') = 'object' then
    v_detail := jsonb_set(v_detail, '{me,cash}', coalesce(v_cash, 'null'::jsonb));
  end if;
  -- P6e: the players the venue offered, as the caller may see them (the
  -- booker: open and accepted, with what they can do; another player:
  -- accepted names). booking_detail_modes above already refused anyone not
  -- in the booking.
  v_detail := v_detail || jsonb_build_object('venue_players',
                public.booking_venue_players_json(p_booking_id, v_uid, false));
  -- B3: Booking v2's sides, opposition, posts and no-opponent choice.
  v_detail := v_detail || jsonb_build_object('v2', public.booking_v2_detail(p_booking_id, v_uid));

  -- Bug 4: a card share that is only held (not yet taken) is 'card_held',
  -- not 'in_app'. Gipedo Pano's sides are left to the block below.
  v_detail := v_detail || jsonb_build_object('roster', (
    select coalesce(jsonb_agg(case when s.gipedo_side is null and s.status = 'authorized' and r.e ->> 'state' = 'in_app'
                                   then r.e || jsonb_build_object('state', 'card_held')
                                   else r.e end order by r.ord), '[]'::jsonb)
    from jsonb_array_elements(v_detail -> 'roster') with ordinality as r(e, ord)
    left join public.booking_payment_shares s on s.id = (r.e ->> 'share_id')::uuid));

  -- 14 December (Panos): «Who's playing» shows each player's net paid: the
  -- payment plus a bigger format's difference charged, less anything a
  -- switch, a goodwill refund or a smaller format gave back (€66.30 after
  -- a 7 v 7 -> 5 v 5 switch from €106.30; €106.30 after worked example E),
  -- as the cancellation quote counts it. Only where the caller may see it.
  v_detail := v_detail || jsonb_build_object('roster', (
    select coalesce(jsonb_agg(case when s.id is not null and jsonb_typeof(r.e -> 'amount_cents') = 'number'
                                   then r.e || jsonb_build_object('amount_cents', l.card_left_cents + l.move_charge_cents)
                                   else r.e end order by r.ord), '[]'::jsonb)
    from jsonb_array_elements(v_detail -> 'roster') with ordinality as r(e, ord)
    left join public.booking_payment_shares s on s.id = (r.e ->> 'share_id')::uuid
    left join lateral public.cancellation_share_left(s) l on true));

  if not exists (select 1 from public.booking_payment_shares s where s.booking_id = p_booking_id and s.gipedo_side is not null)
     or (select b.losers_pay from public.venue_bookings b where b.id = p_booking_id) then  -- B1d
    return v_detail || jsonb_build_object('gipedo', null);
  end if;
  select * into v_post from public.squad_posts
  where venue_booking_id = p_booking_id and type = 'opposition' order by created_at desc limit 1;
  select * into v_mine from public.booking_payment_shares
  where booking_id = p_booking_id and profile_id = v_uid and gipedo_side is not null;
  select * into v_opponent from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.gipedo_side = 'b' and s.status in ('pending', 'authorized')
    and not exists (select 1 from public.gipedo_settlements g where g.share_id = s.id and g.reason = 'pull_out_fee');
  select * into v_booker_hold from public.booking_payment_shares
  where booking_id = p_booking_id and is_booker and gipedo_side = 'a';
  select * into v_settlement from public.gipedo_settlements where share_id = v_mine.id;
  v_pull := public.gipedo_pull_out_quote(p_booking_id, v_uid);
  -- A captain's card that is only held shows as held, not paid; one whose
  -- hold expired as unpaid.
  select coalesce(jsonb_agg(case when s.gipedo_side is not null and s.status = 'authorized'
                                 then r.e || jsonb_build_object('state', 'held')
                                 when s.gipedo_side is not null and s.status = 'expired'
                                 then r.e || jsonb_build_object('state', 'unpaid')
                                 else r.e end order by r.ord), '[]'::jsonb)
    into v_roster
  from jsonb_array_elements(v_detail -> 'roster') with ordinality as r(e, ord)
  left join public.booking_payment_shares s on s.id = (r.e ->> 'share_id')::uuid;

  return v_detail
    || jsonb_build_object('roster', v_roster)
    || jsonb_build_object('can_cancel', case when v_mine.id is not null and v_booking.payment_mode = 'gipedo_pano'
                                             then jsonb_build_object('my_spot', false, 'whole_team', false)
                                             else v_detail -> 'can_cancel' end)
    || jsonb_build_object('gipedo', jsonb_build_object(
      'team', (select jsonb_build_object('id', t.id, 'name', t.name) from public.teams t where t.id = v_booking.team_id),
      'opponent', jsonb_build_object(
        'state', case when v_opponent.status = 'authorized' then 'held' when v_opponent.id is not null then 'offered' else 'none' end,
        'team', (select jsonb_build_object('id', t.id, 'name', t.name) from public.teams t
                 where t.id = v_post.matched_team_id and v_opponent.id is not null)),
      'my_side', v_mine.gipedo_side,
      'pull_out', v_pull - 'share_id' - 'side',
      'choice_due', v_booking.created_by = v_uid and v_booking.payment_mode = 'gipedo_pano'
                    and v_booking.status = 'confirmed' and v_booking.gipedo_no_opponent_at is not null
                    and v_booking.gipedo_choice is null
                    and now() < public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - make_interval(hours => v_booking.refund_cutoff_hours),
      'choice', v_booking.gipedo_choice,
      'play_normal_cents', case when v_booking.created_by = v_uid then v_booker_hold.amount_cents end,
      'settlement', case when v_settlement.id is null then null else jsonb_build_object(
        'reason', v_settlement.reason, 'capture_cents', v_settlement.capture_cents, 'status', v_settlement.status) end));
end;
$function$
;

revoke all on function public.booking_detail(uuid) from public, anon;
grant execute on function public.booking_detail(uuid) to authenticated, service_role;
