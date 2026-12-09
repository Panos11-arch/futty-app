-- P4b: a La Rouleta's games (docs/specs/13-payments-bookings.md, "La Rouleta
-- quick tournaments", Panos 7, 8 and 9 December):
--   1. confirmation makes the 6 group games, three rounds of 30 minutes on
--      the two pitches at once, each team playing every other once; the
--      final and the third-place game wait for the table;
--   2. a spot filled or released after confirmation changes the players of
--      the games still to come;
--   3. the booking cancelled after confirmation: the games to come are void;
--   4. Premium is checked only at booking and joining: competition_premium_tick
--      and the PR 400 player syncs leave La Rouleta games alone (answer e);
--   5. who can read the page: refused when signed out, for a stranger (a
--      private La Rouleta; a public one anyone signed in reads, as P4a's
--      la_rouleta_detail) and for a booking that isn't a La Rouleta; the jobs
--      are server only.
begin;

-- 1. The 6 group games and the 2 finals.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlg1');
  v_kickoff timestamptz := (select public.la_rouleta_kickoff(b) from public.venue_bookings b where id = v_booking);
  g public.la_rouleta_games;
  m public.matches;
  v_expected integer[][] := array[[1, 1, 1, 1, 2], [2, 1, 2, 3, 4], [3, 2, 1, 1, 3],
                                  [4, 2, 2, 2, 4], [5, 3, 1, 1, 4], [6, 3, 2, 2, 3]];
  i integer;
begin
  assert (select count(*) from public.la_rouleta_games where booking_id = v_booking) = 8, '8 games';
  for i in 1 .. 6 loop
    g := tests.rlg_game(v_booking, i);
    assert (g.round, g.pitch, g.home_slot, g.away_slot, g.stage)
           = (v_expected[i][2], v_expected[i][3], v_expected[i][4], v_expected[i][5], 'group'),
      format('game %s: round, pitch and teams, got %s', i, row_to_json(g));
    assert g.kickoff_at = v_kickoff + make_interval(mins => 30 * (g.round - 1))
           and g.ends_at = g.kickoff_at + interval '30 minutes', format('game %s: 30 minutes in its round', i);
    select * into m from public.matches where id = g.match_id;
    assert m.booking_id is null, 'no match carries the booking (one match per booking elsewhere)';
    assert m.kind = 'named' and m.is_competitive and m.venue_id = (select venue_id from public.venue_bookings where id = v_booking)
           and m.format = '5-a-side' and m.players_per_side = 5 and m.status = 'scheduled',
      format('game %s: a named, competitive 5-a-side match, got %s', i, row_to_json(m));
    assert m.kickoff_at = g.kickoff_at and m.ends_at = g.ends_at and m.result_deadline_at = g.ends_at + interval '24 hours',
      'the match''s times, and the usual 24 hours to log the score';
    assert m.league_fixture_id is null and m.tournament_fixture_id is null, 'no league or tournament fixture';
    assert (select team_id from public.match_sides where match_id = m.id and side = 'a') = (tests.rl_team_of(v_booking, g.home_slot))[1]
           and (select team_id from public.match_sides where match_id = m.id and side = 'b') = (tests.rl_team_of(v_booking, g.away_slot))[1],
      'the two teams';
    assert (select captain_profile_id from public.match_sides where match_id = m.id and side = 'a') = (tests.rl_team_of(v_booking, g.home_slot))[2]
           and (select label from public.match_sides where match_id = m.id and side = 'b') = format('Team rlg1-t%s', g.away_slot),
      'captains and team names';
    assert (select count(*) from public.match_players where match_id = m.id and side = 'a' and left_at is null) = 5
           and (select count(*) from public.match_players where match_id = m.id and side = 'b' and left_at is null) = 5,
      'each team''s 5 players';
    assert exists (select 1 from public.match_check_in_codes where match_id = m.id), 'a check-in code';
  end loop;
  -- Every pair once.
  assert (select count(distinct (least(home_slot, away_slot), greatest(home_slot, away_slot)))
          from public.la_rouleta_games where booking_id = v_booking and stage = 'group') = 6, 'each team plays every other once';
  assert (select array_agg(pitch::integer order by game_no) from public.la_rouleta_games where booking_id = v_booking and stage = 'group')
         = array[1, 2, 1, 2, 1, 2], 'both pitches at once';

  g := tests.rlg_game(v_booking, 7);
  assert (g.stage, g.round, g.pitch) = ('final', 4, 1) and g.match_id is null and g.home_slot is null,
    'the final: pitch 1, waiting for the table';
  assert g.kickoff_at = v_kickoff + interval '90 minutes' and g.ends_at = v_kickoff + interval '120 minutes', 'the last 30 minutes';
  g := tests.rlg_game(v_booking, 8);
  assert (g.stage, g.round, g.pitch) = ('third', 4, 2) and g.match_id is null, 'the third-place game: pitch 2';

  -- Made once.
  update public.la_rouleta_bookings set confirmed_at = confirmed_at + interval '1 second' where booking_id = v_booking;
  assert (select count(*) from public.la_rouleta_games where booking_id = v_booking) = 8, 'still 8';
end $$;

-- Not before confirmation, and never for a cancelled one.
do $$
declare
  v_open uuid := tests.rl_full('rlg1b');
  v_short uuid := tests.rl_full('rlg1c', p_teams => 3);
begin
  assert not exists (select 1 from public.la_rouleta_games where booking_id = v_open), 'no games before confirmation';
  perform tests.rl_kickoff_in(v_short, interval '23 hours 59 minutes');
  perform public.la_rouleta_deadline_tick();
  assert (select status from public.venue_bookings where id = v_short) = 'cancelled', 'cancelled for teams';
  assert not exists (select 1 from public.la_rouleta_games where booking_id = v_short), 'no games';
end $$;

-- 2. Spots after confirmation.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlg2');
  v_player uuid := (tests.rl_team_of(v_booking, 2))[4];
  v_share uuid := (tests.share_of(v_booking, v_player)).id;
begin
  -- Round 1 has started: only rounds 2 and 3 change.
  update public.la_rouleta_games set kickoff_at = now() - interval '1 minute'
  where booking_id = v_booking and round = 1;
  update public.booking_payment_shares set status = 'cancelled' where id = v_share;
  assert (select count(*) from public.match_players mp
          join public.la_rouleta_games g on g.match_id = mp.match_id
          where g.booking_id = v_booking and mp.profile_id = v_player and mp.left_at is not null) = 2,
    'left the 2 games to come';
  assert (select mp.left_at is null from public.match_players mp
          where mp.match_id = tests.rlg_match(v_booking, 1) and mp.profile_id = v_player), 'still in the game under way';

  update public.booking_payment_shares set status = 'paid' where id = v_share;
  assert (select count(*) from public.match_players mp
          join public.la_rouleta_games g on g.match_id = mp.match_id
          where g.booking_id = v_booking and mp.profile_id = v_player and mp.left_at is null and mp.side = 'a') = 2
         and (select count(*) from public.match_players mp
              join public.la_rouleta_games g on g.match_id = mp.match_id
              where g.booking_id = v_booking and mp.profile_id = v_player and mp.left_at is null) = 3,
    'back in all three, on his team''s side (a in games 4 and 6)';
end $$;

-- 3. Cancelled after confirmation: the games to come are void.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlg3');
begin
  update public.la_rouleta_games set kickoff_at = now() - interval '1 minute'
  where booking_id = v_booking and round = 1;
  update public.venue_bookings set status = 'cancelled' where id = v_booking;
  assert (select count(*) from public.matches m join public.la_rouleta_games g on g.match_id = m.id
          where g.booking_id = v_booking and m.status = 'void') = 4, 'rounds 2 and 3 void';
  assert (select count(*) from public.matches m join public.la_rouleta_games g on g.match_id = m.id
          where g.booking_id = v_booking and m.status = 'scheduled') = 2, 'round 1 under way stays';
end $$;

-- 4. Premium: checked at booking and joining only.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlg4');
  v_player uuid := (tests.rl_team_of(v_booking, 3))[3];
  v_match uuid := tests.rlg_match(v_booking, 2);
  v_before jsonb;
begin
  -- He stops being Premium after joining.
  update public.profiles set is_premium = false where id = v_player;
  select jsonb_agg(to_jsonb(mp) order by mp.id) into v_before from public.match_players mp where mp.match_id = v_match;

  assert not exists (select 1 from public.competition_premium_matches() c
                     where c.match_id in (select match_id from public.la_rouleta_games where booking_id = v_booking)),
    'not a competition match';
  perform public.competition_premium_tick(now());
  perform public.competition_premium_tick((select kickoff_at from public.matches where id = v_match) + interval '1 minute');
  perform public.league_match_sync_players(v_match);
  perform public.tournament_match_sync_players(v_match);
  assert (select forfeit_side is null and status = 'scheduled' from public.matches where id = v_match), 'no forfeit';
  assert (select jsonb_agg(to_jsonb(mp) order by mp.id) from public.match_players mp where mp.match_id = v_match) = v_before,
    'the players untouched';
  assert not exists (select 1 from public.admin_alerts a where a.details ->> 'match_id' = v_match::text), 'no alert';
end $$;

-- 5. Who can read the page.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlg5');
  v_stranger uuid := tests.create_user('rlg5-stranger@futty.test');
  v_other uuid := (tests.booking_with_players(v_stranger, tests.create_venue(), 'each_pays_own_spot', 0, tests.next_weekday(3))).id;
  v_player uuid := (tests.rl_team_of(v_booking, 4))[5];
  v_view jsonb;
begin
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.la_rouleta_games_view(%L)', v_booking)) like '%permission denied%',
    'anon: no access';
  perform tests.act_as_postgres();
  perform tests.set_claims('authenticated', null);
  assert tests.error_of(format('select public.la_rouleta_games_view(%L)', v_booking)) like '%not_authenticated%',
    'signed out';
  perform tests.act_as_postgres();
  -- A public La Rouleta: anyone signed in reads it (la_rouleta_detail, P4a).
  assert jsonb_array_length(tests.rlg_view(v_booking, v_stranger) -> 'games') = 8, 'public: anyone signed in';
  assert tests.rlg_view(v_booking, v_stranger) -> 'my_team_ids' = '[]'::jsonb, 'not his team';
  update public.la_rouleta_bookings set is_public = false where booking_id = v_booking;
  assert tests.error_as(v_stranger, format('select public.la_rouleta_games_view(%L)', v_booking)) like '%not_found%',
    'private: a stranger gets not found';
  assert tests.error_as(v_stranger, format('select public.la_rouleta_games_view(%L)', v_other)) like '%not_found%',
    'not a La Rouleta: not found';
  assert tests.error_as(v_stranger, format('select public.la_rouleta_games_view(%L)', gen_random_uuid())) like '%not_found%',
    'no such booking';

  v_view := tests.rlg_view(v_booking, v_player);
  assert jsonb_array_length(v_view -> 'games') = 8, 'a player reads the games';
  assert v_view -> 'my_team_ids' = jsonb_build_array((tests.rl_team_of(v_booking, 4))[1]), 'his team';
  v_view := tests.rlg_view(v_booking, (tests.rl_team_of(v_booking, 1))[2]);
  assert v_view -> 'my_team_ids' = jsonb_build_array((tests.rl_team_of(v_booking, 1))[1]), 'the booker reads it';

  -- The games' own rows: through the booking or the match.
  perform tests.act_as(v_player);
  assert (select count(*) from public.la_rouleta_games where booking_id = v_booking) >= 6, 'a player sees his games';
  perform tests.act_as(v_stranger);
  assert (select count(*) from public.la_rouleta_games where booking_id = v_booking) = 0, 'a stranger doesn''t';
  perform tests.act_as_postgres();

  assert tests.error_as(v_player, format('select public.la_rouleta_fill_finals(%L)', v_booking)) like '%permission denied%',
    'filling the finals: server only';
  assert tests.error_as(v_player, format('select public.la_rouleta_create_games(%L)', v_booking)) like '%permission denied%',
    'making the games: server only';
  assert tests.error_as(v_player, format('select public.la_rouleta_standings(%L)', v_booking)) like '%permission denied%',
    'the table: server only';
  assert tests.error_as(v_player, format('select public.la_rouleta_sync_players(%L)', v_booking)) like '%permission denied%',
    'the players: server only';
  assert tests.error_as(v_player, 'select public.la_rouleta_finals_tick(now())') like '%permission denied%',
    'the finals job: server only';
  assert tests.error_as(v_player, format('insert into public.la_rouleta_games (booking_id, game_no, round, stage, pitch, kickoff_at, ends_at) values (%L, 9, 1, %L, 1, now(), now() + interval ''1 hour'')', v_booking, 'group'))
         like '%permission denied%', 'no writes';
end $$;

rollback;
