-- Games at the demo venue don't count (decided by Panos, 1 December; spec 13
-- "Demo venue"): no XP, stats, levels, ratings, man of the match,
-- leaderboards or Team of the Week. The same game at any other venue counts
-- as before.
begin;

-- A named 5-a-side game 30 hours ago at p_venue, 1-0 to side a, players a and
-- b checked in, with final ratings.
create function tests.dv_game(p_venue uuid, p_a uuid, p_b uuid)
returns uuid
language plpgsql
as $$
declare
  v_m uuid := tests.form_match(now() - interval '30 hours', 'confirmed', 1, 0,
                               tests.create_team('DV A ' || gen_random_uuid()), tests.create_team('DV B ' || gen_random_uuid()),
                               p_venue => p_venue);
begin
  perform tests.form_player(v_m, p_a, 'a', true, true);
  perform tests.form_player(v_m, p_b, 'b', true, true);
  update public.matches set competitive = true where id = v_m;
  insert into public.match_player_ratings (match_id, player_id, profile_id, rating) values
    (v_m, tests.player_id(v_m, p_a), p_a, 9.0),
    (v_m, tests.player_id(v_m, p_b), p_b, 4.0);
  update public.matches set ratings_final_at = now() where id = v_m;
  return v_m;
end;
$$;

do $$
declare
  v_demo uuid := tests.create_venue();
  v_venue uuid := tests.create_venue();
  a uuid := tests.create_user('dv-a@futty.test');
  b uuid := tests.create_user('dv-b@futty.test');
  c uuid := tests.create_user('dv-c@futty.test');
  d uuid := tests.create_user('dv-d@futty.test');
  m_demo uuid;
  m_other uuid;
  v_error text;
begin
  update public.venues set is_demo = true where id = v_demo;
  perform tests.set_level(a, 5.0);
  perform tests.set_level(b, 5.0);
  perform tests.set_level(c, 5.0);
  perform tests.set_level(d, 5.0);
  m_demo := tests.dv_game(v_demo, a, b);
  m_other := tests.dv_game(v_venue, c, d);

  -- Levels: the demo venue's game is skipped, the other applied as before.
  assert tests.apply_levels(m_demo) = 'skipped_demo_venue', format('demo game skipped, got %s', tests.apply_levels(m_demo));
  assert tests.level_of(a) = 5.0 and tests.level_of(b) = 5.0, 'levels unchanged at the demo venue';
  assert not exists (select 1 from public.player_level_history where match_id = m_demo), 'no level history';
  assert tests.apply_levels(m_other) = 'applied', 'another venue applies as before';
  assert tests.level_of(c) > 5.0 and tests.level_of(d) < 5.0, 'levels move at another venue';

  -- Stats, man of the match, leaderboards, season stats and Team of the Week
  -- (which reads match_stat_players): nothing from the demo venue.
  assert not exists (select 1 from public.match_stat_players where match_id = m_demo), 'no stats rows';
  assert exists (select 1 from public.match_stat_players where match_id = m_other), 'stats at another venue';
  assert not exists (select 1 from public.stats_leaderboards where scope = 'venue' and scope_key = v_demo::text), 'no venue leaderboard';
  -- a and b played only at the demo venue; c and d only at the other one.
  assert not exists (select 1 from public.player_season_stats s where s.profile_id in (a, b)), 'no season stats';
  assert exists (select 1 from public.player_season_stats s where s.profile_id = c), 'season stats at another venue';

  -- Ratings and man of the match votes are refused there.
  -- rate_match_player is no longer granted to players (S13B); refused here anyway.
  perform tests.set_claims('authenticated', b);
  perform set_config('role', 'postgres', true);
  v_error := tests.error_of(format('select public.rate_match_player(%L, %L, 8)', m_demo, tests.player_id(m_demo, a)));
  perform tests.act_as_postgres();
  assert v_error = 'demo_not_available', 'rating refused, got ' || coalesce(v_error, 'success');
  v_error := tests.error_as(a, format('select public.cast_motm_vote(%L, %L)', m_demo, tests.player_id(m_demo, b)));
  assert v_error = 'demo_not_available', 'man of the match refused, got ' || coalesce(v_error, 'success');
  assert not exists (select 1 from public.motm_votes where match_id = m_demo), 'no vote';
end $$;

-- The older "log a result" on a booking at the demo venue: the result is
-- kept, the player's counters don't move.
do $$
declare
  v_demo uuid := (select v.id from public.venues v where v.is_demo);  -- the one demo venue, above
  a uuid := tests.create_user('dv-log@futty.test');
  v_booking public.venue_bookings;
  v_before public.profiles;
  v_after public.profiles;
begin
  perform tests.act_as(a);
  v_booking := public.book_slot(v_demo, tests.cyprus_today() + 1, '12:00', '13:00', 1, '5-a-side', 5,
                                'each_pays_responsible', null, null, 'whole', false);
  perform public.pay_demo_share((tests.share_of(v_booking.id, a)).id);
  perform tests.act_as_postgres();
  perform tests.end_match(v_booking.id);
  select * into v_before from public.profiles where id = a;
  perform tests.act_as(a);
  perform public.log_booking_result(v_booking.id, 3, 1);
  perform tests.act_as_postgres();
  select * into v_after from public.profiles where id = a;
  assert (select result from public.venue_bookings where id = v_booking.id) = 'won', 'the result is kept';
  assert v_after.played = v_before.played and v_after.won = v_before.won and v_after.goals = v_before.goals
         and v_after.xp = v_before.xp,
    'no played, won, goals or XP at the demo venue';
end $$;

select 'match demo venue games passed' as result;

rollback;
