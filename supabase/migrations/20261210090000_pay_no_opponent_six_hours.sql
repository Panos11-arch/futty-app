-- The no-opponent choice closes 6 hours before kickoff for every booking
-- (docs/specs/13-payments-bookings.md, "Venue cancellation policy": only the
-- refund timings follow the booking's cutoff; the no-opponent "Pay the whole
-- pitch and play / Cancel free" deadline stays on app_rules' 6 hours. Panos
-- kept it so on 10 December).
--
-- Two places had drifted to the booking's own cutoff, while the choice itself
-- (booking_no_opponent_choice) and the free cancel (booking_no_opponent_
-- auto_cancel_due) close at 6 hours. On a 12- or 24-hour venue:
--   * booking_v2_detail: the booking screen said "Choose by" 12 or 24 hours
--     before kickoff and hid the choice from then until 6 hours, though it was
--     still open;
--   * booking_side_left ("No opponent any more"): the notice said "if you
--     don't choose by 12 hours before kickoff", and its cutoff_minutes matched.
-- Both now read public.rule_refund_cutoff(). A side leaving late still follows
-- the booking's cutoff (unchanged), as do all refunds.
--
-- Re-created from their latest definitions; only the marked lines change:
--   booking_v2_detail  (20261208120005_pay_cancel_policy_functions.sql): v_cutoff.
--   booking_side_left  (20261209214512_match_n4c_1e2_notification_values.sql):
--                      the any_more sentence's duration and its cutoff_minutes.
-- Grants are unchanged (create or replace keeps them).

CREATE OR REPLACE FUNCTION public.booking_v2_detail(p_booking_id uuid, p_uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_lone public.booking_sides;
  v_money record;
  v_captain_of text;
  v_my_side text;
  v_cutoff timestamptz;
  v_lp record;  -- 24 November: Losers pay, played as a whole pitch
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null or v_booking.booking_kind is null then
    return null;
  end if;
  -- The no-opponent choice closes on app_rules' 6 hours, not the booking's
  -- cutoff (spec 13, Panos 7 and 10 December).
  v_cutoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_refund_cutoff();

  select s.side into v_captain_of from public.booking_sides s
  where s.booking_id = p_booking_id and s.captain_id = p_uid and s.left_at is null
  order by s.side limit 1;
  select s.side into v_my_side from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.profile_id = p_uid
    and s.status in ('pending', 'authorized', 'paid', 'covered');

  select null::integer as pitch_cents, null::integer as fee_cents, null::integer as amount_cents into v_money;
  select null::integer as taken_cents, null::integer as player_cents, null::integer as guarantee_cents into v_lp;
  if v_booking.booking_kind = 'half' then
    v_lone := public.half_pitch_lone_side(p_booking_id);
    if v_lone.captain_id = p_uid then
      select * into v_money from public.no_opponent_amounts(v_booking, v_lone);
      if v_booking.losers_pay then
        select * into v_lp from public.losers_pay_play_whole_amounts(v_booking, v_lone);
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'kind', v_booking.booking_kind,
    'losers_pay', v_booking.losers_pay,  -- 24 November: the app's ways out of a Losers pay game
    'pitch_label', public.pitch_choice_label(array(select bp.pitch_id from public.booking_pitches bp
                                                   where bp.booking_id = p_booking_id)),
    'captain_of', v_captain_of,
    'my_side', coalesce(v_my_side, v_captain_of),
    -- Each side: its captain, his team, its way to pay and whether the
    -- captain's own payment is held (not yet taken) or paid.
    'sides', coalesce((
      select jsonb_agg(jsonb_build_object(
               'side', s.side,
               'captain', jsonb_build_object('id', p.id, 'name', coalesce(p.full_name, p.username)),
               'team', (select jsonb_build_object('id', t.id, 'name', t.name) from public.teams t where t.id = s.team_id),
               'payment_mode', s.payment_mode,
               'players', s.players,
               'state', case
                          when s.left_at is not null then 'left'
                          when cs.status = 'paid' then 'paid'
                          when cs.status = 'authorized' then 'held'
                          when s.paid_at is not null then 'paid'
                          else 'unpaid' end)
             order by s.side)
      from public.booking_sides s
      join public.profiles p on p.id = s.captain_id
      left join public.booking_payment_shares cs
        on cs.booking_id = s.booking_id and cs.profile_id = s.captain_id and cs.side = s.side
      where s.booking_id = p_booking_id), '[]'::jsonb),
    -- Which side each player in the roster is on (by share id).
    'roster_sides', coalesce((
      select jsonb_object_agg(s.id, s.side) from public.booking_payment_shares s
      where s.booking_id = p_booking_id and s.side is not null), '{}'::jsonb),
    'opposition', case when v_booking.booking_kind = 'half' then jsonb_build_object(
      'found', exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b'
                       and s.left_at is null),
      'open', public.opposition_open_error(v_booking) is null
              and not exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b'),
      'invited', (select count(*) from public.booking_opposition_invites i where i.booking_id = p_booking_id)) end,
    -- The open posts the caller can unpublish: his side's players post and,
    -- for side A's captain, the opposition post.
    'posts', jsonb_build_object(
      'players', (select sp.id from public.squad_posts sp
                  where sp.venue_booking_id = p_booking_id and sp.type = 'players' and sp.status = 'open'
                    and sp.side is not distinct from (case when v_booking.booking_kind = 'half' then v_captain_of end)
                    and (v_captain_of is not null or v_booking.created_by = p_uid)
                  limit 1),
      'opposition', (select sp.id from public.squad_posts sp
                     where sp.venue_booking_id = p_booking_id and sp.type = 'opposition' and sp.status = 'open'
                       and v_captain_of = 'a'
                     limit 1)),
    'no_opponent', case when v_money.amount_cents is not null then jsonb_build_object(
      'due', v_booking.status = 'confirmed' and v_booking.no_opponent_at is not null
             and v_booking.no_opponent_choice is null and now() < v_cutoff,
      'choice', v_booking.no_opponent_choice,
      'pitch_cents', v_money.pitch_cents,
      'fee_cents', v_money.fee_cents,
      'amount_cents', v_money.amount_cents,
      'choose_by', v_cutoff,
      -- 24 November: on Losers pay the holds pay for the whole pitch (nothing more to pay).
      'losers_pay', v_booking.losers_pay,
      'taken_cents', v_lp.taken_cents,
      'player_cents', v_lp.player_cents,
      'guarantee_cents', v_lp.guarantee_cents) end
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.booking_side_left(p_booking_id uuid, p_profile_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_left public.booking_sides;
  v_stays public.booking_sides;
  v_kickoff timestamptz;
  v_name text;
  v_money record;
  v_play jsonb;  -- N4c-1e2
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  select * into v_left from public.booking_sides
  where booking_id = p_booking_id and captain_id = p_profile_id and left_at is null order by side limit 1;
  select * into v_stays from public.booking_sides
  where booking_id = p_booking_id and side <> v_left.side and left_at is null;
  if v_left.booking_id is null or v_stays.booking_id is null then
    return;
  end if;
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  select coalesce(username, full_name, 'The other captain') into v_name from public.profiles where id = p_profile_id;

  -- Under 6 hours: nothing comes back and nothing reopens; the game goes ahead.
  if now() >= v_kickoff - make_interval(hours => v_booking.refund_cutoff_hours) then
    update public.booking_sides set left_at = now() where booking_id = p_booking_id and side = v_left.side;
    perform public.send_notification(v_stays.captain_id, 'opposition_left', jsonb_build_object(
      'title', 'The other side cancelled',
      'body', format('%s cancelled their side of %s less than %s before kickoff. Your game goes ahead.',
                     v_name, public.booking_label(v_booking), public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours))),
      'bookingId', p_booking_id,
      -- N4c-1d: the variant and values the words are built from.
      'words', 'values', 'variant', 'late', 'name', v_name,
      'cutoff_minutes', public.rule_duration_minutes(make_interval(hours => v_booking.refund_cutoff_hours)))
      || public.booking_label_values(v_booking)
      || public.notice_ids(null, v_left.team_id));
    return;
  end if;

  delete from public.booking_sides where booking_id = p_booking_id and side = v_left.side;
  if v_left.side = 'a' then
    -- Side B keeps the slot: it becomes side A, its captain the booker.
    update public.booking_sides set side = 'a' where booking_id = p_booking_id and side = 'b';
    update public.booking_payment_shares set side = 'a' where booking_id = p_booking_id and side = 'b';
    update public.booking_payment_shares set is_booker = (profile_id = v_stays.captain_id)
    where booking_id = p_booking_id and (is_booker or profile_id = v_stays.captain_id);
    update public.venue_bookings set created_by = v_stays.captain_id where id = p_booking_id;
    v_stays.side := 'a';
  end if;
  perform public.reopen_opposition_post(p_booking_id);  -- B1e

  if now() >= v_kickoff - public.rule_gipedo_opponent_lead() then
    -- Within 24 hours: the 24-hour choice applies again.
    update public.venue_bookings set no_opponent_at = now(), no_opponent_choice = null where id = p_booking_id;
    select * into v_booking from public.venue_bookings where id = p_booking_id;
    select * into v_money from public.no_opponent_amounts(v_booking, v_stays);
    -- N4c-1e2: the play words and their values, worked out once.
    v_play := public.no_opponent_play(v_booking, v_stays);
    perform public.send_notification(v_stays.captain_id, 'no_opponent', jsonb_build_object(
      'title', 'No opponent any more',
      'body', format('%s cancelled their side of %s. %s, or cancel free and '
                     || 'everyone gets their money back. If you don''t choose by %s before kickoff, it''s cancelled free.',
                     v_name, public.booking_label(v_booking), v_play ->> 'body',  -- N4c-1e2: no_opponent_play's words
                     public.rule_duration_words(public.rule_refund_cutoff())),  -- app_rules' 6 hours, not the booking's cutoff
      'bookingId', p_booking_id)
      -- N4c-1e2: the variant and values the words are built from.
      || jsonb_build_object('words', 'values', 'variant', 'any_more', 'name', v_name,
           'cutoff_minutes', public.rule_duration_minutes(public.rule_refund_cutoff()))  -- the same 6 hours
      || (v_play - 'body')
      || public.booking_label_values(v_booking)
      || public.notice_ids(null, v_left.team_id));
  else
    update public.venue_bookings set no_opponent_at = null, no_opponent_choice = null where id = p_booking_id;
  end if;

  perform public.send_notification(v_stays.captain_id, 'opposition_left', jsonb_build_object(
    'title', case when v_left.side = 'a' then 'The slot is yours' else 'Your opponent cancelled' end,
    'body', case when v_left.side = 'a'
                 then format('%s cancelled their half of %s. The slot is yours: invite an opponent.', v_name, public.booking_label(v_booking))
                 else format('%s cancelled their side of %s, so your invite is open again.', v_name, public.booking_label(v_booking)) end,
    'bookingId', p_booking_id,
    -- N4c-1d: the variant and values the words are built from.
    'words', 'values', 'variant', case when v_left.side = 'a' then 'slot_yours' else 'invite_open' end, 'name', v_name)
    || public.booking_label_values(v_booking)
    || public.notice_ids(null, v_left.team_id));
end;
$function$;
