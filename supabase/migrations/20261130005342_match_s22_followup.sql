-- S22 server follow-up (the gaps listed in PR 298).
--
-- 1. get_public_profile refuses what player_profile_card refuses: a block
--    either way, an adult looking up a minor (A5), a deleted account. It
--    returns no row, as for an unknown id; with no caller, no row either.
--    assert_age_ok first, so a player with no date of birth or under 14 is
--    refused like every other player function (A1).
-- 2. get_public_profiles is not changed here (see the PR).
-- 3. post_liked and post_commented carry the actor's profileId (the key the
--    friend pushes use), only when the post's author may see the actor under
--    the same rule; otherwise the key is left out. Every other field stays.
--
-- visible_profile_id holds that one rule, for both. The competition Stats
-- performances already send homeTeamId and awayTeamId (S10A), and the
-- Activity results come from table reads that already select both team ids,
-- so neither needs a server change.
--
-- Re-created with create or replace and unchanged signatures, so the grants
-- stay as they are (restated for get_public_profile).

-- p_target when p_viewer may see that player: as player_profile_card,
-- player_visible_to (a deleted account is nobody, an adult doesn't find a
-- minor) and no block either way (but you always see yourself). Else null.
create function public.visible_profile_id(p_viewer uuid, p_target uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p_target
  where p_viewer is not null
    and public.player_visible_to(p_viewer, p_target)
    and (p_target = p_viewer or not public.blocked_between(p_viewer, p_target));
$$;

revoke all on function public.visible_profile_id(uuid, uuid) from public, anon, authenticated;
grant execute on function public.visible_profile_id(uuid, uuid) to service_role;

-- Latest: 20261129170554_match_s18b_avatar_player.sql. Same columns in the
-- same order; now plpgsql for assert_age_ok, and only a visible player.
create or replace function public.get_public_profile(p_profile_id uuid)
 RETURNS TABLE(id uuid, username text, full_name text, city text, "position" text, preferred_foot text, xp integer, played integer, won integer, drawn integer, lost integer, goals integer, avatar_style text, avatar_kit_colour text, avatar_number smallint, avatar_illustration text, avatar_player jsonb)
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
    p.city, p."position", p.preferred_foot, p.xp, p.played, p.won, p.drawn, p.lost, p.goals,
    p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration, p.avatar_player
  from public.profiles p
  where p.id = public.visible_profile_id(auth.uid(), p_profile_id);
end;
$function$;

revoke all on function public.get_public_profile(uuid) from public, anon;
grant execute on function public.get_public_profile(uuid) to authenticated, service_role;

-- Latest: 20261128210000_match_s7b_posts.sql. Only the notice's data changes.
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
      'post_id', p_post_id, 'comment_id', v_id)
      -- S22: who commented, when the author may see them.
      || jsonb_strip_nulls(jsonb_build_object('profileId', public.visible_profile_id(v_post.author_id, p_author))));
  end if;
  return v_id;
end;
$$;

-- Latest: 20261128210000_match_s7b_posts.sql. Only the notice's data changes.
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
        'post_id', p_post_id)
        -- S22: who liked it, when the author may see them.
        || jsonb_strip_nulls(jsonb_build_object('profileId', public.visible_profile_id(v_post.author_id, v_me))));
    end if;
  end if;

  return jsonb_build_object('liked', v_liked,
    'likeCount', (select count(*) from public.post_likes where post_id = p_post_id));
end;
$$;
