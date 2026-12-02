-- Step A, speed (20261202182054_match_a_speed.sql): the same answers,
-- sooner. Each changed function is compared with its previous definition,
-- kept here as tests.a_old_* (copied from the migration named above it), on
-- the same seeded games, for several players; the refused cases stay
-- refused. get_match_roster is compared with the three reads the app made
-- before (match_players and match_attendance through RLS, then
-- get_public_profiles), as the same caller.
begin;

-- ---- The previous definitions -----------------------------------------------------------------

-- my_most_played_format, from 20261126240000_match_s15_rankings.sql.
create function tests.a_old_most_played()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.format
  from public.match_stat_players s
  join public.matches m on m.id = s.match_id
  where s.profile_id = auth.uid()
    and m.format in ('5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side')
  group by m.format
  order by count(*) desc,
           array_position(array['5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side'], m.format)
  limit 1;
$$;

-- my_profile_recent, from 20261126125309_match_profile_summary.sql.
create function tests.a_old_recent(p_limit integer default 3)
returns table (
  match_id uuid, kickoff_at timestamptz, venue_id uuid, venue_name text, format text, label text,
  opponent_label text, team_id uuid, opponent_team_id uuid, goals_for integer, goals_against integer,
  result text, goals integer, assists integer, rating numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.match_id, r.kickoff_at, r.venue_id, r.venue_name, m.format, r.label, r.opponent_label,
         r.team_id, r.opponent_team_id, s.team_goals_for, s.team_goals_against, r.result,
         s.goals, s.assists, s.rating
  from public.player_recent_matches r
  join public.match_stat_players s on s.match_id = r.match_id and s.profile_id = r.profile_id
  join public.matches m on m.id = r.match_id
  where auth.uid() is not null and r.profile_id = auth.uid()
  order by r.kickoff_at desc, r.match_id
  limit greatest(1, least(coalesce(p_limit, 3), 20));
$$;

-- my_venues, from 20261126180000_match_profile_more.sql (only its plan
-- setting changed).
create function tests.a_old_venues(p_limit integer default 20)
returns table (venue_id uuid, name text, city text, games integer, last_played_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  return query
  select v.id, v.name, v.city, count(distinct s.match_id)::integer, max(s.kickoff_at)
  from public.match_stat_players s
  join public.venues v on v.id = s.venue_id
  where s.profile_id = v_me
  group by v.id, v.name, v.city
  order by count(distinct s.match_id) desc, max(s.kickoff_at) desc, v.id
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;
grant execute on all functions in schema tests to authenticated;

-- The roster the app built before: match_players (RLS, in created_at
-- order), match_attendance (RLS), then get_public_profiles for the
-- players' profile ids when there were any. As the caller; ends as postgres.
create function tests.a_old_roster(p_user uuid, p_match uuid)
returns jsonb
language plpgsql
as $$
declare
  v_players jsonb;
  v_checked_in jsonb;
  v_ids uuid[];
  v_profiles jsonb := '[]';
begin
  perform tests.act_as(p_user);
  select coalesce(jsonb_agg(jsonb_build_object('id', mp.id, 'side', mp.side, 'profile_id', mp.profile_id,
                                               'guest_name', mp.guest_name, 'left_at', mp.left_at)
                            order by mp.created_at, mp.id), '[]'),
         array_agg(mp.profile_id order by mp.created_at, mp.id) filter (where mp.profile_id is not null)
  into v_players, v_ids
  from public.match_players mp where mp.match_id = p_match;
  select coalesce(jsonb_agg(a.profile_id order by a.profile_id), '[]') into v_checked_in
  from public.match_attendance a where a.match_id = p_match;
  if cardinality(v_ids) > 0 then
    select coalesce(jsonb_agg(to_jsonb(p)), '[]') into v_profiles from public.get_public_profiles(v_ids) p;
  end if;
  perform tests.act_as_postgres();
  return jsonb_build_object('players', v_players, 'checkedIn', v_checked_in, 'profiles', v_profiles);
end;
$$;

create function tests.a_roster(p_user uuid, p_match uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.get_match_roster(p_match);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- Old and new, as p_user, as text (rows in order): equal or the assert says which.
create function tests.a_same(p_user uuid, p_old text, p_new text)
returns boolean
language plpgsql
as $$
declare
  v_old text;
  v_new text;
begin
  perform tests.act_as(p_user);
  execute format('select coalesce(json_agg(x)::text, %L) from (%s) x', '[]', p_old) into v_old;
  execute format('select coalesce(json_agg(x)::text, %L) from (%s) x', '[]', p_new) into v_new;
  perform tests.act_as_postgres();
  if v_old is distinct from v_new then
    raise notice 'old: %', v_old;
    raise notice 'new: %', v_new;
  end if;
  return v_old is not distinct from v_new;
end;
$$;

-- ---- The games ----------------------------------------------------------------------------------

create temp table a_people (who text primary key, id uuid not null);
create temp table a_games (n integer primary key, id uuid not null);
grant select on a_people, a_games to authenticated;

do $$
declare
  me uuid := tests.create_user('a-me@futty.test', '{"full_name": "Alex Me", "username": "a_me"}');
  mate uuid := tests.create_user('a-mate@futty.test', '{"full_name": "Sam Mate", "username": "a_mate"}');
  minor uuid := tests.create_user('a-minor@futty.test',
                                  '{"full_name": "Kid Junior", "username": "a_kid", "date_of_birth": "2011-06-01"}');
  blocker uuid := tests.create_user('a-blocker@futty.test', '{"full_name": "Bo Blocker", "username": "a_blocker"}');
  gone uuid := tests.create_user('a-gone@futty.test', '{"full_name": "Gee Gone", "username": "a_gone"}');
  outsider uuid := tests.create_user('a-out@futty.test', '{"full_name": "Out Sider", "username": "a_out"}');
  rival uuid := tests.create_user('a-rival@futty.test', '{"full_name": "Riv Al", "username": "a_rival"}');
  team_a uuid := tests.create_team('A Speed Reds');
  team_b uuid := tests.create_team('A Speed Blues');
  venue_1 uuid := tests.create_venue();
  venue_2 uuid := tests.create_venue();
  g uuid;
  i integer;
  fmt text;
begin
  insert into a_people values ('me', me), ('mate', mate), ('minor', minor), ('blocker', blocker), ('gone', gone),
                              ('outsider', outsider), ('rival', rival);
  perform tests.join_team(team_a, me, 'captain');
  perform tests.join_team(team_a, mate, 'player');
  perform tests.join_team(team_b, rival, 'captain');

  -- Eight games: named and pickups, three formats, two venues, a forfeit, a
  -- player who left, a guest, goals, assists and votes.
  for i in 1 .. 8 loop
    fmt := (array['5-a-side', '7-a-side', '5-a-side', '6-a-side', '7-a-side', '7-a-side', '5-a-side', '5-a-side'])[i];
    g := tests.form_match(now() - make_interval(days => 40 - i * 4), 'confirmed', i % 4, (i * 3) % 4,
                          case when i % 2 = 0 then team_a end, case when i % 2 = 0 then team_b end,
                          case when i = 5 then 'b' end, case when i = 5 then 'no_show' end,
                          case when i % 3 = 0 then venue_2 else venue_1 end);
    update public.matches set format = fmt where id = g;
    insert into a_games values (i, g);
    perform tests.form_player(g, me, 'a', true, true);
    perform tests.form_player(g, mate, 'a', true, i <> 3);
    perform tests.form_player(g, minor, 'b', true, true);
    perform tests.form_player(g, rival, 'b', true, true);
    if i in (2, 4) then
      perform tests.form_player(g, blocker, 'b', true, true);
      perform tests.form_player(g, gone, 'a', true, true);
    end if;
    if i = 6 then
      perform tests.form_player(g, outsider, 'b', true, false, true);
    end if;
    perform tests.guest_player(g, 'b', 'Guest ' || i);
    insert into public.match_goals (match_id, side, sort, scorer_player_id, assist_player_id, entered_by)
    select g, 'a', k, tests.player_id(g, case when k % 2 = 0 then mate else me end),
           tests.player_id(g, case when k % 2 = 0 then me else mate end), me
    from generate_series(1, (select side_a_score from public.matches where id = g)) k;
    insert into public.motm_votes (match_id, voter_profile_id, nominee_player_id)
    values (g, mate, tests.player_id(g, me)), (g, rival, tests.player_id(g, me));
  end loop;

  -- A game to come (not in any history) and one at another venue nobody else played.
  g := tests.form_match(now() + interval '2 days', 'scheduled', null, null, team_a, team_b, null, null, venue_1);
  insert into a_games values (9, g);
  perform tests.form_player(g, me, 'a', true, false);
  perform tests.form_player(g, rival, 'b', true, false);

  insert into public.blocked_users (blocker_id, blocked_id) values (blocker, me);
  update auth.users set deleted_at = now() where id = gone;
end $$;

-- ---- 1. my_most_played_format -------------------------------------------------------------------

do $$
declare
  r record;
  f text;
begin
  for r in select who, id from a_people loop
    assert tests.a_same(r.id, 'select tests.a_old_most_played() f', 'select public.my_most_played_format() f'),
      format('my_most_played_format differs for %s', r.who);
  end loop;
  -- The seeded answer, so the comparison isn't null = null.
  perform tests.act_as((select id from a_people where who = 'me'));
  assert public.my_most_played_format() = '5-a-side', 'me: 5-a-side (4 of 8, 7-a-side 3)';
  perform tests.act_as_anon();
  f := tests.error_of('select public.my_most_played_format()');
  perform tests.act_as_postgres();
  assert f like 'permission denied%', format('signed out: refused (%s)', f);
end $$;

-- ---- 2. my_profile_recent -----------------------------------------------------------------------

do $$
declare
  r record;
  lim integer;
  f text;
begin
  for r in select who, id from a_people loop
    foreach lim in array array[null, 1, 3, 8, 20, 50] loop
      assert tests.a_same(r.id, format('select * from tests.a_old_recent(%s)', coalesce(lim::text, 'null')),
                          format('select * from public.my_profile_recent(%s)', coalesce(lim::text, 'null'))),
        format('my_profile_recent(%s) differs for %s', lim, r.who);
    end loop;
  end loop;
  perform tests.act_as((select id from a_people where who = 'me'));
  assert (select count(*) from public.my_profile_recent(20)) = 8, 'me: my 8 played games';
  perform tests.act_as_anon();
  f := tests.error_of('select * from public.my_profile_recent(20)');
  perform tests.act_as_postgres();
  assert f like 'permission denied%', format('signed out: refused (%s)', f);
end $$;

-- ---- 3. my_venues -------------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in select who, id from a_people where who <> 'gone' loop
    assert tests.a_same(r.id, 'select * from tests.a_old_venues(20)', 'select * from public.my_venues(20)'),
      format('my_venues differs for %s', r.who);
    assert tests.a_same(r.id, 'select * from tests.a_old_venues(1)', 'select * from public.my_venues(1)'),
      format('my_venues(1) differs for %s', r.who);
  end loop;
  perform tests.act_as((select id from a_people where who = 'me'));
  assert (select count(*) from public.my_venues(20)) = 2, 'me: two venues';
  perform tests.act_as_postgres();
  assert tests.error_as(null, 'select * from public.my_venues(20)') = 'not_authenticated', 'signed out: refused';
end $$;

-- ---- 4. get_match_roster ------------------------------------------------------------------------

do $$
declare
  r record;
  g record;
  v jsonb;
  f text;
  v_me uuid := (select id from a_people where who = 'me');
begin
  for g in select n, id from a_games loop
    for r in select who, id from a_people where who <> 'gone' loop
      assert tests.a_roster(r.id, g.id) = tests.a_old_roster(r.id, g.id),
        format('get_match_roster differs for %s in game %s: %s vs %s', r.who, g.n,
               tests.a_roster(r.id, g.id), tests.a_old_roster(r.id, g.id));
    end loop;
  end loop;

  -- What the seeded game 2 gives me: everyone, the guest too, and the names
  -- get_public_profiles allows.
  v := tests.a_roster(v_me, (select id from a_games where n = 2));
  assert jsonb_array_length(v -> 'players') = 7, format('game 2: 7 players (%s)', v -> 'players');
  assert jsonb_array_length(v -> 'checkedIn') = 6, format('game 2: 6 checked in (%s)', v -> 'checkedIn');
  assert (select p ->> 'full_name' from jsonb_array_elements(v -> 'profiles') p
          where p ->> 'id' = (select id::text from a_people where who = 'minor')) = 'Kid', 'a minor: first name only';
  assert (select p ->> 'username' from jsonb_array_elements(v -> 'profiles') p
          where p ->> 'id' = (select id::text from a_people where who = 'minor')) is null, 'a minor: no username';
  assert (select p ->> 'username' from jsonb_array_elements(v -> 'profiles') p
          where p ->> 'id' = (select id::text from a_people where who = 'blocker')) is null, 'blocked: no username';
  assert (select p ->> 'avatar_style' from jsonb_array_elements(v -> 'profiles') p
          where p ->> 'id' = (select id::text from a_people where who = 'gone')) is null, 'deleted: no avatar';
  assert exists (select 1 from jsonb_array_elements(v -> 'players') p where p ->> 'guest_name' = 'Guest 2'), 'the guest is listed';

  -- Someone who isn't in the match sees nothing, as RLS showed him nothing.
  v := tests.a_roster((select id from a_people where who = 'outsider'), (select id from a_games where n = 1));
  assert v = '{"players": [], "checkedIn": [], "profiles": []}'::jsonb, format('outsider: empty (%s)', v);
  -- A match that doesn't exist: empty too.
  assert tests.a_roster(v_me, gen_random_uuid()) = '{"players": [], "checkedIn": [], "profiles": []}'::jsonb,
    'unknown match: empty';
  -- Signed out: refused (anon can't call it at all).
  v := to_jsonb((select id from a_games where n = 1));
  perform tests.act_as_anon();
  f := tests.error_of(format('select public.get_match_roster(%L)', v #>> '{}'));
  perform tests.act_as_postgres();
  assert f like 'permission denied%', format('signed out: refused (%s)', f);
end $$;

-- ---- 5. Security, grants and indexes ------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array['public.my_most_played_format()', 'public.my_profile_recent(integer)',
                           'public.my_venues(integer)', 'public.get_match_roster(uuid)'] loop
    assert (select prosecdef from pg_proc where oid = f::regprocedure), f || ': security definer';
    assert (select 'search_path=""' = any (proconfig) from pg_proc where oid = f::regprocedure), f || ': search_path ''''';
    assert has_function_privilege('authenticated', f, 'execute'), f || ': authenticated may call it';
    assert has_function_privilege('service_role', f, 'execute'), f || ': service_role may call it';
    assert not has_function_privilege('anon', f, 'execute'), f || ': anon may not';
  end loop;
  assert (select 'plan_cache_mode=force_generic_plan' = any (proconfig) from pg_proc
          where oid = 'public.my_venues(integer)'::regprocedure), 'my_venues: generic plan';
  assert (select count(*) from pg_indexes where schemaname = 'public'
          and indexname in ('team_members_profile_idx', 'match_sides_team_idx', 'booking_sides_captain_idx')) = 3,
    'the three indexes';
end $$;

select 'match-a-speed: passed' as result;

rollback;
