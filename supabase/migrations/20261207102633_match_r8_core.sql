-- R8 core (Panos, 7 December 2026): who sent a fixture message, Follow on the
-- public profile, and the city.
--
-- 1. Fixture chat sender. fixture_messages.sender_profile_id already exists
--    (S13, 20261125014424_match_messages.sql) and send_fixture_message has set
--    it from auth.uid() since then, so no new column and send_fixture_message
--    isn't re-created. The chat now reads through fixture_chat_messages, which
--    names the sender as get_public_profile does (a hidden minor by his first
--    name; a blocked or deleted sender, or one the viewer can't see, as the
--    team only). Messages without a sender show the team, as before. No
--    Captain flag: only captains can send, so every message would have it.
--    The app can no longer read sender_profile_id: the table-wide read grant
--    becomes column grants without it. Realtime still tells the chat to
--    reload (it sends only the columns the role may read).
-- 2. can_follow on player_profile_card (the profile sheet and
--    app/p/[username].tsx) and get_public_profile: false for yourself and for
--    an adult and an under-18 (the user_follows_age_guard rule); a block and a
--    deleted account already return no profile. Each team on the card gets
--    its own can_follow (team follows have no age rule).
-- 3. City: profiles.city on the card and in get_public_profile, hidden from
--    everyone else for an under-18 (the name_hidden rule, like his surname
--    and username); teams.city on the card's teams.

-- ---- 1. Fixture chat --------------------------------------------------------------

revoke select on table public.fixture_messages from anon, authenticated;
grant select (id, fixture_id, sender_team_id, message, created_at) on table public.fixture_messages to authenticated;

create function public.fixture_chat_messages(p_fixture_id uuid)
returns table(id uuid, fixture_id uuid, sender_team_id uuid, sender_team_name text, sender_key uuid, sender_name text,
              message text, created_at timestamp with time zone)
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
  -- Who can read doesn't change: the fixture's two captains, as the table's
  -- read policy. Anyone else gets no messages, as before.
  if not exists (
    select 1 from public.league_fixtures lf
    join public.team_members tm on tm.team_id in (lf.home_team_id, lf.away_team_id)
    where lf.id = p_fixture_id and tm.profile_id = v_me and tm.role = 'captain'
  ) then
    return;
  end if;

  return query
  select m.id, m.fixture_id, m.sender_team_id, t.name,
         -- Groups a run of messages: the sender, only when the viewer may see
         -- him; otherwise the team.
         coalesce(s.id, m.sender_team_id),
         case when s.id is null then null
              when public.name_hidden(s.id, s.date_of_birth) then public.minor_first_name(s.first_name, s.full_name)
              else nullif(trim(s.full_name), '') end,
         m.message, m.created_at
  from public.fixture_messages m
  left join public.teams t on t.id = m.sender_team_id
  left join public.profiles s on s.id = public.visible_profile_id(v_me, m.sender_profile_id)
  where m.fixture_id = p_fixture_id
  order by m.created_at, m.id;
end;
$$;

revoke all on function public.fixture_chat_messages(uuid) from public, anon;
grant execute on function public.fixture_chat_messages(uuid) to authenticated, service_role;

-- ---- 2 and 3. player_profile_card (latest: 20261129170554_match_s18b_avatar_player.sql)
-- Adds city, can_follow, and each team's city and can_follow.

drop function public.player_profile_card(text, uuid);

create function public.player_profile_card(p_username text DEFAULT NULL::text, p_profile_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(profile_id uuid, username text, full_name text, first_name text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb, level numeric, "position" text, preferred_foot text, favourite_player text, member_since date, teams jsonb, team_count integer, show_qr boolean, friend_status text, request_id uuid, city text, can_follow boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
  v_id uuid;
  v_row public.friendships;
  v_status text;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if p_profile_id is not null then
    v_id := p_profile_id;
  else
    select p.id into v_id from public.profiles p where lower(p.username) = lower(trim(coalesce(p_username, '')));
  end if;
  if v_id is null or not public.player_visible_to(v_me, v_id)
     or (v_id <> v_me and public.blocked_between(v_me, v_id)) then
    raise exception 'player_not_found';
  end if;

  select * into v_row from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(v_me, v_id)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_me, v_id);
  v_status := case
    when v_id = v_me then 'self'
    when v_row.status = 'accepted' then 'friends'
    when v_row.status = 'pending' and v_row.requester_id = v_me then 'requested'
    when v_row.status = 'pending' then 'incoming'
    when not public.age_pair_allowed(v_me, v_id) then 'unavailable'
    else 'none'
  end;

  return query
  with theirs as (
    select t.id, t.name, t.city, t.deleted_at,
           exists (select 1 from public.league_teams lt where lt.team_id = t.id) as in_league,
           tm.joined_at
    from public.team_members tm
    join public.teams t on t.id = tm.team_id
    where tm.profile_id = v_id
  ),
  ranked as (
    select m.id, m.name, m.city, m.deleted_at, row_number() over (order by m.in_league desc, m.joined_at, m.name, m.id) as n
    from theirs m
  )
  select p.id,
         case when public.name_hidden(p.id, p.date_of_birth) then null else p.username end,
         case when public.name_hidden(p.id, p.date_of_birth) then public.minor_first_name(p.first_name, p.full_name)
              else p.full_name end,
         public.minor_first_name(p.first_name, p.full_name),
         p.avatar_style,
         p.avatar_kit_colour,
         p.avatar_number,
         p.avatar_illustration, p.avatar_player,
         pl.level,
         p."position",
         p.preferred_foot,
         p.favourite_player,
         (p.created_at at time zone 'Asia/Nicosia')::date,
         -- R8: each team's city, and whether Follow shows (never on your own
         -- profile; (my call) not for a deleted team).
         coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name,
                                                       'city', nullif(trim(r.city), ''),
                                                       'can_follow', v_id <> v_me and r.deleted_at is null) order by r.n)
                   from ranked r where r.n <= 2), '[]'::jsonb),
         (select count(*)::integer from theirs),
         false,
         v_status,
         case when v_status in ('requested', 'incoming') then v_row.id end,
         -- R8: an under-18's city is hidden from everyone else, as his surname.
         case when public.name_hidden(p.id, p.date_of_birth) then null else nullif(trim(p.city), '') end,
         v_id <> v_me and public.age_pair_allowed(v_me, v_id)
  from public.profiles p
  left join public.player_levels pl on pl.profile_id = p.id
  where p.id = v_id;
end;
$function$;

revoke all on function public.player_profile_card(text, uuid) from public, anon;
grant execute on function public.player_profile_card(text, uuid) to authenticated, service_role;

-- ---- 2 and 3. get_public_profile (latest: 20261130005342_match_s22_followup.sql)
-- city hidden for an under-18 seen by someone else; can_follow added at the
-- end. The return type changes, so it is dropped and re-created.

drop function public.get_public_profile(uuid);

create function public.get_public_profile(p_profile_id uuid)
 RETURNS TABLE(id uuid, username text, full_name text, city text, "position" text, preferred_foot text, xp integer, played integer, won integer, drawn integer, lost integer, goals integer, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb, can_follow boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.assert_age_ok();
  return query
  select p.id,
    case when public.name_hidden(p.id, p.date_of_birth) then null else p.username end,
    case when public.name_hidden(p.id, p.date_of_birth) then public.minor_first_name(p.first_name, p.full_name) else p.full_name end,
    case when public.name_hidden(p.id, p.date_of_birth) then null else p.city end,
    p."position", p.preferred_foot, p.xp, p.played, p.won, p.drawn, p.lost, p.goals,
    p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player,
    p.id <> auth.uid() and public.age_pair_allowed(auth.uid(), p.id)
  from public.profiles p
  where p.id = public.visible_profile_id(auth.uid(), p_profile_id);
end;
$function$;

revoke all on function public.get_public_profile(uuid) from public, anon;
grant execute on function public.get_public_profile(uuid) to authenticated, service_role;
