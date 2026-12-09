-- E1: the EFEK tournament's team sign-up and invites (migration match_e1_efek_signup).
--   1. tournaments.efek: only EFEK takes up to 7 subs and no team limit; every
--      other tournament still refuses a 3rd sub and a limit other than 16; one
--      EFEK tournament runs at a time; normal registration refuses EFEK.
--   2. efek_sign_up: a new team, its captain, a free kit colour (then the
--      least-used), the captain in the squad; refused when signed out, the name
--      is taken in any case and spacing, sign-up isn't open, or he's already in
--      an EFEK team.
--   3. Invites: 17 players plus open invites besides the captain; the 18th
--      accept completes the team and closes invites; starters then subs; a
--      second EFEK team refused; the captain hears each accept.
--   4. The team link: preview and accept as kind 'team' with no friend step;
--      full, already in an EFEK team, blocked, age pair, signed out.
--   5. Leave and remove free a place; leaving tells the captain, removing
--      tells only the removed player. Normal teams unchanged.
--   6. Decline and the pop-up: the EFEK marks.
--   7. Reads: the public list (captains as get_public_profile, deleted teams
--      dropped), the team page (captain and players only), the friends list.
--   8. Notice kinds and grants.
begin;

create function tests.e1_user(p_first text, p_age integer default 30)
returns uuid
language sql
as $$
  select tests.create_user(format('e1-%s-%s@futty.test', lower(p_first), left(gen_random_uuid()::text, 8)),
    jsonb_build_object(
      'date_of_birth', (tests.cyprus_today() - make_interval(years => p_age) - interval '1 day')::date,
      'full_name', p_first || ' Tester',
      'first_name', p_first,
      'username', 'e1' || replace(left(gen_random_uuid()::text, 12), '-', '')));
$$;

-- The EFEK tournament as Panos creates it: 11-a-side, up to 7 subs, no team
-- limit, no fee, no venue, no dates, sign-up open.
create function tests.e1_efek(p_admin uuid)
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

create function tests.e1_sign_up(p_as uuid, p_tournament uuid, p_name text)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  perform tests.act_as(p_as);
  v := public.efek_sign_up(p_tournament, p_name);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.e1_friends(p_a uuid, p_b uuid)
returns void
language sql
as $$
  insert into public.friendships (requester_id, addressee_id, status, accepted_at)
  values (p_a, p_b, 'accepted', now());
$$;

create function tests.e1_invite(p_captain uuid, p_team uuid, p_player uuid)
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

create function tests.e1_accept(p_as uuid, p_invite uuid)
returns void
language plpgsql
as $$
begin
  perform tests.act_as(p_as);
  perform public.accept_invite(p_invite);
  perform tests.act_as_postgres();
end;
$$;

-- Runs p_sql as p_as and returns its jsonb.
create function tests.e1_json(p_as uuid, p_sql text)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_as);
  execute p_sql into v;
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.e1_link(p_as uuid, p_team uuid)
returns text
language plpgsql
as $$
declare
  v text;
begin
  perform tests.act_as(p_as);
  v := public.my_team_invite_link(p_team);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.e1_notices(p_profile uuid, p_type text)
returns integer
language sql
as $$
  select count(*)::integer from public.notifications n where n.profile_id = p_profile and n.type = p_type;
$$;

create table tests.e1 (key text primary key, id uuid);
grant all on tests.e1 to anon, authenticated, service_role;

-- ---- 1. The tournaments change -------------------------------------------------------------------
do $$
declare
  admin uuid := tests.s10a_admin('e1-admin@futty.test');
  normal uuid := tests.s10a_tournament(admin);
  cup uuid;
begin
  insert into tests.e1 values ('admin', admin);

  -- Every other tournament keeps its rules: at most 2 subs, max_teams 16.
  assert tests.error_of(format('update public.tournaments set squad_subs = 3 where id = %L', normal))
         like '%tournaments_squad_subs_check%', 'a normal tournament still refuses a 3rd sub';
  assert tests.error_of(format('update public.tournaments set max_teams = null where id = %L', normal))
         like '%tournaments_max_teams_check%', 'a normal tournament still needs 16 teams';
  assert tests.error_of(format('update public.tournaments set max_teams = 8 where id = %L', normal))
         like '%tournaments_max_teams_check%', 'and refuses another limit';
  assert tests.error_as(admin, format('select public.admin_update_tournament(%L, ''{"squadSubs": 3}'')', normal))
         = 'invalid_tournament', 'the admin screen: a 3rd sub refused';
  assert tests.error_as(admin, format('select public.admin_update_tournament(%L, ''{"maxTeams": null}'')', normal))
         = 'unsupported_structure', 'the admin screen: no limit refused';
  assert tests.error_as(admin, '
    select public.admin_create_tournament(''{"name": "Cup", "area": "Limassol", "format": "5-a-side", "maxTeams": null,
      "entryFeeCents": 0, "matchMinutes": 50}'')') = 'unsupported_structure', 'a new normal tournament: still 16';
  assert tests.error_as(admin, '
    select public.admin_create_tournament(''{"name": "Cup", "area": "Limassol", "format": "5-a-side", "maxTeams": 16,
      "squadSubs": 7, "entryFeeCents": 0, "matchMinutes": 50}'')') = 'invalid_tournament', 'and still 2 subs';
  -- An update can't make a tournament EFEK.
  perform tests.act_as(admin);
  perform public.admin_update_tournament(normal, '{"efek": true}');
  perform tests.act_as_postgres();
  assert not (select t.efek from public.tournaments t where t.id = normal), 'EFEK is chosen at creation only';

  -- EFEK: 7 subs, no limit.
  cup := tests.e1_efek(admin);
  insert into tests.e1 values ('efek', cup);
  assert (select t.efek and t.squad_subs = 7 and t.max_teams is null and t.entry_fee_cents = 0 and t.status = 'registration'
          from public.tournaments t where t.id = cup), 'EFEK: 7 subs, no team limit, no fee, open';
  assert tests.error_of(format('update public.tournaments set squad_subs = 8 where id = %L', cup))
         like '%tournaments_squad_subs_check%', 'EFEK: never an 8th sub';
  assert tests.error_as(admin, format('select public.admin_update_tournament(%L, ''{"maxTeams": 8}'')', cup))
         = 'unsupported_structure', 'EFEK: a limit is 16 or none';
  perform tests.act_as(admin);
  perform public.admin_update_tournament(cup, '{"maxTeams": 16}');
  assert (select t.max_teams from public.tournaments t where t.id = cup) = 16, 'EFEK: the edit screen sets a limit';
  perform public.admin_update_tournament(cup, '{"maxTeams": null, "efek": false}');
  perform tests.act_as_postgres();
  assert (select t.max_teams is null and t.efek from public.tournaments t where t.id = cup), 'and takes it away; still EFEK';

  -- One EFEK tournament at a time.
  assert tests.error_as(admin, '
    select public.admin_create_tournament(''{"name": "EFEK 2", "area": "UK", "format": "11-a-side", "maxTeams": null,
      "squadSubs": 7, "entryFeeCents": 0, "matchMinutes": 60, "efek": true}'')') = 'efek_running', 'one EFEK at a time';

  -- Normal registration refuses EFEK.
  assert tests.error_of(format(
    'select public.register_team_for_tournament(%L, %L, ''kitRed'', ''{}'')', cup, gen_random_uuid())) is not null,
    'no user: refused';
  perform tests.act_as(admin);
  insert into tests.e1 select 'admin_team', (public.create_my_team('E1 Admin Team', null, 'kitRed', 5, 0, '{}')).id;
  perform tests.act_as_postgres();
  assert tests.error_as(admin, format('select public.register_team_for_tournament(%L, %L, ''kitRed'', array[%L]::uuid[])',
           cup, (select id from tests.e1 where key = 'admin_team'), admin)) = 'efek_sign_up_only',
    'EFEK teams sign up through efek_sign_up only';
end $$;

-- ---- 2. efek_sign_up ---------------------------------------------------------------------------
do $$
declare
  cup uuid := (select id from tests.e1 where key = 'efek');
  captain uuid := tests.e1_user('Panos');
  other uuid := tests.e1_user('Alexis');
  team uuid;
  t public.teams;
  v_error text;
begin
  insert into tests.e1 values ('captain', captain);

  perform tests.act_as_anon();
  v_error := tests.error_of(format('select public.efek_sign_up(%L, ''Soton FC'')', cup));
  perform tests.act_as_postgres();
  assert v_error is not null, 'signed out: refused, got ' || coalesce(v_error, 'nothing');

  team := tests.e1_sign_up(captain, cup, '  Soton   FC ');
  insert into tests.e1 values ('team', team);
  select * into t from public.teams where id = team;
  assert t.name = 'Soton   FC', 'the name is trimmed, got ' || t.name;
  assert t.roster_size = 18 and t.substitute_slots = 0, '18 in all, captain included';
  assert (select role from public.team_members where team_id = team and profile_id = captain) = 'captain', 'he captains it';
  assert (select tt.kit_colour = 'kitRed' and tt.place = 'spot' and tt.registered_by = captain
          from public.tournament_teams tt where tt.tournament_id = cup and tt.team_id = team), 'registered, the first free kit';
  assert t.kit_colour = 'kitRed', 'the team''s own kit too';
  assert (select s.role from public.tournament_squads s where s.tournament_id = cup and s.profile_id = captain) = 'starter',
    'the captain is in the squad';
  assert exists (select 1 from public.tournament_squad_changes c
                 where c.tournament_id = cup and c.profile_id = captain and c.change = 'added'), 'logged';

  -- The name rule: once in all of Futty, case and spacing ignored.
  assert tests.error_as(other, format('select public.efek_sign_up(%L, ''soton fc'')', cup)) = 'team_name_taken',
    'taken in another case';
  assert tests.error_as(other, format('select public.efek_sign_up(%L, '' SOTON  FC'')', cup)) = 'team_name_taken',
    'taken with other spacing';
  assert tests.error_as(other, format('select public.efek_sign_up(%L, ''E1 Admin Team'')', cup)) = 'team_name_taken',
    'taken by a normal team';
  assert tests.error_as(other, format('select public.efek_sign_up(%L, ''  '')', cup)) = 'name_required', 'a name';

  -- One EFEK team each.
  assert tests.error_as(captain, format('select public.efek_sign_up(%L, ''Soton B'')', cup)) = 'already_in_efek_team',
    'already in an EFEK team';

  -- Only while sign-up is open.
  update public.tournaments set status = 'coming_soon' where id = cup;
  assert tests.error_as(other, format('select public.efek_sign_up(%L, ''Warwick Spartans'')', cup)) = 'registration_closed',
    'not open';
  update public.tournaments set status = 'registration' where id = cup;
  assert tests.error_as(other, format('select public.efek_sign_up(%L, ''Warwick Spartans'')',
           (select id from public.tournaments where not tournaments.efek limit 1))) = 'tournament_not_found', 'not EFEK';
  assert not exists (select 1 from public.teams where name = 'Warwick Spartans'), 'all or nothing: no team was made';

  -- Kit colours: free ones in the list's order, then the least-used.
  for i in 2 .. 8 loop
    perform tests.e1_sign_up(tests.e1_user('Cap' || i), cup, 'E1 Kit ' || i);
  end loop;
  assert (select array_agg(tt.kit_colour order by tt.registered_at) from public.tournament_teams tt where tt.tournament_id = cup)
         = array['kitRed', 'kitBlue', 'kitSky', 'kitGreen', 'kitYellow', 'kitOrange', 'kitBlack', 'kitWhite'],
    'the 8 colours in order';
  team := tests.e1_sign_up(tests.e1_user('Cap9'), cup, 'E1 Kit 9');
  assert (select kit_colour from public.tournament_teams where tournament_id = cup and team_id = team) = 'kitRed',
    'all used: the least-used, ties in the list''s order';
  team := tests.e1_sign_up(tests.e1_user('Cap10'), cup, 'E1 Kit 10');
  assert (select kit_colour from public.tournament_teams where tournament_id = cup and team_id = team) = 'kitBlue',
    'then the next least-used';
end $$;

-- ---- 3. Invites and the limit ------------------------------------------------------------------
do $$
declare
  cup uuid := (select id from tests.e1 where key = 'efek');
  captain uuid := (select id from tests.e1 where key = 'captain');
  team uuid := (select id from tests.e1 where key = 'team');
  players uuid[] := '{}';
  inv uuid[] := '{}';
  extra uuid := tests.e1_user('Extra');
  rival uuid := tests.e1_user('Rival');
  rival_team uuid;
  n public.notifications;
  v jsonb;
begin
  for i in 1 .. 17 loop
    players := players || tests.e1_user('P' || i);
    inv := inv || tests.e1_invite(captain, team, players[i]);
  end loop;
  insert into tests.e1 select 'p' || i, players[i] from generate_series(1, 17) i;
  assert (select data ->> 'tournamentId' from public.notifications
          where profile_id = players[1] and type = 'team_invite') = cup::text, 'the invite is marked EFEK';
  -- 17 players plus open invites besides the captain.
  assert tests.error_as(captain, format('select public.invite_team_member(%L, %L)', team, extra)) = 'team_full',
    'an 18th open invite refused';
  assert tests.error_as(players[1], format('select public.invite_team_member(%L, %L)', team, extra)) = 'not_captain',
    'only the captain invites';

  for i in 1 .. 16 loop
    perform tests.e1_accept(players[i], inv[i]);
  end loop;
  assert (select count(*) from public.tournament_squads where tournament_id = cup and team_id = team) = 17,
    'every accept is in the squad at once';
  assert (select count(*) from public.tournament_squads where tournament_id = cup and team_id = team and role = 'starter') = 11,
    'the first 11 are starters';
  assert (select role from public.tournament_squads where tournament_id = cup and profile_id = players[11]) = 'sub',
    'then subs';
  assert tests.e1_notices(captain, 'team_invite_accepted') = 16, 'the captain hears each accept';
  select * into n from public.notifications where profile_id = captain and type = 'team_invite_accepted'
    and data ->> 'profileId' = players[1]::text;
  assert n.body = 'P1 accepted your invite to Soton   FC.', 'the accept line, got ' || n.body;
  assert n.data ->> 'firstName' = 'P1' and n.data ->> 'teamName' = 'Soton   FC' and n.data ->> 'tournamentId' = cup::text,
    'the app''s words come from the data, got ' || n.data::text;
  assert n.data ->> 'words' = 'values', 'N4c-1b: the words are built from firstName and teamName, got ' || n.data::text;

  v := tests.e1_json(captain, format('select public.efek_my_team(%L)', team));
  assert (v ->> 'accepted')::integer = 17 and (v ->> 'waiting')::integer = 1 and not (v ->> 'complete')::boolean,
    '17 of 18, one waiting, got ' || v::text;

  -- The 18th accept completes the team and closes invites.
  perform tests.e1_accept(players[17], inv[17]);
  v := tests.e1_json(captain, format('select public.efek_my_team(%L)', team));
  assert (v ->> 'accepted')::integer = 18 and (v ->> 'waiting')::integer = 0 and (v ->> 'complete')::boolean
         and (v ->> 'minPlayers')::integer = 11 and (v ->> 'maxPlayers')::integer = 18, 'Team completed, got ' || v::text;
  assert tests.error_as(captain, format('select public.invite_team_member(%L, %L)', team, extra)) = 'team_full',
    'no more invites';

  -- A second EFEK team is refused, sending and accepting.
  rival_team := tests.e1_sign_up(rival, cup, 'Warwick Spartans');
  insert into tests.e1 values ('rival', rival), ('rival_team', rival_team), ('extra', extra);
  assert tests.error_as(rival, format('select public.invite_team_member(%L, %L)', rival_team, players[1]))
         = 'already_in_efek_team', 'sending to a player in an EFEK team';
  inv := array[tests.e1_invite(rival, rival_team, extra)];
  perform tests.e1_sign_up(extra, cup, 'Extra United');
  assert tests.error_as(extra, format('select public.accept_invite(%L)', inv[1])) = 'already_in_efek_team',
    'accepting while in another EFEK team';
  assert (select status from public.invites where id = inv[1]) = 'pending', 'nothing changed';
end $$;

-- ---- 4. The team link --------------------------------------------------------------------------
do $$
declare
  cup uuid := (select id from tests.e1 where key = 'efek');
  rival uuid := (select id from tests.e1 where key = 'rival');
  rival_team uuid := (select id from tests.e1 where key = 'rival_team');
  full_captain uuid := (select id from tests.e1 where key = 'captain');
  full_team uuid := (select id from tests.e1 where key = 'team');
  me uuid := tests.e1_user('Andreas');
  member uuid := (select id from tests.e1 where key = 'p1');
  minor uuid := tests.e1_user('Kid', 15);
  v_code text;
  v jsonb;
  v_error text;
begin
  assert tests.error_as(me, format('select public.my_team_invite_link(%L)', rival_team)) = 'not_captain',
    'only the captain has the team link';
  assert tests.error_as(rival, format('select public.my_team_invite_link(%L)',
           (select id from tests.e1 where key = 'admin_team'))) = 'not_captain', 'not his team';
  v_code := tests.e1_link(rival, rival_team);
  assert tests.e1_link(rival, rival_team) = v_code, 'one link per captain and team';
  perform tests.act_as(rival);
  assert public.my_invite_link() <> v_code, 'his plain link is another';
  perform tests.act_as_postgres();

  -- Signed out: nothing is read (the app keeps the link through sign-up).
  perform tests.act_as_anon();
  v_error := tests.error_of(format('select public.preview_invite_link(%L)', v_code));
  perform tests.act_as_postgres();
  assert v_error is not null, 'signed out: refused';

  v := tests.e1_json(me, format('select public.preview_invite_link(%L)', v_code));
  assert v ->> 'kind' = 'team' and v -> 'team' ->> 'id' = rival_team::text and v -> 'team' ->> 'name' = 'Warwick Spartans'
         and v -> 'team' ->> 'tournamentName' = 'EFEK tournament' and v -> 'owner' ->> 'firstName' = 'Rival',
    'preview: Join Warwick Spartans?, got ' || v::text;
  assert not exists (select 1 from public.team_members where team_id = rival_team and profile_id = me), 'preview changes nothing';

  v := tests.e1_json(me, format('select public.accept_invite_link(%L)', v_code));
  assert v = jsonb_build_object('kind', 'team', 'teamId', rival_team), 'accept: kind team, got ' || v::text;
  assert exists (select 1 from public.team_members where team_id = rival_team and profile_id = me and role = 'player'),
    'in the team';
  assert exists (select 1 from public.tournament_squads where tournament_id = cup and team_id = rival_team and profile_id = me),
    'and the squad';
  assert not exists (select 1 from public.friendships f where me in (f.requester_id, f.addressee_id)),
    'no friend step';
  assert tests.e1_notices(rival, 'team_invite_accepted') = 1, 'the captain is told';
  assert tests.e1_json(me, format('select public.preview_invite_link(%L)', v_code)) = '{"error": "already_on_team"}',
    'opened again: already on the team';

  -- A player already in an EFEK team, and a full team.
  assert tests.e1_json(member, format('select public.preview_invite_link(%L)', v_code))
         = '{"error": "already_in_efek_team"}', 'in another EFEK team: refused';
  assert tests.error_as(member, format('select public.accept_invite_link(%L)', v_code)) = 'already_in_efek_team', 'accept too';
  v_code := tests.e1_link(full_captain, full_team);
  assert tests.e1_json(me, format('select public.preview_invite_link(%L)', v_code)) = '{"error": "already_in_efek_team"}',
    'his own EFEK team first';
  v := tests.e1_json(tests.e1_user('Late'), format('select public.preview_invite_link(%L)', v_code));
  assert v = '{"error": "team_full"}', 'a full team: This team is full., got ' || v::text;

  -- The link counts against the limit: open invites fill the places.
  v_code := tests.e1_link(rival, rival_team);
  for i in 1 .. 15 loop  -- plus Extra's invite from section 3
    perform tests.e1_invite(rival, rival_team, tests.e1_user('W' || i));
  end loop;
  assert tests.error_as(tests.e1_user('Late2'), format('select public.accept_invite_link(%L)', v_code)) = 'team_full',
    '2 players plus 16 open invites: the link adds nobody';
  update public.invites set status = 'cancelled' where team_id = rival_team and status = 'pending';

  -- Blocks, an adult-minor pair, a deleted captain.
  insert into public.blocked_users (blocker_id, blocked_id) values (rival, (select id from tests.e1 where key = 'p2'));
  v := tests.e1_json(tests.e1_user('Free'), format('select public.preview_invite_link(%L)', v_code));
  assert v ->> 'kind' = 'team', 'a free player can open it';
  delete from public.team_members where team_id = full_team and profile_id = (select id from tests.e1 where key = 'p2');
  delete from public.tournament_squads where team_id = full_team and profile_id = (select id from tests.e1 where key = 'p2');
  assert tests.e1_json((select id from tests.e1 where key = 'p2'), format('select public.preview_invite_link(%L)', v_code))
         = '{"error": "blocked"}', 'blocked: refused, names nobody';
  assert tests.e1_json(minor, format('select public.preview_invite_link(%L)', v_code)) = '{"error": "age_pair_refused"}',
    'a minor and an adult captain: refused';
  update auth.users set deleted_at = now() where id = rival;
  v := tests.e1_json(tests.e1_user('Free2'), format('select public.preview_invite_link(%L)', v_code));
  assert v = '{"error": "link_not_found"}', 'a deleted captain''s link, got ' || v::text;
  update auth.users set deleted_at = null where id = rival;
end $$;

-- ---- 5. Leave and remove -----------------------------------------------------------------------
do $$
declare
  cup uuid := (select id from tests.e1 where key = 'efek');
  captain uuid := (select id from tests.e1 where key = 'captain');
  team uuid := (select id from tests.e1 where key = 'team');
  p1 uuid := (select id from tests.e1 where key = 'p1');
  p3 uuid := (select id from tests.e1 where key = 'p3');
  p11 uuid := (select id from tests.e1 where key = 'p11');
  n public.notifications;
  normal_captain uuid := tests.e1_user('Normal');
  normal_player uuid := tests.e1_user('NormalP');
  normal_team uuid;
begin
  -- p2 was taken out above: 17 in the team. A starter leaves.
  assert (select role from public.tournament_squads where tournament_id = cup and profile_id = p11) = 'sub', 'p11 a sub';
  perform tests.act_as(p1);
  perform public.leave_team(team);
  perform tests.act_as_postgres();
  assert not exists (select 1 from public.team_members where team_id = team and profile_id = p1), 'out of the team';
  assert not exists (select 1 from public.tournament_squads where tournament_id = cup and profile_id = p1), 'and the squad';
  assert exists (select 1 from public.tournament_squad_changes where profile_id = p1 and change = 'removed'), 'logged';
  assert (select role from public.tournament_squads where tournament_id = cup and profile_id = p11) = 'starter',
    'the first sub is a starter now';
  select * into n from public.notifications where profile_id = captain and type = 'team_player_left';
  assert n.body = 'P1 left Soton   FC. Invite another player.' and n.data ->> 'firstName' = 'P1',
    'the captain is told, got ' || coalesce(n.body, 'nothing');
  assert n.data ->> 'words' = 'values' and n.data ->> 'teamName' = 'Soton   FC', 'N4c-1b: the marker, got ' || n.data::text;
  -- His place is free: the captain can invite him again.
  assert tests.error_as(captain, format('select public.invite_team_member(%L, %L)', team, p1)) is null, 'a free place again';

  -- Removed: out of team and squad; only he is told.
  perform tests.act_as(captain);
  perform public.remove_team_member(team, p3);
  perform tests.act_as_postgres();
  assert not exists (select 1 from public.tournament_squads where tournament_id = cup and profile_id = p3), 'out of the squad';
  assert tests.e1_notices(p3, 'team_member_removed') = 1, 'the removed player is told';
  assert tests.e1_notices(captain, 'team_player_left') = 1, 'the captain isn''t told of his own removal';
  assert tests.error_as(p3, format('select public.remove_team_member(%L, %L)', team, captain)) = 'not_captain',
    'only the captain removes';
  assert tests.error_as(captain, format('select public.leave_team(%L)', team)) = 'captain_must_pass',
    'the captain can''t just leave';

  -- A normal team: exactly as before (no squad, no notice).
  perform tests.act_as(normal_captain);
  normal_team := (public.create_my_team('E1 Normal FC', null, 'kitRed', 5, 0, '{}')).id;
  perform tests.act_as_postgres();
  perform tests.e1_accept(normal_player, tests.e1_invite(normal_captain, normal_team, normal_player));
  assert tests.e1_notices(normal_captain, 'team_invite_accepted') = 0, 'a normal accept: no new notice';
  assert (select data ? 'tournamentId' from public.notifications
          where profile_id = normal_player and type = 'team_invite') = false, 'a normal invite: no EFEK mark';
  perform tests.act_as(normal_player);
  perform public.leave_team(normal_team);
  perform tests.act_as_postgres();
  assert tests.e1_notices(normal_captain, 'team_player_left') = 0, 'a normal leave: no new notice';
end $$;

-- ---- 6. Decline and the pop-up -----------------------------------------------------------------
do $$
declare
  cup uuid := (select id from tests.e1 where key = 'efek');
  captain uuid := (select id from tests.e1 where key = 'captain');
  team uuid := (select id from tests.e1 where key = 'team');
  me uuid := tests.e1_user('Thanos');
  normal_captain uuid := tests.e1_user('Norm');
  normal_team uuid;
  i_efek uuid;
  i_normal uuid;
  v jsonb;
  n public.notifications;
begin
  i_efek := tests.e1_invite(captain, team, me);
  perform tests.act_as(normal_captain);
  normal_team := (public.create_my_team('E1 Plain FC', null, 'kitRed', 5, 0, '{}')).id;
  perform tests.act_as_postgres();
  i_normal := tests.e1_invite(normal_captain, normal_team, me);

  v := tests.e1_json(me, 'select public.my_waiting_invites()');
  assert (select x -> 'team' ->> 'tournamentName' from jsonb_array_elements(v) x where x ->> 'inviteId' = i_efek::text)
         = 'EFEK tournament', 'the pop-up has the tournament, got ' || v::text;
  assert (select x -> 'team' -> 'tournamentName' from jsonb_array_elements(v) x where x ->> 'inviteId' = i_normal::text)
         = 'null'::jsonb, 'a normal team: none';

  perform tests.act_as(me);
  perform public.decline_invite(i_efek);
  perform public.decline_invite(i_normal);
  perform tests.act_as_postgres();
  select * into n from public.notifications where profile_id = captain and type = 'team_invite_declined';
  assert n.data ->> 'tournamentId' = cup::text and n.data ->> 'profileId' = me::text and n.data ->> 'teamId' = team::text,
    'an EFEK decline: Resend has what it needs, got ' || n.data::text;
  select * into n from public.notifications where profile_id = normal_captain and type = 'team_invite_declined';
  assert not n.data ? 'tournamentId', 'a normal decline: unchanged';
  -- Resend: a new invite to the same player.
  assert tests.error_as(captain, format('select public.invite_team_member(%L, %L)', team, me)) is null, 'Resend';
end $$;

-- ---- 7. Reads ----------------------------------------------------------------------------------
do $$
declare
  cup uuid := (select id from tests.e1 where key = 'efek');
  captain uuid := (select id from tests.e1 where key = 'captain');
  team uuid := (select id from tests.e1 where key = 'team');
  rival uuid := (select id from tests.e1 where key = 'rival');
  p4 uuid := (select id from tests.e1 where key = 'p4');
  outsider uuid := tests.e1_user('Outsider');
  kid_captain uuid := tests.e1_user('Kiddo', 15);
  kid_team uuid;
  friend_free uuid := tests.e1_user('Christos');
  friend_invited uuid := tests.e1_user('Giorgos');
  friend_blocked uuid := tests.e1_user('Blocked');
  v jsonb;
  t jsonb;
  v_error text;
begin
  v := tests.e1_json(outsider, 'select public.efek_tournament()');
  assert v ->> 'id' = cup::text and (v ->> 'comingSoon')::boolean and (v ->> 'signUpOpen')::boolean
         and (v ->> 'minPlayers')::integer = 11 and (v ->> 'maxPlayers')::integer = 18 and v -> 'myTeamId' = 'null'::jsonb,
    'the card, got ' || (v - 'teams')::text;
  select x into t from jsonb_array_elements(v -> 'teams') x where x ->> 'id' = team::text;
  assert t ->> 'name' = 'Soton   FC' and t ->> 'captainName' = 'Panos Tester' and t ->> 'kitColour' = 'kitRed'
         and (t ->> 'accepted')::integer = 15 and (t ->> 'maxPlayers')::integer = 18, 'a team row, got ' || t::text;
  assert (tests.e1_json(p4, 'select public.efek_tournament()')) ->> 'myTeamId' = team::text, 'my team';

  -- A minor captain: an adult sees nobody, as get_public_profile.
  kid_team := tests.e1_sign_up(kid_captain, cup, 'E1 Kids');
  v := tests.e1_json(outsider, 'select public.efek_tournament()');
  assert (select x -> 'captainName' from jsonb_array_elements(v -> 'teams') x where x ->> 'id' = kid_team::text) = 'null'::jsonb,
    'a hidden minor captain is named nobody';
  -- A block: nobody either.
  insert into public.blocked_users (blocker_id, blocked_id) values (outsider, captain);
  v := tests.e1_json(outsider, 'select public.efek_tournament()');
  assert (select x -> 'captainName' from jsonb_array_elements(v -> 'teams') x where x ->> 'id' = team::text) = 'null'::jsonb,
    'blocked: nobody';
  delete from public.blocked_users where blocker_id = outsider;
  -- A deleted team drops out.
  update public.teams set deleted_at = now() where id = kid_team;
  v := tests.e1_json(outsider, 'select public.efek_tournament()');
  assert not exists (select 1 from jsonb_array_elements(v -> 'teams') x where x ->> 'id' = kid_team::text), 'deleted: gone';

  perform tests.act_as_anon();
  v_error := tests.error_of('select public.efek_tournament()');
  perform tests.act_as_postgres();
  assert v_error is not null, 'signed out: refused';

  -- The team page: its captain and players only.
  v := tests.e1_json(p4, format('select public.efek_my_team(%L)', team));
  assert not (v ->> 'isCaptain')::boolean and v -> 'team' ->> 'name' = 'Soton   FC'
         and (v -> 'players' -> 0 ->> 'isCaptain')::boolean and v -> 'players' -> 0 ->> 'name' = 'Panos Tester',
    'a player sees it, the captain first, got ' || (v - 'players')::text;
  assert (v ->> 'accepted')::integer = jsonb_array_length(v -> 'players'), 'every player listed';
  assert tests.error_as(outsider, format('select public.efek_my_team(%L)', team)) = 'not_found', 'an outsider: not_found';
  assert tests.error_as(rival, format('select public.efek_my_team(%L)', team)) = 'not_found', 'another captain: not_found';

  -- The friends list: Invite, Invited, In a team.
  perform tests.e1_friends(captain, friend_free);
  perform tests.e1_friends(friend_invited, captain);
  perform tests.e1_friends(captain, rival);
  perform tests.e1_friends(captain, friend_blocked);
  insert into public.blocked_users (blocker_id, blocked_id) values (friend_blocked, captain);
  perform tests.e1_invite(captain, team, friend_invited);
  v := tests.e1_json(captain, format('select public.efek_invite_friends(%L)', team));
  assert (select x ->> 'state' from jsonb_array_elements(v) x where x ->> 'id' = friend_free::text) = 'invite', 'Invite';
  assert (select x ->> 'state' from jsonb_array_elements(v) x where x ->> 'id' = friend_invited::text) = 'invited', 'Invited';
  assert (select x ->> 'state' from jsonb_array_elements(v) x where x ->> 'id' = rival::text) = 'in_team', 'In a team';
  assert not exists (select 1 from jsonb_array_elements(v) x where x ->> 'id' = friend_blocked::text), 'blocked: not listed';
  assert not exists (select 1 from jsonb_array_elements(v) x where x ? 'teamName'), 'no team names';
  assert tests.error_as(p4, format('select public.efek_invite_friends(%L)', team)) = 'not_found', 'a player: not_found';
end $$;

-- ---- 8. Notice kinds and grants ------------------------------------------------------------------
do $$
begin
  assert (select count(*) from public.notification_types
          where type in ('team_invite_accepted', 'team_player_left') and not always_sent and default_enabled) = 2,
    'both new kinds are on by default and can be turned off';
  assert not has_function_privilege('anon', 'public.efek_sign_up(uuid, text)', 'execute'), 'anon: sign up';
  assert not has_function_privilege('anon', 'public.efek_tournament()', 'execute'), 'anon: card';
  assert not has_function_privilege('anon', 'public.efek_my_team(uuid)', 'execute'), 'anon: team';
  assert not has_function_privilege('anon', 'public.efek_invite_friends(uuid)', 'execute'), 'anon: friends';
  assert not has_function_privilege('anon', 'public.my_team_invite_link(uuid)', 'execute'), 'anon: link';
  assert has_function_privilege('authenticated', 'public.efek_sign_up(uuid, text)', 'execute'), 'authenticated: sign up';
  assert has_function_privilege('authenticated', 'public.my_team_invite_link(uuid)', 'execute'), 'authenticated: link';
  assert not has_function_privilege('authenticated', 'public.efek_squad_add(uuid, uuid, uuid, uuid)', 'execute'), 'internal: add';
  assert not has_function_privilege('authenticated', 'public.efek_squad_remove(uuid, uuid, uuid, uuid)', 'execute'),
    'internal: remove';
  assert not has_function_privilege('authenticated', 'public.efek_tell_captain(uuid, uuid, text)', 'execute'),
    'internal: notices';
  assert not has_function_privilege('authenticated', 'public.efek_team_tournament(uuid)', 'execute'), 'internal: tournament';
  assert not has_function_privilege('authenticated', 'public.invite_link_checked(text)', 'execute'), 'internal: checks';
end $$;

rollback;
