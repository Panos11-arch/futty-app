-- P4b: a La Rouleta's final and third-place game, and what its results count
-- for (spec 13 "La Rouleta quick tournaments", Panos 8 December, answers a
-- and d):
--   1. a drawn final or third-place game goes to penalties: 3 each, then
--      sudden death, entered with the score, as tournament knockouts; group
--      games take no penalties;
--   2. results count for levels, the team ranking and stats.
begin;

-- 1. Penalties.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlp1');
  v_final uuid;
  v_third uuid;
  v_cap1 uuid := (tests.rl_team_of(v_booking, 1))[2];
  v_cap4 uuid := (tests.rl_team_of(v_booking, 4))[2];
  v_cap3 uuid := (tests.rl_team_of(v_booking, 3))[2];
  v_cap2 uuid := (tests.rl_team_of(v_booking, 2))[2];
begin
  perform tests.rlg_played(v_booking);
  perform tests.rlg_both(v_booking, 1, 2, 0);
  perform tests.rlg_both(v_booking, 2, 1, 1);
  perform tests.rlg_both(v_booking, 3, 3, 1);
  perform tests.rlg_both(v_booking, 4, 0, 2);
  perform tests.rlg_both(v_booking, 5, 1, 0);
  -- A group game: no penalties.
  assert tests.error_of(format('select tests.rlg_log(%L, %L, 2, 2, 3, 2)', v_cap2, tests.rlg_match(v_booking, 6)))
         like '%shootout_not_allowed%', 'a drawn group game takes no penalties';
  perform tests.rlg_both(v_booking, 6, 2, 2);
  v_final := tests.rlg_match(v_booking, 7);
  v_third := tests.rlg_match(v_booking, 8);
  assert v_final is not null and v_third is not null, 'the finals are made';

  -- The final, 1 v 4, drawn 1:1.
  assert tests.error_of(format('select tests.rlg_log(%L, %L, 1, 1)', v_cap1, v_final)) like '%shootout_required%',
    'a drawn final needs penalties';
  assert tests.error_of(format('select tests.rlg_log(%L, %L, 1, 1, 3, 3)', v_cap1, v_final)) like '%invalid_shootout%',
    '3:3 isn''t a result';
  assert tests.error_of(format('select tests.rlg_log(%L, %L, 1, 1, 5, 3)', v_cap1, v_final)) like '%invalid_shootout%',
    'after 3 each it''s sudden death: 5:3 can''t happen';
  assert tests.error_of(format('select tests.rlg_log(%L, %L, 2, 1, 3, 2)', v_cap1, v_final)) like '%shootout_not_allowed%',
    'no penalties after a win';
  perform tests.rlg_log(v_cap1, v_final, 1, 1, 3, 2);
  perform tests.rlg_log(v_cap4, v_final, 1, 1, 3, 2);
  assert (select (status, side_a_score, side_b_score, side_a_pens, side_b_pens) = ('confirmed', 1, 1, 3, 2)
          from public.matches where id = v_final), '1:1, 3:2 on penalties';

  -- Third place, 3 v 2, 0:0 and 5:4 in sudden death.
  perform tests.rlg_log(v_cap3, v_third, 0, 0, 5, 4);
  perform tests.rlg_log(v_cap2, v_third, 0, 0, 5, 4);
  assert (select (status, side_a_pens, side_b_pens) = ('confirmed', 5, 4) from public.matches where id = v_third),
    '5:4 on penalties';
  assert (select x -> 'score' from jsonb_array_elements(tests.rlg_view(v_booking, v_cap1) -> 'games') x
          where (x ->> 'game_no')::integer = 7) @> '{"a": 1, "b": 1, "pens_a": 3, "pens_b": 2, "confirmed": true}',
    'the page shows the shootout';
end $$;

-- 2. Levels, the team ranking and stats.
do $$
declare
  v_booking uuid := tests.rlg_confirmed('rlp2');
  v_match uuid := tests.rlg_match(v_booking, 1);
  v_winner uuid := (tests.rl_team_of(v_booking, 1))[3];
  v_loser uuid := (tests.rl_team_of(v_booking, 2))[3];
  v_team1 uuid := (tests.rl_team_of(v_booking, 1))[1];
begin
  perform tests.set_level(p, 5.0, 10) from unnest((tests.rl_team_of(v_booking, 1))[2:] || (tests.rl_team_of(v_booking, 2))[2:]) p;
  perform tests.rlg_played(v_booking);
  perform tests.rlg_both(v_booking, 1, 3, 0);
  assert (select status from public.matches where id = v_match) = 'confirmed', 'confirmed';

  -- Stats at once.
  assert (select result from public.match_stat_players where match_id = v_match and profile_id = v_winner) = 'W', 'a win';
  assert (select result from public.match_stat_players where match_id = v_match and profile_id = v_loser) = 'L', 'a loss';

  -- Levels and the ranking once final.
  perform tests.age_match(v_match, interval '2 days');
  assert tests.apply_levels(v_match) = 'applied', 'levels applied';
  assert tests.level_of(v_winner) > 5.0 and tests.level_of(v_loser) < 5.0, 'levels moved';
  perform tests.pr_tick(now() + interval '1 minute');
  assert tests.pr_rows(v_match) = 2, 'counted in the team ranking';
  assert tests.pr_points(v_team1) > (public.app_rules_now()).power_ranking_start, 'the winner went up';
end $$;

rollback;
