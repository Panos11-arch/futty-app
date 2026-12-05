-- R4e (decided by Panos on 4 December): team names and no manual season start.
--
-- (a) A team name exists once in all of Futty. Two names are the same when
--     their team_name_key is: trimmed, runs of white space made one space,
--     lower case ("Latsia FC", "latsia fc" and "Latsia  FC" are one name),
--     Greek and Latin accents dropped, final sigma read as sigma, and Greek
--     letters that look like Latin ones read as those (Anghelo and Panos,
--     5 December: "Λατσιά" = "Λατσια", "λευκωσιασ" = "λευκωσιας",
--     "Café FC" = "Cafe FC", "ΑΕΚ" = "AEK"). The app folds names the same
--     way for its suggestions (teamNameKey in components/match/league-sections.tsx).
--     A deleted team (deleted_at set) frees its name.
--     create_team and create_my_team refuse a taken name with
--     team_name_taken; check_team_name lets the app say so while typing. No
--     other app-callable function creates or renames a team.
--     There is deliberately no unique index: staging already has duplicate
--     names from testing, and many SQL tests insert teams directly. The rule
--     applies to every team created or renamed from now on, through
--     assert_team_name_free, which takes an advisory lock on the name so two
--     people creating the same name at once can't both succeed.
-- (c) Seasons start automatically, never by hand: start_league_season is
--     service_role only. A full sign-up still starts the season
--     (register_team_for_league calls the internal league_start_season, not
--     start_league_season).
--
-- Recreated word for word, adding only the name check after name_required:
-- create_team(text, text, integer, integer) (20261108230317_baseline.sql) and
-- create_my_team (20261127140000_match_s20a_teams.sql). The two-argument
-- create_team(text, text) is dropped (Panos, 5 December): nothing calls it, and
-- it could not be called anyway, since the four-argument one with defaults
-- made every two-argument call ambiguous. start_league_season
-- (20261126230000_match_s10_league_seasons.sql) skips its captain check for
-- service_role, the only role that can call it now.

-- ---- Team names ---------------------------------------------------------------------------

create or replace function public.team_name_key(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- In this order (Panos, 5 December):
  -- 1. NFC, so an accent typed as a separate combining mark folds too; white
  --    space runs as one space, trimmed; then lower().
  -- 2. Greek accents (tonos, dialytika) and Latin accents dropped, final sigma
  --    as sigma. Upper-case accented Greek letters are listed as well, so the
  --    key never depends on how lower() treats them.
  -- 3. Greek letters that look like Latin ones become those: "Ά" -> "ά" -> "α" -> "a".
  -- λ, σ, π, γ and the other Greek letters stay, so "Λατσια FC" and
  -- "Latsia FC" are different names.
  select translate(
    translate(
      lower(btrim(regexp_replace(normalize(p_name, NFC), '\s+', ' ', 'g'))),
      'άέήίόύώΐΰϊϋΆΈΉΊΌΎΏΪΫàáâäãåèéêëìíîïòóôöõùúûüñçς',
      'αεηιουωιυιυαεηιουωιυaaaaaaeeeeiiiiooooouuuuncσ'
    ),
    'αβεζηικμνορτυχ',
    'abezhikmnoptyx'
  );
$$;

comment on function public.team_name_key(text) is
  'R4e: the form of a team name two teams may not share: trimmed, white space runs as one space, lower case, Greek and Latin accents dropped, final sigma as sigma, Greek look-alike letters as Latin.';

-- Internal: raises team_name_taken when a live team other than p_except_team
-- has the same key. Holds a transaction lock on the key, so a concurrent
-- create of the same name waits and then sees this one.
create or replace function public.assert_team_name_free(p_name text, p_except_team uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := public.team_name_key(p_name);
begin
  perform pg_advisory_xact_lock(hashtext('team_name:' || v_key));
  if exists (
    select 1 from public.teams t
    where t.deleted_at is null
      and t.id is distinct from p_except_team
      and public.team_name_key(t.name) = v_key
  ) then
    raise exception 'team_name_taken';
  end if;
end;
$$;

-- For the app's live check while typing: whether a live team has the name,
-- and that team's id when the caller is its captain (so the app can offer it).
create or replace function public.check_team_name(p_name text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_key text;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if nullif(trim(p_name), '') is null then
    raise exception 'name_required';
  end if;
  v_key := public.team_name_key(p_name);

  return jsonb_build_object(
    'taken', exists (
      select 1 from public.teams t
      where t.deleted_at is null and public.team_name_key(t.name) = v_key),
    -- Your own team with the name (staging has duplicates: any of yours).
    'my_team_id', (
      select t.id from public.teams t
      join public.team_members m on m.team_id = t.id and m.profile_id = v_me and m.role = 'captain'
      where t.deleted_at is null and public.team_name_key(t.name) = v_key
      order by t.created_at
      limit 1));
end;
$$;

-- ---- create_team -----------------------------------------------------------------------------

-- The two-argument overload goes (Panos, 5 December). Nothing calls it: the
-- app's createTeam (lib/teams.ts) sends all four arguments.
drop function if exists public.create_team(text, text);

CREATE OR REPLACE FUNCTION "public"."create_team"("p_name" "text", "p_city" "text", "p_roster_size" integer DEFAULT 11, "p_substitute_slots" integer DEFAULT 0) RETURNS "public"."teams"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_team public.teams;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if nullif(trim(p_name), '') is null then
    raise exception 'name_required';
  end if;
  perform public.assert_team_name_free(p_name);

  if p_roster_size < 1 then
    raise exception 'roster_too_small';
  end if;
  if p_substitute_slots < 0 then
    raise exception 'invalid_substitute_slots';
  end if;

  insert into public.teams
    (name, city, created_by, xp, played, won, drawn, lost, goals, roster_size, substitute_slots)
  values
    (trim(p_name), nullif(trim(p_city), ''), auth.uid(), 0, 0, 0, 0, 0, 0, p_roster_size, p_substitute_slots)
  returning * into v_team;

  insert into public.team_members (team_id, profile_id, role)
  values (v_team.id, auth.uid(), 'captain');

  return v_team;
end;
$$;


-- ---- create_my_team -----------------------------------------------------------------------

create or replace function public.create_my_team(
  p_name text,
  p_city text,
  p_kit_colour text,
  p_roster_size integer,
  p_substitute_slots integer,
  p_member_ids uuid[]
)
returns public.teams
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_team public.teams;
  v_members uuid[];
  v_member uuid;
  v_refusal text;
  v_invite public.invites;
  v_captain text;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if nullif(trim(p_name), '') is null then
    raise exception 'name_required';
  end if;
  perform public.assert_team_name_free(p_name);
  if p_kit_colour is null
     or p_kit_colour not in ('kitRed', 'kitBlue', 'kitSky', 'kitGreen', 'kitYellow', 'kitOrange', 'kitBlack', 'kitWhite') then
    raise exception 'invalid_kit_colour';
  end if;
  if p_roster_size is null or p_roster_size < 1 then
    raise exception 'roster_too_small';
  end if;
  if p_substitute_slots is null or p_substitute_slots < 0 then
    raise exception 'invalid_substitute_slots';
  end if;

  select coalesce(array_agg(distinct m), '{}') into v_members
  from unnest(coalesce(p_member_ids, '{}')) m
  where m is distinct from v_me;

  foreach v_member in array v_members loop
    v_refusal := public.team_member_refusal(v_me, v_member, true);
    if v_refusal is not null then
      raise exception '%', v_refusal;
    end if;
  end loop;
  -- roster_size counts the captain.
  if 1 + cardinality(v_members) > p_roster_size then
    raise exception 'team_full';
  end if;

  insert into public.teams
    (name, city, kit_colour, created_by, xp, played, won, drawn, lost, goals, roster_size, substitute_slots)
  values
    (trim(p_name), nullif(trim(p_city), ''), p_kit_colour, v_me, 0, 0, 0, 0, 0, 0, p_roster_size, p_substitute_slots)
  returning * into v_team;

  insert into public.team_members (team_id, profile_id, role) values (v_team.id, v_me, 'captain');

  v_captain := public.friend_display_name(v_me);
  foreach v_member in array v_members loop
    insert into public.invites (kind, team_id, team_role, invited_profile_id, invited_by)
    values ('team', v_team.id, 'player', v_member, v_me)
    returning * into v_invite;
    perform public.send_notification(v_member, 'team_invite', jsonb_build_object(
      'title', 'Team invite',
      'body', format('%s invited you to join %s.', v_captain, v_team.name),
      'inviteId', v_invite.id,
      'teamId', v_team.id));
  end loop;

  return v_team;
end;
$$;


-- ---- start_league_season ------------------------------------------------------------------
-- As in 20261126230000_match_s10_league_seasons.sql, but the captain check is
-- skipped for service_role: after this file it is the only role that can
-- call it (a captain no longer starts a season by hand).
create or replace function public.start_league_season(p_league_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_league public.leagues;
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_captain_in_league_tree(p_league_id) then
    raise exception 'not_a_participant';
  end if;

  select * into v_league from public.leagues where id = p_league_id;
  if v_league.id is not null and v_league.kind = 'league' and v_league.capacity > 0 then
    perform public.league_start_season(p_league_id);
    return;
  end if;

  update public.leagues
  set stage = 'season', start_date = coalesce(start_date, current_date)
  where id = p_league_id and stage = 'signup';

  if not found then
    raise exception 'not_in_signup';
  end if;

  -- This function only backs the dev-only "Start season" trigger now (see
  -- app/(tabs)/leagues.tsx), but a real production league can still reach
  -- 'season' via this path with 2+ teams already registered if a captain
  -- uses it before capacity fills — this call was missing here (unlike
  -- register_team_for_league's auto-start), which is exactly how the
  -- Nicosia 5-a-side Open League ended up in 'season' with zero fixtures.
  perform public.sync_league_fixtures(p_league_id);
end;
$$;


-- ---- Grants -------------------------------------------------------------------------------

revoke all on function public.team_name_key(text) from public, anon;
grant execute on function public.team_name_key(text) to authenticated, service_role;

revoke all on function public.assert_team_name_free(text, uuid) from public, anon, authenticated;
grant execute on function public.assert_team_name_free(text, uuid) to service_role;

revoke all on function public.check_team_name(text) from public, anon;
grant execute on function public.check_team_name(text) to authenticated, service_role;

-- Unchanged; create or replace keeps them, stated again so this file reads on its own.
revoke all on function public.create_team(text, text, integer, integer) from public, anon;
grant execute on function public.create_team(text, text, integer, integer) to authenticated, service_role;
revoke all on function public.create_my_team(text, text, text, integer, integer, uuid[]) from public, anon;
grant execute on function public.create_my_team(text, text, text, integer, integer, uuid[]) to authenticated, service_role;

-- (c) No season starts by hand.
revoke all on function public.start_league_season(uuid) from public, anon, authenticated;
grant execute on function public.start_league_season(uuid) to service_role;
