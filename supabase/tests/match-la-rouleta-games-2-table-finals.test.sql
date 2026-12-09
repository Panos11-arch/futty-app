-- P4b: a La Rouleta's table and finals (spec 13 "La Rouleta quick
-- tournaments", Panos 8 December, answers b and c):
--   1. the table after round 3 (P, W, D, GD, Pts as in any league); the
--      final (1st v 2nd, pitch 1) and the third-place game (3rd v 4th,
--      pitch 2) filled from it; "Waiting for scores" until all 6 are in;
--   2. the finals filled when only one captain has entered a group score;
--   3. two captains entering different scores before the finals are filled:
--      the first entry counts;
--   4. a score changed or disputed after the finals are filled: the table and
--      the finalists stay the same, the player's stats change;
--   5. two teams level: head-to-head (the league's order) before team name;
--   6. a full tie (level on points, goal difference, goals scored and
--      head-to-head): team name;
--   7. a group game still without a score at the finals' start (kickoff + 1
--      hour 30): 0-0 for the table and the finals only (Panos, 9 December);
--      a real score entered later changes stats, not the finalists or the
--      table;
--   9. opening the page from the finals' start fills them at once (Panos,
--      9 December): not a minute before; once only, with the job too; never
--      for a stranger.
-- Group games: 1 is 1v2, 2 is 3v4, 3 is 1v3, 4 is 2v4, 5 is 1v4, 6 is 2v3
-- (the lower slot is side a).
begin;

-- 1. A clear table: 1 wins all three, 4 has 4 points, 3 has 2, 2 has 1.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlt1');
  v_player uuid := (tests.rl_team_of(v_booking, 4))[3];
  v_view jsonb;
  v_row jsonb;
  g public.la_rouleta_games;
begin
  perform tests.rlg_played(v_booking);
  -- The finals' start still to come (from it, opening the page fills them, case 9).
  update public.la_rouleta_games set kickoff_at = now() + interval '1 hour', ends_at = now() + interval '90 minutes'
  where booking_id = v_booking and round = 4;
  perform tests.rlg_both(v_booking, 1, 2, 0);
  perform tests.rlg_both(v_booking, 2, 1, 1);
  perform tests.rlg_both(v_booking, 3, 3, 1);
  perform tests.rlg_both(v_booking, 4, 0, 2);
  perform tests.rlg_both(v_booking, 5, 1, 0);

  -- 5 of 6: waiting.
  v_view := tests.rlg_view(v_booking, v_player);
  assert (v_view ->> 'waiting_for_scores')::boolean and not (v_view ->> 'finals_filled')::boolean,
    format('waiting for scores, got %s', v_view);
  assert (tests.rlg_game(v_booking, 7)).match_id is null and (tests.rlg_game(v_booking, 8)).match_id is null, 'no finals yet';
  assert (select x -> 'home' from jsonb_array_elements(v_view -> 'games') x where (x ->> 'game_no')::integer = 7) = 'null'::jsonb,
    'the final''s teams not shown';

  perform tests.rlg_both(v_booking, 6, 2, 2);
  v_view := tests.rlg_view(v_booking, v_player);
  assert not (v_view ->> 'waiting_for_scores')::boolean and (v_view ->> 'finals_filled')::boolean, 'filled';
  assert tests.rlg_order(v_view) = array[1, 4, 3, 2], format('the table, got %s', v_view -> 'table');
  v_row := (select r from jsonb_array_elements(v_view -> 'table') r where (r ->> 'slot')::integer = 1);
  assert v_row @> '{"position": 1, "played": 3, "won": 3, "drawn": 0, "lost": 0, "goals_for": 6, "goals_against": 1, "goal_difference": 5, "points": 9}',
    format('1st, got %s', v_row);
  v_row := (select r from jsonb_array_elements(v_view -> 'table') r where (r ->> 'slot')::integer = 4);
  assert v_row @> '{"position": 2, "played": 3, "won": 1, "drawn": 1, "lost": 1, "goals_for": 3, "goals_against": 2, "goal_difference": 1, "points": 4}',
    format('2nd, got %s', v_row);
  v_row := (select r from jsonb_array_elements(v_view -> 'table') r where (r ->> 'slot')::integer = 3);
  assert v_row @> '{"position": 3, "won": 0, "drawn": 2, "lost": 1, "goal_difference": -2, "points": 2}', format('3rd, got %s', v_row);
  v_row := (select r from jsonb_array_elements(v_view -> 'table') r where (r ->> 'slot')::integer = 2);
  assert v_row @> '{"position": 4, "drawn": 1, "goal_difference": -4, "points": 1}', format('4th, got %s', v_row);
  assert v_row ->> 'team_id' = ((tests.rl_team_of(v_booking, 2))[1])::text and v_row ->> 'name' = 'Team rlt1-t2', 'its team';

  -- The final: 1st v 2nd on pitch 1; third place: 3rd v 4th on pitch 2.
  g := tests.rlg_game(v_booking, 7);
  assert (g.home_slot, g.away_slot, g.pitch) = (1, 4, 1) and g.match_id is not null, format('the final, got %s', row_to_json(g));
  assert (select team_id from public.match_sides where match_id = g.match_id and side = 'a') = (tests.rl_team_of(v_booking, 1))[1]
         and (select team_id from public.match_sides where match_id = g.match_id and side = 'b') = (tests.rl_team_of(v_booking, 4))[1],
    'the final''s teams';
  assert (select kickoff_at = g.kickoff_at and ends_at = g.ends_at and kind = 'named' and booking_id is null
          from public.matches where id = g.match_id), 'the final''s match, in the last 30 minutes';
  assert (select count(*) from public.match_players where match_id = g.match_id and left_at is null) = 10, 'both teams'' players';
  g := tests.rlg_game(v_booking, 8);
  assert (g.home_slot, g.away_slot, g.pitch) = (3, 2, 2) and g.match_id is not null, format('third place, got %s', row_to_json(g));
  assert (select home ->> 'name' from (select x -> 'home' as home from jsonb_array_elements(v_view -> 'games') x
                                       where (x ->> 'game_no')::integer = 8) y) = 'Team rlt1-t3', 'shown on the page';
  assert (select x -> 'score' from jsonb_array_elements(v_view -> 'games') x where (x ->> 'game_no')::integer = 1)
         @> '{"a": 2, "b": 0, "confirmed": true}', 'a group score on the page';
end $$;

-- 2. Only one captain entered a round-3 score: the finals are filled.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlt2');
  g public.la_rouleta_games;
begin
  perform tests.rlg_played(v_booking);
  perform tests.rlg_both(v_booking, 1, 2, 0);
  perform tests.rlg_both(v_booking, 2, 1, 1);
  perform tests.rlg_both(v_booking, 3, 3, 1);
  perform tests.rlg_both(v_booking, 4, 0, 2);
  perform tests.rlg_both(v_booking, 5, 1, 0);
  g := tests.rlg_game(v_booking, 6);
  perform tests.rlg_log((tests.rl_team_of(v_booking, 2))[2], g.match_id, 2, 2);
  assert (select status from public.matches where id = g.match_id) in ('scheduled', 'played'), 'not confirmed yet';
  assert (tests.rlg_game(v_booking, 7)).home_slot = 1 and (tests.rlg_game(v_booking, 7)).away_slot = 4, 'the final is filled';
  assert (select x -> 'score' from jsonb_array_elements(tests.rlg_view(v_booking, (tests.rl_team_of(v_booking, 3))[2]) -> 'games') x
          where (x ->> 'game_no')::integer = 6) @> '{"a": 2, "b": 2, "confirmed": false}', 'shown, not confirmed';
end $$;

-- 3. Different scores before the finals: the first entry counts.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlt3');
  g public.la_rouleta_games;
begin
  perform tests.rlg_played(v_booking);
  perform tests.rlg_both(v_booking, 1, 2, 0);
  perform tests.rlg_both(v_booking, 2, 1, 1);
  perform tests.rlg_both(v_booking, 3, 3, 1);
  perform tests.rlg_both(v_booking, 4, 0, 2);
  -- Game 5 (1v4): 1's captain enters 1:0 first; 4's captain then enters 0:3.
  g := tests.rlg_game(v_booking, 5);
  perform tests.rlg_log((tests.rl_team_of(v_booking, 1))[2], g.match_id, 1, 0);
  update public.match_score_entries set entered_at = entered_at - interval '5 minutes' where match_id = g.match_id;
  assert tests.rlg_log((tests.rl_team_of(v_booking, 4))[2], g.match_id, 0, 3) ->> 'status' = 'mismatch', 'they don''t match';
  perform tests.rlg_both(v_booking, 6, 2, 2);
  -- With 1:0, 4 is 2nd (4 points); with 0:3 it would be 1st (7).
  assert ((tests.rlg_game(v_booking, 7)).home_slot, (tests.rlg_game(v_booking, 7)).away_slot) = (1, 4),
    'the final from the first entry: 1 v 4';
  assert (g.match_id, (tests.rlg_game(v_booking, 5)).used_a_score, (tests.rlg_game(v_booking, 5)).used_b_score) = (g.match_id, 1, 0),
    'the score used is kept';
end $$;

-- 4. After the finals: a score changed, a game disputed. Same table, same finalists; stats change.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlt4');
  v_cap2 uuid := (tests.rl_team_of(v_booking, 2))[2];
  v_cap3 uuid := (tests.rl_team_of(v_booking, 3))[2];
  v_cap4 uuid := (tests.rl_team_of(v_booking, 4))[2];
  v_player uuid := (tests.rl_team_of(v_booking, 3))[3];
  v_table jsonb;
  v_g4 uuid := tests.rlg_match(v_booking, 4);
  v_g6 uuid := tests.rlg_match(v_booking, 6);
  i integer := 0;
begin
  perform tests.rlg_played(v_booking);
  perform tests.rlg_both(v_booking, 1, 2, 0);
  perform tests.rlg_both(v_booking, 2, 1, 1);
  perform tests.rlg_both(v_booking, 3, 3, 1);
  perform tests.rlg_log(v_cap2, v_g4, 0, 2);
  perform tests.rlg_both(v_booking, 5, 1, 0);
  perform tests.rlg_log(v_cap2, v_g6, 2, 2);
  v_table := tests.rlg_view(v_booking, v_player) -> 'table';
  assert tests.rlg_order(jsonb_build_object('table', v_table)) = array[1, 4, 3, 2], 'the table at the fill';
  assert not exists (select 1 from public.match_stat_players where match_id = v_g6 and profile_id = v_player),
    'game 6 isn''t in his stats yet';

  -- Game 6: both captains agree 3:2 after all (2 beats 3).
  perform tests.rlg_log(v_cap3, v_g6, 3, 2);
  perform tests.rlg_log(v_cap2, v_g6, 3, 2);
  assert (select status = 'confirmed' and side_a_score = 3 from public.matches where id = v_g6), '3:2 confirmed';
  -- Game 4: 4's captain never agrees: disputed.
  while (select status from public.matches where id = v_g4) <> 'disputed' loop
    i := i + 1;
    perform tests.rlg_log(v_cap4, v_g4, 5, i);
  end loop;

  assert tests.rlg_view(v_booking, v_player) -> 'table' = v_table, 'the table stays as it was';
  assert ((tests.rlg_game(v_booking, 7)).home_slot, (tests.rlg_game(v_booking, 7)).away_slot,
          (tests.rlg_game(v_booking, 8)).home_slot, (tests.rlg_game(v_booking, 8)).away_slot) = (1, 4, 3, 2),
    'the same finalists';
  assert (select result from public.match_stat_players where match_id = v_g6 and profile_id = v_player) = 'L',
    'his stats: game 6 lost 2:3';
  assert not exists (select 1 from public.match_stat_players where match_id = v_g4), 'the disputed game doesn''t count';
end $$;

-- 5. Two teams level on points, goal difference and goals: head-to-head first.
-- 3 has 6 points; 1 and 2 have 4 each, 2:2; 1 beat 2. Team 2 is called
-- "Alpha", so team name alone would put it first.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlt5');
  v_view jsonb;
begin
  update public.teams set name = 'Alpha' where id = (tests.rl_team_of(v_booking, 2))[1];
  perform tests.rlg_played(v_booking);
  perform tests.rlg_both(v_booking, 1, 1, 0);
  perform tests.rlg_both(v_booking, 2, 3, 0);
  perform tests.rlg_both(v_booking, 3, 0, 1);
  perform tests.rlg_both(v_booking, 4, 1, 1);
  perform tests.rlg_both(v_booking, 5, 1, 1);
  perform tests.rlg_both(v_booking, 6, 1, 0);
  v_view := tests.rlg_view(v_booking, (tests.rl_team_of(v_booking, 1))[2]);
  assert tests.rlg_order(v_view) = array[3, 1, 2, 4], format('head-to-head before name, got %s', v_view -> 'table');
  assert ((tests.rlg_game(v_booking, 7)).home_slot, (tests.rlg_game(v_booking, 7)).away_slot) = (3, 1), 'final 3 v 1';
  assert ((tests.rlg_game(v_booking, 8)).home_slot, (tests.rlg_game(v_booking, 8)).away_slot) = (2, 4), 'third place 2 v 4';
end $$;

-- 6. A full tie: 1, 2 and 3 each beat one and lost to one of the others,
-- each 1:1 in goals, and drew with 4. Team name decides.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlt6');
  v_view jsonb;
begin
  update public.teams set name = 'Zeta' where id = (tests.rl_team_of(v_booking, 1))[1];
  update public.teams set name = 'Alpha' where id = (tests.rl_team_of(v_booking, 2))[1];
  update public.teams set name = 'Mike' where id = (tests.rl_team_of(v_booking, 3))[1];
  perform tests.rlg_played(v_booking);
  perform tests.rlg_both(v_booking, 1, 1, 0);  -- 1 beats 2
  perform tests.rlg_both(v_booking, 2, 0, 0);  -- 3 v 4
  perform tests.rlg_both(v_booking, 3, 0, 1);  -- 3 beats 1
  perform tests.rlg_both(v_booking, 4, 0, 0);  -- 2 v 4
  perform tests.rlg_both(v_booking, 5, 0, 0);  -- 1 v 4
  perform tests.rlg_both(v_booking, 6, 1, 0);  -- 2 beats 3
  v_view := tests.rlg_view(v_booking, (tests.rl_team_of(v_booking, 1))[2]);
  assert tests.rlg_order(v_view) = array[2, 3, 1, 4], format('Alpha, Mike, Zeta, then 4, got %s', v_view -> 'table');
  assert ((tests.rlg_game(v_booking, 7)).home_slot, (tests.rlg_game(v_booking, 7)).away_slot) = (2, 3), 'final Alpha v Mike';
  assert ((tests.rlg_game(v_booking, 8)).home_slot, (tests.rlg_game(v_booking, 8)).away_slot) = (1, 4), 'third place Zeta v 4';
end $$;

-- 7. A missing score at the finals' start: 0-0 for the table and the finals.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlt7');
  v_g6 uuid := tests.rlg_match(v_booking, 6);
  v_player uuid := (tests.rl_team_of(v_booking, 2))[3];
  v_table jsonb;
begin
  perform tests.rlg_played(v_booking);
  perform tests.rlg_both(v_booking, 1, 2, 0);
  perform tests.rlg_both(v_booking, 2, 1, 1);
  perform tests.rlg_both(v_booking, 3, 3, 1);
  perform tests.rlg_both(v_booking, 4, 0, 2);
  perform tests.rlg_both(v_booking, 5, 1, 0);

  -- A minute before the finals: still waiting.
  update public.la_rouleta_games set kickoff_at = now() + interval '1 minute', ends_at = now() + interval '31 minutes'
  where booking_id = v_booking and round = 4;
  assert public.la_rouleta_finals_tick(now()) = 0, 'not before the finals'' start';
  assert (tests.rlg_view(v_booking, v_player) ->> 'waiting_for_scores')::boolean, 'waiting for scores';

  -- The finals' start, from the 15-minute match job.
  update public.la_rouleta_games set kickoff_at = now() - interval '1 minute', ends_at = now() + interval '29 minutes'
  where booking_id = v_booking and round = 4;
  assert (public.match_jobs_tick() ->> 'la_rouleta_finals')::integer = 1, 'the match job fills them';
  assert ((tests.rlg_game(v_booking, 6)).used_a_score, (tests.rlg_game(v_booking, 6)).used_b_score) = (0, 0),
    'game 6 counts 0:0';
  assert (select status in ('scheduled', 'played') and side_a_score is null from public.matches where id = v_g6),
    'not written as the match''s result';
  v_table := tests.rlg_view(v_booking, v_player) -> 'table';
  -- 0:0 in game 6 (2 v 3): 1 9, 4 4, 3 2, 2 1.
  assert tests.rlg_order(jsonb_build_object('table', v_table)) = array[1, 4, 3, 2], format('the table, got %s', v_table);
  assert ((tests.rlg_game(v_booking, 7)).home_slot, (tests.rlg_game(v_booking, 7)).away_slot,
          (tests.rlg_game(v_booking, 8)).home_slot, (tests.rlg_game(v_booking, 8)).away_slot) = (1, 4, 3, 2),
    'final 1 v 4, third place 3 v 2';
  assert not (tests.rlg_view(v_booking, v_player) ->> 'waiting_for_scores')::boolean, 'no longer waiting';
  assert public.la_rouleta_finals_tick(now()) = 0, 'once';

  -- The real score later: 2 beat 3 5:0. Stats change; the finals and table don't.
  perform tests.rlg_both(v_booking, 6, 5, 0);
  assert (select status = 'confirmed' and side_a_score = 5 from public.matches where id = v_g6), 'the real score';
  assert (select result from public.match_stat_players where match_id = v_g6 and profile_id = v_player) = 'W',
    'his stats: a win';
  assert tests.rlg_view(v_booking, v_player) -> 'table' = v_table, 'the table stays';
  assert ((tests.rlg_game(v_booking, 8)).home_slot, (tests.rlg_game(v_booking, 8)).away_slot) = (3, 2), 'the same finalists';
  assert ((tests.rlg_game(v_booking, 6)).used_a_score, (tests.rlg_game(v_booking, 6)).used_b_score) = (0, 0),
    'the score used stays 0:0';
end $$;

-- 8. A cancelled La Rouleta: the job leaves it alone.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlt8');
begin
  perform tests.rlg_played(v_booking);
  update public.venue_bookings set status = 'cancelled' where id = v_booking;
  assert public.la_rouleta_finals_tick(now()) = 0, 'nothing filled';
  assert (tests.rlg_game(v_booking, 7)).match_id is null, 'no final';
end $$;

-- 9. Opening the page from the finals' start fills them at once.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlt9');
  v_player uuid := (tests.rl_team_of(v_booking, 3))[3];
  v_stranger uuid := tests.create_user('rlt9-stranger@futty.test');
  v_view jsonb;
begin
  perform tests.rlg_played(v_booking);
  perform tests.rlg_both(v_booking, 1, 2, 0);
  perform tests.rlg_both(v_booking, 2, 1, 1);
  perform tests.rlg_both(v_booking, 3, 3, 1);
  perform tests.rlg_both(v_booking, 4, 0, 2);
  perform tests.rlg_both(v_booking, 5, 1, 0);

  -- Kickoff + 1:29: the finals start in a minute. Nothing filled.
  update public.la_rouleta_games set kickoff_at = now() + interval '1 minute', ends_at = now() + interval '31 minutes'
  where booking_id = v_booking and round = 4;
  v_view := tests.rlg_view(v_booking, v_player);
  assert (v_view ->> 'waiting_for_scores')::boolean and not (v_view ->> 'finals_filled')::boolean, 'not before the start';
  assert (tests.rlg_game(v_booking, 7)).match_id is null, 'no final yet';

  -- A stranger, from the start, on a private La Rouleta: refused, nothing filled.
  update public.la_rouleta_games set kickoff_at = now() - interval '1 minute', ends_at = now() + interval '29 minutes'
  where booking_id = v_booking and round = 4;
  update public.la_rouleta_bookings set is_public = false where booking_id = v_booking;
  assert tests.error_as(v_stranger, format('select public.la_rouleta_games_view(%L)', v_booking)) like '%not_found%',
    'a stranger: not found';
  assert (select finals_filled_at is null from public.la_rouleta_bookings where booking_id = v_booking)
         and (tests.rlg_game(v_booking, 7)).match_id is null, 'a stranger fills nothing';

  -- Kickoff + 1:31: a player opens the page. Filled at once, game 6 counting 0:0.
  v_view := tests.rlg_view(v_booking, v_player);
  assert (v_view ->> 'finals_filled')::boolean and not (v_view ->> 'waiting_for_scores')::boolean, 'filled at once';
  assert ((tests.rlg_game(v_booking, 6)).used_a_score, (tests.rlg_game(v_booking, 6)).used_b_score) = (0, 0), '0:0 used';
  assert (select side_a_score is null from public.matches where id = tests.rlg_match(v_booking, 6)), 'not the match''s result';
  assert tests.rlg_order(v_view) = array[1, 4, 3, 2], format('the table, got %s', v_view -> 'table');
  assert (select x -> 'home' ->> 'slot' from jsonb_array_elements(v_view -> 'games') x where (x ->> 'game_no')::integer = 7) = '1',
    'the page shows the final''s teams';

  -- Again, and the job: once only.
  perform tests.rlg_view(v_booking, v_player);
  assert public.la_rouleta_finals_tick(now()) = 0, 'the job finds nothing to do';
  assert (select count(*) from public.la_rouleta_games where booking_id = v_booking and stage <> 'group' and match_id is not null) = 2,
    'two finals';
  assert (select count(*) from public.matches m join public.match_sides ms on ms.match_id = m.id
          where ms.team_id = (tests.rl_team_of(v_booking, 1))[1] and m.kickoff_at = (tests.rlg_game(v_booking, 7)).kickoff_at) = 1,
    'one final match, not two';
  assert (select count(*) from public.la_rouleta_table where booking_id = v_booking) = 4, 'one table';
end $$;

-- 9b. The job first, then the page: still once.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlt9b');
  v_player uuid := (tests.rl_team_of(v_booking, 2))[2];
  v_final uuid;
begin
  perform tests.rlg_played(v_booking);
  perform tests.rlg_both(v_booking, 1, 2, 0);
  assert public.la_rouleta_finals_tick(now()) = 1, 'the job fills (5 games 0:0)';
  v_final := tests.rlg_match(v_booking, 7);
  perform tests.rlg_view(v_booking, v_player);
  assert tests.rlg_match(v_booking, 7) = v_final, 'the same final';
  assert (select count(*) from public.la_rouleta_table where booking_id = v_booking) = 4, 'one table';
end $$;

rollback;
