-- One open "Looking for players" post per booking (30 November, community
-- polish). Seen in QA: one booking with two players posts, 6 and 7 minutes
-- old, in different words. Two paths made them:
--   * publish_booking(booking, 'players'): after paying, and Find a game's
--     Publish. It already returned its own open post, but only one with the
--     same side, so it missed a booking-page post on a half pitch (no side);
--   * create_squad_post(..., p_venue_booking_id): the booking page's Need
--     players. It never looked for an open post.
-- Now:
--   1. squad_posts.duplicate_of: a post closed as a duplicate points at the
--      one kept, so Your posts leaves it out;
--   2. close_duplicate_players_posts() (service role only) keeps the newest
--      open players post per booking side and closes the rest; run once here;
--   3. a unique index: one open players post per booking side (a post with
--      no side is side A's, as booking_post_quotes reads it). Posts with no
--      booking, opposition posts and side B's own post are unaffected;
--   4. create_squad_post and publish_booking return the open post instead of
--      making a second. Each is re-created from its latest definition
--      (20261113223420_pay_dashboard_guards and 20261129231000_match_s20c_followups_2);
--   5. community_feed (latest: 20261129170554_match_s18b_avatar_player): Your
--      posts leaves out a closed duplicate.
-- Nothing about joining, prices or money changes.

-- ---- 1. duplicate_of ------------------------------------------------------------------------

alter table public.squad_posts
  add column duplicate_of uuid references public.squad_posts (id) on delete set null;

-- ---- 2. close_duplicate_players_posts --------------------------------------------------------

create or replace function public.close_duplicate_players_posts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_closed integer;
begin
  with ranked as (
    select p.id,
           first_value(p.id) over w as keep_id,
           row_number() over w as n
    from public.squad_posts p
    where p.type = 'players' and p.status = 'open' and p.venue_booking_id is not null
    window w as (partition by p.venue_booking_id, coalesce(p.side, 'a')
                 order by p.created_at desc nulls last, p.id desc)
  )
  update public.squad_posts p
  set status = 'closed', duplicate_of = r.keep_id
  from ranked r
  where p.id = r.id and r.n > 1;
  get diagnostics v_closed = row_count;
  return v_closed;
end;
$$;

revoke all on function public.close_duplicate_players_posts() from public, anon, authenticated;
grant execute on function public.close_duplicate_players_posts() to service_role;

select public.close_duplicate_players_posts();

-- ---- 3. One open players post per booking side ---------------------------------------------

create unique index squad_posts_one_open_players_post
  on public.squad_posts (venue_booking_id, (coalesce(side, 'a')))
  where type = 'players' and status = 'open' and venue_booking_id is not null;

-- ---- 4a. create_squad_post ------------------------------------------------------------------

-- As in 20261113223420_pay_dashboard_guards.sql, plus: the booking row is
-- locked, and a players post for a booking returns the booking's open one.
CREATE OR REPLACE FUNCTION public.create_squad_post(p_venue_id uuid, p_scheduled_at timestamp with time zone, p_format text, p_post_type text, p_level text DEFAULT NULL::text, p_team_id uuid DEFAULT NULL::uuid, p_players_needed integer DEFAULT NULL::integer, p_venue_booking_id uuid DEFAULT NULL::uuid, p_position_needed text DEFAULT NULL::text, p_level_needed text DEFAULT NULL::text, p_payment_mode text DEFAULT 'split'::text)
 RETURNS public.squad_posts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post public.squad_posts;
  v_booking public.venue_bookings;
  v_scheduled_at timestamptz := p_scheduled_at;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if p_payment_mode not in ('split', 'gipedo_pano') then
    raise exception 'invalid_payment_mode';
  end if;

  if p_post_type = 'opposition' then
    if p_team_id is null then
      raise exception 'team_required';
    end if;
    if not exists (
      select 1 from public.team_members
      where team_id = p_team_id and profile_id = auth.uid() and role = 'captain'
    ) then
      raise exception 'not_captain';
    end if;
  elsif p_post_type = 'players' then
    if p_players_needed is null or p_players_needed < 1 then
      raise exception 'players_needed_required';
    end if;
    -- Gipedo Pano only makes sense once there are two full rosters with a
    -- winner and a loser; a "need players" post never gets there.
    if p_payment_mode <> 'split' then
      raise exception 'invalid_payment_mode';
    end if;
  else
    raise exception 'invalid_post_type';
  end if;

  if p_venue_booking_id is not null then
    -- Locked, as publish_booking does, so two posts for one booking can't race.
    select * into v_booking from public.venue_bookings where id = p_venue_booking_id for update;
    if v_booking.id is null or v_booking.created_by is distinct from auth.uid() then
      raise exception 'not_your_booking';
    end if;
    -- A walk-in or phone booking is never an app booking.
    if v_booking.booking_type = 'counter' then
      raise exception 'counter_booking';
    end if;
    if v_booking.status = 'cancelled' then
      raise exception 'booking_cancelled';
    end if;
    if v_booking.venue_id is distinct from p_venue_id or v_booking.format is distinct from p_format then
      raise exception 'booking_mismatch';
    end if;
    v_scheduled_at := (v_booking.booking_day + v_booking.start_time) at time zone 'Asia/Nicosia';
  end if;

  perform public.assert_venue_live(p_venue_id);

  -- One open players post per booking (30 November): the booker's open one,
  -- however it was made (here or publish_booking), comes back. A post with
  -- no side is side A's, as booking_post_quotes reads it.
  if p_post_type = 'players' and p_venue_booking_id is not null then
    select * into v_post from public.squad_posts
    where venue_booking_id = p_venue_booking_id and type = 'players' and status = 'open' and coalesce(side, 'a') = 'a'
    order by created_at desc, id desc
    limit 1;
    if v_post.id is not null then
      return v_post;
    end if;
  end if;

  insert into public.squad_posts
    (venue_id, scheduled_at, format, type, level, team_id, players_needed, posted_by, status,
     venue_booking_id, position_needed, level_needed, payment_mode)
  values
    (p_venue_id, v_scheduled_at, p_format, p_post_type, p_level, p_team_id, p_players_needed, auth.uid(), 'open',
     p_venue_booking_id, p_position_needed, p_level_needed, p_payment_mode)
  returning * into v_post;

  return v_post;
end;
$function$;

-- ---- 4b. publish_booking --------------------------------------------------------------------

-- As in 20261129231000_match_s20c_followups_2.sql, plus: the open players
-- post it returns is the side's, counting a post with no side as side A's.
create or replace function public.publish_booking(p_booking_id uuid, p_kind text)
returns public.squad_posts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_error text;
  v_needed integer;
  v_post public.squad_posts;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  if p_kind is null or p_kind not in ('players', 'opposition') then
    raise exception 'invalid_kind';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null or v_booking.booking_kind is null then
    raise exception 'not_found';
  end if;
  if v_booking.booking_kind = 'half' then
    select * into v_side from public.booking_sides
    where booking_id = p_booking_id and captain_id = auth.uid() and left_at is null
    order by side limit 1;
    if v_side.booking_id is null or (p_kind = 'opposition' and v_side.side <> 'a') then
      raise exception 'not_your_booking';
    end if;
  elsif v_booking.created_by is distinct from auth.uid() then
    raise exception 'not_your_booking';
  end if;
  perform public.assert_venue_live(v_booking.venue_id);

  if p_kind = 'opposition' then
    v_error := public.opposition_open_error(v_booking);
    if v_error is not null then
      raise exception '%', v_error;
    end if;
    if exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b') then
      raise exception 'opposition_found';
    end if;
    select * into v_post from public.squad_posts
    where venue_booking_id = p_booking_id and type = 'opposition' and status = 'open';
    if v_post.id is null then
      insert into public.squad_posts (type, venue_id, scheduled_at, format, status, posted_by, venue_booking_id,
                                      players_needed, total, filled, side)
      values ('opposition', v_booking.venue_id, public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time),
              v_booking.format, 'open', auth.uid(), p_booking_id, v_booking.capacity / 2, v_booking.capacity / 2, 0, 'b')
      returning * into v_post;
    end if;
    return v_post;
  end if;

  if v_booking.status <> 'confirmed' then
    raise exception 'booking_not_confirmed';
  end if;
  if v_side.side = 'b' and v_side.paid_at is null then
    raise exception 'side_not_paid';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    raise exception 'booking_started';
  end if;
  v_needed := coalesce(v_side.players, v_booking.capacity)
    - (select count(*) from public.booking_payment_shares s
       where s.booking_id = p_booking_id and (v_side.side is null or s.side = v_side.side)
         and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due'));
  if v_needed <= 0 then
    raise exception 'booking_full';
  end if;

  select * into v_post from public.squad_posts
  where venue_booking_id = p_booking_id and type = 'players' and status = 'open'
    and coalesce(side, 'a') = coalesce(v_side.side, 'a');
  if v_post.id is not null then
    -- 24 November: the players who already joined it count too, or the next
    -- joiner would find it full (squad_full): joiners so far + open spots.
    v_needed := v_needed + (select count(*) from public.squad_post_joiners j
                            where j.post_id = v_post.id
                              and exists (select 1 from public.booking_payment_shares s
                                          where s.booking_id = p_booking_id and s.profile_id = j.profile_id
                                            and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')));
    update public.squad_posts set players_needed = v_needed, total = v_needed where id = v_post.id returning * into v_post;
    return v_post;
  end if;
  insert into public.squad_posts (type, venue_id, scheduled_at, format, status, posted_by, venue_booking_id,
                                  players_needed, total, filled, side)
  values ('players', v_booking.venue_id, public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time),
          v_booking.format, 'open', auth.uid(), p_booking_id, v_needed, v_needed, 0, v_side.side)
  returning * into v_post;
  return v_post;
end;
$$;

-- ---- 5. community_feed ----------------------------------------------------------------------

-- As in 20261129170554_match_s18b_avatar_player.sql, plus: Your posts
-- leaves out a players post closed as a duplicate, and a squad post carries
-- its venue's town (venue_city, last column) for the place chip. A new
-- column changes the return type, so the function is dropped and made again
-- with the same grants.
drop function public.community_feed(text, timestamp with time zone, uuid, integer);

create function public.community_feed(p_scope text, p_before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 20)
 RETURNS TABLE(kind text, item_id uuid, sort_at timestamp with time zone, actor_kind text, actor_id uuid, actor_name text, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb, post_type text, post_status text, scheduled_at timestamp with time zone, format text, venue_name text, spots integer, level_min numeric, level_max numeric, v2 boolean, mine boolean, can_message boolean, league boolean, side_a_label text, side_a_team_id uuid, side_b_label text, side_b_team_id uuid, side_a_score integer, side_b_score integer, forfeit_side text, booking_id uuid, post_body text, post_audience text, photo_count smallint, shared_match_id uuid, like_count integer, comment_count integer, liked boolean, venue_city text)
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
      where (p_scope = 'mine' and sp.posted_by = v_me and sp.duplicate_of is null)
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
        null::boolean as liked,
        v.city as venue_city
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
        null::text, null::text, null::smallint, null::uuid, null::integer, null::integer, null::boolean,
        null::text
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
        exists (select 1 from public.post_likes l where l.post_id = up.id and l.profile_id = v_me),
        null::text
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
