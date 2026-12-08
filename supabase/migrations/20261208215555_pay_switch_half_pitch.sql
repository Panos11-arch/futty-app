-- P2b: switching a half-pitch 7 v 7 (two teams, each paying half) to 5 v 5
-- (docs/specs/13-payments-bookings.md, "7 v 7 → 5 v 5", "Half-pitch
-- bookings", Panos 8 December), on top of P2's whole-pitch switch
-- (20261208194656_pay_switch_seven_to_five.sql). Every other switch on a half
-- pitch stays refused.
--
--   * Who and when: either captain (side A's booker or side B's captain),
--     once both teams have joined (side B paid; opponent_not_joined before),
--     until app_rules' 6 hours before kickoff, once per booking. The captain
--     whose team has more than 5 switches when the other team has 5 or fewer
--     (the other captain: other_captain_switches), and marks exactly his own
--     players above 5 Bench or Remove, never himself, never the other
--     team's. Both teams with 5 or fewer: either captain, nothing to mark.
--     Both with more than 5: nobody (both_teams_over_five). Not Losers pay
--     or Gipedo Pano, and not after "Pay the whole pitch and play" (one
--     captain on both halves; Panos, 8 December): not_switchable.
--   * Pitches: as P2 (the combination's first pitch kept, the other freed at
--     once, the staff told by the captain's name).
--   * Money, side by side: each team's half is half the 5-a-side price,
--     rounded down (Futty absorbs the odd cent, as every Booking v2 half:
--     booking_odd_cent_due reads the new amount_cents), split between that
--     team's players left (booking_sides.players: 5, or 5 + its benched;
--     leftover cents on its captain). A half-pitch share is priced at the
--     side's half / its places, so a short side's gap is topped up after the
--     match (collection_amounts_side reads the side's new half and places;
--     Panos, 8 December). A lower part goes back to the card (P2's switch
--     refund), a higher one is topped up after the match. A removed player
--     gets everything back (switch_remove_share); a side whose captain paid
--     for everyone: its removed spots just go, its captain gets the
--     pitch-part difference back to his card. Half pitch is card only.
--   * The venue's €0.05 a player: venue_app_fee_players' half-pitch branch
--     already counts a side paying for everyone by its places (now 5 + its
--     benched) and a side paying for myself by its paid card players.
--
-- New: switch_side_counts, switch_half_seven_to_five (both service role).
-- Re-created from their latest definitions, with P2b's changes marked:
--   switch_pitch_part        (20261116124400) a half pitch: from the share's side
--   switch_credit_due        (20261208194656) a half pitch: side by side
--   switch_notice_body       (20261208194656) the captain who switched; the
--                            side's way to pay
--   switch_refusal           (20261208194656) a half pitch: 7 v 7 -> 5 v 5
--   switch_players_per_side  (20261208194656) a half pitch goes to
--                            switch_half_seven_to_five
--   booking_switch_info      (20261208194656) what each captain sees

-- ---- Helpers -----------------------------------------------------------------

-- The players on each side of a half pitch: every spot held (as
-- booking_spots_taken counts shares).
create or replace function public.switch_side_counts(p_booking public.venue_bookings,
                                                     out side_a integer, out side_b integer)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) filter (where s.side = 'a')::integer, count(*) filter (where s.side = 'b')::integer
  from public.booking_payment_shares s
  where s.booking_id = p_booking.id and s.status in ('pending', 'authorized', 'paid', 'covered');
$$;

-- As in 20261116124400_pay_switching.sql, with P2b's change marked.
create or replace function public.switch_pitch_part(
  p_booking public.venue_bookings,
  p_share public.booking_payment_shares,
  p_capacity integer
)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_side public.booking_sides;
begin
  -- P2b: a half pitch's share is priced from its side: the side's half, its
  -- places and its way to pay, the leftover cents on its captain (as
  -- share_payment_plan).
  if p_booking.booking_kind = 'half' then
    select * into v_side from public.booking_sides where booking_id = p_booking.id and side = p_share.side;
    if v_side.booking_id is not null then
      return (public.money_share(v_side.pitch_cents, v_side.players, v_side.payment_mode,
                                 p_share.profile_id = v_side.captain_id, false, 'card')).pitch_cents;
    end if;
  end if;
  return (public.money_share(
    p_booking.amount_cents, p_capacity, p_booking.payment_mode,
    p_share.is_booker or (
      not exists (select 1 from public.booking_payment_shares s
                  where s.booking_id = p_booking.id and s.is_booker and s.status in ('pending', 'authorized', 'paid'))
      and p_share.id = (select s.id from public.booking_payment_shares s
                        where s.booking_id = p_booking.id and s.status in ('pending', 'authorized', 'paid')
                        order by s.created_at, s.id limit 1)),
    false, 'card')).pitch_cents;
end;
$$;

-- As in 20261208194656_pay_switch_seven_to_five.sql, with P2b's change marked.
create or replace function public.switch_credit_due(p_share public.booking_payment_shares)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
begin
  select * into v_booking from public.venue_bookings where id = p_share.booking_id;
  if v_booking.switched_at is null then
    return 0;
  end if;
  if v_booking.booking_kind = 'half' then
    -- P2b: side by side. A side paying for everyone: only its captain.
    select * into v_side from public.booking_sides where booking_id = v_booking.id and side = p_share.side;
    if v_side.booking_id is null or p_share.switch_choice = 'remove'
       or v_side.payment_mode not in ('pay_all', 'each_pays_responsible')
       or (v_side.payment_mode = 'pay_all' and p_share.profile_id is distinct from v_side.captain_id) then
      return 0;
    end if;
  elsif v_booking.booked_amount_cents is null then
    -- 5 v 5 <-> 6 v 6: only a switch to more players, each paying.
    if v_booking.capacity <= v_booking.booked_capacity
       or v_booking.payment_mode not in ('each_pays_responsible', 'each_pays_own_spot') then
      return 0;
    end if;
  -- P2: 7 v 7 -> 5 v 5: the 5-a-side price, split between the players left;
  -- pay-all's booker gets the pitch-price difference.
  elsif v_booking.payment_mode not in ('pay_all', 'each_pays_responsible', 'each_pays_own_spot')
        or p_share.switch_choice = 'remove' then
    return 0;
  end if;
  if p_share.payment_method = 'cash' and p_share.cash_received_at is null then
    return 0;
  end if;
  return greatest(coalesce(p_share.pitch_cents, 0) - public.switch_pitch_part(v_booking, p_share, v_booking.capacity), 0);
end;
$$;

-- ---- What each player is told ----------------------------------------------------

-- As in 20261208194656_pay_switch_seven_to_five.sql, with P2b's changes marked.
CREATE OR REPLACE FUNCTION public.switch_notice_body(p_booking venue_bookings, p_share booking_payment_shares, p_old_capacity integer)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_side integer := public.booking_players_per_side(p_booking);  -- P2: the benched aren't on the pitch
  v_seven boolean := p_booking.booked_amount_cents is not null;   -- P2: 7 v 7 -> 5 v 5
  v_venue text := (select name from public.venues where id = p_booking.venue_id);
  v_head text;
  v_extra integer;
  v_line public.booking_cancellation_lines;
  -- P2b: on a half pitch, the share's side's way to pay.
  v_mode text := coalesce((select sd.payment_mode from public.booking_sides sd
                           where p_booking.booking_kind = 'half' and sd.booking_id = p_booking.id and sd.side = p_share.side),
                          p_booking.payment_mode);
begin
  v_head := format('%s switched your game on %s at %s to %s v %s',
    -- P2b: either captain of a half pitch can switch.
    public.profile_display_name(coalesce(p_booking.switched_by, p_booking.created_by)),
    to_char(p_booking.booking_day, 'Dy DD Mon'), to_char(p_booking.start_time, 'HH24:MI'), v_side, v_side)
    -- P2: on the pitch it kept.
    || case when v_seven then coalesce(' on ' || (select p.name from public.booking_pitches bp
                                                  join public.pitches p on p.id = bp.pitch_id
                                                  where bp.booking_id = p_booking.id
                                                  order by p.sort_order, p.name limit 1), '')
            else '' end;
  -- P2: a removed player is told what comes back.
  if p_share.switch_choice = 'remove' then
    select * into v_line from public.booking_cancellation_lines l
    where l.share_id = p_share.id and l."window" = 'switch'
    order by l.id limit 1;
    return v_head || ' and took you off it. ' || coalesce(nullif(concat_ws(' ',
      case when v_line.action = 'refund' then
             public.cancellation_refund_words(v_line.paid_cents, v_line.credit_used_cents, 0, v_venue)
           when v_line.action = 'release' and v_line.value_cents > 0 then
             'Your payment hold was released, so you won''t be charged.' end,
      case when v_line.cash_back_cents > 0 then public.cancellation_refund_words(0, 0, v_line.cash_back_cents, v_venue) end),
      ''), 'You weren''t charged.');
  end if;
  v_head := v_head || '.'
    || case when p_share.switch_choice = 'bench' and v_mode = 'pay_all' then ' You''re on the bench.'   -- P2b: v_mode
            when p_share.switch_choice = 'bench' then ' You''re on the bench and pay an equal share.' else '' end;
  if v_mode = 'pay_all' and p_share.switch_credit_cents = 0 then  -- P2: pay-all's booker gets the difference; P2b: v_mode
    return v_head || ' The booking is paid in full, so no money changes.';
  end if;
  -- P1a: under the new policy it goes back to the card (the credit that
  -- paid, or in cash), never credit. P2: after 7 v 7 -> 5 v 5 on any booking.
  if p_share.switch_credit_cents > 0 and (p_booking.no_credit_refunds or v_seven) then
    if p_share.switch_credit_issued_at is null then
      return v_head || format(' You get %s back to your card when your payment is taken.',
                              public.money_format_euros(p_share.switch_credit_cents));
    end if;
    return v_head || ' ' || public.cancellation_refund_words(
      p_share.switch_refund_cents, p_share.switch_credit_back_cents,
      case when p_share.payment_method = 'cash' then p_share.switch_credit_cents - p_share.switch_credit_back_cents else 0 end,
      v_venue);
  end if;
  if p_share.switch_credit_cents > 0 then
    return v_head || format(' You get %s credit at %s%s.', public.money_format_euros(p_share.switch_credit_cents),
      v_venue,
      case when p_share.switch_credit_issued_at is null then ' when your payment is taken' else '' end);
  end if;
  if (p_booking.capacity < p_old_capacity or v_seven)  -- P2: a part that went up
     and (p_share.status in ('authorized', 'paid') and p_share.payment_method = 'card'
          or p_share.payment_method = 'cash' and p_share.cash_received_at is not null) then
    v_extra := public.switch_pitch_part(p_booking, p_share, p_booking.capacity) - coalesce(p_share.pitch_cents, 0);
    if v_extra > 0 then
      return v_head || format(' You''ll pay %s more after the match.', public.money_format_euros(v_extra));
    end if;
  end if;
  if p_share.payment_method = 'cash' and p_share.cash_received_at is null then
    return v_head || format(' You now pay %s in cash at the venue.', public.money_format_euros(p_share.cash_cents));
  end if;
  return v_head;
end;
$function$;

-- ---- Who may switch ------------------------------------------------------------

-- As in 20261208194656_pay_switch_seven_to_five.sql, with P2b's half-pitch
-- branch marked.
create or replace function public.switch_refusal(
  p_booking public.venue_bookings,
  p_uid uuid,
  p_players_per_side integer
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_venue public.venues;
  -- P2b
  v_side public.booking_sides;
  v_other public.booking_sides;
  v_counts record;
  v_own integer;
  v_theirs integer;
begin
  if p_uid is null then
    return 'not_authenticated';
  end if;
  if p_players_per_side is null or p_players_per_side not in (5, 6) then
    return 'invalid_players_per_side';
  end if;
  if p_booking.id is null then
    return 'booking_not_found';
  end if;

  -- P2b: a half pitch switches 7 v 7 -> 5 v 5 only, by either captain, once
  -- both teams have joined; the captain with more than 5 when the other has
  -- 5 or fewer, either when both have 5 or fewer, nobody when both have more.
  if p_booking.booking_kind = 'half' then
    select * into v_side from public.booking_sides
    where booking_id = p_booking.id and captain_id = p_uid and left_at is null
    order by side limit 1;
    if v_side.booking_id is null then
      return 'not_captain';
    end if;
    if p_booking.status = 'cancelled' then
      return 'booking_cancelled';
    end if;
    if p_booking.status <> 'confirmed' then
      return 'booking_not_confirmed';
    end if;
    if p_booking.switched_at is not null then
      return 'already_switched';
    end if;
    if p_booking.booking_type = 'counter' or p_booking.payment_mode is null or p_booking.payment_mode = 'gipedo_pano'
       or p_booking.losers_pay
       or exists (select 1 from public.booking_sides sd where sd.booking_id = p_booking.id and sd.payment_mode = 'gipedo_pano')
       or p_booking.format <> '7-a-side' or p_booking.capacity <> 14 or p_players_per_side <> 5
       or (public.switch_seven_pitches(p_booking)).kept_pitch_id is null
       or public.slot_price_cents(p_booking.venue_id, p_booking.booking_day, p_booking.start_time, p_booking.end_time,
                                  '5-a-side') is null
       -- "Pay the whole pitch and play": one team on both halves (Panos, 8 December).
       or p_booking.no_opponent_choice = 'play_whole'
       or (select count(distinct sd.captain_id) from public.booking_sides sd
           where sd.booking_id = p_booking.id and sd.left_at is null)
          < (select count(*) from public.booking_sides sd where sd.booking_id = p_booking.id and sd.left_at is null) then
      return 'not_switchable';
    end if;
    select * into v_other from public.booking_sides
    where booking_id = p_booking.id and side <> v_side.side and left_at is null;
    -- Team B has joined once its captain's payment went through (side A is
    -- the booking itself).
    if v_other.booking_id is null
       or not exists (select 1 from public.booking_sides sd
                      where sd.booking_id = p_booking.id and sd.side = 'b' and sd.left_at is null and sd.paid_at is not null) then
      return 'opponent_not_joined';
    end if;
    if now() > public.booking_kickoff_at(p_booking.booking_day, p_booking.start_time) - public.rule_refund_cutoff() then
      return 'switch_closed';
    end if;
    select * into v_counts from public.switch_side_counts(p_booking);
    v_own := case v_side.side when 'a' then v_counts.side_a else v_counts.side_b end;
    v_theirs := case v_side.side when 'a' then v_counts.side_b else v_counts.side_a end;
    if v_own > 5 and v_theirs > 5 then
      return 'both_teams_over_five';
    end if;
    if v_own <= 5 and v_theirs > 5 then
      return 'other_captain_switches';
    end if;
    return null;
  end if;

  if p_booking.created_by is distinct from p_uid then
    return 'not_booker';
  end if;
  if p_booking.booking_type = 'counter' or p_booking.payment_mode is null or p_booking.payment_mode = 'gipedo_pano'
     -- P2: 7 v 7 -> 5 v 5 too (on a combination, below).
     or p_booking.format not in ('5-a-side', '7-a-side')
     or (p_booking.format = '7-a-side' and (p_booking.capacity <> 14 or p_players_per_side <> 5)) then
    return 'not_switchable';
  end if;
  if p_booking.status = 'cancelled' then
    return 'booking_cancelled';
  end if;
  if p_booking.status <> 'confirmed' then
    return 'booking_not_confirmed';
  end if;
  if p_booking.switched_at is not null then
    return 'already_switched';
  end if;
  if p_booking.capacity = p_players_per_side * 2 then
    return 'already_that_format';
  end if;
  -- P2: a 7 v 7 goes to 5 v 5 only, on two 5-a-side pitches combined, at a
  -- slot the venue has a 5-a-side price for.
  if p_booking.format = '7-a-side' then
    if (public.switch_seven_pitches(p_booking)).kept_pitch_id is null
       or public.slot_price_cents(p_booking.venue_id, p_booking.booking_day, p_booking.start_time, p_booking.end_time,
                                  '5-a-side') is null then
      return 'not_switchable';
    end if;
  end if;
  if now() > public.booking_kickoff_at(p_booking.booking_day, p_booking.start_time) - public.rule_refund_cutoff() then
    return 'switch_closed';
  end if;
  if p_players_per_side * 2 > p_booking.capacity and p_booking.format = '5-a-side' then
    select * into v_venue from public.venues where id = p_booking.venue_id;
    if not v_venue.allows_6v6_on_5s or exists (
         select 1 from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id
         where bp.booking_id = p_booking.id and p.size <> '5-a-side') then
      return 'six_a_side_not_allowed';
    end if;
  end if;
  -- P6e audit: every spot taken, app players and accepted venue players
  -- (booking_spots_taken), not only shares. For a booking that can switch it
  -- counts the same shares as before ('expired' is Gipedo only, refused above).
  -- P2: a 7 v 7's extra players are marked Bench or Remove instead.
  if p_booking.format = '5-a-side' and public.booking_spots_taken(p_booking.id) > p_players_per_side * 2 then
    return 'too_many_players';
  end if;
  return null;
end;
$$;

-- ---- The switch, on a half pitch -----------------------------------------------

-- switch_players_per_side's half-pitch branch, under its locks and after
-- switch_refusal said yes. p_choices: the switching captain's own players
-- above 5 -> 'bench' or 'remove' (exactly that many, never himself, never
-- the other team's); '{}' when both teams have 5 or fewer.
create or replace function public.switch_half_seven_to_five(p_booking_id uuid, p_uid uuid, p_choices jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_sd public.booking_sides;
  v_counts record;
  v_extras integer;
  v_marked integer;
  v_valid integer;
  v_kept_pitch uuid;
  v_freed_pitch uuid;
  v_new_price integer;
  v_half integer;
  v_benched integer := 0;
  v_removed integer := 0;
  v_old_capacity integer;
  v_share public.booking_payment_shares;
  v_price record;
  v_refund integer := 0;
  v_kept_name text;
  v_freed_name text;
  v_staff uuid;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  select * into v_side from public.booking_sides
  where booking_id = p_booking_id and captain_id = p_uid and left_at is null
  order by side limit 1;
  select * into v_counts from public.switch_side_counts(v_booking);
  -- switch_refusal let him: his team has more than 5 and the other 5 or
  -- fewer, or both have 5 or fewer (nothing to mark).
  v_extras := greatest(case v_side.side when 'a' then v_counts.side_a else v_counts.side_b end - 5, 0);

  if p_choices is null or jsonb_typeof(p_choices) <> 'object' then
    raise exception 'invalid_choices';
  end if;
  select count(*) into v_marked from jsonb_object_keys(p_choices);
  if v_extras > 0 and v_marked = 0 then
    raise exception 'choices_needed';
  end if;
  select count(*) into v_valid
  from jsonb_each_text(p_choices) c
  join public.booking_payment_shares s on s.id::text = c.key
  where s.booking_id = p_booking_id and s.side = v_side.side and s.profile_id is distinct from v_side.captain_id
    and s.status in ('pending', 'authorized', 'paid', 'covered') and c.value in ('bench', 'remove');
  if v_marked <> v_extras or v_valid <> v_marked then
    raise exception 'invalid_choices';
  end if;

  select p.kept_pitch_id, p.freed_pitch_id into v_kept_pitch, v_freed_pitch from public.switch_seven_pitches(v_booking) p;
  v_new_price := public.slot_price_cents(v_booking.venue_id, v_booking.booking_day, v_booking.start_time,
                                         v_booking.end_time, '5-a-side');
  -- Each team's half, rounded down: Futty absorbs an odd cent.
  v_half := v_new_price / 2;

  -- Removed: everything back (a side paying for everyone: the spot just goes).
  for v_share in
    select s.* from public.booking_payment_shares s join jsonb_each_text(p_choices) c on c.key = s.id::text
    where s.booking_id = p_booking_id and c.value = 'remove'
    order by s.created_at, s.id
  loop
    perform public.switch_remove_share(v_share.id, p_uid);
    v_removed := v_removed + 1;
  end loop;
  -- Benched: in the booking, paying an equal share of the team's half.
  update public.booking_payment_shares s set switch_choice = 'bench'
  from jsonb_each_text(p_choices) c
  where s.booking_id = p_booking_id and c.key = s.id::text and c.value = 'bench';
  get diagnostics v_benched = row_count;

  -- The game keeps the combination's first pitch; the other is free now.
  delete from public.booking_pitches where booking_id = p_booking_id and pitch_id = v_freed_pitch;
  v_old_capacity := v_booking.capacity;
  update public.venue_bookings
  set booked_amount_cents = amount_cents, booked_format = format,
      booked_capacity = coalesce(booked_capacity, capacity),
      amount_cents = v_new_price, format = '5-a-side', pitches = 1,
      capacity = 10 + v_benched,
      switch_benched = v_benched, switch_freed_pitch_id = v_freed_pitch,
      switched_at = now(), switched_by = p_uid
  where id = p_booking_id
  returning * into v_booking;
  -- Each team: half the 5-a-side price, for 5 (the switching team: 5 + its benched).
  update public.booking_sides
  set pitch_cents = v_half, players = 5 + case when side = v_side.side then v_benched else 0 end
  where booking_id = p_booking_id and left_at is null;
  -- A captain's guarantee not held yet holds his new half.
  update public.booking_guarantees set amount_cents = v_half
  where booking_id = p_booking_id and status in ('awaiting_card', 'scheduled', 'failed') and amount_cents > v_half;

  -- The money, team by team.
  for v_sd in select * from public.booking_sides where booking_id = p_booking_id and left_at is null order by side loop
    for v_share in
      select * from public.booking_payment_shares
      where booking_id = p_booking_id and side = v_sd.side and status in ('pending', 'authorized', 'paid')
        and (v_sd.payment_mode = 'each_pays_responsible' or profile_id = v_sd.captain_id)
      order by (profile_id = v_sd.captain_id) desc, created_at, id
    loop
      if v_share.status = 'pending' and v_sd.payment_mode = 'each_pays_responsible'
         and v_share.stripe_payment_intent_id is null and v_share.stripe_setup_intent_id is null then
        -- Not paying yet: shown at the new part (paying prices it again).
        select * into v_price from public.money_share(v_sd.pitch_cents, v_sd.players, v_sd.payment_mode,
          v_share.profile_id = v_sd.captain_id,
          exists (select 1 from public.profiles where id = v_share.profile_id and is_premium), 'card');
        update public.booking_payment_shares
        set amount_cents = v_price.card_cents, pitch_cents = v_price.pitch_cents, fee_cents = v_price.fee_cents,
            cash_cents = v_price.cash_cents
        where id = v_share.id;
      elsif v_share.status in ('authorized', 'paid') then
        -- A part that went down goes back to the card (when the payment is
        -- taken, if it is only held); one that went up is topped up after
        -- the match (collection_amounts_side).
        update public.booking_payment_shares set switch_credit_cents = public.switch_credit_due(v_share)
        where id = v_share.id
        returning * into v_share;
        if v_share.status = 'paid' then
          v_refund := v_refund + public.issue_switch_credit(v_share.id);
        end if;
      end if;
    end loop;
  end loop;

  -- The venue's staff: the other pitch is free, by the captain who switched.
  select name into v_kept_name from public.pitches where id = v_kept_pitch;
  select name into v_freed_name from public.pitches where id = v_freed_pitch;
  for v_staff in select public.venue_staff_profiles(v_booking.venue_id) loop
    perform public.venue_staff_notify_once(v_booking.venue_id, v_staff, 'venue_pitch_freed', v_booking.id::text,
      jsonb_build_object(
        'title', format('%s is free', v_freed_name),
        'body', format('%s switched %s at %s to 5 v 5 on %s, so %s is free to book.',
                       public.profile_display_name(p_uid), public.venue_notice_day(v_booking.booking_day),
                       to_char(v_booking.start_time, 'HH24:MI'), v_kept_name, v_freed_name),
        'bookingId', v_booking.id,
        'pitchId', v_freed_pitch));
  end loop;

  -- Both teams' players are told, with what it means for them.
  for v_share in
    select * from public.booking_payment_shares
    where booking_id = p_booking_id
      and (status in ('pending', 'authorized', 'paid', 'covered') or switch_choice = 'remove')
    order by side, is_booker desc, created_at, id
  loop
    perform public.send_notification(v_share.profile_id, 'booking_switched', jsonb_build_object(
      'title', 'Now 5 v 5',
      'body', public.switch_notice_body(v_booking, v_share, v_old_capacity),
      'bookingId', v_booking.id,
      'playersPerSide', 5,
      'creditCents', v_share.switch_credit_cents,
      'removed', v_share.switch_choice = 'remove'));
  end loop;

  if exists (select 1 from public.matches where booking_id = p_booking_id) then
    perform public.create_match_for_booking(p_booking_id);
  end if;

  return jsonb_build_object('booking_id', v_booking.id, 'players_per_side', public.booking_players_per_side(v_booking),
                            'capacity', v_booking.capacity, 'credit_cents', 0, 'refund_cents', v_refund,
                            'removed', v_removed, 'benched', v_benched, 'freed_pitch', v_freed_name);
end;
$$;

-- As in 20261208194656_pay_switch_seven_to_five.sql, with P2b's branch marked.
create or replace function public.switch_players_per_side(p_booking_id uuid, p_players_per_side integer,
                                                          p_choices jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_old_capacity integer;
  v_refusal text;
  v_share public.booking_payment_shares;
  v_part integer;
  v_price record;
  v_credit integer := 0;
  -- P2: 7 v 7 -> 5 v 5.
  v_seven boolean;
  v_choices jsonb := coalesce(p_choices, '{}'::jsonb);
  v_extras integer := 0;
  v_marked integer;
  v_valid integer;
  v_kept_pitch uuid;
  v_freed_pitch uuid;
  v_new_price integer;
  v_benched integer := 0;
  v_removed integer := 0;
  v_kept_name text;
  v_freed_name text;
  v_staff uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if public.venue_is_demo(v_booking.venue_id) then
    raise exception 'demo_not_available';
  end if;
  -- Every share too, so no payment lands half-way through.
  perform 1 from public.booking_payment_shares where booking_id = p_booking_id for update;
  v_refusal := public.switch_refusal(v_booking, v_uid, p_players_per_side);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  -- P2b: a half pitch, team by team.
  if v_booking.booking_kind = 'half' then
    perform 1 from public.booking_sides where booking_id = p_booking_id for update;
    return public.switch_half_seven_to_five(p_booking_id, v_uid, v_choices);
  end if;

  -- P2: the booker's choices for the players above 10.
  v_seven := v_booking.format = '7-a-side';
  if jsonb_typeof(v_choices) <> 'object' then
    raise exception 'invalid_choices';
  end if;
  if v_seven then
    v_extras := greatest(public.booking_spots_taken(p_booking_id) - 10, 0);
    select count(*) into v_marked from jsonb_object_keys(v_choices);
    if v_extras > 0 and v_marked = 0 then
      raise exception 'choices_needed';
    end if;
    select count(*) into v_valid
    from jsonb_each_text(v_choices) c
    join public.booking_payment_shares s on s.id::text = c.key
    where s.booking_id = p_booking_id and not s.is_booker
      and s.status in ('pending', 'authorized', 'paid', 'covered') and c.value in ('bench', 'remove');
    if v_marked <> v_extras or v_valid <> v_marked then
      raise exception 'invalid_choices';
    end if;
  elsif v_choices <> '{}'::jsonb then
    raise exception 'invalid_choices';
  end if;

  v_old_capacity := v_booking.capacity;
  if v_seven then
    select p.kept_pitch_id, p.freed_pitch_id into v_kept_pitch, v_freed_pitch from public.switch_seven_pitches(v_booking) p;
    v_new_price := public.slot_price_cents(v_booking.venue_id, v_booking.booking_day, v_booking.start_time,
                                           v_booking.end_time, '5-a-side');
    -- Removed: everything back, the spot gone.
    for v_share in
      select s.* from public.booking_payment_shares s join jsonb_each_text(v_choices) c on c.key = s.id::text
      where s.booking_id = p_booking_id and c.value = 'remove'
      order by s.created_at, s.id
    loop
      perform public.switch_remove_share(v_share.id, v_uid);
      v_removed := v_removed + 1;
    end loop;
    -- Benched: in the booking, paying an equal share.
    update public.booking_payment_shares s set switch_choice = 'bench'
    from jsonb_each_text(v_choices) c
    where s.booking_id = p_booking_id and c.key = s.id::text and c.value = 'bench';
    get diagnostics v_benched = row_count;

    -- The game keeps the combination's first pitch; the other is free now.
    delete from public.booking_pitches where booking_id = p_booking_id and pitch_id = v_freed_pitch;
    update public.venue_bookings
    set booked_amount_cents = amount_cents, booked_format = format,
        booked_capacity = coalesce(booked_capacity, capacity),
        amount_cents = v_new_price, format = '5-a-side', pitches = 1,
        capacity = greatest(10, public.booking_spots_taken(p_booking_id)),
        switch_benched = v_benched, switch_freed_pitch_id = v_freed_pitch,
        switched_at = now(), switched_by = v_uid
    where id = p_booking_id
    returning * into v_booking;
    -- A guarantee not held yet holds the new price.
    if v_new_price > 0 then
      update public.booking_guarantees set amount_cents = v_new_price
      where booking_id = p_booking_id and status in ('awaiting_card', 'scheduled', 'failed')
        and amount_cents > v_new_price;
    end if;

    select name into v_kept_name from public.pitches where id = v_kept_pitch;
    select name into v_freed_name from public.pitches where id = v_freed_pitch;
    for v_staff in select public.venue_staff_profiles(v_booking.venue_id) loop
      perform public.venue_staff_notify_once(v_booking.venue_id, v_staff, 'venue_pitch_freed', v_booking.id::text,
        jsonb_build_object(
          'title', format('%s is free', v_freed_name),
          'body', format('%s switched %s at %s to 5 v 5 on %s, so %s is free to book.',
                         public.profile_display_name(v_booking.created_by), public.venue_notice_day(v_booking.booking_day),
                         to_char(v_booking.start_time, 'HH24:MI'), v_kept_name, v_freed_name),
          'bookingId', v_booking.id,
          'pitchId', v_freed_pitch));
    end loop;
  else
    update public.venue_bookings
    set capacity = p_players_per_side * 2, booked_capacity = coalesce(booked_capacity, capacity),
        switched_at = now(), switched_by = v_uid
    where id = p_booking_id
    returning * into v_booking;
  end if;

  if v_booking.payment_mode in ('each_pays_responsible', 'each_pays_own_spot') then
    for v_share in
      select * from public.booking_payment_shares
      where booking_id = p_booking_id and status in ('pending', 'authorized', 'paid')
      order by is_booker desc, created_at, id
    loop
      if v_share.payment_method = 'cash' and v_share.cash_received_at is null then
        -- Cash not yet paid: they owe the new pitch part at the venue.
        v_part := public.switch_pitch_part(v_booking, v_share, v_booking.capacity);
        update public.booking_payment_shares set pitch_cents = v_part, cash_cents = v_part where id = v_share.id;
      elsif v_share.status = 'pending' and v_share.payment_method = 'card'
            and v_share.stripe_payment_intent_id is null and v_share.stripe_setup_intent_id is null then
        -- Not paying yet: shown at the new price (paying prices it again).
        select * into v_price from public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode,
          v_share.is_booker, exists (select 1 from public.profiles where id = v_share.profile_id and is_premium), 'card');
        update public.booking_payment_shares
        set amount_cents = v_price.card_cents, pitch_cents = v_price.pitch_cents, fee_cents = v_price.fee_cents,
            cash_cents = v_price.cash_cents
        where id = v_share.id;
      elsif v_share.status in ('authorized', 'paid') or v_share.payment_method = 'cash' then
        -- Paid (or held, or cash received): back if the pitch part went down.
        update public.booking_payment_shares set switch_credit_cents = public.switch_credit_due(v_share)
        where id = v_share.id
        returning * into v_share;
        if v_share.status = 'paid' or v_share.payment_method = 'cash' then
          v_credit := v_credit + public.issue_switch_credit(v_share.id);
        end if;
      end if;
    end loop;
  elsif v_seven and v_booking.payment_mode = 'pay_all' then
    -- P2: the booker paid for everyone: the pitch-price difference goes back
    -- to his card (when his payment is taken, if it is only held).
    for v_share in
      select * from public.booking_payment_shares
      where booking_id = p_booking_id and is_booker and status in ('authorized', 'paid')
    loop
      update public.booking_payment_shares set switch_credit_cents = public.switch_credit_due(v_share)
      where id = v_share.id
      returning * into v_share;
      if v_share.status = 'paid' then
        v_credit := v_credit + public.issue_switch_credit(v_share.id);
      end if;
    end loop;
  end if;

  -- Every player is told, with what it means for them (P2: the removed too).
  for v_share in
    select * from public.booking_payment_shares
    where booking_id = p_booking_id
      and (status in ('pending', 'authorized', 'paid', 'covered') or switch_choice = 'remove')
    order by is_booker desc, created_at, id
  loop
    perform public.send_notification(v_share.profile_id, 'booking_switched', jsonb_build_object(
      'title', format('Now %s v %s', public.booking_players_per_side(v_booking), public.booking_players_per_side(v_booking)),
      'body', public.switch_notice_body(v_booking, v_share, v_old_capacity),
      'bookingId', v_booking.id,
      'playersPerSide', public.booking_players_per_side(v_booking),
      'creditCents', v_share.switch_credit_cents,
      'removed', v_share.switch_choice = 'remove'));
  end loop;

  -- The match follows the booking's players per side.
  if exists (select 1 from public.matches where booking_id = p_booking_id) then
    perform public.create_match_for_booking(p_booking_id);
  end if;

  -- P1a: under the new policy what goes back is refunded (to the card, the
  -- credit that paid, or in cash), never credit. P2: after 7 v 7 -> 5 v 5 on
  -- any booking.
  return jsonb_build_object('booking_id', v_booking.id, 'players_per_side', public.booking_players_per_side(v_booking),
                            'capacity', v_booking.capacity,
                            'credit_cents', case when v_booking.no_credit_refunds or v_seven then 0 else v_credit end,
                            'refund_cents', case when v_booking.no_credit_refunds or v_seven then v_credit else 0 end,
                            'removed', v_removed, 'benched', v_benched, 'freed_pitch', v_freed_name);
end;
$$;

-- ---- What the booking screen shows -------------------------------------------

-- One team's change in pitch part after a half-pitch switch, from the
-- server's prices: its half now (p_side) against its half of p_price for
-- p_players. Each player's (each_*) and the captain's (booker_*).
create or replace function public.switch_half_money(p_side public.booking_sides, p_price integer, p_players integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_each integer := 0;
  v_captain integer;
begin
  if p_side.payment_mode = 'pay_all' then
    v_captain := p_price / 2 - p_side.pitch_cents;
  else
    v_each := (public.money_share(p_price / 2, p_players, p_side.payment_mode, false, false, 'card')).pitch_cents
              - (public.money_share(p_side.pitch_cents, p_side.players, p_side.payment_mode, false, false, 'card')).pitch_cents;
    v_captain := (public.money_share(p_price / 2, p_players, p_side.payment_mode, true, false, 'card')).pitch_cents
                 - (public.money_share(p_side.pitch_cents, p_side.players, p_side.payment_mode, true, false, 'card')).pitch_cents;
  end if;
  return jsonb_build_object(
    'players', p_players,
    'money', case when v_each < 0 then 'refund' when v_each > 0 then 'extra' else 'none' end,
    'each_cents', abs(v_each),
    'booker_money', case when v_captain < 0 then 'refund' when v_captain > 0 then 'extra' else 'none' end,
    'booker_cents', abs(v_captain));
end;
$$;

-- As in 20261208194656_pay_switch_seven_to_five.sql, with P2b's half-pitch
-- branch marked. For a half-pitch 7 v 7 on a combination it says, to each
-- captain only (nothing to anyone else):
--   half, team         his side
--   refusal, can_switch for him (other_captain_switches: the other captain
--                      switches; both_teams_over_five: nobody can)
--   extras_needed      how many of his players he marks (those above 5)
--   extra_players      those players, to the captain who switches only
--   money_by_benched   his team's change for each number benched
--   other_money        the other team's change (5 players)
--   pay_all            his side paid for everyone
--   new_price_cents    the venue's 5-a-side price; team_price_cents each
--                      team's half of it, rounded down
--   kept_pitch, freed_pitch
CREATE OR REPLACE FUNCTION public.booking_switch_info(p_booking_id uuid, p_uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_to integer;
  v_now integer;
  v_then integer;
  v_booker_now integer;
  v_booker_then integer;
  -- P2
  v_kept_pitch uuid;
  v_freed_pitch uuid;
  v_price integer;
  v_refusal text;
  v_spots integer;
  v_extras integer;
  v_rows jsonb := '[]'::jsonb;
  v_b integer;
  v_cap integer;
  v_each integer;
  v_booker integer;
  -- P2b
  v_side public.booking_sides;
  v_other public.booking_sides;
  v_counts record;
  v_own integer;
  v_theirs integer;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null or v_booking.format not in ('5-a-side', '7-a-side') or v_booking.booking_type = 'counter'
     or v_booking.payment_mode is null or v_booking.payment_mode = 'gipedo_pano' then
    return null;
  end if;

  -- P2b: a half pitch: only its captains, only a 7 v 7 on a combination that
  -- both teams have joined (not Losers pay, not one captain on both halves).
  if v_booking.booking_kind = 'half' then
    select * into v_side from public.booking_sides
    where booking_id = p_booking_id and captain_id = p_uid and left_at is null
    order by side limit 1;
    if v_side.booking_id is null then
      return null;
    end if;
    if v_booking.switched_at is not null then
      return jsonb_build_object('switched', true, 'switched_at', v_booking.switched_at, 'can_switch', false,
                                'refusal', 'already_switched', 'to_players_per_side', null, 'half', true);
    end if;
    select * into v_other from public.booking_sides
    where booking_id = p_booking_id and side <> v_side.side and left_at is null;
    select p.kept_pitch_id, p.freed_pitch_id into v_kept_pitch, v_freed_pitch from public.switch_seven_pitches(v_booking) p;
    v_price := public.slot_price_cents(v_booking.venue_id, v_booking.booking_day, v_booking.start_time,
                                       v_booking.end_time, '5-a-side');
    if v_booking.format <> '7-a-side' or v_booking.capacity <> 14 or v_kept_pitch is null or v_price is null
       or v_booking.losers_pay or v_side.payment_mode = 'gipedo_pano'
       or v_other.booking_id is null or v_other.payment_mode = 'gipedo_pano'
       or not exists (select 1 from public.booking_sides sd
                      where sd.booking_id = p_booking_id and sd.side = 'b' and sd.left_at is null and sd.paid_at is not null)
       or v_other.captain_id = v_side.captain_id or v_booking.no_opponent_choice = 'play_whole' then
      return null;
    end if;
    v_refusal := public.switch_refusal(v_booking, p_uid, 5);
    select * into v_counts from public.switch_side_counts(v_booking);
    v_own := case v_side.side when 'a' then v_counts.side_a else v_counts.side_b end;
    v_theirs := case v_side.side when 'a' then v_counts.side_b else v_counts.side_a end;
    -- He marks his players above 5 only when he is the one who switches.
    v_extras := case when v_own > 5 and v_theirs <= 5 then v_own - 5 else 0 end;
    for v_b in 0 .. v_extras loop
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('benched', v_b)
                                            || public.switch_half_money(v_side, v_price, 5 + v_b));
    end loop;
    return jsonb_build_object(
      'switched', false,
      'switched_at', null,
      'half', true,
      'team', v_side.side,
      'from_players_per_side', 7,
      'to_players_per_side', 5,
      'refusal', v_refusal,
      'can_switch', v_refusal is null,
      'closes_at', public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_refund_cutoff(),
      'money', v_rows -> 0 ->> 'money',
      'each_cents', (v_rows -> 0 ->> 'each_cents')::integer,
      'booker_cents', (v_rows -> 0 ->> 'booker_cents')::integer,
      'pay_all', v_side.payment_mode = 'pay_all',
      'extras_needed', v_extras,
      'extra_players', case when v_extras > 0 then coalesce((
        select jsonb_agg(jsonb_build_object(
                 'share_id', s.id,
                 'name', public.profile_display_name(s.profile_id),
                 'refund_cents', case when s.status = 'paid' then s.amount_cents + s.credit_cents else 0 end,
                 'held_cents', case when s.status = 'authorized' then s.amount_cents + s.credit_cents else 0 end,
                 'cash_back_cents', 0)
               order by s.created_at desc, s.id)
        from public.booking_payment_shares s
        where s.booking_id = v_booking.id and s.side = v_side.side and s.profile_id <> v_side.captain_id
          and s.status in ('pending', 'authorized', 'paid', 'covered')), '[]'::jsonb)
        else '[]'::jsonb end,
      'money_by_benched', v_rows,
      'other_money', public.switch_half_money(v_other, v_price, 5)
                     || jsonb_build_object('pay_all', v_other.payment_mode = 'pay_all'),
      'new_price_cents', v_price,
      'team_price_cents', v_price / 2,   -- each team's half, rounded down
      'kept_pitch', (select name from public.pitches where id = v_kept_pitch),
      'freed_pitch', (select name from public.pitches where id = v_freed_pitch));
  end if;

  if v_booking.switched_at is not null then
    return jsonb_build_object('switched', true, 'switched_at', v_booking.switched_at, 'can_switch', false,
                              'refusal', 'already_switched', 'to_players_per_side', null);
  end if;

  -- P2: a 7 v 7 on two 5-a-side pitches combined, whole pitch; nothing for
  -- one that can never switch.
  if v_booking.format = '7-a-side' then
    select p.kept_pitch_id, p.freed_pitch_id into v_kept_pitch, v_freed_pitch from public.switch_seven_pitches(v_booking) p;
    if v_booking.capacity <> 14 or v_kept_pitch is null then
      return null;
    end if;
    v_price := public.slot_price_cents(v_booking.venue_id, v_booking.booking_day, v_booking.start_time,
                                       v_booking.end_time, '5-a-side');
    v_refusal := public.switch_refusal(v_booking, p_uid, 5);
    v_spots := public.booking_spots_taken(v_booking.id);
    v_extras := greatest(v_spots - 10, 0);
    if v_price is not null and v_booking.amount_cents > 0 then
      for v_b in 0 .. v_extras loop
        v_cap := greatest(10, v_spots - v_extras + v_b);
        if v_booking.payment_mode = 'pay_all' then
          v_each := 0;
          v_booker := v_price - v_booking.amount_cents;
        else
          v_each := (public.money_share(v_price, v_cap, v_booking.payment_mode, false, false, 'card')).pitch_cents
                    - (public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode, false, false, 'card')).pitch_cents;
          v_booker := (public.money_share(v_price, v_cap, v_booking.payment_mode, true, false, 'card')).pitch_cents
                      - (public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode, true, false, 'card')).pitch_cents;
        end if;
        v_rows := v_rows || jsonb_build_array(jsonb_build_object(
          'benched', v_b,
          'players', v_cap,
          'money', case when v_each < 0 then 'refund' when v_each > 0 then 'extra' else 'none' end,
          'each_cents', abs(v_each),
          'booker_money', case when v_booker < 0 then 'refund' when v_booker > 0 then 'extra' else 'none' end,
          'booker_cents', abs(v_booker)));
      end loop;
    end if;
    return jsonb_build_object(
      'switched', false,
      'switched_at', null,
      'from_players_per_side', 7,
      'to_players_per_side', 5,
      'refusal', v_refusal,
      'can_switch', v_refusal is null,
      'closes_at', public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_refund_cutoff(),
      'money', coalesce(v_rows -> 0 ->> 'money', 'none'),
      'each_cents', coalesce((v_rows -> 0 ->> 'each_cents')::integer, 0),
      'booker_cents', coalesce((v_rows -> 0 ->> 'booker_cents')::integer, 0),
      'pay_all', v_booking.payment_mode = 'pay_all',
      'extras_needed', v_extras,
      'extra_players', case when v_booking.created_by = p_uid and v_extras > 0 then coalesce((
        select jsonb_agg(jsonb_build_object(
                 'share_id', s.id,
                 'name', public.profile_display_name(s.profile_id),
                 'refund_cents', case when s.status = 'paid' then s.amount_cents + s.credit_cents else 0 end,
                 'held_cents', case when s.status = 'authorized' then s.amount_cents + s.credit_cents else 0 end,
                 'cash_back_cents', case when s.payment_method = 'cash' and s.cash_received_at is not null
                                         then coalesce((select sum(m.venue_cents) from public.money_ledger m
                                                        where m.share_id = s.id and m.kind = 'cash_received'), 0)::integer
                                         else 0 end)
               order by s.created_at desc, s.id)
        from public.booking_payment_shares s
        where s.booking_id = v_booking.id and not s.is_booker
          and s.status in ('pending', 'authorized', 'paid', 'covered')), '[]'::jsonb)
        else '[]'::jsonb end,
      'money_by_benched', v_rows,
      'new_price_cents', v_price,
      'kept_pitch', (select name from public.pitches where id = v_kept_pitch),
      'freed_pitch', (select name from public.pitches where id = v_freed_pitch));
  end if;

  v_to := case when v_booking.capacity / 2 = 5 then 6 else 5 end;
  if v_booking.payment_mode in ('each_pays_responsible', 'each_pays_own_spot') and v_booking.amount_cents > 0 then
    v_now := (public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode, false, false, 'card')).pitch_cents;
    v_then := (public.money_share(v_booking.amount_cents, v_to * 2, v_booking.payment_mode, false, false, 'card')).pitch_cents;
    v_booker_now := (public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode, true, false, 'card')).pitch_cents;
    v_booker_then := (public.money_share(v_booking.amount_cents, v_to * 2, v_booking.payment_mode, true, false, 'card')).pitch_cents;
  end if;
  return jsonb_build_object(
    'switched', false,
    'switched_at', null,
    'to_players_per_side', v_to,
    'refusal', public.switch_refusal(v_booking, p_uid, v_to),
    'can_switch', public.switch_refusal(v_booking, p_uid, v_to) is null,
    'closes_at', public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_refund_cutoff(),
    -- 'credit' (each paid player gets credit), 'extra' (each paid player pays
    -- more after the match) or 'none' (pay-all, free). P1a: 'refund' instead
    -- of 'credit' under the 7 December policy (back to the card, the credit
    -- that paid, or in cash).
    'money', case when v_now is null then 'none'
                  when v_then < v_now and v_booking.no_credit_refunds then 'refund'
                  when v_then < v_now then 'credit' else 'extra' end,
    'each_cents', abs(v_now - v_then),
    'booker_cents', abs(v_booker_now - v_booker_then));
end;
$function$;

-- ---- Who may call what ----------------------------------------------------------

revoke all on function public.switch_side_counts(public.venue_bookings) from public, anon, authenticated;
revoke all on function public.switch_half_seven_to_five(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.switch_half_money(public.booking_sides, integer, integer) from public, anon, authenticated;
revoke all on function public.switch_pitch_part(public.venue_bookings, public.booking_payment_shares, integer)
  from public, anon, authenticated;
grant execute on function public.switch_side_counts(public.venue_bookings) to service_role;
grant execute on function public.switch_half_seven_to_five(uuid, uuid, jsonb) to service_role;
grant execute on function public.switch_half_money(public.booking_sides, integer, integer) to service_role;
grant execute on function public.switch_pitch_part(public.venue_bookings, public.booking_payment_shares, integer)
  to service_role;
