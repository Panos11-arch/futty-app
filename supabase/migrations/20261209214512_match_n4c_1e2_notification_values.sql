-- N4c-1e2: no_opponent and booking_switched in the player's language, the two
-- types left from N4c-1e (20261209200848_match_n4c_1e_notification_values.sql).
--
-- Each converted writer keeps storing today's English in title and body and
-- adds its values and the marker "words": "values" to data (#420's pattern).
-- The inbox (lib/notification-words.ts) and notify-send-pushes
-- (_shared/notification-text.ts) build the words in the reader's language.
--
-- Converted here:
--   no_opponent       booking_no_opponent_due (variant yet) and
--                     booking_side_left (variant any_more), with the play
--                     clause (pay_more, losers_pay_all, losers_each).
--   booking_switched  switch_players_per_side (5 v 5 <-> 6 v 6, whole-pitch
--                     7 v 7 -> 5 v 5) and switch_half_seven_to_five (half
--                     pitch): variants removed, stays_refund and stays, with
--                     the pitch, bench, money and outcome clauses.
-- venue_pitch_freed (a venue staff type) is left for N4c-1f.
--
-- Amounts are the cents each writer already has; none is worked out again
-- (Panos, 9 December): no_opponent_play and switch_notice are
-- no_opponent_play_words' and switch_notice_body's latest definitions word
-- for word, returning their words (body) with the values they are built
-- from; the two *_words functions are now thin wrappers that return that
-- body, so there is one copy of the amounts. Each writer below is re-created
-- from its latest definition, word for word apart from the lines marked
-- N4c-1e2. No signature changes; grants unchanged.

-- ---- no_opponent ----------------------------------------------------------------

-- no_opponent_play: new, from no_opponent_play_words' latest definition in
-- 20261124120000_pay_b1d_losers_pay_rules.sql (its words, now with their values).
create function public.no_opponent_play(p_booking public.venue_bookings, p_side public.booking_sides)
returns jsonb  -- N4c-1e2: the words (body) and the values they are built from
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_money record;
  v_lp record;
begin
  if p_booking.losers_pay then
    select * into v_lp from public.losers_pay_play_whole_amounts(p_booking, p_side);
    if p_side.payment_mode = 'pay_all' then
      return jsonb_build_object('body',  -- N4c-1e2
             format('Play it as a whole pitch (your %s hold is the payment)', public.money_format_euros(v_lp.taken_cents)),  -- N4c-1e2
             'play_clause', 'losers_pay_all', 'taken_cents', v_lp.taken_cents);  -- N4c-1e2
    end if;
    return jsonb_build_object('body',  -- N4c-1e2
           format('Play it as a whole pitch (each player pays %s from his hold, and your %s guarantee covers unpaid spots)',  -- N4c-1e2
                  public.money_format_euros(v_lp.player_cents), public.money_format_euros(v_lp.guarantee_cents)),  -- N4c-1e2
           'play_clause', 'losers_each', 'player_cents', v_lp.player_cents,  -- N4c-1e2
           'guarantee_cents', v_lp.guarantee_cents);  -- N4c-1e2
  end if;
  select * into v_money from public.no_opponent_amounts(p_booking, p_side);
  return jsonb_build_object('body',  -- N4c-1e2
         format('Pay the whole pitch and play for %s more', public.money_format_euros(v_money.amount_cents)),  -- N4c-1e2
         'play_clause', 'pay_more', 'amount_cents', v_money.amount_cents);  -- N4c-1e2
end;
$$;

revoke all on function public.no_opponent_play(public.venue_bookings, public.booking_sides) from public, anon, authenticated;
grant execute on function public.no_opponent_play(public.venue_bookings, public.booking_sides) to service_role;

-- no_opponent_play_words: latest definition in 20261124120000_pay_b1d_losers_pay_rules.sql;
-- N4c-1e2: now no_opponent_play's words (one copy of the amounts). Grants unchanged.
create or replace function public.no_opponent_play_words(p_booking public.venue_bookings, p_side public.booking_sides)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select public.no_opponent_play(p_booking, p_side) ->> 'body';
$$;

-- booking_no_opponent_due: latest definition in 20261124120000_pay_b1d_losers_pay_rules.sql
create or replace function public.booking_no_opponent_due()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_money record;
  v_count integer := 0;
  v_play jsonb;  -- N4c-1e2
begin
  for v_booking in
    select b.* from public.venue_bookings b
    where b.booking_kind = 'half' and b.status = 'confirmed' and b.no_opponent_at is null
      and now() >= public.booking_kickoff_at(b.booking_day, b.start_time) - public.rule_gipedo_opponent_lead()
      and not exists (select 1 from public.booking_sides s where s.booking_id = b.id and s.side = 'b')
    for update of b
  loop
    -- B4: opposition posts close 24 hours before kickoff.
    update public.squad_posts set status = 'closed'
    where venue_booking_id = v_booking.id and type = 'opposition' and status = 'open';
    v_side := public.half_pitch_lone_side(v_booking.id);
    if v_side.booking_id is null then
      continue;
    end if;
    update public.venue_bookings set no_opponent_at = now() where id = v_booking.id;
    select * into v_money from public.no_opponent_amounts(v_booking, v_side);
    -- N4c-1e2: the play words and their values, worked out once.
    v_play := public.no_opponent_play(v_booking, v_side);
    perform public.send_notification(v_side.captain_id, 'no_opponent', jsonb_build_object(
      'title', 'No opponent yet',
      'body', format('Nobody has taken on your game at %s. %s, or cancel free and '
                     || 'everyone gets their money back. If you don''t choose by %s before kickoff, it''s cancelled free.',
                     public.booking_label(v_booking), v_play ->> 'body',  -- N4c-1e2: no_opponent_play's words
                     public.rule_duration_words(public.rule_refund_cutoff())),
      'bookingId', v_booking.id)  -- N4c-1e2
      -- N4c-1e2: the variant and values the words are built from.
      || jsonb_build_object('words', 'values', 'variant', 'yet',
           'cutoff_minutes', public.rule_duration_minutes(public.rule_refund_cutoff()))
      || (v_play - 'body')
      || public.booking_label_values(v_booking));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- booking_side_left: latest definition in 20261209120100_match_n4c_1d_notification_values.sql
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
                     public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours))),
      'bookingId', p_booking_id)
      -- N4c-1e2: the variant and values the words are built from.
      || jsonb_build_object('words', 'values', 'variant', 'any_more', 'name', v_name,
           'cutoff_minutes', public.rule_duration_minutes(make_interval(hours => v_booking.refund_cutoff_hours)))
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
$function$

;

-- ---- booking_switched -------------------------------------------------------------

-- switch_notice: new, from switch_notice_body's latest definition in
-- 20261208215555_pay_switch_half_pitch.sql (its words, now with their values).
CREATE OR REPLACE FUNCTION public.switch_notice(p_booking venue_bookings, p_share booking_payment_shares, p_old_capacity integer)
 RETURNS jsonb  -- N4c-1e2: the words (body) and the values they are built from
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
  -- N4c-1e2: the values the words are built from, and the outcome and cash parts.
  v_values jsonb;
  v_outcome text;
  v_cash integer;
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
  -- N4c-1e2: the head's values (the pitch as the head finds it); a clause the
  -- words leave out is null.
  v_values := jsonb_build_object('name', public.profile_display_name(coalesce(p_booking.switched_by, p_booking.created_by)),
      'game_padday', to_char(p_booking.booking_day, 'YYYY-MM-DD'), 'time', to_char(p_booking.start_time, 'HH24:MI'),
      'per_side', v_side, 'pitch_clause', null, 'bench_clause', null)
    || case when v_seven then coalesce((select jsonb_build_object('pitch_clause', 'on_pitch', 'pitch_name', p.name)
                                        from public.booking_pitches bp
                                        join public.pitches p on p.id = bp.pitch_id
                                        where bp.booking_id = p_booking.id
                                        order by p.sort_order, p.name limit 1), '{}'::jsonb)
            else '{}'::jsonb end;
  -- P2: a removed player is told what comes back.
  if p_share.switch_choice = 'remove' then
    select * into v_line from public.booking_cancellation_lines l
    where l.share_id = p_share.id and l."window" = 'switch'
    order by l.id limit 1;
    -- N4c-1e2: the outcome the sentence below writes (booking_cancelled's outcome clause).
    v_outcome := case when v_line.action = 'refund' and (coalesce(v_line.paid_cents, 0) > 0 or coalesce(v_line.credit_used_cents, 0) > 0)
                        then 'refund' || case when coalesce(v_line.paid_cents, 0) > 0 then '_card' else '' end
                                      || case when coalesce(v_line.credit_used_cents, 0) > 0 then '_credit' else '' end
                      when v_line.action = 'release' and v_line.value_cents > 0 then 'released' end;
    v_outcome := case when v_line.cash_back_cents > 0 then coalesce(v_outcome, 'refund') || '_cash'
                      else coalesce(v_outcome, 'not_charged') end;
    return jsonb_build_object('body',  -- N4c-1e2
    v_head || ' and took you off it. ' || coalesce(nullif(concat_ws(' ',  -- N4c-1e2: was return v_head ...
      case when v_line.action = 'refund' then
             public.cancellation_refund_words(v_line.paid_cents, v_line.credit_used_cents, 0, v_venue)
           when v_line.action = 'release' and v_line.value_cents > 0 then
             'Your payment hold was released, so you won''t be charged.' end,
      case when v_line.cash_back_cents > 0 then public.cancellation_refund_words(0, 0, v_line.cash_back_cents, v_venue) end),
      ''), 'You weren''t charged.'),  -- N4c-1e2
      'values', v_values || jsonb_build_object('variant', 'removed', 'outcome_clause', v_outcome,  -- N4c-1e2
        'back_cents', coalesce(v_line.paid_cents, 0) + coalesce(v_line.credit_used_cents, 0),  -- N4c-1e2
        'card_cents', v_line.paid_cents, 'credit_cents', v_line.credit_used_cents,  -- N4c-1e2
        'cash_cents', v_line.cash_back_cents, 'venue', v_venue));  -- N4c-1e2
  end if;
  v_head := v_head || '.'
    || case when p_share.switch_choice = 'bench' and v_mode = 'pay_all' then ' You''re on the bench.'   -- P2b: v_mode
            when p_share.switch_choice = 'bench' then ' You''re on the bench and pay an equal share.' else '' end;
  -- N4c-1e2: the bench clause, as above.
  v_values := v_values || case when p_share.switch_choice = 'bench' and v_mode = 'pay_all' then '{"bench_clause": "bench_pay_all"}'
                               when p_share.switch_choice = 'bench' then '{"bench_clause": "bench"}' else '{}' end::jsonb;
  if v_mode = 'pay_all' and p_share.switch_credit_cents = 0 then  -- P2: pay-all's booker gets the difference; P2b: v_mode
    return jsonb_build_object('body', v_head || ' The booking is paid in full, so no money changes.',  -- N4c-1e2
      'values', v_values || jsonb_build_object('variant', 'stays', 'money_clause', 'paid_in_full'));  -- N4c-1e2
  end if;
  -- P1a: under the new policy it goes back to the card (the credit that
  -- paid, or in cash), never credit. P2: after 7 v 7 -> 5 v 5 on any booking.
  if p_share.switch_credit_cents > 0 and (p_booking.no_credit_refunds or v_seven) then
    if p_share.switch_credit_issued_at is null then
      return jsonb_build_object('body', v_head || format(' You get %s back to your card when your payment is taken.',  -- N4c-1e2
                              public.money_format_euros(p_share.switch_credit_cents)),  -- N4c-1e2
        'values', v_values || jsonb_build_object('variant', 'stays', 'money_clause', 'back_when_taken',  -- N4c-1e2
          'amount_cents', p_share.switch_credit_cents));  -- N4c-1e2
    end if;
    -- N4c-1e2: the cash part, worked out once for the words and the values.
    v_cash := case when p_share.payment_method = 'cash' then p_share.switch_credit_cents - p_share.switch_credit_back_cents else 0 end;
    return jsonb_build_object('body', v_head || ' ' || public.cancellation_refund_words(  -- N4c-1e2
      p_share.switch_refund_cents, p_share.switch_credit_back_cents,
      v_cash,  -- N4c-1e2
      v_venue),  -- N4c-1e2
      'values', v_values || jsonb_build_object('variant', 'stays_refund',  -- N4c-1e2
        'outcome_clause', 'refund' || case when coalesce(p_share.switch_refund_cents, 0) > 0 then '_card' else '' end  -- N4c-1e2
                                   || case when coalesce(p_share.switch_credit_back_cents, 0) > 0 then '_credit' else '' end  -- N4c-1e2
                                   || case when v_cash > 0 then '_cash' else '' end,  -- N4c-1e2
        'back_cents', coalesce(p_share.switch_refund_cents, 0) + coalesce(p_share.switch_credit_back_cents, 0),  -- N4c-1e2
        'card_cents', p_share.switch_refund_cents, 'credit_cents', p_share.switch_credit_back_cents,  -- N4c-1e2
        'cash_cents', v_cash, 'venue', v_venue));  -- N4c-1e2
  end if;
  if p_share.switch_credit_cents > 0 then
    return jsonb_build_object('body', v_head || format(' You get %s credit at %s%s.', public.money_format_euros(p_share.switch_credit_cents),  -- N4c-1e2
      v_venue,
      case when p_share.switch_credit_issued_at is null then ' when your payment is taken' else '' end),  -- N4c-1e2
      'values', v_values || jsonb_build_object('variant', 'stays',  -- N4c-1e2
        'money_clause', case when p_share.switch_credit_issued_at is null then 'credit_when_taken' else 'credit' end,  -- N4c-1e2
        'amount_cents', p_share.switch_credit_cents, 'venue', v_venue));  -- N4c-1e2
  end if;
  if (p_booking.capacity < p_old_capacity or v_seven)  -- P2: a part that went up
     and (p_share.status in ('authorized', 'paid') and p_share.payment_method = 'card'
          or p_share.payment_method = 'cash' and p_share.cash_received_at is not null) then
    v_extra := public.switch_pitch_part(p_booking, p_share, p_booking.capacity) - coalesce(p_share.pitch_cents, 0);
    if v_extra > 0 then
      return jsonb_build_object('body', v_head || format(' You''ll pay %s more after the match.', public.money_format_euros(v_extra)),  -- N4c-1e2
        'values', v_values || jsonb_build_object('variant', 'stays', 'money_clause', 'pay_more', 'amount_cents', v_extra));  -- N4c-1e2
    end if;
  end if;
  if p_share.payment_method = 'cash' and p_share.cash_received_at is null then
    return jsonb_build_object('body', v_head || format(' You now pay %s in cash at the venue.', public.money_format_euros(p_share.cash_cents)),  -- N4c-1e2
      'values', v_values || jsonb_build_object('variant', 'stays', 'money_clause', 'cash_now', 'amount_cents', p_share.cash_cents));  -- N4c-1e2
  end if;
  return jsonb_build_object('body', v_head, 'values', v_values || jsonb_build_object('variant', 'stays', 'money_clause', null));  -- N4c-1e2
end;
$function$;

revoke all on function public.switch_notice(public.venue_bookings, public.booking_payment_shares, integer) from public, anon, authenticated;
grant execute on function public.switch_notice(public.venue_bookings, public.booking_payment_shares, integer) to service_role;

-- switch_notice_body: latest definition in 20261208215555_pay_switch_half_pitch.sql;
-- N4c-1e2: now switch_notice's words (one copy of the amounts). Grants unchanged.
CREATE OR REPLACE FUNCTION public.switch_notice_body(p_booking venue_bookings, p_share booking_payment_shares, p_old_capacity integer)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select public.switch_notice(p_booking, p_share, p_old_capacity) ->> 'body';
$function$;

-- switch_half_seven_to_five: latest definition in 20261208215555_pay_switch_half_pitch.sql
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
  v_notice jsonb;  -- N4c-1e2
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
    -- N4c-1e2: the words and their values, worked out once.
    v_notice := public.switch_notice(v_booking, v_share, v_old_capacity);
    perform public.send_notification(v_share.profile_id, 'booking_switched', jsonb_build_object(
      'title', 'Now 5 v 5',
      'body', v_notice ->> 'body',  -- N4c-1e2: switch_notice's words
      'bookingId', v_booking.id,
      'playersPerSide', 5,
      'creditCents', v_share.switch_credit_cents,
      'removed', v_share.switch_choice = 'remove')  -- N4c-1e2
      -- N4c-1e2: the variant and values the words are built from.
      || jsonb_build_object('words', 'values') || (v_notice -> 'values'));
  end loop;

  if exists (select 1 from public.matches where booking_id = p_booking_id) then
    perform public.create_match_for_booking(p_booking_id);
  end if;

  return jsonb_build_object('booking_id', v_booking.id, 'players_per_side', public.booking_players_per_side(v_booking),
                            'capacity', v_booking.capacity, 'credit_cents', 0, 'refund_cents', v_refund,
                            'removed', v_removed, 'benched', v_benched, 'freed_pitch', v_freed_name);
end;
$$;

-- switch_players_per_side: latest definition in 20261208215555_pay_switch_half_pitch.sql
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
  v_notice jsonb;  -- N4c-1e2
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
    -- N4c-1e2: the words and their values, worked out once.
    v_notice := public.switch_notice(v_booking, v_share, v_old_capacity);
    perform public.send_notification(v_share.profile_id, 'booking_switched', jsonb_build_object(
      'title', format('Now %s v %s', public.booking_players_per_side(v_booking), public.booking_players_per_side(v_booking)),
      'body', v_notice ->> 'body',  -- N4c-1e2: switch_notice's words
      'bookingId', v_booking.id,
      'playersPerSide', public.booking_players_per_side(v_booking),
      'creditCents', v_share.switch_credit_cents,
      'removed', v_share.switch_choice = 'remove')  -- N4c-1e2
      -- N4c-1e2: the variant and values the words are built from.
      || jsonb_build_object('words', 'values') || (v_notice -> 'values'));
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
