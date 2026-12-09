-- N4c-1b: notifications for Community, friends, teams, moderation, squad
-- posts and Futty Games in the reader's language.
--
-- As N4c-1a (20261208134139_match_n4c_notification_values.sql): each writer
-- keeps storing today's English in title and body (app builds already on
-- phones, and anything else reading them), and adds its values and the marker
-- "words": "values" to data. The inbox and notify-send-pushes build the words
-- from push.<type> in the reader's language. No table changes; every function
-- below is re-created from its latest definition (named above it), word for
-- word apart from the lines marked N4c-1b. Signatures and grants unchanged.
--
-- Values (lib/notification-words.ts, _shared/notification-text.ts): a name
-- ending in _code is a code shown as its word (position_code, game_code) or as
-- stored when it has none yet (level_code, format_code); a name ending in
-- _weekday is a Cyprus date shown as its short weekday. Names, team names,
-- messages and moderators' reasons stay as typed; a helper's fallback name
-- ('Player', 'A player', 'A captain', 'Former player', 'Someone', 'A team',
-- 'a venue') stays as the helper returns it (Anghelo, 9 December).

-- ---- send_friend_request: latest in 20261126200000_match_friends.sql ----
create or replace function public.send_friend_request(p_profile_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_refusal text;
  v_row public.friendships;
  v_id uuid;
begin
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  v_refusal := public.friend_refusal(v_me, p_profile_id);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  -- Two requests at once between the same pair: one waits for the other.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'friendship:' || least(v_me, p_profile_id)::text || greatest(v_me, p_profile_id)::text, 0));

  select * into v_row from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(v_me, p_profile_id)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_me, p_profile_id);
  if found then
    if v_row.status = 'accepted' then
      raise exception 'already_friends';
    elsif v_row.requester_id = v_me then
      raise exception 'already_requested';
    else
      raise exception 'request_incoming';
    end if;
  end if;

  insert into public.friendships (requester_id, addressee_id) values (v_me, p_profile_id)
  returning id into v_id;

  perform public.send_notification(p_profile_id, 'friend_request', jsonb_build_object(
    'title', 'Friend request',
    'body', public.friend_display_name(v_me) || ' wants to be friends',
    'profileId', v_me,
    'requestId', v_id,
    -- N4c-1b: the values the words are built from.
    'words', 'values', 'name', public.friend_display_name(v_me)));
  return v_id;
end;
$$;

-- ---- accept_friend_request: latest in 20261201170000_pay_demo_venue.sql ----
CREATE OR REPLACE FUNCTION public.accept_friend_request(p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
  v_row public.friendships;
  v_refusal text;
  v_conv uuid;
  v_game_id uuid;
  v_booking public.venue_bookings;
begin
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_row from public.friendships
  where id = p_request_id and addressee_id = v_me and status = 'pending'
  for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  -- Blocks and A4 again: either may have changed since the request.
  v_refusal := case
    when public.profile_is_deleted(v_row.requester_id) then 'player_not_found'
    when public.blocked_between(v_me, v_row.requester_id) then 'blocked'
    when not public.age_pair_allowed(v_me, v_row.requester_id) then 'age_pair_refused'
  end;
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  update public.friendships set status = 'accepted', accepted_at = now() where id = v_row.id;

  insert into public.conversations (kind, profile_a_id, profile_b_id)
  values ('friends', least(v_me, v_row.requester_id), greatest(v_me, v_row.requester_id))
  on conflict do nothing;
  select c.id into v_conv from public.conversations c
  where c.kind = 'friends'
    and c.profile_a_id = least(v_me, v_row.requester_id)
    and c.profile_b_id = greatest(v_me, v_row.requester_id);

  update public.notifications n set read_at = now()
  where n.profile_id = v_me and n.type = 'friend_request' and n.read_at is null
    and n.data ->> 'requestId' = v_row.id::text;

  perform public.send_notification(v_row.requester_id, 'friend_accepted', jsonb_build_object(
    'title', 'New friend',
    'body', public.friend_display_name(v_me) || ' accepted your request',
    'profileId', v_me,
    'conversationId', v_conv,
    -- N4c-1b: the values the words are built from.
    'words', 'values', 'name', public.friend_display_name(v_me)));

  -- S20A (c): the game the link carried. The accepter (the link's owner)
  -- invites the requester when the invite checks pass: invites still open,
  -- he isn't in, invited or gone from the game, and the venue is live
  -- (assert_venue_live's check, without raising). The row goes either way.
  select g.booking_id into v_game_id from public.friend_request_games g where g.friendship_id = v_row.id;
  if v_game_id is not null then
    select * into v_booking from public.venue_bookings where id = v_game_id;
    if public.booking_invite_refusal(v_booking, v_me) is null
       and public.booking_invitee_refusal(v_booking.id, v_me, v_row.requester_id) is null
       and not exists (select 1 from public.venues v where v.id = v_booking.venue_id and not public.venue_open(v)) then
      begin
        perform public.booking_invite_send(v_booking, v_me, v_row.requester_id);
      exception when unique_violation then
        null;  -- invited at the same moment by another path
      end;
    end if;
    delete from public.friend_request_games where friendship_id = v_row.id;
  end if;

  return v_conv;
end;
$function$;

-- ---- add_comment_internal: latest in 20261130005342_match_s22_followup.sql ----
create or replace function public.add_comment_internal(p_author uuid, p_post_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_body text := nullif(trim(p_body), '');
  v_post public.posts;
  v_id uuid;
  v_me public.profiles;
begin
  perform public.assert_posts_enabled();
  perform public.assert_can_interact(p_author, true);
  perform public.assert_daily_limit(p_author, 'comment');

  if v_body is null or char_length(v_body) > 500 then
    raise exception 'comment_length';
  end if;
  if not public.post_visible_to(p_author, p_post_id) then
    raise exception 'post_not_found';
  end if;
  select * into v_post from public.posts where id = p_post_id;
  -- A thread never mixes the two communities (an author who has turned 18
  -- can't join their own old under-18 thread either).
  if public.viewer_community(p_author) <> v_post.community then
    raise exception 'community_mismatch';
  end if;
  -- Under-18s' posts: comments only from their followers.
  if v_post.community = 'minor' and p_author <> v_post.author_id
     and not public.follows_player(p_author, v_post.author_id) then
    raise exception 'followers_only';
  end if;

  insert into public.post_comments (post_id, author_id, body, community)
  values (p_post_id, p_author, v_body, v_post.community)
  returning id into v_id;

  if v_post.author_id <> p_author then
    select * into v_me from public.profiles where id = p_author;
    perform public.send_notification(v_post.author_id, 'post_commented', jsonb_build_object(
      'title', 'New comment',
      'body', coalesce(public.community_display_name(v_me), 'Player') || ' commented on your post',
      'post_id', p_post_id, 'comment_id', v_id,
      -- N4c-1b: the values the words are built from.
      'words', 'values', 'name', coalesce(public.community_display_name(v_me), 'Player'))
      -- S22: who commented, when the author may see them.
      || jsonb_strip_nulls(jsonb_build_object('profileId', public.visible_profile_id(v_post.author_id, p_author))));
  end if;
  return v_id;
end;
$$;

-- ---- toggle_like: latest in 20261130005342_match_s22_followup.sql ----
create or replace function public.toggle_like(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_post public.posts;
  v_liked boolean;
  v_profile public.profiles;
begin
  perform public.assert_posts_enabled();
  perform public.assert_can_interact(v_me, false);
  if not public.post_visible_to(v_me, p_post_id) then
    raise exception 'post_not_found';
  end if;
  select * into v_post from public.posts where id = p_post_id;
  if public.viewer_community(v_me) <> v_post.community then
    raise exception 'community_mismatch';
  end if;

  delete from public.post_likes where post_id = p_post_id and profile_id = v_me;
  if found then
    v_liked := false;
  else
    insert into public.post_likes (post_id, profile_id) values (p_post_id, v_me);
    v_liked := true;
    -- One like notice per post per hour.
    if v_post.author_id <> v_me and not exists (
      select 1 from public.notifications n
      where n.profile_id = v_post.author_id and n.type = 'post_liked'
        and n.data ->> 'post_id' = p_post_id::text and n.created_at > now() - interval '1 hour'
    ) then
      select * into v_profile from public.profiles where id = v_me;
      perform public.send_notification(v_post.author_id, 'post_liked', jsonb_build_object(
        'title', 'New like',
        'body', coalesce(public.community_display_name(v_profile), 'Player') || ' liked your post',
        'post_id', p_post_id,
        -- N4c-1b: the values the words are built from.
        'words', 'values', 'name', coalesce(public.community_display_name(v_profile), 'Player'))
        -- S22: who liked it, when the author may see them.
        || jsonb_strip_nulls(jsonb_build_object('profileId', public.visible_profile_id(v_post.author_id, v_me))));
    end if;
  end if;

  return jsonb_build_object('liked', v_liked,
    'likeCount', (select count(*) from public.post_likes where post_id = p_post_id));
end;
$$;

-- ---- invite_to_post: latest in 20261202011053_match_post_invites.sql ----
create or replace function public.invite_to_post(p_post_id uuid, p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_post public.posts;
  v_profile public.profiles;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_posts_enabled();
  perform public.assert_can_interact(v_me, false);

  if not public.post_visible_to(v_me, p_post_id) then
    raise exception 'post_not_found';
  end if;
  select * into v_post from public.posts where id = p_post_id;
  if v_post.author_id <> v_me then
    raise exception 'not_author';
  end if;
  -- Accepted friends only; a block either way ends it (are_friends).
  if not public.are_friends(v_me, p_profile_id) then
    raise exception 'not_friends';
  end if;
  -- Adult<->minor and deleted accounts: as the other friend invites.
  if public.visible_profile_id(v_me, p_profile_id) is null then
    raise exception 'player_not_available';
  end if;
  if not public.post_visible_to(p_profile_id, p_post_id) then
    raise exception 'cant_see_post';
  end if;

  insert into public.post_invites (post_id, profile_id, invited_by)
  values (p_post_id, p_profile_id, v_me)
  on conflict (post_id, profile_id) do nothing;
  if not found then
    raise exception 'already_invited';
  end if;

  select * into v_profile from public.profiles where id = v_me;
  perform public.send_notification(p_profile_id, 'post_invite', jsonb_build_object(
    'title', 'Post invite',
    'body', coalesce(public.community_display_name(v_profile), 'Player') || ' invited you to a post',
    'post_id', p_post_id,
    -- N4c-1b: the values the words are built from.
    'words', 'values', 'name', coalesce(public.community_display_name(v_profile), 'Player'))
    || public.notice_ids(public.visible_profile_id(p_profile_id, v_me), null));
end;
$$;

-- ---- send_message: latest in 20261201110754_pay_notification_ids.sql ----
CREATE OR REPLACE FUNCTION public.send_message(p_conversation_id uuid, p_body text, p_client_id uuid)
 RETURNS TABLE(id uuid, client_id uuid, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
  v_side uuid;
  v_others uuid[];
  v_refusal text;
  v_body text;
  v_row public.messages;
  v_other uuid;
  v_title text;
begin
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if p_client_id is null then
    raise exception 'client_id_required';
  end if;

  -- A retry of a send that already went through returns it again.
  select * into v_row from public.messages m where m.sender_id = v_me and m.client_id = p_client_id;
  if found then
    if v_row.conversation_id <> p_conversation_id then
      raise exception 'client_id_reused';
    end if;
    return query select v_row.id, v_row.client_id, v_row.created_at;
    return;
  end if;

  v_side := public.my_conversation_side(p_conversation_id);
  select array_agg(o.profile_id) into v_others from public.conversation_others(p_conversation_id, v_me) o;
  if v_others is null then
    raise exception 'no_captain';
  end if;
  v_refusal := public.message_refusal(v_me, v_others);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  v_body := public.message_body(p_body);
  perform public.assert_message_rate(v_me);

  insert into public.messages (conversation_id, sender_id, sender_team_id, body, client_id)
  values (p_conversation_id, v_me, v_side, v_body, p_client_id)
  returning * into v_row;

  update public.conversations set last_message_at = v_row.created_at where conversations.id = p_conversation_id;

  insert into public.conversation_reads as r (conversation_id, profile_id, last_read_at, last_delivered_at)
  values (p_conversation_id, v_me, v_row.created_at, v_row.created_at)
  on conflict (conversation_id, profile_id)
  do update set last_read_at = greatest(r.last_read_at, excluded.last_read_at),
                last_delivered_at = greatest(r.last_delivered_at, excluded.last_delivered_at);

  -- Push the other side, once per unread run.
  v_title := public.message_display_name(v_me);
  foreach v_other in array v_others loop
    if not exists (
      select 1 from public.messages m
      left join public.conversation_reads r on r.conversation_id = m.conversation_id and r.profile_id = v_other
      where m.conversation_id = p_conversation_id
        and m.id <> v_row.id
        and m.sender_id is distinct from v_other
        and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
    ) then
      perform public.send_notification(v_other, 'message_new', jsonb_build_object(
        'title', v_title,
        'body', left(v_body, 100),
        'conversationId', p_conversation_id,
        -- N4c-1b: the values the words are built from (the message as typed).
        'words', 'values', 'sender', v_title, 'message', left(v_body, 100))
        || public.notice_ids(public.visible_profile_id(v_other, v_me), null));
    end if;
  end loop;

  return query select v_row.id, v_row.client_id, v_row.created_at;
end;
$function$;

-- ---- pass_captaincy: latest in 20261127140000_match_s20a_teams.sql ----
create or replace function public.pass_captaincy(p_team_id uuid, p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_team public.teams;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if public.my_team_role_locked(p_team_id) is distinct from 'captain' then
    raise exception 'not_captain';
  end if;
  if p_profile_id = auth.uid() then
    raise exception 'already_captain';
  end if;
  select role into v_role from public.team_members where team_id = p_team_id and profile_id = p_profile_id for update;
  if v_role is null then
    raise exception 'not_member';
  end if;

  update public.team_members set role = v_role where team_id = p_team_id and profile_id = auth.uid();
  update public.team_members set role = 'captain' where team_id = p_team_id and profile_id = p_profile_id;

  select * into v_team from public.teams where id = p_team_id;
  perform public.send_notification(p_profile_id, 'team_captain', jsonb_build_object(
    'title', 'You''re captain',
    'body', format('You''re now captain of %s.', v_team.name),
    'teamId', p_team_id,
    -- N4c-1b: the values the words are built from.
    'words', 'values', 'team', v_team.name));
end;
$$;

-- ---- remove_team_member: latest in 20261206204506_match_e1_efek_signup.sql ----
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
    'body', format('You''re no longer in %s.', v_team.name),
    -- N4c-1b: the values the words are built from.
    'words', 'values', 'team', v_team.name)
    || public.notice_ids(null, p_team_id));
end;
$function$;

-- ---- create_my_team: latest in 20261205150059_match_team_names_and_seasons.sql ----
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
      'teamId', v_team.id,
      -- N4c-1b: the values the words are built from.
      'words', 'values', 'inviter', v_captain, 'team', v_team.name));
  end loop;

  return v_team;
end;
$$;

-- ---- invite_team_member: latest in 20261206204506_match_e1_efek_signup.sql ----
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
    jsonb_build_object('inviteId', v_invite.id, 'teamId', p_team_id,
      -- N4c-1b: the values the words are built from; a substitute's invite is its own variant.
      'words', 'values', 'inviter', v_inviter, 'team', v_team.name)
    || case when p_role = 'substitute' then jsonb_build_object('variant', 'substitute') else '{}'::jsonb end
    -- E1: the app shows an EFEK invite's line and buttons.
    || case when v_efek.id is null then '{}'::jsonb else jsonb_build_object('tournamentId', v_efek.id) end
  );

  return v_invite;
end;
$$;

-- ---- decline_invite: latest in 20261208134139_match_n4c_notification_values.sql ----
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
        'inviteId', v_invite.id, 'bookingId', v_invite.booking_id, 'profileId', auth.uid(),
        -- N4c-1a: the values the words are built from.
        'words', 'values', 'name', v_name, 'day', to_char(v_booking.booking_day, 'YYYY-MM-DD'),
        'time', to_char(v_booking.start_time, 'HH24:MI')));
    else
      select * into v_team from public.teams where id = v_invite.team_id;
      perform public.send_notification(v_invite.invited_by, 'team_invite_declined', jsonb_build_object(
        'title', 'Team invite',
        'body', format('%s declined to join %s.', v_name, v_team.name),
        'inviteId', v_invite.id, 'teamId', v_invite.team_id, 'profileId', auth.uid(),
        -- N4c-1b: the values the words are built from.
        'words', 'values', 'name', v_name, 'team', v_team.name)
        -- E1 decision 9: on an EFEK team's decline the captain gets Resend.
        || coalesce((select jsonb_build_object('tournamentId', t.id)
                     from public.efek_team_tournament(v_invite.team_id) t where t.id is not null), '{}'::jsonb));
    end if;
  end if;
  return v_invite;
end;
$$;

-- ---- efek_tell_captain: latest in 20261206204506_match_e1_efek_signup.sql ----
create or replace function public.efek_tell_captain(p_team_id uuid, p_player uuid, p_type text)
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
    'tournamentId', (public.efek_team_tournament(p_team_id)).id,
    -- N4c-1b: the words are built from firstName and teamName above.
    'words', 'values')
    || public.notice_ids(p_player, p_team_id));
end;
$$;

-- ---- reports_auto_hide: latest in 20261128210100_match_s7b_moderation.sql ----
create or replace function public.reports_auto_hide()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reporters integer;
  v_author uuid;
  v_hidden boolean := false;
begin
  if new.context not in ('post', 'comment') then
    return new;
  end if;
  select count(distinct r.reporter_id) into v_reporters
  from public.reports r
  where r.context = new.context and r.context_id = new.context_id and r.resolved_at is null;
  if v_reporters < 3 then
    return new;
  end if;

  if new.context = 'post' then
    update public.posts set hidden_reason = 'reports', hidden_at = now()
    where id = new.context_id and hidden_reason is null
    returning author_id into v_author;
  else
    update public.post_comments set hidden_reason = 'reports', hidden_at = now()
    where id = new.context_id and hidden_reason is null
    returning author_id into v_author;
  end if;
  v_hidden := v_author is not null;

  if v_hidden then
    perform public.send_notification(v_author, 'content_hidden', jsonb_build_object(
      'title', case when new.context = 'post' then 'Post hidden' else 'Comment hidden' end,
      'body', format('Your %s is hidden while we review it. Appeal: %s', new.context, public.moderation_appeal_email()),
      new.context || '_id', new.context_id,
      -- N4c-1b: the variant (post or comment) and values the words are built from.
      'words', 'values', 'variant', new.context, 'appeal_email', public.moderation_appeal_email()));
  end if;
  return new;
end;
$$;

-- ---- admin_moderate: latest in 20261206202656_match_n3b_public_reviews.sql ----
create or replace function public.admin_moderate(
  p_target_kind text,
  p_target_id uuid,
  p_action text,
  p_reason text,
  p_until timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_reason text := nullif(trim(p_reason), '');
  v_subject uuid;
  v_what text;
  v_action_id uuid;
begin
  if v_reason is null then
    raise exception 'reason_required';
  end if;
  if p_target_kind is null
     or p_target_kind not in ('post', 'comment', 'profile', 'flag', 'report', 'venue_review', 'venue_review_reply') then
    raise exception 'invalid_target';
  end if;
  if p_action is null or p_action not in ('remove', 'restore', 'dismiss', 'warn', 'suspend', 'ban', 'lift') then
    raise exception 'invalid_action';
  end if;

  -- Who the item is about.
  case p_target_kind
    when 'post' then select author_id into v_subject from public.posts where id = p_target_id;
    when 'comment' then select author_id into v_subject from public.post_comments where id = p_target_id;
    when 'profile' then select id into v_subject from public.profiles where id = p_target_id;
    when 'flag' then select profile_id into v_subject from public.moderation_flags where id = p_target_id;
    when 'venue_review' then select profile_id into v_subject from public.game_feedback where id = p_target_id;
    when 'venue_review_reply' then
      if not exists (select 1 from public.venue_review_replies where id = p_target_id) then
        raise exception 'not_found';
      end if;
      select written_by into v_subject from public.venue_review_replies where id = p_target_id;
    when 'report' then
      select r.reported_user_id into v_subject from public.reports r
      where coalesce(r.context_id, r.reported_user_id) = p_target_id and r.reported_user_id is not null
      order by r.created_at limit 1;
  end case;
  if v_subject is null and p_target_kind not in ('report', 'venue_review_reply') then
    raise exception 'not_found';
  end if;
  v_what := case p_target_kind when 'post' then 'post' when 'comment' then 'comment' else 'content' end;

  if p_action in ('remove', 'restore')
     and p_target_kind not in ('post', 'comment', 'venue_review', 'venue_review_reply') then
    raise exception 'invalid_action';
  end if;
  if p_action = 'lift' and p_target_kind <> 'profile' then
    raise exception 'invalid_action';
  end if;
  if p_action in ('warn', 'suspend', 'ban') and v_subject is null then
    raise exception 'not_found';
  end if;
  if p_action = 'suspend' and (p_until is null or p_until <= now()) then
    raise exception 'until_required';
  end if;

  -- The content.
  if p_action = 'remove' then
    if p_target_kind = 'post' then
      update public.posts set hidden_reason = 'admin', hidden_at = now() where id = p_target_id;
    elsif p_target_kind = 'comment' then
      update public.post_comments set hidden_reason = 'admin', hidden_at = now() where id = p_target_id;
    elsif p_target_kind = 'venue_review' then
      update public.game_feedback set hidden_at = now(), hidden_by = v_admin where id = p_target_id;
    else
      update public.venue_review_replies set hidden_at = now(), hidden_by = v_admin where id = p_target_id;
    end if;
  elsif p_action = 'restore' and p_target_kind = 'venue_review' then
    update public.game_feedback set hidden_at = null, hidden_by = null where id = p_target_id;
  elsif p_action = 'restore' and p_target_kind = 'venue_review_reply' then
    update public.venue_review_replies set hidden_at = null, hidden_by = null where id = p_target_id;
  elsif p_action = 'restore' or (p_action = 'dismiss' and p_target_kind in ('post', 'comment')) then
    if p_target_kind = 'post' then
      update public.posts set hidden_reason = null, hidden_at = null
      where id = p_target_id and (p_action = 'restore' or hidden_reason = 'reports');
    else
      update public.post_comments set hidden_reason = null, hidden_at = null
      where id = p_target_id and (p_action = 'restore' or hidden_reason = 'reports');
    end if;
  end if;

  -- The player.
  if p_action = 'suspend' then
    insert into public.account_restrictions (profile_id, kind, until, reason, admin_id)
    values (v_subject, 'suspend', p_until, v_reason, v_admin);
  elsif p_action = 'ban' then
    insert into public.account_restrictions (profile_id, kind, until, reason, admin_id)
    values (v_subject, 'ban', null, v_reason, v_admin);
  elsif p_action = 'lift' then
    update public.account_restrictions set lifted_at = now()
    where profile_id = v_subject and lifted_at is null;
  end if;

  -- The item's reports or flag are dealt with.
  if p_target_kind = 'flag' then
    update public.moderation_flags set resolved_at = now() where id = p_target_id and resolved_at is null;
  else
    update public.reports set resolved_at = now()
    where resolved_at is null
      and (coalesce(context_id, reported_user_id) = p_target_id
           or (p_target_kind = 'profile' and context = 'player' and reported_user_id = p_target_id));
  end if;

  insert into public.moderation_actions (admin_id, target_kind, target_id, subject_id, action, reason, until)
  values (v_admin, p_target_kind, p_target_id, v_subject, p_action, v_reason,
          case when p_action = 'suspend' then p_until end)
  returning id into v_action_id;

  -- The statement of reasons (DSA): what, why, and how to appeal.
  if p_action = 'remove' and v_subject is not null then
    perform public.send_notification(v_subject, 'content_removed', jsonb_build_object(
      'title', initcap(v_what) || ' removed',
      'body', format('Your %s was removed: %s. Appeal: %s', v_what, v_reason, public.moderation_appeal_email()),
      p_target_kind || '_id', p_target_id, 'action_id', v_action_id,
      -- N4c-1b: the variant (post, comment or content) and values; the reason as typed.
      'words', 'values', 'variant', v_what, 'reason', v_reason, 'appeal_email', public.moderation_appeal_email()));
  elsif p_action = 'warn' then
    perform public.send_notification(v_subject, 'account_warned', jsonb_build_object(
      'title', 'Warning',
      'body', format('You broke our community guidelines: %s. Appeal: %s', v_reason, public.moderation_appeal_email()),
      'action_id', v_action_id,
      -- N4c-1b: the values the words are built from; the reason as typed.
      'words', 'values', 'reason', v_reason, 'appeal_email', public.moderation_appeal_email()));
  elsif p_action = 'suspend' then
    perform public.send_notification(v_subject, 'account_restricted', jsonb_build_object(
      'title', 'Account suspended',
      'body', format('You can''t post, comment or like until %s: %s. Appeal: %s',
                     to_char(p_until at time zone 'Asia/Nicosia', 'DD/MM/YYYY HH24:MI'), v_reason,
                     public.moderation_appeal_email()),
      'until', p_until, 'action_id', v_action_id,
      -- N4c-1b: the values the words are built from. The end is the same exact Cyprus
      -- date and time in every language, year included (a DSA statement of reasons).
      'words', 'values', 'variant', 'suspend', 'reason', v_reason, 'appeal_email', public.moderation_appeal_email(),
      'until_date', to_char(p_until at time zone 'Asia/Nicosia', 'DD/MM/YYYY'),
      'until_time', to_char(p_until at time zone 'Asia/Nicosia', 'HH24:MI')));
  elsif p_action = 'ban' then
    perform public.send_notification(v_subject, 'account_restricted', jsonb_build_object(
      'title', 'Account banned',
      'body', format('You can no longer post, comment or like: %s. Appeal: %s', v_reason, public.moderation_appeal_email()),
      'action_id', v_action_id,
      -- N4c-1b: the values the words are built from; the reason as typed.
      'words', 'values', 'variant', 'ban', 'reason', v_reason, 'appeal_email', public.moderation_appeal_email()));
  end if;

  return v_action_id;
end;
$$;

-- ---- notify_squad_post_created: latest in 20261201110754_pay_notification_ids.sql ----
CREATE OR REPLACE FUNCTION public.notify_squad_post_created()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venue_name text;
  v_poster_name text;
  v_team_name text;
  v_when text;
  v_title text;
  v_body text;
  v_recipient uuid;
  v_values jsonb;  -- N4c-1b: the variant and values the words are built from.
begin
  select name into v_venue_name from public.venues where id = new.venue_id;
  -- "Sat 18:00" — Cyprus local time, same zone convention as
  -- supabase/scores.sql etc. Kept short: this also has to fit a push
  -- notification body alongside the subject/position/venue.
  v_when := to_char(new.scheduled_at at time zone 'Asia/Nicosia', 'Dy HH24:MI');

  if new.type = 'players' then
    select username into v_poster_name from public.profiles where id = new.posted_by;
    -- Items 2/5 — naming the specific position (when given) up front is what
    -- lets a recipient tell at a glance whether this post is relevant to
    -- them, instead of a generic "needs players" every time.
    v_title := case when new.position_needed is not null then 'Needs a ' || new.position_needed
      else 'Looking for players' end;
    v_body := coalesce(v_poster_name, 'Someone') ||
      (case when new.position_needed is not null then ' needs a ' || new.position_needed
        else ' needs players' end) ||
      ' — ' || new.format || ' at ' || coalesce(v_venue_name, 'a venue') || ', ' || v_when;
    -- N4c-1b: the position as its code (it has words); the name as shown.
    v_values := jsonb_strip_nulls(jsonb_build_object(
      'variant', case when new.position_needed is not null then 'players_position' else 'players' end,
      'name', coalesce(v_poster_name, 'Someone'), 'position_code', new.position_needed));
  else
    select name into v_team_name from public.teams where id = new.team_id;
    -- Item 3 — informational only, never a hard filter (see
    -- squad_post_notification_recipients — matching stays city+format only).
    v_title := case when new.level_needed is not null then 'Looking for a ' || new.level_needed || '-level opponent'
      else 'Looking for opposition' end;
    v_body := coalesce(v_team_name, 'A team') ||
      (case when new.level_needed is not null then ' is looking for a ' || new.level_needed || '-level opponent'
        else ' wants a match' end) ||
      ' — ' || new.format || ' at ' || coalesce(v_venue_name, 'a venue') || ', ' || v_when;
    -- N4c-1b: the level as its raw tier code (shown as stored until it has words).
    v_values := jsonb_strip_nulls(jsonb_build_object(
      'variant', case when new.level_needed is not null then 'opposition_level' else 'opposition' end,
      'team', coalesce(v_team_name, 'A team'), 'level_code', new.level_needed));
  end if;
  -- N4c-1b: the format as its raw code; the kickoff as v_when shows it, in Cyprus time.
  v_values := v_values || jsonb_build_object('words', 'values',
    'format_code', new.format, 'venue', coalesce(v_venue_name, 'a venue'),
    'kickoff_weekday', to_char(new.scheduled_at at time zone 'Asia/Nicosia', 'YYYY-MM-DD'),
    'time', to_char(new.scheduled_at at time zone 'Asia/Nicosia', 'HH24:MI'));

  for v_recipient in select recipients.profile_id from public.squad_post_notification_recipients(new.id) as recipients
  loop
    insert into public.notifications (profile_id, type, title, body, data)
    values (v_recipient, 'squad_post', v_title, v_body, jsonb_build_object('postId', new.id, 'postType', new.type)
      || public.notice_ids(public.visible_profile_id(v_recipient, new.posted_by), null)
      || v_values);  -- N4c-1b: the values.
  end loop;

  return new;
end;
$function$;

-- ---- notify_squad_post_joiner: latest in 20261201110754_pay_notification_ids.sql ----
CREATE OR REPLACE FUNCTION public.notify_squad_post_joiner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post public.squad_posts;
  v_joiner_name text;
begin
  select * into v_post from public.squad_posts where id = new.post_id;

  if v_post.posted_by is null or v_post.posted_by = new.profile_id then
    return new;
  end if;

  select username into v_joiner_name from public.profiles where id = new.profile_id;

  insert into public.notifications (profile_id, type, title, body, data)
  values (
    v_post.posted_by,
    'squad_post',
    'New player joined',
    coalesce(v_joiner_name, 'A player') || ' joined your "need players" post',
    jsonb_build_object('postId', v_post.id, 'postType', v_post.type,
      -- N4c-1b: the variant and values the words are built from.
      'words', 'values', 'variant', 'joined', 'name', coalesce(v_joiner_name, 'A player'))
      || public.notice_ids(public.visible_profile_id(v_post.posted_by, new.profile_id), null)
  );

  return new;
end;
$function$;

-- ---- notify_squad_post_matched: latest in 20261201110754_pay_notification_ids.sql ----
CREATE OR REPLACE FUNCTION public.notify_squad_post_matched()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_recipient uuid;
begin
  if new.status <> 'matched' or old.status is not distinct from new.status then
    return new;
  end if;

  if new.posted_by is not null then
    insert into public.notifications (profile_id, type, title, body, data)
    values (
      new.posted_by,
      'squad_post',
      'Your post was matched',
      'Your "' || new.type || '" post found a match.',
      jsonb_build_object('postId', new.id, 'postType', new.type,
        -- N4c-1b: a variant per post type, whose English quotes the type.
        'words', 'values', 'variant', 'matched_' || new.type)
    );
  end if;

  for v_recipient in
    select profile_id from public.squad_post_joiners where post_id = new.id
  loop
    insert into public.notifications (profile_id, type, title, body, data)
    values (
      v_recipient,
      'squad_post',
      'Game confirmed',
      'A game you joined is now confirmed.',
      jsonb_build_object('postId', new.id, 'postType', new.type,
        -- N4c-1b: the variant the words are built from.
        'words', 'values', 'variant', 'confirmed')
        || public.notice_ids(public.visible_profile_id(v_recipient, new.posted_by), null)
    );
  end loop;

  return new;
end;
$function$;

-- ---- games_notify_once: latest in 20261129031657_match_g5_games_leaderboards.sql ----
create or replace function public.games_notify_once(p_profile_id uuid, p_day date, p_kind text, p_data jsonb, p_now timestamptz)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_local time := (p_now at time zone 'Asia/Nicosia')::time;
  v_inserted integer;
begin
  if v_local < time '09:00' or v_local >= time '22:00' then
    return false;
  end if;
  if not coalesce(
    (select s.enabled from public.notification_settings s where s.profile_id = p_profile_id and s.type = 'futty_games'),
    (select t.default_enabled from public.notification_types t where t.type = 'futty_games')
  ) then
    return false;
  end if;
  if public.profile_is_deleted(p_profile_id) then
    return false;
  end if;

  insert into public.games_notifications_log (profile_id, day, kind, sent_at)
  values (p_profile_id, p_day, p_kind, p_now)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return false;
  end if;

  perform public.send_notification(p_profile_id, 'futty_games', p_data || jsonb_build_object('kind', p_kind,
    -- N4c-1b: the kind is the variant the words are built from (ready, streak, friend_beat).
    'words', 'values', 'variant', p_kind));
  return true;
end;
$$;

-- ---- game_plays_notify_friends: latest in 20261129031657_match_g5_games_leaderboards.sql ----
create or replace function public.game_plays_notify_friends()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old integer := public.games_play_points(old);
  v_new integer := public.games_play_points(new);
  v_at timestamptz := case when old.finished_at is null and new.finished_at is not null then new.finished_at else now() end;
  v_name text;
  v_game text;
  r record;
begin
  if v_new <= v_old or not public.games_play_counts(new) then
    return null;
  end if;
  select public.minor_first_name(p.first_name, p.full_name) into v_name
  from public.profiles p where p.id = new.profile_id;
  select g.title into v_game from public.games g where g.id = new.game_id;

  for r in
    select fp.profile_id
    from public.friendships f
    join public.game_plays fp
      on fp.profile_id = case when f.requester_id = new.profile_id then f.addressee_id else f.requester_id end
     and fp.puzzle_id = new.puzzle_id
    where f.status = 'accepted'
      and (f.requester_id = new.profile_id or f.addressee_id = new.profile_id)
      and public.games_play_counts(fp)
      and public.games_play_points(fp) >= v_old
      and public.games_play_points(fp) < v_new
      and not public.blocked_between(new.profile_id, fp.profile_id)
    order by fp.profile_id
  loop
    perform public.games_notify_once(r.profile_id, new.day, 'friend_beat', jsonb_build_object(
      'title', v_name || ' beat your score in ' || v_game,
      'gameId', new.game_id,
      'profileId', new.profile_id,
      -- N4c-1b: the values the words are built from; the game as its id.
      'name', v_name, 'game_code', new.game_id), v_at);
  end loop;
  return null;
end;
$$;
