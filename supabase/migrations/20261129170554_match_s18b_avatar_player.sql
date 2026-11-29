-- S18b: footballer avatars (decided by Panos, 29 November). Besides initials
-- (the default), a kit (pay_profile_avatar) and the existing illustrations
-- (pay_avatar_illustration, which keep rendering but leave the picker), a
-- player can build a footballer: an Avataaars face and a shirt we draw. Only
-- the choices are stored, never an image. The allowed lists are the ones in
-- lib/avatar-player.ts, and lib/avatar-player.test.ts checks that the lists
-- below match them.
--
--   avatar_style       adds 'player'
--   avatar_kit_colour  the shirt colour (primary), reused: same kit colour check
--   avatar_number      the shirt number, reused: same 1 to 99 check
--   avatar_player      jsonb with exactly six string keys: skin, hair,
--                      hairColour, facialHair, secondary (a kit colour) and
--                      pattern. No other key, so no names, crests or images.
--
-- A 'player' avatar needs all three. Owner only, as for the other avatar
-- columns: authenticated gets column-level UPDATE on avatar_player, and the
-- existing owner-only update policy keeps other players' rows read-only.
--
-- Under-18s may build a footballer, but never with facial hair
-- (is_minor_dob, Cyprus date). A trigger refuses it when the choices change.
-- The date of birth is set once and then locked (match_age_safety), so the
-- only other way is a beard picked before the date is set: setting an
-- under-18 date then resets facialHair to 'none' instead of refusing the date.
--
-- Other players see the footballer wherever they see the avatar: every
-- function that returns the avatar columns also returns avatar_player, right
-- after avatar_illustration (avatarPlayer after avatarIllustration in the JSON
-- builders). Nothing reads these results by position: conversation_header and
-- list_my_conversations read conversation_other_side by name, and
-- my_unread_message_count reads list_my_conversations().unread by name. The
-- table functions' return types change, so each is dropped (no cascade) and
-- created again from its latest definition (as the database has it on master
-- today, listed per function below) with only the avatar_player column added,
-- the same security settings and exactly the same grants. The three JSON
-- builders keep their signature and grants and are replaced in place.

alter table public.profiles
  drop constraint profiles_avatar_style_check,
  add column avatar_player jsonb,
  add constraint profiles_avatar_style_check
    check (avatar_style in ('initials', 'kit', 'illustration', 'player')),
  -- coalesce(..., false): a missing key or a JSON null gives null, which a check would otherwise let through.
  add constraint profiles_avatar_player_check
    check (avatar_player is null or coalesce(
      jsonb_typeof(avatar_player) = 'object'
      and avatar_player ?& array['skin', 'hair', 'hairColour', 'facialHair', 'secondary', 'pattern']
      and avatar_player - array['skin', 'hair', 'hairColour', 'facialHair', 'secondary', 'pattern'] = '{}'::jsonb
      and (avatar_player ->> 'skin') in ('tone1', 'tone2', 'tone3', 'tone4', 'tone5')
      and (avatar_player ->> 'hair') in (
        'none', 'shortFlat', 'shortRound', 'shortWaved', 'shortCurly', 'theCaesar', 'theCaesarAndSidePart', 'sides',
        'shavedSides', 'frizzle', 'fro', 'froBand', 'dreads', 'dreads01', 'dreads02', 'shaggy', 'shaggyMullet', 'curly',
        'curvy', 'bob', 'bun', 'bigHair', 'frida', 'longButNotTooLong', 'miaWallace', 'straight01', 'straight02',
        'straightAndStrand')
      and (avatar_player ->> 'hairColour') in (
        'black', 'brownDark', 'brown', 'auburn', 'blonde', 'blondeGolden', 'red', 'platinum', 'silverGray', 'pastelPink')
      and (avatar_player ->> 'facialHair') in (
        'none', 'beardLight', 'beardMedium', 'beardMajestic', 'moustacheFancy', 'moustacheMagnum')
      and (avatar_player ->> 'secondary') in (
        'kitRed', 'kitBlue', 'kitSky', 'kitGreen', 'kitYellow', 'kitOrange', 'kitBlack', 'kitWhite')
      and (avatar_player ->> 'pattern') in ('plain', 'stripes', 'hoops', 'halves', 'sash'),
      false)),
  add constraint profiles_avatar_player_required_check
    check (avatar_style <> 'player'
           or (avatar_player is not null and avatar_kit_colour is not null and avatar_number is not null));

grant update (avatar_player) on public.profiles to authenticated;

-- Under-18s: no facial hair ---------------------------------------------------

create function public.profiles_avatar_player_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.avatar_player is null
     or (new.avatar_player ->> 'facialHair') is not distinct from 'none'
     or not public.is_minor_dob(new.date_of_birth) then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.avatar_player is not distinct from old.avatar_player then
    -- Only the date of birth changed (set once, from empty): drop the facial hair.
    new.avatar_player := jsonb_set(new.avatar_player, '{facialHair}', '"none"');
    return new;
  end if;
  raise exception 'avatar_facial_hair_adults_only' using errcode = 'check_violation';
end;
$$;

revoke all on function public.profiles_avatar_player_guard() from public, anon, authenticated;
grant execute on function public.profiles_avatar_player_guard() to service_role;

create trigger profiles_avatar_player_guard
  before insert or update of avatar_player, date_of_birth on public.profiles
  for each row execute function public.profiles_avatar_player_guard();

-- Table functions: dropped first (the conversation ones together), then created in order.

drop function public.conversation_header(uuid);
drop function public.list_my_conversations();
drop function public.conversation_other_side(uuid, uuid);

-- conversation_other_side (latest: 20261125135506_pay_avatar_illustration.sql) ----

create function public.conversation_other_side(p_conversation_id uuid, p_me uuid)
 RETURNS TABLE(title text, subtitle text, other_profile_id uuid, other_team_id uuid, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_conv public.conversations;
  v_my_team uuid;
  v_other_team uuid;
  v_other uuid;
begin
  select * into v_conv from public.conversations where id = p_conversation_id;
  if v_conv.kind = 'captains' then
    select p.team_id into v_my_team from public.conversation_participants(p_conversation_id) p
    where p.profile_id = p_me order by p.team_id limit 1;
    v_other_team := case when v_my_team = v_conv.team_a_id then v_conv.team_b_id else v_conv.team_a_id end;
    select tm.profile_id into v_other from public.team_members tm
    where tm.team_id = v_other_team and tm.role = 'captain' and tm.profile_id <> p_me
    order by tm.joined_at, tm.profile_id limit 1;
    return query
      -- No captain right now: the team's name.
      select case when v_other is null then t.name else public.message_display_name(v_other) end,
             t.name, v_other, v_other_team,
             pr.avatar_style, pr.avatar_kit_colour, pr.avatar_number, pr.avatar_illustration, pr.avatar_player
      from public.teams t
      left join public.profiles pr on pr.id = v_other and not public.profile_is_deleted(v_other)
      where t.id = v_other_team;
  else
    v_other := case when v_conv.profile_a_id = p_me then v_conv.profile_b_id else v_conv.profile_a_id end;
    return query
      select public.message_display_name(v_other),
             (select t.name from public.team_members tm join public.teams t on t.id = tm.team_id
              where tm.profile_id = v_other order by tm.joined_at, t.id limit 1),
             v_other, null::uuid,
             pr.avatar_style, pr.avatar_kit_colour, pr.avatar_number, pr.avatar_illustration, pr.avatar_player
      from (select 1) one
      left join public.profiles pr on pr.id = v_other and not public.profile_is_deleted(v_other);
  end if;
end;
$function$;

revoke all on function public.conversation_other_side(uuid, uuid) from public, anon, authenticated;
grant execute on function public.conversation_other_side(uuid, uuid) to service_role;

-- list_my_conversations (latest: 20261125135506_pay_avatar_illustration.sql) ----

create function public.list_my_conversations()
 RETURNS TABLE(id uuid, kind text, title text, subtitle text, other_profile_id uuid, other_team_id uuid, avatar_style text, avatar_kit_colour text, avatar_number smallint, last_body text, last_at timestamp with time zone, last_mine boolean, unread integer, avatar_illustration text, avatar_player jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select c.id, c.kind, o.title, o.subtitle, o.other_profile_id, o.other_team_id,
         o.avatar_style, o.avatar_kit_colour, o.avatar_number,
         last.body, last.created_at, last.sender_id = auth.uid(),
         (select count(*)::integer from public.messages m
          where m.conversation_id = c.id and m.sender_id is distinct from auth.uid()
            and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)),
         o.avatar_illustration, o.avatar_player
  from public.conversations c
  cross join lateral public.conversation_other_side(c.id, auth.uid()) o
  cross join lateral (
    select m.body, m.created_at, m.sender_id from public.messages m
    where m.conversation_id = c.id order by m.created_at desc, m.id desc limit 1
  ) last
  left join public.conversation_reads r on r.conversation_id = c.id and r.profile_id = auth.uid()
  where auth.uid() is not null
    and c.last_message_at is not null
    and exists (select 1 from public.conversation_participants(c.id) p where p.profile_id = auth.uid())
  order by last.created_at desc, c.id;
$function$;

revoke all on function public.list_my_conversations() from public, anon;
grant execute on function public.list_my_conversations() to authenticated, service_role;

-- conversation_header (latest: 20261125135506_pay_avatar_illustration.sql) -----

create function public.conversation_header(p_conversation_id uuid)
 RETURNS TABLE(id uuid, kind text, title text, subtitle text, other_profile_id uuid, other_team_id uuid, my_team_id uuid, avatar_style text, avatar_kit_colour text, avatar_number smallint, send_refusal text, blocked_by_me boolean, other_read_at timestamp with time zone, other_delivered_at timestamp with time zone, friend_team_id uuid, my_captain_team_id uuid, avatar_illustration text, avatar_player jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
  v_side uuid;
  v_others uuid[];
  v_kind text;
begin
  v_side := public.my_conversation_side(p_conversation_id);
  select array_agg(o.profile_id) into v_others from public.conversation_others(p_conversation_id, v_me) o;
  select c.kind into v_kind from public.conversations c where c.id = p_conversation_id;

  return query
    select p_conversation_id, v_kind, s.title, s.subtitle, s.other_profile_id, s.other_team_id, v_side,
           s.avatar_style, s.avatar_kit_colour, s.avatar_number,
           case when v_others is null then 'no_captain' else public.message_refusal(v_me, v_others) end,
           exists (select 1 from public.blocked_users b where b.blocker_id = v_me and b.blocked_id = s.other_profile_id),
           (select max(r.last_read_at) from public.conversation_reads r
            where r.conversation_id = p_conversation_id and r.profile_id = any (coalesce(v_others, '{}'))),
           (select max(r.last_delivered_at) from public.conversation_reads r
            where r.conversation_id = p_conversation_id and r.profile_id = any (coalesce(v_others, '{}'))),
           -- Friend chats, "Team vs team": a team each of them captains.
           case when v_kind = 'friends' then
             (select tm.team_id from public.team_members tm
              where tm.profile_id = s.other_profile_id and tm.role = 'captain' order by tm.joined_at, tm.team_id limit 1)
           end,
           case when v_kind = 'friends' then
             (select tm.team_id from public.team_members tm
              where tm.profile_id = v_me and tm.role = 'captain' order by tm.joined_at, tm.team_id limit 1)
           end,
           s.avatar_illustration, s.avatar_player
    from public.conversation_other_side(p_conversation_id, v_me) s;
end;
$function$;

revoke all on function public.conversation_header(uuid) from public, anon;
grant execute on function public.conversation_header(uuid) to authenticated, service_role;

-- community_feed (latest: 20261128210000_match_s7b_posts.sql) ------------------

drop function public.community_feed(text, timestamp with time zone, uuid, integer);

create function public.community_feed(p_scope text, p_before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 20)
 RETURNS TABLE(kind text, item_id uuid, sort_at timestamp with time zone, actor_kind text, actor_id uuid, actor_name text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb, post_type text, post_status text, scheduled_at timestamp with time zone, format text, venue_name text, spots integer, level_min numeric, level_max numeric, v2 boolean, mine boolean, can_message boolean, league boolean, side_a_label text, side_a_team_id uuid, side_b_label text, side_b_team_id uuid, side_a_score integer, side_b_score integer, forfeit_side text, booking_id uuid, post_body text, post_audience text, photo_count smallint, shared_match_id uuid, like_count integer, comment_count integer, liked boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_posts_on boolean := (public.app_rules_now()).posts_enabled;
  v_my_city text;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if p_scope is null or p_scope not in ('for_you', 'following', 'mine', 'city') then
    raise exception 'invalid_scope';
  end if;
  select nullif(trim(p.city), '') into v_my_city from public.profiles p where p.id = v_me;

  return query
    with followed_teams as (
      select f.target_id as team_id from public.user_follows f
      where f.follower_id = v_me and f.target_type = 'team'
    ),
    followed_players as (
      select f.target_id as profile_id from public.user_follows f
      where f.follower_id = v_me and f.target_type = 'player'
        and public.community_player_visible(v_me, f.target_id)
    ),
    open_posts as (
      select fm.* from public.find_matches() fm
      where p_scope in ('for_you', 'following', 'city')
    ),
    post_rows as (
      select sp.id, sp.created_at, sp.posted_by, sp.team_id, sp.type, sp.status, sp.scheduled_at, sp.format,
             sp.venue_id, sp.venue_booking_id,
             op.capacity, op.players_in, op.level_min, op.level_max,
             (op.post_id is not null) as is_open
      from public.squad_posts sp
      left join open_posts op on op.post_id = sp.id
      where (p_scope = 'mine' and sp.posted_by = v_me)
         or (p_scope = 'for_you' and op.post_id is not null)
         or (p_scope = 'following' and op.post_id is not null
             and (sp.team_id in (select team_id from followed_teams)
                  or sp.posted_by in (select profile_id from followed_players)))
         or (p_scope = 'city' and op.post_id is not null and v_my_city is not null
             and exists (select 1 from public.venues cv where cv.id = sp.venue_id and cv.city = v_my_city))
    ),
    posts as (
      select
        'squad_post'::text as kind,
        r.id as item_id,
        r.created_at as sort_at,
        case when r.team_id is not null and r.type = 'opposition' then 'team' else 'player' end as actor_kind,
        case when r.team_id is not null and r.type = 'opposition' then r.team_id else r.posted_by end as actor_id,
        case when r.team_id is not null and r.type = 'opposition' then t.name
             else coalesce(public.community_display_name(pp), 'Player') end as actor_name,
        pp.avatar_style, pp.avatar_kit_colour, pp.avatar_number, pp.avatar_illustration, pp.avatar_player,
        r.type as post_type,
        r.status as post_status,
        r.scheduled_at,
        r.format,
        v.name as venue_name,
        case when r.is_open and r.type = 'players' and r.capacity is not null
             then greatest(r.capacity - coalesce(r.players_in, 0), 0) end as spots,
        r.level_min,
        r.level_max,
        (b.booking_kind is not null) as v2,
        (r.posted_by = v_me) as mine,
        (r.posted_by is not null and r.posted_by <> v_me
         and public.are_friends(v_me, r.posted_by)
         and public.community_player_visible(v_me, r.posted_by)) as can_message,
        null::boolean as league,
        null::text as side_a_label, null::uuid as side_a_team_id,
        null::text as side_b_label, null::uuid as side_b_team_id,
        null::integer as side_a_score, null::integer as side_b_score, null::text as forfeit_side,
        -- Only my own post's booking: the game "Open post" opens.
        case when r.posted_by = v_me then r.venue_booking_id end as booking_id,
        null::text as post_body, null::text as post_audience, null::smallint as photo_count,
        null::uuid as shared_match_id, null::integer as like_count, null::integer as comment_count,
        null::boolean as liked
      from post_rows r
      left join public.profiles pp on pp.id = r.posted_by
      left join public.teams t on t.id = r.team_id
      left join public.venues v on v.id = r.venue_id
      left join public.venue_bookings b on b.id = r.venue_booking_id
      -- Never a post by someone blocked either way.
      where r.posted_by is null or r.posted_by = v_me or not public.blocked_between(v_me, r.posted_by)
    ),
    -- One row per confirmed match reached through a follow: a followed team
    -- (side a first), otherwise a followed, visible player (earliest id).
    via as (
      select m.id as match_id, 0 as pref, 'team'::text as a_kind, s.team_id as a_id, s.side
      from public.matches m
      join public.match_sides s on s.match_id = m.id
      where p_scope in ('for_you', 'following')
        and m.status = 'confirmed'
        and s.team_id in (select team_id from followed_teams)
      union all
      select fp.match_id, 1, 'player', fp.profile_id, fp.side
      from public.match_form_players fp
      where p_scope in ('for_you', 'following')
        and fp.profile_id in (select profile_id from followed_players)
    ),
    picked as (
      select distinct on (x.match_id) x.match_id, x.a_kind, x.a_id
      from via x
      order by x.match_id, x.pref, x.side, x.a_id
    ),
    results as (
      select
        'match_result'::text,
        m.id,
        m.confirmed_at,
        k.a_kind,
        k.a_id,
        case when k.a_kind = 'team' then t.name else public.community_display_name(pp) end,
        pp.avatar_style, pp.avatar_kit_colour, pp.avatar_number, pp.avatar_illustration, pp.avatar_player,
        null::text, null::text, m.kickoff_at, m.format, v.name,
        null::integer, null::numeric, null::numeric, null::boolean, null::boolean, null::boolean,
        (m.league_fixture_id is not null),
        sa.label, sa.team_id, sb.label, sb.team_id,
        m.side_a_score, m.side_b_score, m.forfeit_side,
        null::uuid,
        null::text, null::text, null::smallint, null::uuid, null::integer, null::integer, null::boolean
      from picked k
      join public.matches m on m.id = k.match_id
      join public.match_sides sa on sa.match_id = m.id and sa.side = 'a'
      join public.match_sides sb on sb.match_id = m.id and sb.side = 'b'
      left join public.teams t on k.a_kind = 'team' and t.id = k.a_id
      left join public.profiles pp on k.a_kind = 'player' and pp.id = k.a_id
      left join public.venues v on v.id = m.venue_id
    ),
    -- Players' posts (S7b), only while posts are on.
    user_posts as (
      select
        'post'::text,
        up.id,
        up.created_at,
        'player'::text,
        up.author_id,
        coalesce(public.community_display_name(ap), 'Player'),
        ap.avatar_style, ap.avatar_kit_colour, ap.avatar_number, ap.avatar_illustration, ap.avatar_player,
        null::text, null::text, null::timestamptz, null::text, null::text,
        null::integer, null::numeric, null::numeric, null::boolean,
        (up.author_id = v_me),
        null::boolean, null::boolean,
        null::text, null::uuid, null::text, null::uuid, null::integer, null::integer, null::text,
        null::uuid,
        up.body, up.audience, up.photo_count, up.match_id,
        (select count(*)::integer from public.post_likes l where l.post_id = up.id),
        (select count(*)::integer from public.post_comments c
         where c.post_id = up.id and public.comment_visible_to(v_me, c.id)),
        exists (select 1 from public.post_likes l where l.post_id = up.id and l.profile_id = v_me)
      from public.posts up
      join public.profiles ap on ap.id = up.author_id
      where v_posts_on
        and up.deleted_at is null
        and (p_before_at is null or up.created_at <= p_before_at)
        and (
          (p_scope = 'mine' and up.author_id = v_me)
          or (p_scope = 'for_you' and public.post_visible_to(v_me, up.id))
          or (p_scope = 'following' and up.author_id in (select profile_id from followed_players)
              and public.post_visible_to(v_me, up.id))
          or (p_scope = 'city' and v_my_city is not null and up.city = v_my_city
              and public.post_visible_to(v_me, up.id))
        )
    ),
    everything as (
      select * from posts
      union all
      select * from results
      union all
      select * from user_posts
    )
    select e.*
    from everything e
    where p_before_at is null
       or e.sort_at < p_before_at
       or (e.sort_at = p_before_at and p_before_id is not null and e.item_id < p_before_id)
    order by e.sort_at desc, e.item_id desc
    limit v_limit;
end;
$function$;

revoke all on function public.community_feed(text, timestamp with time zone, uuid, integer) from public, anon;
grant execute on function public.community_feed(text, timestamp with time zone, uuid, integer) to authenticated, service_role;

-- follow_suggestions (latest: 20261126160000_match_community.sql) --------------

drop function public.follow_suggestions(integer);

create function public.follow_suggestions(p_limit integer DEFAULT 20)
 RETURNS TABLE(id uuid, username text, full_name text, matches_in_common integer, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  return query
    with mine as (
      select distinct fp.match_id from public.match_form_players fp where fp.profile_id = v_me
    ),
    together as (
      select fp.profile_id, count(distinct fp.match_id)::integer as n, max(fp.kickoff_at) as last_at
      from public.match_form_players fp
      join mine on mine.match_id = fp.match_id
      where fp.profile_id <> v_me
      group by fp.profile_id
    )
    select p.id,
           case when public.name_hidden(p.id, p.date_of_birth) then null else p.username end,
           public.community_display_name(p),
           t.n,
           p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player
    from together t
    join public.profiles p on p.id = t.profile_id
    where public.community_player_visible(v_me, p.id)
      and not exists (select 1 from public.user_follows f
                      where f.follower_id = v_me and f.target_type = 'player' and f.target_id = p.id)
      and not exists (select 1 from public.follow_suggestion_dismissals d
                      where d.profile_id = v_me and d.dismissed_profile_id = p.id)
    order by t.n desc, t.last_at desc, p.id
    limit greatest(1, least(coalesce(p_limit, 20), 50));
end;
$function$;

revoke all on function public.follow_suggestions(integer) from public, anon;
grant execute on function public.follow_suggestions(integer) to authenticated, service_role;

-- get_public_profile (latest: 20261125135506_pay_avatar_illustration.sql) ------

drop function public.get_public_profile(uuid);

create function public.get_public_profile(p_profile_id uuid)
 RETURNS TABLE(id uuid, username text, full_name text, city text, "position" text, preferred_foot text, xp integer, played integer, won integer, drawn integer, lost integer, goals integer, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select id,
    case when public.name_hidden(id, date_of_birth) then null else username end,
    case when public.name_hidden(id, date_of_birth) then public.minor_first_name(first_name, full_name) else full_name end,
    city, "position", preferred_foot, xp, played, won, drawn, lost, goals,
    avatar_style, avatar_kit_colour, avatar_number, avatar_illustration, avatar_player
  from public.profiles
  where id = p_profile_id;
$function$;

revoke all on function public.get_public_profile(uuid) from public, anon;
grant execute on function public.get_public_profile(uuid) to authenticated, service_role;

-- get_public_profiles (latest: 20261125135506_pay_avatar_illustration.sql) -----

drop function public.get_public_profiles(uuid[]);

create function public.get_public_profiles(p_profile_ids uuid[])
 RETURNS TABLE(id uuid, username text, full_name text, xp integer, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select id,
    case when public.name_hidden(id, date_of_birth) then null else username end,
    case when public.name_hidden(id, date_of_birth) then public.minor_first_name(first_name, full_name) else full_name end,
    xp, avatar_style, avatar_kit_colour, avatar_number, avatar_illustration, avatar_player
  from public.profiles
  where id = any(p_profile_ids);
$function$;

revoke all on function public.get_public_profiles(uuid[]) from public, anon;
grant execute on function public.get_public_profiles(uuid[]) to authenticated, service_role;

-- get_team_roster (latest: 20261125135506_pay_avatar_illustration.sql) ---------

drop function public.get_team_roster(uuid);

create function public.get_team_roster(p_team_id uuid)
 RETURNS TABLE(profile_id uuid, username text, full_name text, role text, joined_at timestamp with time zone, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select tm.profile_id,
    case when public.name_hidden(p.id, p.date_of_birth) then null else p.username end,
    case when public.name_hidden(p.id, p.date_of_birth) then public.minor_first_name(p.first_name, p.full_name) else p.full_name end,
    tm.role, tm.joined_at,
    p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player
  from public.team_members tm
  join public.profiles p on p.id = tm.profile_id
  where tm.team_id = p_team_id
  order by tm.joined_at;
$function$;

revoke all on function public.get_team_roster(uuid) from public, anon;
grant execute on function public.get_team_roster(uuid) to authenticated, service_role;

-- league_captain_contacts (latest: 20261127090000_match_s10_captain_contacts.sql) ----

drop function public.league_captain_contacts(uuid);

create function public.league_captain_contacts(p_league_id uuid)
 RETURNS TABLE(my_team_id uuid, team_id uuid, team_name text, captain_id uuid, captain_name text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb, can_message boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with mine as (
    select lt.team_id
    from public.league_teams lt
    join public.team_members tm on tm.team_id = lt.team_id and tm.role = 'captain' and tm.profile_id = auth.uid()
    where lt.league_id = p_league_id
    order by lt.joined_at, lt.team_id
    limit 1
  )
  select distinct on (t.name, t.id)
    (select team_id from mine), t.id, t.name, tm.profile_id, public.message_display_name(tm.profile_id),
    p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player,
    -- The same check open_captain_conversation makes, against every captain
    -- of that team.
    public.message_refusal(
      auth.uid(),
      array(
        select c.profile_id from public.team_members c
        where c.team_id = t.id and c.role = 'captain' and c.profile_id <> auth.uid()
      )
    ) is null
  from public.league_teams lt
  join public.teams t on t.id = lt.team_id
  join public.team_members tm on tm.team_id = t.id and tm.role = 'captain'
  join public.profiles p on p.id = tm.profile_id
  where lt.league_id = p_league_id
    and exists (select 1 from mine)
    and t.id <> (select team_id from mine)
    and tm.profile_id <> auth.uid()
    and not public.profile_is_deleted(tm.profile_id)
  order by t.name, t.id, tm.joined_at;
$function$;

revoke all on function public.league_captain_contacts(uuid) from public, anon;
grant execute on function public.league_captain_contacts(uuid) to authenticated, service_role;

-- list_players (latest: 20261125135506_pay_avatar_illustration.sql) ------------

drop function public.list_players();

create function public.list_players()
 RETURNS TABLE(id uuid, username text, full_name text, phone text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.id,
    case when public.name_hidden(p.id, p.date_of_birth) then null else p.username end,
    case when public.name_hidden(p.id, p.date_of_birth) then public.minor_first_name(p.first_name, p.full_name) else p.full_name end,
    case when p.show_phone_publicly then p.phone else null end as phone,
    p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player
  from public.profiles p
  where p.username is not null
    and p.id <> auth.uid()
    and (public.is_minor(auth.uid()) or not public.is_minor_dob(p.date_of_birth))
  order by p.username
  limit 200;
$function$;

revoke all on function public.list_players() from public, anon;
grant execute on function public.list_players() to authenticated, service_role;

-- my_friends (latest: 20261126200000_match_friends.sql) ------------------------

drop function public.my_friends();

create function public.my_friends()
 RETURNS TABLE(ord integer, kind text, request_id uuid, profile_id uuid, name text, first_name text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb, level numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with rows as (
    select case when f.status = 'pending' then 'request' else 'friend' end as kind,
           f.id as request_id,
           case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end as other,
           f.created_at
    from public.friendships f
    where (f.status = 'pending' and f.addressee_id = auth.uid())
       or (f.status = 'accepted' and auth.uid() in (f.requester_id, f.addressee_id))
  ),
  shown as (
    select r.kind, r.request_id, r.other, r.created_at,
           public.message_display_name(r.other) as name,
           public.minor_first_name(p.first_name, p.full_name) as first_name,
           p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player,
           pl.level
    from rows r
    join public.profiles p on p.id = r.other
    left join public.player_levels pl on pl.profile_id = p.id
    where not public.blocked_between(auth.uid(), r.other)
      and not public.profile_is_deleted(r.other)
  )
  select (row_number() over (order by s.kind desc, case when s.kind = 'request' then s.created_at end desc,
                                      lower(s.name), s.other))::integer,
         s.kind, case when s.kind = 'request' then s.request_id end, s.other, s.name, s.first_name,
         s.avatar_style, s.avatar_kit_colour, s.avatar_number, s.avatar_illustration, s.avatar_player, s.level
  from shown s
  order by 1;
$function$;

revoke all on function public.my_friends() from public, anon;
grant execute on function public.my_friends() to authenticated, service_role;

-- my_player_card (latest: 20261125160318_pay_profile_card.sql) -----------------

drop function public.my_player_card();

create function public.my_player_card()
 RETURNS TABLE(username text, full_name text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb, level numeric, "position" text, preferred_foot text, favourite_player text, member_since date, teams jsonb, team_count integer, show_qr boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  return query
  with mine as (
    select t.id, t.name,
           exists (select 1 from public.league_teams lt where lt.team_id = t.id) as in_league,
           tm.joined_at
    from public.team_members tm
    join public.teams t on t.id = tm.team_id
    where tm.profile_id = v_me
  ),
  ranked as (
    select m.id, m.name,
           row_number() over (order by m.in_league desc, m.joined_at, m.name, m.id) as n
    from mine m
  )
  select p.username,
         p.full_name,
         p.avatar_style,
         p.avatar_kit_colour,
         p.avatar_number,
         p.avatar_illustration, p.avatar_player,
         pl.level,
         p."position",
         p.preferred_foot,
         p.favourite_player,
         (p.created_at at time zone 'Asia/Nicosia')::date,
         coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name) order by r.n)
                   from ranked r where r.n <= 2), '[]'::jsonb),
         (select count(*)::integer from mine),
         p.username is not null and not public.is_minor(v_me)
  from public.profiles p
  left join public.player_levels pl on pl.profile_id = p.id
  where p.id = v_me;
end;
$function$;

revoke all on function public.my_player_card() from public, anon;
grant execute on function public.my_player_card() to authenticated, service_role;

-- my_teammates (latest: 20261126180000_match_profile_more.sql) -----------------

drop function public.my_teammates(integer);

create function public.my_teammates(p_limit integer DEFAULT 20)
 RETURNS TABLE(id uuid, display_name text, matches_together integer, last_played_at timestamp with time zone, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  return query
  select p.id, public.community_display_name(p), t.matches_together::integer, t.last_played_at,
         p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player
  from public.player_teammates t
  join public.profiles p on p.id = t.teammate_profile_id
  where t.profile_id = v_me
    and public.community_player_visible(v_me, p.id)
  order by t.matches_together desc, t.last_played_at desc, p.id
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$function$;

revoke all on function public.my_teammates(integer) from public, anon;
grant execute on function public.my_teammates(integer) to authenticated, service_role;

-- player_profile_card (latest: 20261126200000_match_friends.sql) ---------------

drop function public.player_profile_card(text, uuid);

create function public.player_profile_card(p_username text DEFAULT NULL::text, p_profile_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(profile_id uuid, username text, full_name text, first_name text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb, level numeric, "position" text, preferred_foot text, favourite_player text, member_since date, teams jsonb, team_count integer, show_qr boolean, friend_status text, request_id uuid)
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
    select t.id, t.name,
           exists (select 1 from public.league_teams lt where lt.team_id = t.id) as in_league,
           tm.joined_at
    from public.team_members tm
    join public.teams t on t.id = tm.team_id
    where tm.profile_id = v_id
  ),
  ranked as (
    select m.id, m.name, row_number() over (order by m.in_league desc, m.joined_at, m.name, m.id) as n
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
         coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name) order by r.n)
                   from ranked r where r.n <= 2), '[]'::jsonb),
         (select count(*)::integer from theirs),
         false,
         v_status,
         case when v_status in ('requested', 'incoming') then v_row.id end
  from public.profiles p
  left join public.player_levels pl on pl.profile_id = p.id
  where p.id = v_id;
end;
$function$;

revoke all on function public.player_profile_card(text, uuid) from public, anon;
grant execute on function public.player_profile_card(text, uuid) to authenticated, service_role;

-- post_comments_page (latest: 20261128210000_match_s7b_posts.sql) --------------

drop function public.post_comments_page(uuid, timestamp with time zone, uuid, integer);

create function public.post_comments_page(p_post_id uuid, p_after_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_after_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 30)
 RETURNS TABLE(id uuid, author_id uuid, author_name text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb, body text, mine boolean, hidden boolean, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
begin
  perform public.assert_posts_enabled();
  if not public.post_visible_to(v_me, p_post_id) then
    raise exception 'post_not_found';
  end if;
  return query
    select c.id, c.author_id, coalesce(public.community_display_name(a), 'Player'),
           a.avatar_style, a.avatar_kit_colour, a.avatar_number, a.avatar_illustration, a.avatar_player,
           c.body, c.author_id = v_me, c.hidden_reason is not null, c.created_at
    from public.post_comments c
    join public.profiles a on a.id = c.author_id
    where c.post_id = p_post_id
      and public.comment_visible_to(v_me, c.id)
      and (p_after_at is null or c.created_at > p_after_at
           or (c.created_at = p_after_at and p_after_id is not null and c.id > p_after_id))
    order by c.created_at, c.id
    limit greatest(1, least(coalesce(p_limit, 30), 100));
end;
$function$;

revoke all on function public.post_comments_page(uuid, timestamp with time zone, uuid, integer) from public, anon;
grant execute on function public.post_comments_page(uuid, timestamp with time zone, uuid, integer) to authenticated, service_role;

-- post_likers (latest: 20261128210000_match_s7b_posts.sql) ---------------------

drop function public.post_likers(uuid);

create function public.post_likers(p_post_id uuid)
 RETURNS TABLE(profile_id uuid, name text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
begin
  perform public.assert_posts_enabled();
  if not public.post_visible_to(v_me, p_post_id) then
    raise exception 'post_not_found';
  end if;
  return query
    select a.id, coalesce(public.community_display_name(a), 'Player'),
           a.avatar_style, a.avatar_kit_colour, a.avatar_number, a.avatar_illustration, a.avatar_player
    from public.post_likes l
    join public.profiles a on a.id = l.profile_id
    where l.post_id = p_post_id
      and (l.profile_id = v_me
           or (not public.blocked_between(v_me, l.profile_id) and not public.profile_is_deleted(l.profile_id)
               and public.active_restriction(l.profile_id) is distinct from 'ban'))
    order by l.created_at desc
    limit 200;
end;
$function$;

revoke all on function public.post_likers(uuid) from public, anon;
grant execute on function public.post_likers(uuid) to authenticated, service_role;

-- search_players (latest: 20261126160000_match_community.sql) ------------------

drop function public.search_players(text);

create function public.search_players(p_query text)
 RETURNS TABLE(id uuid, username text, full_name text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
  v_q text := trim(coalesce(p_query, ''));
  v_like text;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if char_length(v_q) < 2 then
    return;
  end if;
  v_like := replace(replace(replace(left(v_q, 50), '\', '\\'), '%', '\%'), '_', '\_');

  return query
    select p.id,
           case when public.name_hidden(p.id, p.date_of_birth) then null else p.username end,
           public.community_display_name(p),
           p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player
    from public.profiles p
    where p.username is not null
      and p.id <> v_me
      and public.community_player_visible(v_me, p.id)
      and ((not public.name_hidden(p.id, p.date_of_birth) and p.username ilike v_like || '%')
           or public.community_display_name(p) ilike '%' || v_like || '%')
    order by (lower(public.community_display_name(p)) like lower(v_like) || '%') desc,
             public.community_display_name(p), p.id
    limit 20;
end;
$function$;

revoke all on function public.search_players(text) from public, anon;
grant execute on function public.search_players(text) to authenticated, service_role;

-- JSON builders: same signature and grants, replaced in place.

-- competition_player_json (latest: 20261126230200_match_s10_competition.sql) ----

create or replace function public.competition_player_json(p_profile_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'profileId', p.id,
    'name', public.community_display_name(p),
    'avatarStyle', p.avatar_style,
    'avatarKitColour', p.avatar_kit_colour,
    'avatarNumber', p.avatar_number,
    'avatarIllustration', p.avatar_illustration,
    'avatarPlayer', p.avatar_player)
  from public.profiles p where p.id = p_profile_id;
$function$;

-- games_leaderboard_for (latest: 20261129031657_match_g5_games_leaderboards.sql) ----

create or replace function public.games_leaderboard_for(p_profile_id uuid, p_game_id text, p_period text, p_scope text, p_team_id uuid, p_now timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := public.cyprus_date(p_now);
  v_from date;
  v_city text;
  v_viewer_minor boolean := public.is_minor(p_profile_id, p_now);
  v_rows jsonb;
begin
  if p_game_id is not null and not exists (select 1 from public.games g where g.id = p_game_id) then
    raise exception 'unknown_game';
  end if;
  v_from := case p_period
    when 'day' then v_today
    when 'week' then v_today - (extract(isodow from v_today)::integer - 1)
  end;
  if v_from is null then
    raise exception 'invalid_period';
  end if;
  if p_scope not in ('friends', 'team', 'city', 'futty') or p_scope is null then
    raise exception 'invalid_scope';
  end if;
  if p_scope = 'team' and not exists (
    select 1 from public.team_members tm join public.teams t on t.id = tm.team_id
    where tm.team_id = p_team_id and tm.profile_id = p_profile_id and t.deleted_at is null) then
    raise exception 'not_in_team';
  end if;
  if p_scope = 'city' then
    select lower(btrim(p.city)) into v_city from public.profiles p where p.id = p_profile_id;
    if coalesce(v_city, '') = '' then
      raise exception 'no_city';
    end if;
  end if;

  with members as (
    select p_profile_id as id
    union
    select case when f.requester_id = p_profile_id then f.addressee_id else f.requester_id end
    from public.friendships f
    where p_scope = 'friends' and f.status = 'accepted'
      and (f.requester_id = p_profile_id or f.addressee_id = p_profile_id)
    union
    select tm.profile_id from public.team_members tm
    where p_scope = 'team' and tm.team_id = p_team_id
    union
    select p.id from public.profiles p
    where p_scope = 'city' and lower(btrim(p.city)) = v_city
    union
    select gp.profile_id from public.game_plays gp
    where p_scope = 'futty' and gp.day between v_from and v_today
  ),
  totals as (
    select gp.profile_id, sum(public.games_play_points(gp))::integer as points
    from public.game_plays gp
    join members m on m.id = gp.profile_id
    where gp.day between v_from and v_today
      and (p_game_id is null or gp.game_id = p_game_id)
      and public.games_play_counts(gp)
    group by gp.profile_id
  ),
  ranked as (
    select t.profile_id, t.points,
      rank() over (order by t.points desc)::integer as rank,
      p.date_of_birth, p.first_name, p.full_name, p.username,
      p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player
    from totals t
    join public.profiles p on p.id = t.profile_id
    where (t.profile_id = p_profile_id or not public.blocked_between(p_profile_id, t.profile_id))
      and not public.profile_is_deleted(t.profile_id)
  ),
  ordered as (
    select r.*,
      case when r.profile_id <> p_profile_id and public.is_minor_dob(r.date_of_birth, p_now)
        then public.minor_first_name(r.first_name, r.full_name)
        else coalesce(nullif(btrim(r.full_name), ''), r.username, 'Player') end as name,
      row_number() over (order by r.rank, coalesce(nullif(btrim(r.full_name), ''), r.username, ''), r.profile_id) as ord
    from ranked r
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'rank', o.rank,
      'profileId', o.profile_id,
      'name', o.name,
      'username', case when o.profile_id <> p_profile_id and public.is_minor_dob(o.date_of_birth, p_now) then null else o.username end,
      'avatarStyle', o.avatar_style,
      'avatarKitColour', o.avatar_kit_colour,
      'avatarNumber', o.avatar_number,
      'avatarIllustration', o.avatar_illustration,
      'avatarPlayer', o.avatar_player,
      'streak', public.games_streak_for(o.profile_id, p_now),
      'points', o.points,
      'isMe', o.profile_id = p_profile_id,
      -- A5: an adult doesn't open a minor's profile.
      'canOpen', o.profile_id <> p_profile_id
        and (v_viewer_minor or not public.is_minor_dob(o.date_of_birth, p_now)))
    order by o.ord), '[]'::jsonb)
  into v_rows
  from ordered o
  where o.ord <= 100 or o.profile_id = p_profile_id;

  return jsonb_build_object(
    'gameId', p_game_id,
    'period', p_period,
    'scope', p_scope,
    'teamId', case when p_scope = 'team' then p_team_id end,
    'from', v_from,
    'to', v_today,
    'rows', v_rows);
end;
$function$;

-- post_json (latest: 20261128210000_match_s7b_posts.sql) -----------------------

create or replace function public.post_json(p_viewer uuid, p_post posts)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', p_post.id,
    'authorId', p_post.author_id,
    'authorName', coalesce(public.community_display_name(a), 'Player'),
    'avatarStyle', a.avatar_style,
    'avatarKitColour', a.avatar_kit_colour,
    'avatarNumber', a.avatar_number,
    'avatarIllustration', a.avatar_illustration,
    'avatarPlayer', a.avatar_player,
    'body', p_post.body,
    'audience', p_post.audience,
    'matchId', p_post.match_id,
    'photoPaths', coalesce((select jsonb_agg(ph.path order by ph.idx) from public.post_photos ph where ph.post_id = p_post.id),
                           '[]'::jsonb),
    'likeCount', (select count(*) from public.post_likes l where l.post_id = p_post.id),
    'commentCount', (select count(*) from public.post_comments c
                     where c.post_id = p_post.id and public.comment_visible_to(p_viewer, c.id)),
    'liked', exists (select 1 from public.post_likes l where l.post_id = p_post.id and l.profile_id = p_viewer),
    'mine', p_post.author_id = p_viewer,
    'hidden', p_post.hidden_reason is not null,
    'createdAt', p_post.created_at
  )
  from public.profiles a
  where a.id = p_post.author_id;
$function$;
