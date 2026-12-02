-- Inviting Futty friends to a post (Panos, 1 December; rules from Dimitris,
-- 2 December).
--
--   * Only the post's author invites (not_author).
--   * Only accepted friends (are_friends: not pending, not blocked either way).
--   * Adult<->minor and deleted accounts are refused with the same check as the
--     other friend invites (visible_profile_id).
--   * A friend who can't see the post (its audience, or the other community)
--     is left off the list and refused (cant_see_post).
--   * One invite per friend per post (already_invited).
--   * The invite sends a post_invite notice: "<Name> invited you to a post",
--     with post_id (tapping opens the post) and the inviter's profileId (the
--     inbox disc), as the other post notices.
--
-- On a new post the friends are picked while writing, before the post exists,
-- so the list can also be read for an audience (post_audience_reaches: the
-- audience part of post_visible_to, for the author's own draft); the invites
-- are sent once the post is posted, and invite_to_post checks everything again.

-- ---- 1. Table ---------------------------------------------------------------------------

create table public.post_invites (
  post_id uuid not null references public.posts (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  invited_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, profile_id)
);

comment on table public.post_invites is
  'A friend the author invited to a post (one per friend per post). Read and written only through post_invite_friends and invite_to_post.';

alter table public.post_invites enable row level security;
-- No policies: nobody reads or writes it directly.
revoke all on table public.post_invites from public, anon, authenticated;

-- ---- 2. Notice type ---------------------------------------------------------------------

insert into public.notification_types (type, always_sent, default_enabled) values
  ('post_invite', false, true)
on conflict (type) do nothing;

-- ---- 3. Helpers -------------------------------------------------------------------------

-- Would a post by p_author to p_audience reach p_viewer? The audience part of
-- post_visible_to (20261128210000_match_s7b_posts.sql) for a post not yet
-- written: the same community, no block either way, a live account, and
-- everyone / a follower / the same city.
create function public.post_audience_reaches(p_author uuid, p_viewer uuid, p_audience text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_author is not null and p_viewer is not null and p_viewer <> p_author
    and not public.profile_is_deleted(p_viewer)
    and not public.blocked_between(p_viewer, p_author)
    and public.viewer_community(p_viewer) = public.viewer_community(p_author)
    and (
      p_audience = 'everyone'
      or (p_audience = 'followers' and public.follows_player(p_viewer, p_author))
      or (p_audience = 'city' and exists (
            select 1 from public.profiles a, public.profiles v
            where a.id = p_author and v.id = p_viewer
              and nullif(trim(a.city), '') is not null and trim(v.city) = trim(a.city)))
    );
$$;

revoke all on function public.post_audience_reaches(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.post_audience_reaches(uuid, uuid, text) to service_role;

-- ---- 4. The friends list ----------------------------------------------------------------

-- The caller's friends to invite: for a post (p_post_id, the caller's own),
-- those who can see it, with whether each is already invited; for a new post
-- (p_post_id null), those the audience being written would reach. Each with
-- the name, avatar and level as Friends shows them (my_friends).
create function public.post_invite_friends(p_post_id uuid default null, p_audience text default null)
returns table (
  profile_id uuid, name text, avatar_style text, avatar_kit_colour text, avatar_number smallint,
  avatar_illustration text, avatar_player jsonb, level numeric, invited boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := auth.uid();
  v_author uuid;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if p_post_id is not null then
    if not public.post_visible_to(v_me, p_post_id) then
      raise exception 'post_not_found';
    end if;
    select p.author_id into v_author from public.posts p where p.id = p_post_id;
    if v_author <> v_me then
      raise exception 'not_author';
    end if;
  elsif p_audience is null or p_audience not in ('everyone', 'followers', 'city') then
    raise exception 'invalid_audience';
  end if;

  return query
  with friends as (
    select case when f.requester_id = v_me then f.addressee_id else f.requester_id end as other
    from public.friendships f
    where f.status = 'accepted' and v_me in (f.requester_id, f.addressee_id)
  )
  select p.id,
         public.message_display_name(p.id),
         p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player,
         pl.level,
         exists (select 1 from public.post_invites i where i.post_id = p_post_id and i.profile_id = p.id)
  from friends fr
  join public.profiles p on p.id = fr.other
  left join public.player_levels pl on pl.profile_id = p.id
  where public.are_friends(v_me, p.id)
    and public.visible_profile_id(v_me, p.id) is not null
    and case when p_post_id is not null then public.post_visible_to(p.id, p_post_id)
             else public.post_audience_reaches(v_me, p.id, p_audience) end
  order by lower(public.message_display_name(p.id)), p.id;
end;
$$;

revoke all on function public.post_invite_friends(uuid, text) from public, anon;
grant execute on function public.post_invite_friends(uuid, text) to authenticated, service_role;

-- ---- 5. Invite --------------------------------------------------------------------------

create function public.invite_to_post(p_post_id uuid, p_profile_id uuid)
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
    'post_id', p_post_id)
    || public.notice_ids(public.visible_profile_id(p_profile_id, v_me), null));
end;
$$;

revoke all on function public.invite_to_post(uuid, uuid) from public, anon;
grant execute on function public.invite_to_post(uuid, uuid) to authenticated, service_role;
