-- E1: the EFEK tournament's team sign-up and invites (Futty Redesign 2, image
-- 20 and image 21's last phone; prompt E1 decisions 1-12, Panos 5 and 6
-- December). Sign-up and invites only: no groups, fixtures or results.
--
--   1. tournaments.efek (Panos, 6 December): chosen by the admin at creation
--      only. Only an EFEK tournament may have up to 7 subs and no team limit
--      (max_teams null); every other tournament keeps max_teams = 16 and at
--      most 2 subs. One EFEK tournament runs at a time (one that isn't
--      finished or cancelled), so it can run again next year.
--   2. efek_sign_up: anyone signed in creates a NEW team (the team name rule),
--      captains it, and registers it at once with a free kit colour (once all
--      8 are used, the least-used, ties in the list's order: Panos, 6
--      December), the captain in the squad. All or nothing.
--   3. The squad: every player who accepts is in the team and its EFEK squad
--      at once; the first by join order are starters up to the format's
--      number, then subs (as T1). A player is in one EFEK team per tournament
--      (tournament_squads' key). A team holds the format's starters plus the
--      tournament's subs, captain included (11 + 7 = 18): its roster_size, so
--      team_has_room counts players plus open invites against it.
--   4. Invites: the captain's team link (invite_links.team_id, from
--      my_team_invite_link) and the existing team invite, both checked here.
--      Accepting tells the captain (team_invite_accepted); leaving tells him
--      (team_player_left); a removal tells only the removed player, with the
--      existing team_member_removed (Panos, 6 December).
--   5. Reads: efek_tournament (the card and the public team list),
--      efek_my_team (the team page, for its captain and players),
--      efek_invite_friends (the captain's friends: invite, invited, in_team).
--      Names as get_public_profile gives them; nobody across a block.
--
-- Re-created from their latest definitions (diffs in the PR); only the EFEK
-- additions change, and normal teams, tournaments and bookings behave exactly
-- as before:
--   tournament_header_json                       20261202004623_match_one_signup_status
--   tournament_merge, admin_create_tournament    20261127130200_match_s10a_tournament_play
--   admin_update_tournament,
--   register_team_for_tournament                 20261129120000_pay_s10b_tournament_entry
--   accept_invite                                20261128200000_pay_s20a_booking_invites
--                                                (the team branch only; the booking branch word for word)
--   invite_team_member, leave_team               20261127140000_match_s20a_teams
--   remove_team_member                           20261201110754_pay_notification_ids
--   my_invite_link                               20261129130000_match_s20a_invite_links
--   invite_link_checked (one more out column: dropped and created),
--   preview_invite_link, accept_invite_link,
--   my_waiting_invites, decline_invite           20261206183000_match_i1_invite_popup
--
-- redeem_invite_link (older app builds) is unchanged: there a team link reads
-- as its captain's plain friend link.

-- ---- 1. Tables -------------------------------------------------------------------------------

alter table public.tournaments add column efek boolean not null default false;
comment on column public.tournaments.efek is
  'E1: the EFEK tournament (UK universities'' Greek and Cypriot societies). Captains sign up new teams themselves.';

alter table public.tournaments alter column max_teams drop not null;
alter table public.tournaments drop constraint tournaments_max_teams_check;
alter table public.tournaments add constraint tournaments_max_teams_check
  check (coalesce(max_teams = 16, efek));  -- 16, or (EFEK only) none
alter table public.tournaments drop constraint tournaments_squad_subs_check;
alter table public.tournaments add constraint tournaments_squad_subs_check
  check (squad_subs between 0 and 2 or (efek and squad_subs between 0 and 7));

-- One EFEK tournament at a time (Panos, 6 December). A cancelled one has
-- ended too (my call).
create unique index tournaments_one_running_efek on public.tournaments ((true))
  where efek and status not in ('finished', 'cancelled');

-- A captain's team link: one live link per owner and team.
alter table public.invite_links add column team_id uuid references public.teams (id) on delete cascade;
alter table public.invite_links add constraint invite_links_one_target_check
  check (booking_id is null or team_id is null);
drop index public.invite_links_one_plain;
create unique index invite_links_one_plain
  on public.invite_links (owner_id) where booking_id is null and team_id is null and revoked_at is null;
create unique index invite_links_one_per_team
  on public.invite_links (owner_id, team_id) where team_id is not null and revoked_at is null;

-- ---- 2. Notice types (decisions 8 and 9) ------------------------------------------------------

insert into public.notification_types (type, always_sent, default_enabled) values
  ('team_invite_accepted', false, true),
  ('team_player_left', false, true)
on conflict (type) do nothing;

-- ---- 3. Internal helpers ---------------------------------------------------------------------

-- The running EFEK tournament p_team is signed up for (all nulls: none).
create function public.efek_team_tournament(p_team_id uuid)
returns public.tournaments
language sql
stable
security definer
set search_path = ''
as $$
  select t.* from public.tournament_teams tt
  join public.tournaments t on t.id = tt.tournament_id
  where tt.team_id = p_team_id and t.efek and t.status not in ('finished', 'cancelled')
  limit 1;
$$;

-- Is p_profile in a squad of p_tournament (decision 5)?
create function public.efek_in_squad(p_tournament_id uuid, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.tournament_squads s
                 where s.tournament_id = p_tournament_id and s.profile_id = p_profile_id);
$$;

-- Starters then subs by join order (as T1: the first picked are starters up
-- to the format's number).
create function public.efek_squad_roles(p_tournament_id uuid, p_team_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.tournament_squads s
  set role = case when x.n <= public.tournament_starters(t.format) then 'starter' else 'sub' end
  from (select s2.profile_id,
               row_number() over (order by s2.added_at, s2.profile_id) as n
        from public.tournament_squads s2
        where s2.tournament_id = p_tournament_id and s2.team_id = p_team_id) x,
       public.tournaments t
  where s.tournament_id = p_tournament_id and s.team_id = p_team_id
    and s.profile_id = x.profile_id and t.id = p_tournament_id;
$$;

-- In the squad at once, logged as every squad change is.
create function public.efek_squad_add(p_tournament_id uuid, p_team_id uuid, p_profile_id uuid, p_by uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.tournament_squads (tournament_id, team_id, profile_id, added_at)
  values (p_tournament_id, p_team_id, p_profile_id, clock_timestamp());
  insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
  values (p_tournament_id, p_team_id, p_profile_id, 'added', p_by, false);
  perform public.efek_squad_roles(p_tournament_id, p_team_id);
end;
$$;

-- Out of the squad; his place is free again.
create function public.efek_squad_remove(p_tournament_id uuid, p_team_id uuid, p_profile_id uuid, p_by uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.tournament_squads
  where tournament_id = p_tournament_id and team_id = p_team_id and profile_id = p_profile_id;
  if found then
    insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
    values (p_tournament_id, p_team_id, p_profile_id, 'removed', p_by, false);
    perform public.efek_squad_roles(p_tournament_id, p_team_id);
  end if;
end;
$$;

-- Decisions 8 and 9: the captain hears that p_player accepted or left.
-- Nobody is told across a block. The app shows the words from firstName and
-- teamName (en.json / el.json); title and body are for push.
create function public.efek_tell_captain(p_team_id uuid, p_player uuid, p_type text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team public.teams;
  v_captain uuid;
  v_first text;
begin
  select * into v_team from public.teams where id = p_team_id;
  select tm.profile_id into v_captain from public.team_members tm
  where tm.team_id = p_team_id and tm.role = 'captain'
  order by tm.joined_at nulls last, tm.profile_id
  limit 1;
  if v_captain is null or v_captain = p_player or public.blocked_between(v_captain, p_player) then
    return;
  end if;
  select public.minor_first_name(p.first_name, p.full_name) into v_first from public.profiles p where p.id = p_player;
  perform public.send_notification(v_captain, p_type, jsonb_build_object(
    'title', 'Team invite',
    'body', case p_type
              when 'team_invite_accepted' then format('%s accepted your invite to %s.', v_first, v_team.name)
              else format('%s left %s. Invite another player.', v_first, v_team.name) end,
    'firstName', v_first,
    'teamName', v_team.name,
    'tournamentId', (public.efek_team_tournament(p_team_id)).id)
    || public.notice_ids(p_player, p_team_id));
end;
$$;

-- Decision 4: a free kit colour; once all 8 are used, the least-used, ties
-- in the list's order (Panos, 6 December).
create function public.efek_kit_colour(p_tournament_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select c.colour
  from unnest(array['kitRed', 'kitBlue', 'kitSky', 'kitGreen', 'kitYellow', 'kitOrange', 'kitBlack', 'kitWhite'])
       with ordinality c(colour, n)
  order by (select count(*) from public.tournament_teams tt
            where tt.tournament_id = p_tournament_id and tt.kit_colour = c.colour), c.n
  limit 1;
$$;

-- A player's name for p_viewer, as get_public_profile gives it: the full
-- name, a hidden minor's first name, nobody (null) across a block, for a
-- player he can't see or a deleted account.
create function public.efek_person_name(p_viewer uuid, p_profile_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when p.id is distinct from p_viewer and public.is_minor_dob(p.date_of_birth)
              then public.minor_first_name(p.first_name, p.full_name)
              else coalesce(nullif(trim(p.full_name), ''), p.username) end
  from public.profiles p
  where p.id = public.visible_profile_id(p_viewer, p_profile_id) and not public.profile_is_deleted(p.id);
$$;

-- ---- 4. Sign up a team (decisions 2-4) --------------------------------------------------------

-- Returns the new team's id. Refused: not_authenticated, tournament_not_found
-- (not the running EFEK tournament), registration_closed, name_required,
-- team_name_taken, already_in_efek_team.
create function public.efek_sign_up(p_tournament_id uuid, p_team_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_tournament public.tournaments;
  v_team public.teams;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  -- Locked, so two sign-ups take their kit colours one after the other.
  select * into v_tournament from public.tournaments where id = p_tournament_id and efek for update;
  if v_tournament.id is null or v_tournament.status in ('finished', 'cancelled') then
    raise exception 'tournament_not_found';
  end if;
  if v_tournament.status <> 'registration' then
    raise exception 'registration_closed';
  end if;
  if public.efek_in_squad(v_tournament.id, v_me) then
    raise exception 'already_in_efek_team';
  end if;
  if nullif(trim(p_team_name), '') is null then
    raise exception 'name_required';
  end if;
  perform public.assert_team_name_free(p_team_name);

  insert into public.teams
    (name, city, kit_colour, created_by, xp, played, won, drawn, lost, goals, roster_size, substitute_slots)
  values
    (trim(p_team_name), null, public.efek_kit_colour(v_tournament.id), v_me, 0, 0, 0, 0, 0, 0,
     public.tournament_starters(v_tournament.format) + v_tournament.squad_subs, 0)
  returning * into v_team;
  insert into public.team_members (team_id, profile_id, role) values (v_team.id, v_me, 'captain');

  insert into public.tournament_teams (tournament_id, team_id, kit_colour, registered_by, place, registered_at)
  values (v_tournament.id, v_team.id, v_team.kit_colour, v_me, 'spot', clock_timestamp());
  perform public.efek_squad_add(v_tournament.id, v_team.id, v_me, v_me);
  return v_team.id;
end;
$$;

-- ---- 5. The captain's team link (decision 7) --------------------------------------------------

-- As my_invite_link: one live link per captain and team, 10 base62
-- characters. Only the team's captain, only while it's in the running EFEK
-- tournament.
create function public.my_team_invite_link(p_team_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_code text;
  v_bytes bytea;
  c_alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  if not exists (select 1 from public.team_members tm
                 where tm.team_id = p_team_id and tm.profile_id = v_me and tm.role = 'captain') then
    raise exception 'not_captain';
  end if;
  if (public.efek_team_tournament(p_team_id)).id is null then
    raise exception 'not_found';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('invite_link:' || v_me::text, 0));

  select l.code into v_code from public.invite_links l
  where l.owner_id = v_me and l.team_id = p_team_id and l.revoked_at is null;
  if v_code is not null then
    return v_code;
  end if;

  loop
    v_bytes := extensions.gen_random_bytes(10);
    select string_agg(substr(c_alphabet, get_byte(v_bytes, i) % 62 + 1, 1), '' order by i) into v_code
    from generate_series(0, 9) i;
    begin
      insert into public.invite_links (code, owner_id, team_id) values (v_code, v_me, p_team_id);
      return v_code;
    exception when unique_violation then
      -- The code is taken: draw again.
    end;
  end loop;
end;
$$;

-- ---- 6. Reads (decisions 5, 10 and 11) --------------------------------------------------------

-- A team's numbers: accepted players (captain included), open invites, and
-- the tournament's 11 and 18.
create function public.efek_team_counts(p_tournament public.tournaments, p_team_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'accepted', a.n,
    'waiting', w.n,
    'minPlayers', public.tournament_starters(p_tournament.format),
    'maxPlayers', public.tournament_starters(p_tournament.format) + p_tournament.squad_subs,
    'complete', a.n >= public.tournament_starters(p_tournament.format) + p_tournament.squad_subs)
  from (select count(*)::integer as n from public.team_members tm where tm.team_id = p_team_id) a,
       (select count(*)::integer as n from public.invites i
        where i.kind = 'team' and i.team_id = p_team_id and i.status = 'pending') w;
$$;

-- Decision 11: the running EFEK tournament's card and every team signed up,
-- for everyone signed in. null: no EFEK tournament running.
create function public.efek_tournament()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_tournament public.tournaments;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  select * into v_tournament from public.tournaments t
  where t.efek and t.status not in ('finished', 'cancelled');
  if v_tournament.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'id', v_tournament.id,
    'name', v_tournament.name,
    'area', v_tournament.area,
    'status', v_tournament.status,
    'comingSoon', v_tournament.start_date is null,
    'signUpOpen', v_tournament.status = 'registration',
    'minPlayers', public.tournament_starters(v_tournament.format),
    'maxPlayers', public.tournament_starters(v_tournament.format) + v_tournament.squad_subs,
    'myTeamId', (select s.team_id from public.tournament_squads s
                 where s.tournament_id = v_tournament.id and s.profile_id = v_me),
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id,
               'name', t.name,
               'kitColour', tt.kit_colour,
               'captainName', public.efek_person_name(v_me, c.profile_id))
             || public.efek_team_counts(v_tournament, t.id)
             order by tt.registered_at, t.id)
      from public.tournament_teams tt
      join public.teams t on t.id = tt.team_id and t.deleted_at is null
      left join lateral (select tm.profile_id from public.team_members tm
                         where tm.team_id = t.id and tm.role = 'captain'
                         order by tm.joined_at nulls last, tm.profile_id limit 1) c on true
      where tt.tournament_id = v_tournament.id), '[]'::jsonb));
end;
$$;

-- Decision 10: the team page, for its captain and players only (anyone
-- else: not_found). Players by join order, the captain first.
create function public.efek_my_team(p_team_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_tournament public.tournaments;
  v_team public.teams;
  v_role text;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  select * into v_team from public.teams t where t.id = p_team_id and t.deleted_at is null;
  v_tournament := public.efek_team_tournament(v_team.id);
  select tm.role into v_role from public.team_members tm where tm.team_id = v_team.id and tm.profile_id = v_me;
  if v_team.id is null or v_tournament.id is null or v_role is null then
    raise exception 'not_found';
  end if;
  return jsonb_build_object(
    'team', jsonb_build_object('id', v_team.id, 'name', v_team.name,
              'kitColour', (select tt.kit_colour from public.tournament_teams tt
                            where tt.tournament_id = v_tournament.id and tt.team_id = v_team.id)),
    'tournament', jsonb_build_object('id', v_tournament.id, 'name', v_tournament.name,
                    'comingSoon', v_tournament.start_date is null),
    'isCaptain', v_role = 'captain',
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', tm.profile_id,
               'name', public.efek_person_name(v_me, tm.profile_id),
               'isCaptain', tm.role = 'captain',
               'isMe', tm.profile_id = v_me)
             order by (tm.role = 'captain') desc, s.added_at nulls last, tm.profile_id)
      from public.team_members tm
      left join public.tournament_squads s
        on s.tournament_id = v_tournament.id and s.team_id = v_team.id and s.profile_id = tm.profile_id
      where tm.team_id = v_team.id), '[]'::jsonb))
    || public.efek_team_counts(v_tournament, v_team.id);
end;
$$;

-- Decision 5: the captain's friends, each one invite (he can be invited),
-- invited (an open invite to this team) or in_team (in a squad of this EFEK
-- tournament, this team's or another's). get_public_profile shows no teams,
-- so neither does this. Friends he can't invite (a block, an adult-minor
-- pair, a deleted account) aren't listed, as my_friends.
create function public.efek_invite_friends(p_team_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_tournament public.tournaments;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  v_tournament := public.efek_team_tournament(p_team_id);
  if v_tournament.id is null
     or not exists (select 1 from public.team_members tm
                    where tm.team_id = p_team_id and tm.profile_id = v_me and tm.role = 'captain') then
    raise exception 'not_found';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', f.other,
             'name', f.name,
             'username', f.username,
             'state', case
               when public.efek_in_squad(v_tournament.id, f.other) then 'in_team'
               when exists (select 1 from public.invites i
                            where i.kind = 'team' and i.team_id = p_team_id
                              and i.invited_profile_id = f.other and i.status = 'pending') then 'invited'
               else 'invite' end)
           order by lower(f.name), f.other)
    from (
      select o.other, public.efek_person_name(v_me, o.other) as name,
             case when public.is_minor_dob(p.date_of_birth) then null else p.username end as username
      from (select case when fr.requester_id = v_me then fr.addressee_id else fr.requester_id end as other
            from public.friendships fr
            where fr.status = 'accepted' and v_me in (fr.requester_id, fr.addressee_id)) o
      join public.profiles p on p.id = o.other
      where public.team_member_refusal(v_me, o.other, false) is null
    ) f
    where f.name is not null), '[]'::jsonb);
end;
$$;

-- ---- 7. Re-created from their latest definitions (diffs in the PR) ---------------------------

-- tournament_header_json (20261202004623_match_one_signup_status): one more key, efek.
create or replace function public.tournament_header_json(p_tournament public.tournaments)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_tournament.id,
    'name', p_tournament.name,
    'area', p_tournament.area,
    'country', p_tournament.country,
    'format', p_tournament.format,
    'status', p_tournament.status,
    'comingSoon', p_tournament.status = 'coming_soon',
    'signUp', case
      when p_tournament.status = 'coming_soon' then 'not_open'
      when p_tournament.status = 'registration' then
        case when public.tournament_deadline_passed(p_tournament) then 'closed' else 'open' end
    end,
    'startDate', p_tournament.start_date,
    'endDate', p_tournament.end_date,
    'venueId', p_tournament.venue_id,
    'venueName', (select v.name from public.venues v where v.id = p_tournament.venue_id),
    'maxTeams', p_tournament.max_teams,
    'teamsCount', (select count(*) from public.tournament_teams tt
                   where tt.tournament_id = p_tournament.id and tt.place = 'spot'),
    'waitingCount', (select count(*) from public.tournament_teams tt
                     where tt.tournament_id = p_tournament.id and tt.place = 'waiting'),
    'entryFeeCents', p_tournament.entry_fee_cents,
    'firstKickoffAt', (select min(f.kickoff_at) from public.tournament_fixtures f where f.tournament_id = p_tournament.id),
    'championTeamId', p_tournament.champion_team_id,
    -- E1: the admin's edit screen offers EFEK's options.
    'efek', p_tournament.efek);
$$;

-- tournament_merge: only the lines marked E1 are new.
create or replace function public.tournament_merge(p_row public.tournaments, p jsonb)
returns public.tournaments
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.tournaments := p_row;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'invalid_tournament';
  end if;
  begin
    if p ? 'name' then r.name := nullif(btrim(p ->> 'name'), ''); end if;
    if p ? 'area' then r.area := nullif(btrim(p ->> 'area'), ''); end if;
    if p ? 'country' then r.country := upper(btrim(p ->> 'country')); end if;
    if p ? 'format' then r.format := p ->> 'format'; end if;
    if p ? 'venueId' then r.venue_id := nullif(p ->> 'venueId', '')::uuid; end if;
    if p ? 'maxTeams' then r.max_teams := (p ->> 'maxTeams')::integer; end if;
    if p ? 'squadSubs' then r.squad_subs := (p ->> 'squadSubs')::integer; end if;
    if p ? 'registrationDeadline' then r.registration_deadline := (p ->> 'registrationDeadline')::timestamptz; end if;
  exception when others then
    raise exception 'invalid_tournament';
  end;
  begin
    if p ? 'entryFeeCents' then r.entry_fee_cents := (p ->> 'entryFeeCents')::integer; end if;
  exception when others then
    raise exception 'invalid_entry_fee';
  end;
  begin
    if p ? 'matchMinutes' then r.match_minutes := (p ->> 'matchMinutes')::integer; end if;
  exception when others then
    raise exception 'invalid_match_minutes';
  end;
  begin
    if p ? 'startDate' then r.start_date := (p ->> 'startDate')::date; end if;
    if p ? 'endDate' then r.end_date := (p ->> 'endDate')::date; end if;
  exception when others then
    raise exception 'invalid_dates';
  end;

  if r.name is null or r.area is null or r.country is null or r.country !~ '^[A-Z]{2}$'
     or r.format is null or r.format not in ('5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side')
     -- E1 decision 1: the EFEK tournament takes up to 7 subs.
     or r.squad_subs is null or r.squad_subs not between 0 and (case when r.efek then 7 else 2 end) then
    raise exception 'invalid_tournament';
  end if;
  -- E1 decision 1: the EFEK tournament may have no team limit (null).
  if r.max_teams is distinct from 16 and not (r.efek and r.max_teams is null) then
    raise exception 'unsupported_structure';
  end if;
  if r.entry_fee_cents is null or r.entry_fee_cents < 0 then
    raise exception 'invalid_entry_fee';
  end if;
  if r.match_minutes is null or r.match_minutes not between 15 and 300 then
    raise exception 'invalid_match_minutes';
  end if;
  if r.start_date is not null and r.end_date is not null and r.end_date < r.start_date then
    raise exception 'invalid_dates';
  end if;
  if r.venue_id is not null and not exists (select 1 from public.venues v where v.id = r.venue_id) then
    raise exception 'invalid_venue';
  end if;
  return r;
end;
$$;

-- admin_create_tournament: only the lines marked E1 are new.
create or replace function public.admin_create_tournament(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  r public.tournaments;
begin
  r.country := 'CY';
  r.max_teams := 16;
  r.squad_subs := 2;
  -- E1 decision 1 (Panos, 6 December): EFEK is chosen at creation only.
  begin
    r.efek := coalesce((p ->> 'efek')::boolean, false);
  exception when others then
    raise exception 'invalid_tournament';
  end;
  r := public.tournament_merge(r, p);
  begin
    insert into public.tournaments (name, venue_id, area, country, format, start_date, end_date, registration_deadline,
                                    max_teams, squad_subs, entry_fee_cents, match_minutes, created_by, efek)
    values (r.name, r.venue_id, r.area, r.country, r.format, r.start_date, r.end_date, r.registration_deadline,
            r.max_teams, r.squad_subs, r.entry_fee_cents, r.match_minutes, v_admin, r.efek)
    returning id into r.id;
  exception when unique_violation then
    -- tournaments_one_running_efek: one EFEK tournament at a time.
    raise exception 'efek_running';
  end;
  return r.id;
end;
$$;

-- admin_update_tournament: only the lines marked E1 are new.
create or replace function public.admin_update_tournament(p_tournament_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_old public.tournaments;
  r public.tournaments;
begin
  select * into v_old from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  r := public.tournament_merge(v_old, p);
  if (r.format <> v_old.format or r.squad_subs <> v_old.squad_subs)
     and exists (select 1 from public.tournament_teams where tournament_id = p_tournament_id) then
    raise exception 'format_locked';
  end if;
  -- E1 decision 1: an EFEK limit can't go below the teams already signed up.
  if r.efek and r.max_teams is not null
     and (select count(*) from public.tournament_teams where tournament_id = p_tournament_id) > r.max_teams then
    raise exception 'too_many_teams';
  end if;
  if v_old.status <> 'coming_soon' and r.entry_fee_cents <> v_old.entry_fee_cents then
    raise exception 'fee_fixed';
  end if;
  if v_old.status = 'registration'
     and (r.registration_deadline is distinct from v_old.registration_deadline
          or r.start_date is distinct from v_old.start_date) then
    if v_old.deadline_done_at is not null then
      raise exception 'deadline_passed';
    end if;
    if v_old.registration_deadline is not null
       and (r.registration_deadline is null or r.registration_deadline < v_old.registration_deadline) then
      raise exception 'deadline_earlier';
    end if;
    perform public.tournament_check_deadline(r);
  end if;
  update public.tournaments
  set name = r.name, venue_id = r.venue_id, area = r.area, country = r.country, format = r.format,
      start_date = r.start_date, end_date = r.end_date, registration_deadline = r.registration_deadline,
      max_teams = r.max_teams, squad_subs = r.squad_subs, entry_fee_cents = r.entry_fee_cents, match_minutes = r.match_minutes,
      updated_at = now()
  where id = p_tournament_id;
  if v_old.status = 'registration' and r.registration_deadline is distinct from v_old.registration_deadline then
    perform public.tournament_notify(
      array(select s.profile_id from public.tournament_squads s where s.tournament_id = p_tournament_id),
      'tournament_deadline_moved', 'New deadline', r.name,
      jsonb_build_object('tournamentId', p_tournament_id, 'deadline', r.registration_deadline));
  end if;
end;
$$;

-- register_team_for_tournament: only the lines marked E1 are new.
create or replace function public.register_team_for_tournament(p_tournament_id uuid, p_team_id uuid, p_kit_colour text,
                                                    p_squad uuid[], p_subs uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.tournament_require_captain(p_team_id);
  v_tournament public.tournaments;
  v_place text;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  -- E1: EFEK teams sign up through efek_sign_up only (a new team each).
  if v_tournament.efek then
    raise exception 'efek_sign_up_only';
  end if;
  if v_tournament.status <> 'registration' then
    raise exception 'registration_closed';
  end if;
  if public.tournament_deadline_passed(v_tournament) then
    raise exception 'deadline_passed';
  end if;
  if exists (select 1 from public.tournament_teams where tournament_id = p_tournament_id and team_id = p_team_id) then
    raise exception 'already_registered';
  end if;
  if p_kit_colour is null
     or p_kit_colour not in ('kitRed', 'kitBlue', 'kitSky', 'kitGreen', 'kitYellow', 'kitOrange', 'kitBlack', 'kitWhite') then
    raise exception 'invalid_kit_colour';
  end if;
  v_place := case
    when (select count(*) from public.tournament_teams where tournament_id = p_tournament_id and place = 'spot')
         >= v_tournament.max_teams then 'waiting'
    else 'spot' end;
  -- The clock, not the transaction's start: the waiting list's order.
  insert into public.tournament_teams (tournament_id, team_id, kit_colour, registered_by, place, registered_at)
  values (p_tournament_id, p_team_id, p_kit_colour, v_uid, v_place, clock_timestamp());
  perform public.tournament_set_squad(p_tournament_id, p_team_id, p_squad, p_subs, v_uid, false);
end;
$$;

-- accept_invite: only the lines marked E1 are new.
CREATE OR REPLACE FUNCTION public.accept_invite(p_invite_id uuid, p_method text DEFAULT NULL)
 RETURNS public.invites
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_invite public.invites;
  v_booking public.venue_bookings;
  v_now timestamp := now() at time zone 'Asia/Nicosia';
  v_team public.teams;
  v_side text;
  v_share public.booking_payment_shares;
  v_cash record;
  v_efek public.tournaments;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  -- S20A (b): a booking invite locks its booking first, so two players
  -- accepting the last spot at once queue on the booking.
  select * into v_invite from public.invites where id = p_invite_id;
  if v_invite.kind = 'booking' then
    perform 1 from public.venue_bookings where id = v_invite.booking_id for update;
  end if;
  select * into v_invite from public.invites where id = p_invite_id for update;
  if v_invite.id is null or v_invite.invited_profile_id <> auth.uid() then
    raise exception 'not_your_invite';
  end if;
  -- S20A (b): an invite that expired at kickoff.
  if v_invite.status = 'expired' then
    raise exception 'invite_expired';
  end if;
  if v_invite.status <> 'pending' then
    raise exception 'invite_not_pending';
  end if;

  if v_invite.kind = 'team' then
    -- Lock the team so two acceptances can't both take its last place.
    select * into v_team from public.teams where id = v_invite.team_id for update;
    -- S20A: a deleted team, a block or an adult-minor pair (A4).
    if v_team.deleted_at is not null then
      raise exception 'team_deleted';
    end if;
    if public.blocked_between(auth.uid(), v_invite.invited_by) then
      raise exception 'blocked';
    end if;
    if not public.age_pair_allowed(auth.uid(), v_invite.invited_by) then
      raise exception 'age_pair_refused';
    end if;
    -- E1 decision 5: one EFEK team per player in a tournament.
    v_efek := public.efek_team_tournament(v_invite.team_id);
    if v_efek.id is not null and public.efek_in_squad(v_efek.id, auth.uid()) then
      raise exception 'already_in_efek_team';
    end if;
    if not public.team_has_room(v_invite.team_id, v_invite.team_role, v_invite.id) then
      raise exception 'team_full';
    end if;
    insert into public.team_members (team_id, profile_id, role)
    values (v_invite.team_id, auth.uid(), v_invite.team_role)
    on conflict (team_id, profile_id) do nothing;
    -- E1 decisions 5 and 9: in the EFEK squad at once, and the captain is told.
    if v_efek.id is not null then
      perform public.efek_squad_add(v_efek.id, v_invite.team_id, auth.uid(), auth.uid());
      perform public.efek_tell_captain(v_invite.team_id, auth.uid(), 'team_invite_accepted');
    end if;
  else
    if p_method is not null and p_method not in ('card', 'cash') then
      raise exception 'invalid_method';
    end if;
    select * into v_booking from public.venue_bookings where id = v_invite.booking_id for update;
    -- A walk-in or phone booking is never an app booking.
    if v_booking.booking_type = 'counter' then
      raise exception 'counter_booking';
    end if;
    if v_booking.status = 'cancelled' then
      raise exception 'booking_cancelled';
    end if;
    -- S20A (b): player invites close at kickoff.
    -- (booking_invites_expire_due marks it expired; here the caller is told.)
    if v_booking.booking_kind is not null and now() >= public.booking_invite_closes_at(v_booking) then
      raise exception 'invite_expired';
    end if;
    if v_booking.booking_day < v_now::date
       or (v_booking.booking_day = v_now::date and v_booking.start_time <= v_now::time) then
      raise exception 'slot_in_past';
    end if;
    perform public.assert_venue_live(v_booking.venue_id);

    -- B1c: on a half pitch a player joins the side of the captain who
    -- invited him (a captain of both sides fills side A first).
    v_side := public.booking_invite_side_of(v_booking, v_invite.invited_by);
    -- S20A (b): the spot is taken now, or "This game is full" and the
    -- invite stays pending (nothing here is saved).
    if v_booking.booking_kind is not null and public.booking_side_room(v_booking.id, v_side) <= 0 then
      raise exception 'booking_full';
    end if;
    -- A lapsed player invited again: his old share comes back (section 5).
    if not public.booking_invite_revive_share(v_booking.id, auth.uid(), v_side) then
      if v_booking.booking_kind = 'half' then
        perform public.add_booking_side_share_internal(v_invite.booking_id, auth.uid(), v_side);
      else
        perform public.add_booking_share_internal(v_invite.booking_id, auth.uid());
      end if;
    end if;

    select * into v_share from public.booking_payment_shares
    where booking_id = v_booking.id and profile_id = auth.uid() for update;
    if v_booking.booking_kind is not null
       and (v_share.id is null or v_share.status in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')) then
      raise exception 'booking_full';
    end if;

    if v_booking.booking_kind is not null and v_share.status = 'pending' then
      if p_method = 'cash' then
        -- Section 1 (Panos, 27 November): cash on a whole pitch in Pay for
        -- myself, with the same 15 minutes for his €0.80 step.
        if not public.booking_cash_allowed(v_booking) then
          raise exception 'cash_whole_pitch_only';
        end if;
        if public.profile_has_debt(auth.uid()) then
          raise exception 'player_in_debt';
        end if;
        select * into v_cash from public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode,
          false, exists (select 1 from public.profiles where id = auth.uid() and is_premium), 'cash');
        update public.booking_payment_shares
        set payment_method = 'cash', amount_cents = v_cash.card_cents, pitch_cents = v_cash.pitch_cents,
            fee_cents = v_cash.fee_cents, cash_cents = v_cash.cash_cents
        where id = v_share.id;
      end if;
      -- Card or cash: 15 minutes, or kickoff if that comes first.
      update public.booking_payment_shares set pay_by = public.booking_player_pay_by(v_booking, now())
      where id = v_share.id;
    end if;
  end if;

  update public.invites set status = 'accepted', responded_at = now()
  where id = p_invite_id
  returning * into v_invite;
  return v_invite;
end;
$function$;

-- invite_team_member: only the lines marked E1 are new.
create or replace function public.invite_team_member(p_team_id uuid, p_profile_id uuid, p_role text default 'player')
returns public.invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team public.teams;
  v_inviter text;
  v_invite public.invites;
  v_efek public.tournaments;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not exists (
    select 1 from public.team_members
    where team_id = p_team_id and profile_id = auth.uid() and role = 'captain'
  ) then
    raise exception 'not_captain';
  end if;
  if p_role is null or p_role not in ('player', 'substitute') then
    raise exception 'invalid_role';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile_id) then
    raise exception 'player_not_found';
  end if;
  -- S20A: blocks and A4.
  if public.blocked_between(auth.uid(), p_profile_id) then
    raise exception 'blocked';
  end if;
  if not public.age_pair_allowed(auth.uid(), p_profile_id) then
    raise exception 'age_pair_refused';
  end if;
  if exists (select 1 from public.team_members where team_id = p_team_id and profile_id = p_profile_id) then
    raise exception 'already_on_team';
  end if;
  if exists (
    select 1 from public.invites
    where kind = 'team' and team_id = p_team_id and invited_profile_id = p_profile_id and status = 'pending'
  ) then
    raise exception 'already_invited';
  end if;
  -- E1 decision 5: one EFEK team per player in a tournament.
  v_efek := public.efek_team_tournament(p_team_id);
  if v_efek.id is not null and public.efek_in_squad(v_efek.id, p_profile_id) then
    raise exception 'already_in_efek_team';
  end if;
  if not public.team_has_room(p_team_id, p_role) then
    raise exception 'team_full';
  end if;

  select * into v_team from public.teams where id = p_team_id;
  select coalesce(username, full_name, 'A captain') into v_inviter from public.profiles where id = auth.uid();

  insert into public.invites (kind, team_id, team_role, invited_profile_id, invited_by)
  values ('team', p_team_id, p_role, p_profile_id, auth.uid())
  returning * into v_invite;

  insert into public.notifications (profile_id, type, title, body, data)
  values (
    p_profile_id, 'team_invite', 'Team invite',
    format('%s invited you to join %s%s.', v_inviter, v_team.name,
           case when p_role = 'substitute' then ' as a substitute' else '' end),
    jsonb_build_object('inviteId', v_invite.id, 'teamId', p_team_id)
    -- E1: the app shows an EFEK invite's line and buttons.
    || case when v_efek.id is null then '{}'::jsonb else jsonb_build_object('tournamentId', v_efek.id) end
  );

  return v_invite;
end;
$$;

-- leave_team: only the lines marked E1 are new.
create or replace function public.leave_team(p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_efek public.tournaments;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  v_role := public.my_team_role_locked(p_team_id);
  if v_role is null then
    raise exception 'not_member';
  end if;
  if v_role = 'captain' then
    if exists (select 1 from public.team_members where team_id = p_team_id and profile_id <> auth.uid()) then
      raise exception 'captain_must_pass';
    end if;
    raise exception 'use_delete';
  end if;
  delete from public.team_members where team_id = p_team_id and profile_id = auth.uid();
  -- E1 decision 8: out of the EFEK squad too, his place is free, and the
  -- captain is told.
  v_efek := public.efek_team_tournament(p_team_id);
  if v_efek.id is not null then
    perform public.efek_squad_remove(v_efek.id, p_team_id, auth.uid(), auth.uid());
    perform public.efek_tell_captain(p_team_id, auth.uid(), 'team_player_left');
  end if;
end;
$$;

-- remove_team_member: only the lines marked E1 are new.
CREATE OR REPLACE FUNCTION public.remove_team_member(p_team_id uuid, p_profile_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_team public.teams;
  v_efek public.tournaments;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if public.my_team_role_locked(p_team_id) is distinct from 'captain' then
    raise exception 'not_captain';
  end if;
  if p_profile_id = auth.uid() then
    raise exception 'use_leave';
  end if;
  delete from public.team_members where team_id = p_team_id and profile_id = p_profile_id;
  if not found then
    raise exception 'not_member';
  end if;
  -- E1 decision 8: out of the EFEK squad too, and his place is free. The
  -- captain did it, so only the removed player is told (Panos, 6 December).
  v_efek := public.efek_team_tournament(p_team_id);
  if v_efek.id is not null then
    perform public.efek_squad_remove(v_efek.id, p_team_id, p_profile_id, auth.uid());
  end if;

  select * into v_team from public.teams where id = p_team_id;
  perform public.send_notification(p_profile_id, 'team_member_removed', jsonb_build_object(
    'title', 'Removed from team',
    'body', format('You''re no longer in %s.', v_team.name))
    || public.notice_ids(null, p_team_id));
end;
$function$;

-- decline_invite: only the lines marked E1 are new.
create or replace function public.decline_invite(p_invite_id uuid)
returns public.invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invite public.invites;
  v_name text;
  v_booking public.venue_bookings;
  v_team public.teams;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_invite from public.invites where id = p_invite_id for update;
  if v_invite.id is null or v_invite.invited_profile_id <> auth.uid() then
    raise exception 'not_your_invite';
  end if;
  if v_invite.status <> 'pending' then
    raise exception 'invite_not_pending';
  end if;

  update public.invites set status = 'declined', responded_at = now()
  where id = p_invite_id
  returning * into v_invite;

  if not public.blocked_between(auth.uid(), v_invite.invited_by) then
    select public.minor_first_name(p.first_name, p.full_name) into v_name from public.profiles p where p.id = auth.uid();
    if v_invite.kind = 'booking' then
      select * into v_booking from public.venue_bookings where id = v_invite.booking_id;
      perform public.send_notification(v_invite.invited_by, 'booking_invite_declined', jsonb_build_object(
        'title', 'Game invite',
        'body', format('%s declined your game invite for %s at %s.', v_name,
                       to_char(v_booking.booking_day, 'Dy FMDD Mon'), to_char(v_booking.start_time, 'HH24:MI')),
        'inviteId', v_invite.id, 'bookingId', v_invite.booking_id, 'profileId', auth.uid()));
    else
      select * into v_team from public.teams where id = v_invite.team_id;
      perform public.send_notification(v_invite.invited_by, 'team_invite_declined', jsonb_build_object(
        'title', 'Team invite',
        'body', format('%s declined to join %s.', v_name, v_team.name),
        'inviteId', v_invite.id, 'teamId', v_invite.team_id, 'profileId', auth.uid())
        -- E1 decision 9: on an EFEK team's decline the captain gets Resend.
        || coalesce((select jsonb_build_object('tournamentId', t.id)
                     from public.efek_team_tournament(v_invite.team_id) t where t.id is not null), '{}'::jsonb));
    end if;
  end if;
  return v_invite;
end;
$$;

-- my_waiting_invites: only the lines marked E1 are new.
create or replace function public.my_waiting_invites()
returns jsonb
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
  perform public.assert_age_ok();
  return coalesce((
    select jsonb_agg(x.item order by x.rank, x.at, x.id)
    from (
      select 1 as rank, public.booking_kickoff_at(b.booking_day, b.start_time) as at, i.id,
             jsonb_build_object('inviteId', i.id, 'kind', 'booking',
               'from', public.invite_person(v_me, i.invited_by),
               'game', public.invite_game_card(b, i.invited_by, v_me)) as item
      from public.invites i
      join public.venue_bookings b on b.id = i.booking_id
      where i.invited_profile_id = v_me and i.kind = 'booking' and i.status = 'pending'
      union all
      select 2, i.created_at, i.id,
             jsonb_build_object('inviteId', i.id, 'kind', 'team',
               'from', public.invite_person(v_me, i.invited_by),
               -- E1: an EFEK team's tournament, for the pop-up's line.
               'team', jsonb_build_object('id', t.id, 'name', t.name,
                         'tournamentName', (select e.name from public.efek_team_tournament(t.id) e)))
      from public.invites i
      join public.teams t on t.id = i.team_id
      where i.invited_profile_id = v_me and i.kind = 'team' and i.status = 'pending'
    ) x
  ), '[]'::jsonb);
end;
$$;

-- my_invite_link: only the lines marked E1 are new.
create or replace function public.my_invite_link(p_booking_id uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_booking public.venue_bookings;
  v_game uuid;
  v_code text;
  v_bytes bytea;
  c_alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
begin
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  if p_booking_id is not null then
    select * into v_booking from public.venue_bookings where id = p_booking_id;
    if public.booking_invite_refusal(v_booking, v_me) is null then
      v_game := v_booking.id;
    end if;
  end if;

  -- Two shares at once make one link.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('invite_link:' || v_me::text, 0));

  select l.code into v_code from public.invite_links l
  where l.owner_id = v_me and l.booking_id is not distinct from v_game and l.revoked_at is null
    and l.team_id is null;  -- E1: a team link is never his plain or game link
  if v_code is not null then
    return v_code;
  end if;

  loop
    -- 10 base62 characters from 10 random bytes.
    v_bytes := extensions.gen_random_bytes(10);
    select string_agg(substr(c_alphabet, get_byte(v_bytes, i) % 62 + 1, 1), '' order by i) into v_code
    from generate_series(0, 9) i;
    begin
      insert into public.invite_links (code, owner_id, booking_id) values (v_code, v_me, v_game);
      return v_code;
    exception when unique_violation then
      -- The code is taken (the lock above rules out a second live link): draw again.
    end;
  end loop;
end;
$$;

-- invite_link_checked: one more out column (team), so dropped and created.
drop function public.invite_link_checked(text);
create function public.invite_link_checked(p_code text, out link public.invite_links, out game public.venue_bookings,
  out refusal text, out team public.teams)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_booking public.venue_bookings;
  v_efek public.tournaments;
begin
  -- As redeem_invite_link: no date of birth yet comes back as a refusal.
  if public.age_status(v_me) = 'needs_dob' then
    refusal := 'needs_dob';
    return;
  end if;
  perform public.assert_age_ok();

  select * into link from public.invite_links l where l.code = p_code and l.revoked_at is null;
  if link.id is null or public.profile_is_deleted(link.owner_id) then
    refusal := 'link_not_found';
    return;
  end if;
  if link.owner_id = v_me then
    refusal := 'own_link';
    return;
  end if;
  refusal := public.friend_refusal(v_me, link.owner_id);
  if refusal is not null then
    return;
  end if;

  -- E1 decision 7: a team link joins the owner's EFEK team, with no friend
  -- step, while he captains it and it has a free place.
  if link.team_id is not null then
    select * into team from public.teams t where t.id = link.team_id and t.deleted_at is null;
    v_efek := public.efek_team_tournament(team.id);
    if team.id is null or v_efek.id is null
       or not exists (select 1 from public.team_members tm
                      where tm.team_id = team.id and tm.profile_id = link.owner_id and tm.role = 'captain') then
      team := null;
      refusal := 'link_not_found';
    elsif exists (select 1 from public.team_members tm where tm.team_id = team.id and tm.profile_id = v_me) then
      refusal := 'already_on_team';
    elsif public.efek_in_squad(v_efek.id, v_me) then
      refusal := 'already_in_efek_team';
    elsif not public.team_has_room(team.id, 'player',
                (select i.id from public.invites i
                 where i.kind = 'team' and i.team_id = team.id and i.invited_profile_id = v_me and i.status = 'pending')) then
      refusal := 'team_full';
    end if;
    return;
  end if;

  -- As redeem_invite_link: the game only while the owner can still invite to
  -- it and the venue is open to him.
  if link.booking_id is not null then
    select * into v_booking from public.venue_bookings where id = link.booking_id;
    if public.booking_invite_refusal(v_booking, link.owner_id) is null
       and not exists (select 1 from public.venues v where v.id = v_booking.venue_id and not public.venue_open(v)) then
      game := v_booking;
    end if;
  end if;

  if game.id is not null then
    -- Already in, or left after paying: he can't join again. Already invited
    -- is fine: accepting answers that invite.
    refusal := public.booking_invitee_refusal(game.id, link.owner_id, v_me);
    if refusal = 'already_invited' then
      refusal := null;
    end if;
  elsif exists (select 1 from public.friendships f
                where least(f.requester_id, f.addressee_id) = least(v_me, link.owner_id)
                  and greatest(f.requester_id, f.addressee_id) = greatest(v_me, link.owner_id)
                  and f.status = 'accepted') then
    refusal := 'already_friends';
  end if;
end;
$$;

-- preview_invite_link: only the lines marked E1 are new.
create or replace function public.preview_invite_link(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v record;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  select * into v from public.invite_link_checked(p_code);
  if v.refusal is not null then
    return jsonb_build_object('error', v.refusal);
  end if;
  return jsonb_build_object(
    'kind', case when (v.team).id is not null then 'team' when (v.game).id is null then 'friend' else 'game' end,
    'owner', public.invite_person(v_me, (v.link).owner_id),
    'game', case when (v.game).id is null then null
                 else public.invite_game_card(v.game, (v.link).owner_id, v_me) end,
    -- E1 decision 7: an EFEK team link.
    'team', case when (v.team).id is null then null
                 else jsonb_build_object('id', (v.team).id, 'name', (v.team).name,
                        'tournamentName', (select e.name from public.efek_team_tournament((v.team).id) e)) end);
end;
$$;

-- accept_invite_link: only the lines marked E1 are new.
create or replace function public.accept_invite_link(p_code text, p_method text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v record;
  v_invite public.invites;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  -- The same lock as send_friend_request and redeem_invite_link, so the pair
  -- is read and written once. Taken once the owner is known.
  select * into v from public.invite_link_checked(p_code);
  if v.refusal is not null then
    raise exception '%', v.refusal;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'friendship:' || least(v_me, (v.link).owner_id)::text || greatest(v_me, (v.link).owner_id)::text, 0));

  -- E1 decision 7: joining is accepting an invite from the captain, with no
  -- friend step. No invite was sent (no notice); one already waiting for him
  -- is the one answered.
  if (v.team).id is not null then
    select * into v_invite from public.invites i
    where i.kind = 'team' and i.team_id = (v.team).id and i.invited_profile_id = v_me and i.status = 'pending';
    if v_invite.id is null then
      begin
        insert into public.invites (kind, team_id, team_role, invited_profile_id, invited_by)
        values ('team', (v.team).id, 'player', v_me, (v.link).owner_id)
        returning * into v_invite;
      exception when unique_violation then
        select * into v_invite from public.invites i
        where i.kind = 'team' and i.team_id = (v.team).id and i.invited_profile_id = v_me and i.status = 'pending';
      end;
    end if;
    perform public.accept_invite(v_invite.id);
    return jsonb_build_object('kind', 'team', 'teamId', (v.team).id);
  end if;

  if (v.game).id is null then
    perform public.befriend_by_link_internal(v_me, (v.link).owner_id);
    return jsonb_build_object('kind', 'friend', 'ownerId', (v.link).owner_id);
  end if;

  -- Decision 2: joining is accepting an invite from the owner. No invite was
  -- sent (no notice); one already waiting for him is the one answered.
  select * into v_invite from public.invites i
  where i.kind = 'booking' and i.booking_id = (v.game).id and i.invited_profile_id = v_me and i.status = 'pending';
  if v_invite.id is null then
    begin
      insert into public.invites (kind, booking_id, invited_profile_id, invited_by)
      values ('booking', (v.game).id, v_me, (v.link).owner_id)
      returning * into v_invite;
    exception when unique_violation then
      select * into v_invite from public.invites i
      where i.kind = 'booking' and i.booking_id = (v.game).id and i.invited_profile_id = v_me and i.status = 'pending';
    end;
  end if;
  perform public.accept_invite(v_invite.id, p_method);
  return jsonb_build_object('kind', 'game', 'bookingId', (v.game).id);
end;
$$;

-- ---- 8. Grants -------------------------------------------------------------------------------

revoke all on function public.efek_team_tournament(uuid) from public, anon, authenticated;
revoke all on function public.efek_in_squad(uuid, uuid) from public, anon, authenticated;
revoke all on function public.efek_squad_roles(uuid, uuid) from public, anon, authenticated;
revoke all on function public.efek_squad_add(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.efek_squad_remove(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.efek_tell_captain(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.efek_kit_colour(uuid) from public, anon, authenticated;
revoke all on function public.efek_person_name(uuid, uuid) from public, anon, authenticated;
revoke all on function public.efek_team_counts(public.tournaments, uuid) from public, anon, authenticated;
revoke all on function public.invite_link_checked(text) from public, anon, authenticated;
grant execute on function public.efek_team_tournament(uuid) to service_role;
grant execute on function public.efek_in_squad(uuid, uuid) to service_role;
grant execute on function public.efek_squad_roles(uuid, uuid) to service_role;
grant execute on function public.efek_squad_add(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.efek_squad_remove(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.efek_tell_captain(uuid, uuid, text) to service_role;
grant execute on function public.efek_kit_colour(uuid) to service_role;
grant execute on function public.efek_person_name(uuid, uuid) to service_role;
grant execute on function public.efek_team_counts(public.tournaments, uuid) to service_role;
grant execute on function public.invite_link_checked(text) to service_role;

revoke all on function public.efek_sign_up(uuid, text) from public, anon;
revoke all on function public.my_team_invite_link(uuid) from public, anon;
revoke all on function public.efek_tournament() from public, anon;
revoke all on function public.efek_my_team(uuid) from public, anon;
revoke all on function public.efek_invite_friends(uuid) from public, anon;
grant execute on function public.efek_sign_up(uuid, text) to authenticated, service_role;
grant execute on function public.my_team_invite_link(uuid) to authenticated, service_role;
grant execute on function public.efek_tournament() to authenticated, service_role;
grant execute on function public.efek_my_team(uuid) to authenticated, service_role;
grant execute on function public.efek_invite_friends(uuid) to authenticated, service_role;
