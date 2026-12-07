-- Premium to play in leagues and tournaments; EFEK stays free (migration
-- match_premium_leagues; spec 13 "Premium", match-record.md "Premium to play";
-- decided by Panos, 7 December).
--   1. register_team_for_league: squad_not_premium for a Basic sub; Premium
--      and Premium Plus pass; 9-a-side no longer needs Team Premium but is
--      closed until app_rules opens it (league_format_closed).
--   2. register_team_for_tournament, set_tournament_squad, admin_set_squad:
--      squad_not_premium for a Basic starter and for a Basic sub.
--   3. EFEK: efek_sign_up and invites into an EFEK squad work for Basic.
--   4. Invites: premium_required_to_join_team into a team in a league, by
--      invite and by team link; allowed when the team is only in EFEK, in a
--      cancelled tournament, or in nothing.
--   5. competition_squad_not_premium: exactly the Basic players; the captain
--      or an admin only.
--   6. A lapse: premium_ended_at set and cleared; one notification naming
--      every Premium competition; none when he's in none.
--   7. premium_eligible: 6 days 23 hours yes, 7 days and a minute no.
--   8. competition_premium_tick before kickoff: off the match after the
--      grace, still in the team, back after renewing; EFEK untouched.
--   9. At kickoff: league one side short is a not_premium forfeit and both
--      captains are told; subs fill in; both short does nothing (the double
--      loss isn't built); a tournament group or knockout match is left alone
--      with one admin alert; nothing before premium_competition_from.
begin;

-- The rule went live a month ago here (the migration sets it to when it ran,
-- which in a fresh test database is moments ago); section 9 moves it.
update public.app_rules set premium_competition_from = now() - interval '30 days';

-- p_sql as p_as, its rows as a jsonb array.
create function tests.pl_rows(p_as uuid, p_sql text)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_as);
  execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from (%s) x', p_sql) into v;
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- p_profile's Premium ended p_ago before now (is_premium false first).
create function tests.pl_lapse(p_profile uuid, p_ago interval)
returns void
language sql
as $$
  update public.profiles set is_premium = false where id = p_profile;
  update public.profiles set premium_ended_at = now() - p_ago where id = p_profile;
$$;

-- p_match kicked off p_ago before now.
create function tests.pl_kicked_off(p_match uuid, p_ago interval default interval '1 minute')
returns void
language sql
as $$
  update public.matches
  set kickoff_at = now() - p_ago, ends_at = now() - p_ago + interval '50 minutes',
      result_deadline_at = now() - p_ago + interval '1 day'
  where id = p_match;
$$;

-- On p_match and not left.
create function tests.pl_on(p_match uuid, p_profile uuid)
returns boolean
language sql
stable
as $$
  select exists (select 1 from public.match_players where match_id = p_match and profile_id = p_profile and left_at is null);
$$;

create function tests.pl_efek(p_admin uuid)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  perform tests.act_as(p_admin);
  v := public.admin_create_tournament(jsonb_build_object(
    'name', 'EFEK tournament', 'area', 'UK universities', 'country', 'GB', 'format', '11-a-side',
    'maxTeams', null, 'squadSubs', 7, 'entryFeeCents', 0, 'matchMinutes', 60, 'efek', true));
  perform public.admin_open_registration(v);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.pl_invite(p_captain uuid, p_team uuid, p_player uuid)
returns uuid
language plpgsql
as $$
declare
  v public.invites;
begin
  perform tests.act_as(p_captain);
  v := public.invite_team_member(p_team, p_player);
  perform tests.act_as_postgres();
  return v.id;
end;
$$;

-- ---- 1. register_team_for_league -------------------------------------------------------------------

do $$
declare
  cap uuid := tests.create_user('pl-1-cap@futty.test');
  plus uuid := tests.create_user('pl-1-plus@futty.test');
  sub uuid := tests.create_user('pl-1-sub@futty.test');
  t uuid := tests.s10_team('PL-1 Lions', cap, array[plus]);
  t9 uuid := tests.s10_team('PL-1 Nines', tests.create_user('pl-1-cap9@futty.test'));
  t11 uuid := tests.s10_team('PL-1 Elevens', tests.create_user('pl-1-cap11@futty.test'));
  v_league uuid := tests.s10_league();
  v_nine uuid := tests.s10_league('9-a-side');
  v_eleven uuid := tests.s10_league('11-a-side');
  v_error text;
begin
  perform tests.join_team(t, sub, 'substitute');
  update public.profiles set premium_tier = 'premium_plus' where id = plus;

  v_error := tests.error_as(cap, format('select public.register_team_for_league(%L, %L)', v_league, t));
  assert v_error = 'squad_not_premium', 'a Basic sub is refused, got ' || coalesce(v_error, 'no error');
  assert not exists (select 1 from public.league_teams where team_id = t), 'not entered';

  perform tests.make_premium(sub);
  v_error := tests.error_as(cap, format('select public.register_team_for_league(%L, %L)', v_league, t));
  assert v_error is null, 'Premium and Premium Plus enter, got ' || coalesce(v_error, '');

  -- 9-a-side and 11-a-side: closed until app_rules opens them; no Team Premium.
  assert (select (league_9aside_open, league_11aside_open) from public.app_rules) = (false, false), 'closed at deploy';
  v_error := tests.error_as(tests.s10a_captain(t9), format('select public.register_team_for_league(%L, %L)', v_nine, t9));
  assert v_error = 'league_format_closed', '9-a-side closed, got ' || coalesce(v_error, 'no error');
  update public.app_rules set league_9aside_open = true;
  assert (select count(*) from public.app_rules_history where new_rules ->> 'league_9aside_open' = 'true') = 1,
    'the change is kept in app_rules_history';
  v_error := tests.error_as(tests.s10a_captain(t9), format('select public.register_team_for_league(%L, %L)', v_nine, t9));
  assert v_error is null, '9-a-side open, no premium_9aside needed, got ' || coalesce(v_error, '');
  assert not (select premium_9aside from public.teams where id = t9), 'without Team Premium';
  v_error := tests.error_as(tests.s10a_captain(t11), format('select public.register_team_for_league(%L, %L)', v_eleven, t11));
  assert v_error = 'league_format_closed', '11-a-side still closed, got ' || coalesce(v_error, 'no error');
  update public.app_rules set league_11aside_open = true;
  v_error := tests.error_as(tests.s10a_captain(t11), format('select public.register_team_for_league(%L, %L)', v_eleven, t11));
  assert v_error is null, '11-a-side open, got ' || coalesce(v_error, '');
end $$;

-- ---- 2. Tournament squads ------------------------------------------------------------------------

do $$
declare
  v_admin uuid := tests.s10a_admin('pl-2-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin);
  v_team uuid := tests.s10a_team('PL-2 Stars', 6);
  m uuid[] := tests.s10a_members(v_team);
  basic uuid := tests.create_user('pl-2-basic@futty.test');
  v_error text;
begin
  perform tests.join_team(v_team, basic);

  v_error := tests.s10a_register(v_t, v_team, m[1:4] || basic);
  assert v_error = 'squad_not_premium', 'register: a Basic starter, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(m[1], format('select public.register_team_for_tournament(%L, %L, %L, %L, %L)',
    v_t, v_team, 'kitRed', m[1:5] || basic, array[basic]));
  assert v_error = 'squad_not_premium', 'register: a Basic sub, got ' || coalesce(v_error, 'no error');

  v_error := tests.s10a_register(v_t, v_team, m[1:5]);
  assert v_error is null, 'all Premium, got ' || coalesce(v_error, '');

  v_error := tests.error_as(m[1], format('select public.set_tournament_squad(%L, %L, %L)', v_t, v_team, m[1:4] || basic));
  assert v_error = 'squad_not_premium', 'set_tournament_squad: a starter, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(m[1], format('select public.set_tournament_squad(%L, %L, %L, %L)', v_t, v_team,
    m[1:5] || basic, array[basic]));
  assert v_error = 'squad_not_premium', 'set_tournament_squad: a sub, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(v_admin, format('select public.admin_set_squad(%L, %L, %L)', v_t, v_team, m[1:4] || basic));
  assert v_error = 'squad_not_premium', 'admin_set_squad: a starter, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(v_admin, format('select public.admin_set_squad(%L, %L, %L, %L)', v_t, v_team,
    m[1:5] || basic, array[basic]));
  assert v_error = 'squad_not_premium', 'admin_set_squad: a sub, got ' || coalesce(v_error, 'no error');
  assert not exists (select 1 from public.tournament_squads where profile_id = basic), 'never in the squad';

  v_error := tests.error_as(m[1], format('select public.set_tournament_squad(%L, %L, %L, %L)', v_t, v_team,
    m[1:6], array[m[6]]));
  assert v_error is null, 'a Premium sub is fine, got ' || coalesce(v_error, '');
end $$;

-- ---- 3 and 4. EFEK, and joining a team ----------------------------------------------------------------

do $$
declare
  v_admin uuid := tests.s10a_admin('pl-3-admin@futty.test');
  v_efek uuid := tests.pl_efek(v_admin);
  efek_cap uuid := tests.create_user('pl-3-efek-cap@futty.test');
  efek_joiner uuid := tests.create_user('pl-3-efek-joiner@futty.test');
  link_joiner uuid := tests.create_user('pl-3-link-joiner@futty.test');
  league_joiner uuid := tests.create_user('pl-3-league-joiner@futty.test');
  free_joiner uuid := tests.create_user('pl-3-free-joiner@futty.test');
  cancelled_joiner uuid := tests.create_user('pl-3-cancelled-joiner@futty.test');
  link_basic uuid := tests.create_user('pl-3-link-basic@futty.test');
  league_cap uuid := tests.create_user('pl-3-league-cap@futty.test');
  league_team uuid := tests.s10_team('PL-3 League Side', league_cap);
  free_cap uuid := tests.create_user('pl-3-free-cap@futty.test');
  free_team uuid := tests.s10_team('PL-3 Free Side', free_cap);
  cancelled_team uuid := tests.s10a_team('PL-3 Cancelled Side');
  v_cancelled uuid := tests.s10a_tournament(v_admin);
  efek_team uuid;
  v_invite uuid;
  v_code text;
  v_error text;
begin
  -- Room for the invites below (tests.s10_team keeps a roster of 1).
  update public.teams set roster_size = 11 where id in (league_team, free_team, cancelled_team);

  -- 3. EFEK: a Basic player signs up and is invited in, as before.
  perform tests.act_as(efek_cap);
  efek_team := public.efek_sign_up(v_efek, 'PL-3 Uni FC');
  perform tests.act_as_postgres();
  assert exists (select 1 from public.tournament_squads where tournament_id = v_efek and profile_id = efek_cap),
    'efek_sign_up works for Basic';
  v_invite := tests.pl_invite(efek_cap, efek_team, efek_joiner);
  v_error := tests.error_as(efek_joiner, format('select public.accept_invite(%L)', v_invite));
  assert v_error is null, 'a Basic player joins an EFEK-only team, got ' || coalesce(v_error, '');
  assert exists (select 1 from public.tournament_squads where tournament_id = v_efek and profile_id = efek_joiner),
    'efek_squad_add puts him in the squad';

  -- 4. A team link into an EFEK-only team: allowed.
  perform tests.act_as(efek_cap);
  v_code := public.my_team_invite_link(efek_team);
  perform tests.act_as_postgres();
  v_error := tests.error_as(link_joiner, format('select public.accept_invite_link(%L)', v_code));
  assert v_error is null, 'link into an EFEK-only team, got ' || coalesce(v_error, '');

  -- The same EFEK team in a league: the link is refused for a Basic player.
  insert into public.league_teams (league_id, team_id) values (tests.s10_league(), efek_team);
  v_error := tests.error_as(link_basic, format('select public.accept_invite_link(%L)', v_code));
  assert v_error = 'premium_required_to_join_team', 'link into a league team, got ' || coalesce(v_error, 'no error');
  assert not exists (select 1 from public.team_members where team_id = efek_team and profile_id = link_basic), 'not in';

  -- An invite into a team in a league: sent, but refused for a Basic player.
  insert into public.league_teams (league_id, team_id) values (tests.s10_league(), league_team);
  v_invite := tests.pl_invite(league_cap, league_team, league_joiner);
  assert v_invite is not null, 'the invite can still be sent';
  v_error := tests.error_as(league_joiner, format('select public.accept_invite(%L)', v_invite));
  assert v_error = 'premium_required_to_join_team', 'invite into a league team, got ' || coalesce(v_error, 'no error');
  assert (select status from public.invites where id = v_invite) = 'pending', 'the invite stays pending';
  perform tests.make_premium(league_joiner);
  v_error := tests.error_as(league_joiner, format('select public.accept_invite(%L)', v_invite));
  assert v_error is null, 'with Premium he joins, got ' || coalesce(v_error, '');

  -- A team in nothing, and a team only in a cancelled tournament: allowed.
  v_invite := tests.pl_invite(free_cap, free_team, free_joiner);
  v_error := tests.error_as(free_joiner, format('select public.accept_invite(%L)', v_invite));
  assert v_error is null, 'a team in nothing, got ' || coalesce(v_error, '');
  assert tests.s10a_register(v_cancelled, cancelled_team) is null, 'registered';
  update public.tournaments set status = 'cancelled' where id = v_cancelled;
  v_invite := tests.pl_invite(tests.s10a_captain(cancelled_team), cancelled_team, cancelled_joiner);
  v_error := tests.error_as(cancelled_joiner, format('select public.accept_invite(%L)', v_invite));
  assert v_error is null, 'a cancelled tournament doesn''t count, got ' || coalesce(v_error, '');
end $$;

-- ---- 5. competition_squad_not_premium ------------------------------------------------------------------

do $$
declare
  v_admin uuid := tests.s10a_admin('pl-5-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin);
  v_team uuid := tests.s10a_team('PL-5 Comets', 5);
  m uuid[] := tests.s10a_members(v_team);
  b1 uuid := tests.create_user('pl-5-b1@futty.test', '{"full_name": "Basil Basic"}');
  b2 uuid := tests.create_user('pl-5-b2@futty.test', '{"full_name": "Anna Basic"}');
  v jsonb;
  v_error text;
begin
  assert tests.s10a_register(v_t, v_team) is null, 'registered';
  perform tests.join_team(v_team, b1);
  perform tests.join_team(v_team, b2, 'substitute');

  v := tests.pl_rows(m[1], format('select * from public.competition_squad_not_premium(%L)', v_team));
  assert v = jsonb_build_array(jsonb_build_object('profile_id', b2, 'display_name', 'Anna Basic'),
                               jsonb_build_object('profile_id', b1, 'display_name', 'Basil Basic')),
    'exactly the Basic members, by name, got ' || v::text;
  v := tests.pl_rows(v_admin, format('select profile_id from public.competition_squad_not_premium(%L)', v_team));
  assert jsonb_array_length(v) = 2, 'an admin may read it';

  -- With a tournament: its squad only.
  v := tests.pl_rows(m[1], format('select profile_id from public.competition_squad_not_premium(%L, %L)', v_team, v_t));
  assert v = '[]'::jsonb, 'the squad is all Premium, got ' || v::text;
  update public.profiles set is_premium = false where id = m[3];
  v := tests.pl_rows(m[1], format('select profile_id from public.competition_squad_not_premium(%L, %L)', v_team, v_t));
  assert v = jsonb_build_array(jsonb_build_object('profile_id', m[3])), 'a lapsed squad player, got ' || v::text;

  v_error := tests.error_as(m[2], format('select * from public.competition_squad_not_premium(%L)', v_team));
  assert v_error = 'not_captain', 'a player is refused, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(b1, format('select * from public.competition_squad_not_premium(%L)', v_team));
  assert v_error = 'not_captain', 'so is a Basic member, got ' || coalesce(v_error, 'no error');
end $$;

-- ---- 6 and 7. A lapse, and premium_eligible ----------------------------------------------------------------

do $$
declare
  v_admin uuid := tests.s10a_admin('pl-6-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin);
  v_team uuid := tests.s10a_team('PL-6 Rovers', 5);
  m uuid[] := tests.s10a_members(v_team);
  loner uuid := tests.create_user('pl-6-loner@futty.test');
  never uuid := tests.create_user('pl-6-never@futty.test');
  v_league uuid := tests.s10_league();
  v_error text;
begin
  assert tests.s10a_register(v_t, v_team) is null, 'in the tournament';
  v_error := tests.error_as(m[1], format('select public.register_team_for_league(%L, %L)', v_league, v_team));
  assert v_error is null, 'in the league, got ' || coalesce(v_error, '');
  assert (select premium_ended_at from public.profiles where id = m[2]) is null, 'null while Premium';

  -- In a league and a tournament: one notification naming both, by name.
  update public.profiles set is_premium = false where id = m[2];
  assert (select premium_ended_at from public.profiles where id = m[2]) = now(), 'set when Premium ends';
  assert (select count(*) from public.notifications where profile_id = m[2] and type = 'premium_ended') = 1,
    'exactly one notification';
  assert (select (title, body) from public.notifications where profile_id = m[2] and type = 'premium_ended')
         = ('Premium ended'::text, 'Renew within 7 days to keep playing in S10 League, S10A Cup'::text),
    'it names both: ' || (select body from public.notifications where profile_id = m[2] and type = 'premium_ended');

  -- The store's path: the tier goes to basic.
  update public.profiles set premium_tier = 'basic' where id = m[3];
  assert (select premium_ended_at from public.profiles where id = m[3]) = now(), 'apply_premium_subscription''s path too';
  assert (select count(*) from public.notifications where profile_id = m[3] and type = 'premium_ended') = 1, 'told';

  -- In no Premium competition: the date, no notification.
  perform tests.make_premium(loner);
  update public.profiles set is_premium = false where id = loner;
  assert (select premium_ended_at from public.profiles where id = loner) = now(), 'set';
  assert not exists (select 1 from public.notifications where profile_id = loner and type = 'premium_ended'), 'not told';

  -- Renewed: cleared.
  perform tests.make_premium(m[2]);
  assert (select premium_ended_at from public.profiles where id = m[2]) is null, 'cleared when Premium comes back';

  -- 7. The grace.
  perform tests.pl_lapse(m[4], interval '6 days 23 hours');
  assert public.premium_eligible(m[4], now()), '6 days 23 hours after: still plays';
  perform tests.pl_lapse(m[4], interval '7 days 1 minute');
  assert not public.premium_eligible(m[4], now()), '7 days and a minute after: no';
  assert public.premium_eligible(m[1], now()), 'Premium plays';
  assert not public.premium_eligible(never, now()), 'never had Premium: no grace';
  assert (select premium_ended_at from public.profiles where id = never) is null, 'and no date';
end $$;

-- ---- 8. The tick before kickoff ------------------------------------------------------------------------------

do $$
declare
  cap_h uuid := tests.create_user('pl-8-cap-h@futty.test');
  cap_a uuid := tests.create_user('pl-8-cap-a@futty.test');
  lapsed uuid := tests.create_user('pl-8-lapsed@futty.test');
  t_h uuid := tests.s10_team('PL-8 Home', cap_h, array[lapsed]);
  t_a uuid := tests.s10_team('PL-8 Away', cap_a);
  v_season uuid := tests.s10_season(tests.s10_league(), array[t_h, t_a]);
  v_match uuid := tests.s10_schedule(tests.s10_fixture(v_season, t_h, t_a), now() + interval '2 days');
  v jsonb;
begin
  assert tests.pl_on(v_match, lapsed), 'on the match while Premium';

  -- In his grace: still on.
  perform tests.pl_lapse(lapsed, interval '6 days');
  v := public.competition_premium_tick(now());
  assert tests.pl_on(v_match, lapsed), 'still on in his grace';

  -- The grace runs out: off the match, still in the team.
  perform tests.pl_lapse(lapsed, interval '7 days 1 minute');
  v := public.competition_premium_tick(now());
  assert (v ->> 'resynced')::integer = 1, 'one match re-synced, got ' || v::text;
  assert not tests.pl_on(v_match, lapsed), 'off the match after 7 days';
  assert exists (select 1 from public.team_members where team_id = t_h and profile_id = lapsed), 'still in team_members';
  v := public.competition_premium_tick(now());
  assert (v ->> 'resynced')::integer = 0, 'nothing more to do, got ' || v::text;

  -- He renews: back on at the next sync.
  perform tests.make_premium(lapsed);
  v := public.competition_premium_tick(now());
  assert tests.pl_on(v_match, lapsed), 'back on after renewing';
end $$;

-- EFEK matches are never touched, before or at kickoff.
do $$
declare
  v_admin uuid := tests.s10a_admin('pl-8e-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin);
  v_teams uuid[] := tests.s10a_groups(v_admin, v_t);
  v_fixture uuid := tests.s10a_fixture(v_t, v_teams[1], v_teams[2]);
  v_match uuid := tests.s10a_time(v_admin, v_fixture, now() + interval '2 days');
  m uuid[] := tests.s10a_members(v_teams[1]);
  v jsonb;
begin
  -- One EFEK tournament runs at a time: section 3's ends first.
  update public.tournaments set status = 'finished' where efek;
  update public.tournaments set efek = true where id = v_t;
  perform tests.pl_lapse(m[2], interval '8 days');
  perform tests.pl_lapse(m[3], interval '8 days');
  v := public.competition_premium_tick(now());
  assert tests.pl_on(v_match, m[2]), 'an EFEK squad player stays on';
  perform tests.pl_kicked_off(v_match);
  v := public.competition_premium_tick(now());
  assert (select status from public.matches where id = v_match) = 'scheduled', 'no forfeit';
  assert not exists (select 1 from public.admin_alerts where kind = 'tournament_not_premium'
                     and details ->> 'match_id' = v_match::text), 'no alert';
end $$;

-- ---- 9. At kickoff: leagues ---------------------------------------------------------------------------------------

do $$
declare
  h uuid[] := array[tests.create_user('pl-9-h1@futty.test'), tests.create_user('pl-9-h2@futty.test'),
                    tests.create_user('pl-9-h3@futty.test'), tests.create_user('pl-9-h4@futty.test'),
                    tests.create_user('pl-9-h5@futty.test')];
  a uuid[] := array[tests.create_user('pl-9-a1@futty.test'), tests.create_user('pl-9-a2@futty.test'),
                    tests.create_user('pl-9-a3@futty.test'), tests.create_user('pl-9-a4@futty.test'),
                    tests.create_user('pl-9-a5@futty.test')];
  a_sub uuid := tests.create_user('pl-9-a-sub@futty.test');
  t_h uuid := tests.s10_team('PL-9 Short', h[1], h[2:5]);
  t_a uuid := tests.s10_team('PL-9 Deep', a[1], a[2:5]);
  v_season uuid := tests.s10_season(tests.s10_league(), array[t_h, t_a]);
  v_fixture uuid := tests.s10_fixture(v_season, t_h, t_a);
  v_match uuid := tests.s10_schedule(v_fixture, now() + interval '2 days');
  v_short text := (select side from public.match_sides where match_id = v_match and team_id = t_h);
  v jsonb;
begin
  perform tests.make_premium(a_sub);
  perform tests.join_team(t_a, a_sub, 'substitute');
  -- Each side loses a player past his grace: Home has 4 of 5, Away 5 with its sub.
  perform tests.pl_lapse(h[5], interval '8 days');
  perform tests.pl_lapse(a[5], interval '8 days');
  perform tests.pl_kicked_off(v_match);

  v := public.competition_premium_tick(now());
  assert (v ->> 'forfeited')::integer = 1, 'one forfeit, got ' || v::text;
  assert (select (status, forfeit_side, forfeit_reason, confirmed_via) from public.matches where id = v_match)
         = ('confirmed'::text, v_short, 'not_premium'::text, 'forfeit'::text), 'the short side forfeits; the sub filled in for the other';
  assert tests.notified(h[1], 'competition_not_premium') = 1 and tests.notified(a[1], 'competition_not_premium') = 1,
    'both captains are told';
  assert (select body from public.notifications where profile_id = a[1] and type = 'competition_not_premium')
         = 'PL-9 Short didn''t have 5 players with Premium at kickoff, so PL-9 Deep win by forfeit.',
    'the words: ' || (select body from public.notifications where profile_id = a[1] and type = 'competition_not_premium');

  -- The fixture takes it once the match is final, as any forfeit.
  update public.matches set levels_applied_at = now() where id = v_match;
  assert (select forfeit_result from public.league_fixtures where id = v_fixture)
         = case v_short when 'a' then 'home_forfeited' else 'away_forfeited' end, 'the table counts it';

  v := public.competition_premium_tick(now());
  assert (v ->> 'forfeited')::integer = 0, 'once only';
  assert tests.notified(h[1], 'competition_not_premium') = 1, 'told once';
end $$;

-- Both sides short in a league: nothing yet (the double loss isn't built).
-- Before premium_competition_from: nothing (the deploy guard).
do $$
declare
  cap_h uuid := tests.create_user('pl-9b-cap-h@futty.test');
  cap_a uuid := tests.create_user('pl-9b-cap-a@futty.test');
  t_h uuid := tests.s10_team('PL-9B Home', cap_h);
  t_a uuid := tests.s10_team('PL-9B Away', cap_a);
  t_old uuid := tests.s10_team('PL-9B Old', tests.create_user('pl-9b-cap-old@futty.test'));
  v_season uuid := tests.s10_season(tests.s10_league(), array[t_h, t_a, t_old]);
  v_both uuid := tests.s10_schedule(tests.s10_fixture(v_season, t_h, t_a), now() + interval '2 days');
  v_old uuid := tests.s10_schedule(tests.s10_fixture(v_season, t_h, t_old), now() + interval '3 days');
  v jsonb;
begin
  perform tests.pl_kicked_off(v_both);
  v := public.competition_premium_tick(now());
  assert (select status from public.matches where id = v_both) = 'scheduled', 'both short: no result';
  assert tests.notified(cap_h, 'competition_not_premium') = 0 and tests.notified(cap_a, 'competition_not_premium') = 0,
    'nobody told';

  update public.app_rules set premium_competition_from = now() - interval '1 hour';
  perform tests.pl_kicked_off(v_old, interval '2 hours');
  v := public.competition_premium_tick(now());
  assert (select status from public.matches where id = v_old) = 'scheduled', 'kicked off before the rule: nothing';
  assert (v ->> 'forfeited')::integer = 0, 'no forfeit, got ' || v::text;
end $$;

-- ---- 9. At kickoff: tournaments -------------------------------------------------------------------------------------

do $$
declare
  v_admin uuid := tests.s10a_admin('pl-9t-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin);
  v_teams uuid[] := tests.s10a_groups(v_admin, v_t);
  v_one uuid := tests.s10a_time(v_admin, tests.s10a_fixture(v_t, v_teams[1], v_teams[2]), now() + interval '2 days');
  v_both uuid := tests.s10a_time(v_admin, tests.s10a_fixture(v_t, v_teams[5], v_teams[6]), now() + interval '2 days');
  v_ok uuid := tests.s10a_time(v_admin, tests.s10a_fixture(v_t, v_teams[9], v_teams[10]), now() + interval '2 days');
  v_qf uuid;
  v jsonb;
begin
  perform tests.pl_lapse((tests.s10a_members(v_teams[1]))[2], interval '8 days');
  perform tests.pl_lapse((tests.s10a_members(v_teams[5]))[2], interval '8 days');
  perform tests.pl_lapse((tests.s10a_members(v_teams[6]))[2], interval '8 days');
  perform tests.pl_lapse((tests.s10a_members(v_teams[9]))[2], interval '3 days');
  perform tests.pl_kicked_off(v_one);
  perform tests.pl_kicked_off(v_both);
  perform tests.pl_kicked_off(v_ok);

  v := public.competition_premium_tick(now());
  assert (v ->> 'alerted')::integer = 2, 'two alerts, got ' || v::text;
  assert (select (status, forfeit_side) from public.matches where id = v_one) = ('scheduled'::text, null::text),
    'a group game: the result is left alone';
  assert (select details ->> 'stage' from public.admin_alerts
          where kind = 'tournament_not_premium' and details ->> 'match_id' = v_one::text) = 'group', 'the admin is alerted';
  assert tests.notified(tests.s10a_captain(v_teams[1]), 'competition_not_premium') = 1
         and tests.notified(tests.s10a_captain(v_teams[2]), 'competition_not_premium') = 1, 'both captains told';
  assert (select body from public.notifications
          where profile_id = tests.s10a_captain(v_teams[6]) and type = 'competition_not_premium')
         = 'Neither team had enough players with Premium at kickoff. The organiser will set the result.',
    'both short in a group game: the same, alerted';
  assert (select status from public.matches where id = v_ok) = 'scheduled'
         and not exists (select 1 from public.admin_alerts where details ->> 'match_id' = v_ok::text),
    'in his grace he counts: nothing';

  v := public.competition_premium_tick(now());
  assert (v ->> 'alerted')::integer = 0, 'one alert per match';

  -- A knockout game: the same. The admin sets every group result first,
  -- the alerted ones included.
  perform tests.make_premium((tests.s10a_members(v_teams[1]))[2]);
  perform tests.make_premium((tests.s10a_members(v_teams[5]))[2]);
  perform tests.make_premium((tests.s10a_members(v_teams[6]))[2]);
  perform tests.s10a_play_groups(v_admin, v_t);
  v_qf := tests.s10a_time(v_admin, tests.s10a_slot(v_t, 'QF1'), now() + interval '2 days');
  perform tests.pl_lapse((select ms.captain_profile_id from public.match_sides ms where ms.match_id = v_qf and ms.side = 'a'),
                         interval '8 days');
  perform tests.pl_kicked_off(v_qf);
  v := public.competition_premium_tick(now());
  assert (select (status, forfeit_side) from public.matches where id = v_qf) = ('scheduled'::text, null::text),
    'a knockout game: left alone';
  assert (select details ->> 'stage' from public.admin_alerts
          where kind = 'tournament_not_premium' and details ->> 'match_id' = v_qf::text) = 'qf',
    'the admin sets it with admin_set_result';
end $$;

-- ---- Grants --------------------------------------------------------------------------------------------------------------

do $$
declare
  p text;
begin
  foreach p in array array['team_in_premium_competition(uuid)', 'premium_eligible(uuid,timestamptz)',
                           'league_format_open(text)', 'premium_competition_names(uuid)',
                           'competition_premium_matches()', 'competition_side_players(uuid,text)',
                           'competition_premium_tick(timestamptz)'] loop
    assert not has_function_privilege('authenticated', 'public.' || p, 'execute'), p || ': not for players';
    assert not has_function_privilege('anon', 'public.' || p, 'execute'), p || ': not for anon';
    assert has_function_privilege('service_role', 'public.' || p, 'execute'), p || ': service_role';
  end loop;
  assert has_function_privilege('authenticated', 'public.competition_squad_not_premium(uuid,uuid)', 'execute'),
    'captains read the list';
  assert not has_function_privilege('anon', 'public.competition_squad_not_premium(uuid,uuid)', 'execute'), 'anon not';
end $$;

rollback;
