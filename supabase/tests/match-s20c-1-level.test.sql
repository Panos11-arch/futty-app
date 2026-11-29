-- S20C (1): team level, "Looking for games" and Browse teams
-- (20261129200000_match_s20c_opponent_matching.sql).
--   * Team level: the average personal level of the team's regulars (the
--     players who played most of its last 10 confirmed matches, as many as
--     the format), one decimal; fewer than 5 matches: the whole roster,
--     provisional. A player with no level counts as 4.0 and makes the
--     level provisional.
--   * Only a captain sets Looking for games; bad settings are refused; team
--     members read them, nobody else.
--   * Browse teams: teams looking for games at any level, with filters; never
--     the caller's own team or a team with a player blocked either way.
begin;

-- 1. Fewer than 5 matches: the whole roster, provisional, one decimal.
do $$
declare
  cap uuid := tests.create_user('s20c1-cap@futty.test');
  t uuid := tests.s20c_team('S20c1 Roster', cap, array[6.0, 6.1, 6.1]);
  r record;
begin
  select * into r from public.team_level(t, '5-a-side');
  assert r.level = 6.1 and r.provisional, format('roster 6.0, 6.1, 6.1 -> 6.1 provisional, got %s %s', r.level, r.provisional);
  -- A player with no level yet counts as 4.0 (spec 05; decided by Panos, 29
  -- November): 6.0, 6.1, 6.1, 4.0 -> 5.55 -> 5.6.
  perform tests.join_team(t, tests.create_user('s20c1-nolevel@futty.test'), 'player');
  select * into r from public.team_level(t, '5-a-side');
  assert r.level = 5.6 and r.provisional, format('a player with no level counts as 4.0, got %s', r.level);
  assert tests.error_of(format('select public.team_level(%L, %L)', t, 'futsal')) = 'invalid_format', 'a bad format';
  -- Nobody on the roster: none.
  select * into r from public.team_level(tests.create_team('S20c1 Empty'), '5-a-side');
  assert r.level is null, 'an empty team has no level';
end $$;

-- 2. 5+ matches: the 5 players (5-a-side) who played most of the last 10.
-- p_old played only the two oldest of 12 matches (outside the last 10);
-- p_late played only the newest; a roster player who never played counts
-- for nothing.
do $$
declare
  cap uuid := tests.create_user('s20c2-cap@futty.test');
  t uuid := tests.s20c_team('S20c2 Regulars', cap, array[6.0]);
  opp uuid := tests.create_team('S20c2 Opp');
  p1 uuid := tests.create_user('s20c2-p1@futty.test');
  p2 uuid := tests.create_user('s20c2-p2@futty.test');
  p3 uuid := tests.create_user('s20c2-p3@futty.test');
  p_late uuid := tests.create_user('s20c2-late@futty.test');
  p_old uuid := tests.create_user('s20c2-old@futty.test');
  never uuid := tests.create_user('s20c2-never@futty.test');
  m uuid;
  i integer;
  r record;
begin
  perform tests.set_level(p1, 7.0);
  perform tests.set_level(p2, 8.0);
  perform tests.set_level(p3, 5.0);
  perform tests.set_level(p_late, 4.0);
  perform tests.set_level(p_old, 1.0);
  perform tests.set_level(never, 10.0);
  perform tests.join_team(t, never, 'player');
  for i in 1 .. 12 loop
    m := tests.form_match(now() - make_interval(days => 13 - i), 'confirmed', 1, 0, t, opp);
    perform tests.form_player(m, cap, 'a', true, true);
    perform tests.form_player(m, p1, 'a', true, true);
    perform tests.form_player(m, p2, 'a', true, true);
    perform tests.form_player(m, p3, 'a', true, true);
    if i <= 2 then
      perform tests.form_player(m, p_old, 'a', true, true);
    end if;
    if i = 12 then
      perform tests.form_player(m, p_late, 'a', true, true);
    end if;
  end loop;
  select * into r from public.team_level(t, '5-a-side');
  -- cap 6.0, p1 7.0, p2 8.0, p3 5.0, p_late 4.0 -> 6.0
  assert r.level = 6.0 and not r.provisional, format('the last 10''s regulars -> 6.0, got %s %s', r.level, r.provisional);
  -- 6-a-side takes 6 regulars, but only 5 played in the last 10.
  select * into r from public.team_level(t, '6-a-side');
  assert r.level = 6.0, format('6-a-side: the same 5, got %s', r.level);
  -- 3-a-side would take 3: the three who played most, then the newest.
  select * into r from public.team_level(t, '3-a-side');
  assert r.level is not null, 'any n-a-side works';
end $$;

-- 3. Looking for games: captain only, validated; members read it.
do $$
declare
  cap uuid := tests.create_user('s20c3-cap@futty.test');
  player uuid := tests.create_user('s20c3-player@futty.test');
  stranger uuid := tests.create_user('s20c3-stranger@futty.test');
  t uuid := tests.s20c_team('S20c3 Team', cap, array[6.0]);
  v public.team_looking_for_games;
  sql text;
begin
  perform tests.join_team(t, player, 'player');
  sql := format('select public.set_looking_for_games(%L, true, array[''5-a-side''], array[''Limassol''], ''{}'', array[6, 7], ''18:00'', ''23:00'')', t);

  assert tests.error_as(player, sql) = 'not_captain', 'a player can''t';
  assert tests.error_as(stranger, sql) = 'not_captain', 'a stranger can''t';
  perform tests.act_as_anon();
  assert tests.error_of(sql) like 'permission denied%', 'signed out can''t';
  perform tests.act_as_postgres();

  assert tests.error_as(cap, format('select public.set_looking_for_games(%L, true, array[''futsal''], ''{}'', ''{}'', array[1])', t))
    = 'invalid_format', 'a bad format';
  assert tests.error_as(cap, format('select public.set_looking_for_games(%L, true, array[''5-a-side''], ''{}'', ''{}'', array[8])', t))
    = 'invalid_days', 'a bad day';
  assert tests.error_as(cap, format('select public.set_looking_for_games(%L, true, array[''5-a-side''], array[''Atlantis''], ''{}'', array[1])', t))
    = 'invalid_city', 'a bad city';
  assert tests.error_as(cap, format('select public.set_looking_for_games(%L, true, array[''5-a-side''], ''{}'', array[%L]::uuid[], array[1])', t, gen_random_uuid()))
    = 'invalid_venue', 'a bad venue';
  assert tests.error_as(cap, format('select public.set_looking_for_games(%L, true, array[''5-a-side''], ''{}'', ''{}'', array[1], ''20:00'', ''19:00'')', t))
    = 'invalid_time_window', 'a backwards window';
  assert tests.error_as(cap, format('select public.set_looking_for_games(%L, true, ''{}'', ''{}'', ''{}'', array[1])', t))
    = 'looking_for_games_incomplete', 'on needs a format and a day';
  assert tests.error_as(cap, format('select public.set_looking_for_games(%L, false)', t)) is null, 'off needs nothing';

  assert tests.error_as(cap, sql) is null, 'the captain sets it';
  select * into v from public.team_looking_for_games where team_id = t;
  assert v.enabled and v.formats = array['5-a-side'] and v.cities = array['Limassol'] and v.days = array[6, 7]::smallint[]
         and v.time_from = '18:00' and v.time_to = '23:00' and v.updated_by = cap, 'saved as given';

  perform tests.act_as(player);
  assert (select count(*) from public.team_looking_for_games where team_id = t) = 1, 'a member reads it';
  assert tests.error_of(format('update public.team_looking_for_games set enabled = false where team_id = %L', t))
    like 'permission denied%', 'but can''t write it directly';
  perform tests.act_as(stranger);
  assert (select count(*) from public.team_looking_for_games where team_id = t) = 0, 'a stranger reads nothing';
  assert tests.error_of(format('insert into public.team_looking_for_games (team_id) values (%L)', t))
    like 'permission denied%', 'nor writes';
  perform tests.act_as_postgres();

  update public.teams set deleted_at = now() where id = t;
  assert tests.error_as(cap, sql) = 'team_not_found', 'a deleted team';
end $$;

-- 4. Browse teams: any level, filters, never his own team or a blocked player's.
do $$
declare
  me uuid := tests.create_user('s20c4-me@futty.test');
  cap_b uuid := tests.create_user('s20c4-b@futty.test');
  cap_c uuid := tests.create_user('s20c4-c@futty.test');
  cap_d uuid := tests.create_user('s20c4-d@futty.test');
  cap_e uuid := tests.create_user('s20c4-e@futty.test');
  mine uuid := tests.s20c_team('S20c4 Mine', me, array[6.0]);
  b uuid := tests.s20c_team('S20c4 B', cap_b, array[2.0], 'Limassol');
  c uuid := tests.s20c_team('S20c4 C', cap_c, array[9.0], 'Paphos');
  d uuid := tests.s20c_team('S20c4 D', cap_d, array[6.0], 'Nicosia');
  e uuid := tests.s20c_team('S20c4 E', cap_e, array[6.0]);
  names text[];
begin
  perform tests.s20c_looking(mine);
  perform tests.s20c_looking(b);
  perform tests.s20c_looking(c, array['7-a-side'], array[6, 7]::smallint[]);
  perform tests.s20c_looking(e);
  -- D isn't looking; E's captain blocked me.
  insert into public.blocked_users (blocker_id, blocked_id) values (cap_e, me);

  perform tests.act_as(me);
  select array_agg(name order by name) into names from public.browse_looking_teams();
  assert names = array['S20c4 B', 'S20c4 C'], format('any level, not mine, not D or E, got %s', names);
  select array_agg(name order by name) into names from public.browse_looking_teams(p_format => '7-a-side');
  assert names = array['S20c4 C'], 'format';
  select array_agg(name order by name) into names from public.browse_looking_teams(p_city => 'Limassol');
  assert names = array['S20c4 B'], 'area';
  select array_agg(name order by name) into names from public.browse_looking_teams(p_day => 1);
  assert names = array['S20c4 B'], 'day';
  select array_agg(name order by name) into names from public.browse_looking_teams(p_level_min => 5);
  assert names = array['S20c4 C'], 'level';
  assert (select level from public.browse_looking_teams() where team_id = b) = 2.0, 'with its level';
  assert tests.error_of('select * from public.browse_looking_teams(p_format => ''futsal'')') = 'invalid_format', 'a bad format';
  perform tests.act_as_anon();
  assert tests.error_of('select * from public.browse_looking_teams()') like 'permission denied%', 'signed out can''t';
  perform tests.act_as_postgres();
end $$;

rollback;
