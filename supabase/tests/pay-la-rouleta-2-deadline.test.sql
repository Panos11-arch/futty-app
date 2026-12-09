-- P4a: a La Rouleta's sign-up deadline (docs/specs/13-payments-bookings.md,
-- "La Rouleta quick tournaments", Panos 8 and 9 December). €60.00 a team,
-- €12.00 a player held from 7 days before kickoff:
--   1. 24 hours 30 minutes before kickoff with teams missing, every signed-up
--      player is told once; with 4 teams nobody is;
--   2. a captain who cancels his team after the warning gets everything back
--      for the whole team (holds released, nothing taken);
--   3. 3 teams at 24 hours: cancelled, every hold released, nothing taken, a
--      €0.50 still due cancelled;
--   4. a hold that fails is retried every 6 hours (the player told once); still
--      failed at the deadline, his spot is released (nothing taken), his
--      captain is told, the team still counts and a team-mate fills the spot
--      at its fixed share;
--   5. a short team (4 players): €15.00 each, a €3.00 top-up after the match;
--   6. a hold isn't placed before 7 days ahead.
-- Every case: the books balance.
begin;
-- N4c-1e: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

-- 1. The warning.
do $$
declare
  v_three uuid := tests.rl_full('rld1', p_teams => 3);
  v_four uuid := tests.rl_full('rld1b');
  v_player uuid := (tests.rl_team_of(v_three, 2))[4];
  v_n public.notifications;
begin
  perform tests.rl_kickoff_in(v_three, interval '24 hours 40 minutes');
  perform tests.rl_kickoff_in(v_four, interval '24 hours 20 minutes');
  assert public.la_rouleta_send_warnings() = 0, 'nothing before 24 hours 30 minutes; the full one never';
  assert tests.notified(v_player, 'la_rouleta_needs_teams') = 0, 'not yet';

  perform tests.rl_kickoff_in(v_three, interval '24 hours 20 minutes');
  assert public.la_rouleta_send_warnings() = 1, 'the one missing a team';
  assert (select count(*) from public.notifications n
          join public.booking_payment_shares s on s.profile_id = n.profile_id and s.booking_id = v_three
          where n.type = 'la_rouleta_needs_teams') = 15, 'every signed-up player';
  v_n := tests.last_notification(v_player, 'la_rouleta_needs_teams');
  assert v_n.data @> jsonb_build_object('words', 'values', 'teams_needed', 1, 'bookingId', v_three, 'hours', 24),
    format('the values, got %s', v_n.data);
  assert v_n.body like '%still needs 1 team.%', format('English stored, got %s', v_n.body);
  assert public.la_rouleta_send_warnings() = 0, 'once';
  assert tests.notified(v_player, 'la_rouleta_needs_teams') = 1, 'told once';
  assert not exists (select 1 from public.notifications n
                     join public.booking_payment_shares s on s.profile_id = n.profile_id and s.booking_id = v_four
                     where n.type = 'la_rouleta_needs_teams'), 'nobody in the full one';
end $$;

-- 2. A team cancelling after the warning gets everything back.
do $$
declare
  v_booking uuid := tests.rl_full('rld2', p_teams => 3);
  v_team uuid[] := tests.rl_team_of(v_booking, 2);
  v_plan jsonb;
  r jsonb;
begin
  -- Before the warning, the captain's team cancel isn't free for him (window 2):
  -- €0.50 from his hold.
  perform tests.rl_kickoff_in(v_booking, interval '30 hours');
  update public.booking_payment_shares set card_saved_at = now() - interval '2 hours'
  where booking_id = v_booking;
  v_plan := tests.plan(v_booking, 'whole_team', v_team[2]);
  assert tests.quote_line(v_plan, (tests.share_of(v_booking, v_team[2])).id) @> '{"action": "keep", "paid_cents": 50, "needs_capture": true}',
    format('before the warning: €0.50 from his hold, got %s', v_plan);
  assert tests.quote_line(v_plan, (tests.share_of(v_booking, v_team[3])).id) @> '{"action": "release"}',
    'his players'' holds are released';

  perform tests.rl_kickoff_in(v_booking, interval '24 hours 20 minutes');
  perform public.la_rouleta_send_warnings();
  v_plan := tests.plan(v_booking, 'whole_team', v_team[2]);
  assert (select bool_and(l ->> 'action' = 'release') from jsonb_array_elements(v_plan -> 'lines') l), 'everything released';
  assert v_plan -> 'booker_fee' = 'null'::jsonb and (v_plan ->> 'team_free')::boolean, 'no charge, free';

  r := tests.cancel(v_booking, 'whole_team', v_team[2]);
  assert (select count(*) from public.booking_cancellation_lines
          where cancellation_id = (r ->> 'cancellation_id')::uuid and action = 'release' and share_id is not null) = 5,
    'the 5 holds released';
  assert (select left_at is not null and left_free from public.la_rouleta_teams where booking_id = v_booking and slot = 2),
    'the team left, free';
  assert public.la_rouleta_team_count(v_booking) = 2, '2 teams left';
  assert (select status from public.venue_bookings where id = v_booking) = 'confirmed', 'the La Rouleta goes on for now';
  assert not exists (select 1 from public.money_ledger l join public.booking_payment_shares s on s.id = l.share_id
                     where s.rouleta_team_id = (tests.share_of(v_booking, v_team[2])).rouleta_team_id and l.kind = 'capture'),
    'nothing taken from the team';
  assert not exists (select 1 from public.booking_cancellation_fees where booking_id = v_booking), 'no charge';
  assert (select balanced from public.money_balance(v_booking)), 'the books balance';
end $$;

-- 3. 3 teams at 24 hours: cancelled, everything back, nothing taken.
do $$
declare
  v_venue uuid := tests.rl_venue('rld3');
  v_first uuid[] := tests.rl_team('rld3-t1', 5);
  v_booking uuid := tests.rl_book(v_first, v_venue);
  v_player uuid;
  v_leaver uuid := v_first[5];
  i integer;
begin
  perform tests.rl_join(v_booking, v_first);
  for i in 2 .. 3 loop
    perform tests.rl_join(v_booking, tests.rl_team(format('rld3-t%s', i), 5));
  end loop;
  v_player := (select profile_id from public.booking_payment_shares s
               join public.la_rouleta_teams t on t.id = s.rouleta_team_id
               where t.booking_id = v_booking and t.slot = 3 and s.profile_id <> t.captain_id limit 1);
  -- A player whose card wasn't held yet cancels in window 2: his €0.50 is due.
  perform tests.rl_hold_all(v_booking, array[v_leaver]);
  update public.booking_payment_shares set card_saved_at = now() - interval '2 hours' where booking_id = v_booking;
  perform tests.cancel(v_booking, 'my_spot', v_leaver);
  assert (select status from public.booking_cancellation_fees where booking_id = v_booking and profile_id = v_leaver) = 'pending',
    'his €0.50 is due';

  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  assert public.la_rouleta_deadline_tick() = 1, 'the deadline';
  assert (select status from public.venue_bookings where id = v_booking) = 'cancelled', 'cancelled';
  assert (select cancel_reason from public.la_rouleta_bookings where booking_id = v_booking) = 'not_enough_teams', 'why';
  assert (select status from public.booking_cancellation_fees where booking_id = v_booking and profile_id = v_leaver) = 'cancelled',
    'the €0.50 still due is cancelled';
  assert not exists (select 1 from public.cancellation_fees_due() f join public.booking_cancellation_fees c on c.id = f.fee_id
                     where c.booking_id = v_booking), 'and never charged';
  assert tests.notified(v_player, 'la_rouleta_cancelled') = 1, 'everyone is told';
  assert (tests.last_notification(v_player, 'la_rouleta_cancelled')).data @> '{"words": "values"}', 'with the values';
  assert v_booking in (select booking_id from public.bookings_with_money_to_release()), 'its holds are released by the job';
  assert (select count(*) from public.booking_money_to_release(v_booking) m where m.kind = 'share' and m.status = 'authorized') = 14,
    'the 14 holds';
  assert not exists (select 1 from public.money_ledger where booking_id = v_booking and kind = 'capture'), 'no money taken';
  assert not exists (select 1 from public.booking_pitches where booking_id = v_booking), 'both pitches free';
  assert (select balanced from public.money_balance(v_booking)), 'the books balance';
  assert public.la_rouleta_deadline_tick() = 0, 'once';
end $$;

-- 4. A hold that fails: retried, then the spot is released at the deadline.
do $$
declare
  v_venue uuid := tests.rl_venue('rld4');
  v_booking uuid;
  v_team uuid[] := tests.rl_team('rld4-t1', 5);
  v_bad uuid;
  v_share public.booking_payment_shares;
  v_filler uuid := tests.create_user('rld4-filler@futty.test');
  r jsonb;
  i integer;
begin
  v_booking := tests.rl_book(v_team, v_venue);
  perform tests.rl_join(v_booking, v_team);
  insert into tests.rl_teams values (v_booking, 1, v_team);
  for i in 2 .. 4 loop
    perform tests.rl_join(v_booking, tests.rl_team(format('rld4-t%s', i), 5));
  end loop;
  v_bad := v_team[4];
  perform tests.rl_hold_all(v_booking, array[v_bad]);
  v_share := tests.share_of(v_booking, v_bad);
  assert v_share.status = 'pending' and v_share.rouleta_next_attempt_at > now() + interval '5 hours 59 minutes',
    'tried again in 6 hours';
  assert tests.notified(v_bad, 'la_rouleta_hold_failed') = 1, 'he is told';
  assert (tests.last_notification(v_bad, 'la_rouleta_hold_failed')).data @> '{"words": "values", "amount_cents": 1200}',
    'with the values';
  update public.booking_payment_shares set rouleta_next_attempt_at = now() - interval '1 minute' where id = v_share.id;
  perform tests.rl_hold_all(v_booking, array[v_bad]);
  assert tests.notified(v_bad, 'la_rouleta_hold_failed') = 1, 'told once';
  assert (tests.share_of(v_booking, v_bad)).rouleta_hold_attempts = 2, 'two attempts';

  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  perform public.la_rouleta_deadline_tick();
  v_share := tests.share_of(v_booking, v_bad);
  assert v_share.status = 'cancelled' and v_share.rouleta_spot_released_at is not null, 'his spot is released';
  assert v_share.rouleta_split_cents = 1200, 'at its fixed share';
  assert tests.notified(v_team[2], 'la_rouleta_spot_released') = 1, 'his captain is told';
  assert (select confirmed_at is not null from public.la_rouleta_bookings where booking_id = v_booking),
    'the team still counts: confirmed';
  assert not exists (select 1 from public.money_ledger where share_id = v_share.id), 'nothing taken from him';
  perform tests.rl_capture_all(v_booking);

  -- A team-mate fills it at €12.00.
  perform tests.join_team(v_team[1], v_filler);
  perform tests.make_premium(v_filler);
  perform tests.act_as(v_filler);
  r := public.join_la_rouleta_player(v_booking, v_team[1]);
  perform tests.act_as_postgres();
  assert (r ->> 'share_cents')::integer = 1200, 'the filler pays the released share';
  assert (select replaces_share_id from public.booking_payment_shares where id = (r ->> 'share_id')::uuid) = v_share.id,
    'filling that spot';
  assert tests.error_as((tests.rl_team_of(v_booking, 1))[3], format('select public.join_la_rouleta_player(%L, %L)', v_booking, v_team[1]))
         = 'already_in_la_rouleta', 'nobody joins twice';
  assert (select balanced from public.money_balance(v_booking)), 'the books balance';
end $$;

-- 5. A short team: 4 players at €15.00, a €3.00 top-up each after the match.
do $$
declare
  v_booking uuid := tests.rl_full('rld5', '{4,5,5,5}');
  v_team uuid[] := tests.rl_team_of(v_booking, 1);
  v_collection jsonb;
  i integer;
begin
  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  perform public.la_rouleta_deadline_tick();
  perform tests.rl_capture_all(v_booking);
  for i in 2 .. 5 loop
    assert (tests.share_of(v_booking, v_team[i])).rouleta_split_cents = 1500, 'a team of 4: €15.00 each';
    assert (tests.share_of(v_booking, v_team[i])).amount_cents = 1200, 'the €12.00 hold taken';
  end loop;

  perform tests.end_match(v_booking);
  v_collection := public.start_collection(v_booking, '1');
  assert (select count(*) from public.booking_collection_items
          where collection_id = (v_collection ->> 'collection_id')::uuid and kind = 'top_up' and amount_cents = 300) = 4,
    'a €3.00 top-up each';
  perform tests.charge_top_ups((v_collection ->> 'collection_id')::uuid);
  perform public.settle_collection((v_collection ->> 'collection_id')::uuid);
  for i in 2 .. 4 loop
    perform public.settle_collection((public.start_collection(v_booking, i::text) ->> 'collection_id')::uuid);
  end loop;
  assert public.record_venue_app_fee(v_booking) = 95, '19 players × €0.05';
  assert tests.venue_earned(v_booking) = 24000 - 95, format('the venue €239.05, got %s', tests.venue_earned(v_booking));
  assert (select balanced from public.money_balance(v_booking)), 'the books balance';
end $$;

-- 6. Holds start 7 days before kickoff.
do $$
declare
  v_venue uuid := tests.rl_venue('rld6');
  v_team uuid[] := tests.rl_team('rld6', 5);
  v_booking uuid := tests.rl_book(v_team, v_venue, 10);
begin
  perform tests.rl_join(v_booking, v_team);
  assert not exists (select 1 from public.la_rouleta_holds_due() where booking_id = v_booking), 'not 10 days ahead';
  perform tests.rl_kickoff_in(v_booking, interval '7 days 1 minute');
  assert not exists (select 1 from public.la_rouleta_holds_due() where booking_id = v_booking), 'not a minute before 7 days';
  perform tests.rl_kickoff_in(v_booking, interval '6 days 23 hours 59 minutes');
  assert (select count(*) from public.la_rouleta_holds_due() where booking_id = v_booking) = 5, 'from 7 days: all 5';
end $$;

rollback;
