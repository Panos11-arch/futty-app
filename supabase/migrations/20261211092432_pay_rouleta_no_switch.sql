-- A La Rouleta booking never switches format (docs/specs/13-payments-bookings.md,
-- "Switching after booking" and "La Rouleta quick tournaments"; Panos, 11
-- December): it is 4 teams on two pitches of the same format, so neither
-- 5 v 5 <-> 6 v 6 nor 7 v 7 -> 5 v 5 applies.
--
-- Re-created from 20261208215555_pay_switch_half_pitch.sql, unchanged apart
-- from the La Rouleta rule:
--   switch_refusal       'not_switchable' for booking_kind 'la_rouleta', so
--                        switch_players_per_side (and its half-pitch branch)
--                        refuses it even when called directly;
--   booking_switch_info  null for it (nothing to show, as for Losers pay).
-- Grants are unchanged: create or replace keeps them (service_role only, set
-- in 20261116124400_pay_switching.sql and 20261118001124_p6e_audit_fixes.sql);
-- restated below.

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
  -- A La Rouleta never switches format: 4 teams on two pitches of the same
  -- format (Panos, 11 December).
  if p_booking.booking_kind = 'la_rouleta' then
    return 'not_switchable';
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
     or v_booking.payment_mode is null or v_booking.payment_mode = 'gipedo_pano'
     -- A La Rouleta never switches: nothing to show, as for Losers pay (Panos, 11 December).
     or v_booking.booking_kind = 'la_rouleta' then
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


revoke all on function public.switch_refusal(public.venue_bookings, uuid, integer) from public, anon, authenticated;
revoke all on function public.booking_switch_info(uuid, uuid) from public, anon, authenticated;
grant execute on function public.switch_refusal(public.venue_bookings, uuid, integer) to service_role;
grant execute on function public.booking_switch_info(uuid, uuid) to service_role;
