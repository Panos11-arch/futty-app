-- Inviting Futty friends to a post (Panos, 1 December; rules from Dimitris,
-- 2 December): only the post's author invites; only accepted friends; a
-- friend who can't see the post is left off the list and refused; blocks,
-- adult<->minor and deleted accounts are refused (visible_profile_id, as the
-- other friend invites); one invite per friend per post. The invite sends a
-- post_invite notice with the post's id and the inviter's player key.
begin;

create temporary table pi (k text primary key, v uuid) on commit drop;
grant all on pi to authenticated, anon, service_role;

create function tests.pi(p_key text) returns uuid language sql stable as $$ select v from pi where k = p_key $$;

-- A player with a date of birth and a city.
create function tests.pi_user(p_key text, p_age integer, p_city text default 'Limassol')
returns uuid
language plpgsql
as $$
declare
  v_dob date := (tests.cyprus_today() - make_interval(years => p_age) - interval '1 day')::date;
  v uuid := tests.create_user(p_key || '@pi.test', jsonb_build_object('date_of_birth', v_dob, 'full_name', initcap(p_key) || ' Surname'));
begin
  update public.profiles set city = p_city, date_of_birth = v_dob where id = v;
  insert into pi values (p_key, v);
  return v;
end;
$$;

create function tests.pi_friends(p_a uuid, p_b uuid, p_status text default 'accepted')
returns void
language sql
as $$
  insert into public.friendships (requester_id, addressee_id, status) values (p_a, p_b, p_status);
$$;

create function tests.pi_post(p_author uuid, p_audience text)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  perform tests.act_as_service_role();
  v := public.create_post_internal(p_author, gen_random_uuid(), 'Good game', p_audience, null, 0);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.pi_invite_error(p_user uuid, p_post uuid, p_friend uuid)
returns text
language sql
as $$
  select tests.error_as(p_user, format('select public.invite_to_post(%L, %L)', p_post, p_friend));
$$;

-- The friends the list offers, as p_user sees them.
create function tests.pi_list(p_user uuid, p_post uuid, p_audience text default null)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  select coalesce(jsonb_agg(jsonb_build_object('id', f.profile_id, 'invited', f.invited, 'name', f.name, 'level', f.level)
                            order by f.name), '[]'::jsonb)
    into v from public.post_invite_friends(p_post, p_audience) f;
  perform tests.act_as_postgres();
  return v;
end;
$$;

do $$
declare
  ana uuid := tests.pi_user('ana', 25);
  ben uuid := tests.pi_user('ben', 26);           -- Ana's friend
  cara uuid := tests.pi_user('cara', 27);         -- not a friend
  dan uuid := tests.pi_user('dan', 28);           -- a pending request only
  eve uuid := tests.pi_user('eve', 29);           -- a friend who blocks Ana
  fay uuid := tests.pi_user('fay', 15);           -- a minor friend (from before Ana turned 18)
  gus uuid := tests.pi_user('gus', 30);           -- a friend whose account is deleted
  hal uuid := tests.pi_user('hal', 31, 'Paphos'); -- a friend in another city
  ivy uuid := tests.pi_user('ivy', 16);           -- a minor
  jon uuid := tests.pi_user('jon', 32);           -- Ivy's adult friend
  post uuid;
  followers_post uuid;
  city_post uuid;
  ben_post uuid;
  ivy_post uuid;
  v jsonb;
  n public.notifications;
begin
  update public.app_rules set posts_enabled = true;
  insert into public.guideline_agreements (profile_id, version)
  select x.v, (public.app_rules_now()).community_guidelines_version from pi x;
  perform tests.pi_friends(ana, ben);
  perform tests.pi_friends(cara, ben);
  perform tests.pi_friends(dan, ana, 'pending');
  perform tests.pi_friends(eve, ana);
  perform tests.pi_friends(ana, fay);
  perform tests.pi_friends(gus, ana);
  perform tests.pi_friends(ana, hal);
  perform tests.pi_friends(ivy, jon);
  insert into public.blocked_users (blocker_id, blocked_id) values (eve, ana);
  update auth.users set deleted_at = now() where id = gus;

  post := tests.pi_post(ana, 'everyone');
  followers_post := tests.pi_post(ana, 'followers');
  city_post := tests.pi_post(ana, 'city');
  ben_post := tests.pi_post(ben, 'everyone');
  ivy_post := tests.pi_post(ivy, 'everyone');

  -- ---- The friends list ----------------------------------------------------------------
  v := tests.pi_list(ana, post);
  assert v = jsonb_build_array(jsonb_build_object('id', ben, 'invited', false, 'name', v -> 0 -> 'name', 'level', v -> 0 -> 'level'),
                               jsonb_build_object('id', hal, 'invited', false, 'name', v -> 1 -> 'name', 'level', v -> 1 -> 'level')),
    'only accepted, visible friends who can see it (Ben, Hal), got ' || v::text;
  -- Followers: nobody follows Ana yet, then Ben does.
  assert tests.pi_list(ana, followers_post) = '[]'::jsonb, 'followers post: no follower friends';
  insert into public.user_follows (follower_id, target_type, target_id) values (ben, 'player', ana);
  assert jsonb_array_length(tests.pi_list(ana, followers_post)) = 1
     and tests.pi_list(ana, followers_post) -> 0 ->> 'id' = ben::text, 'followers post: Ben follows Ana';
  -- My city: Hal lives in Paphos.
  assert (select jsonb_agg(x ->> 'id') from jsonb_array_elements(tests.pi_list(ana, city_post)) x) = jsonb_build_array(ben::text),
    'city post: Hal is in another city';
  -- A new post (no id yet): the audience being written decides.
  assert jsonb_array_length(tests.pi_list(ana, null, 'everyone')) = 2, 'draft, everyone: Ben and Hal';
  assert (select jsonb_agg(x ->> 'id') from jsonb_array_elements(tests.pi_list(ana, null, 'city')) x) = jsonb_build_array(ben::text),
    'draft, my city: Ben only';
  assert jsonb_array_length(tests.pi_list(ana, null, 'followers')) = 1, 'draft, followers: Ben (he follows Ana)';
  assert tests.error_as(ana, 'select * from public.post_invite_friends(null, null)') = 'invalid_audience', 'draft needs an audience';
  assert tests.error_as(ana, 'select * from public.post_invite_friends(null, ''nobody'')') = 'invalid_audience', 'a real audience';
  -- Only the author lists friends for a post.
  assert tests.error_as(ben, format('select * from public.post_invite_friends(%L, null)', post)) = 'not_author',
    'not the author: refused';
  -- A minor's list: the adult friend can't see an under-18 post.
  assert tests.pi_list(ivy, ivy_post) = '[]'::jsonb, 'minor author: the adult friend is left off';

  -- ---- Invite: allowed -----------------------------------------------------------------
  perform tests.act_as(ana);
  perform public.invite_to_post(post, ben);
  perform tests.act_as_postgres();
  assert exists (select 1 from public.post_invites where post_id = post and profile_id = ben and invited_by = ana), 'invite kept';
  select * into n from public.notifications where profile_id = ben and type = 'post_invite';
  assert n.body = 'Ana Surname invited you to a post', 'the notice line, got ' || coalesce(n.body, 'none');
  assert (n.data ->> 'words', n.data ->> 'name') = ('values', 'Ana Surname'), 'N4c-1b values, got ' || n.data::text;
  assert n.data ->> 'post_id' = post::text and n.data ->> 'profileId' = ana::text,
    'the notice carries the post and the inviter''s player key: ' || n.data::text;
  assert (tests.pi_list(ana, post) -> 0 ->> 'invited')::boolean, 'the list shows Invited';

  -- ---- Invite: refused -----------------------------------------------------------------
  assert tests.pi_invite_error(ana, post, ben) = 'already_invited', 'a second invite';
  assert (select count(*) from public.notifications where profile_id = ben and type = 'post_invite') = 1, 'no second notice';
  assert tests.pi_invite_error(ana, post, cara) = 'not_friends', 'not friends';
  assert tests.pi_invite_error(ana, post, dan) = 'not_friends', 'a pending request is not a friend';
  assert tests.pi_invite_error(ana, post, eve) = 'not_friends', 'blocked';
  assert tests.pi_invite_error(ana, post, fay) = 'player_not_available', 'adult -> minor';
  assert tests.pi_invite_error(ivy, ivy_post, jon) = 'cant_see_post', 'minor -> adult: an adult never sees an under-18 post';
  assert tests.pi_invite_error(ana, post, gus) = 'player_not_available', 'deleted account';
  assert tests.pi_invite_error(ben, post, cara) = 'not_author', 'not the author (Cara is Ben''s friend)';
  assert tests.pi_invite_error(ana, followers_post, hal) = 'cant_see_post', 'can''t see it: Hal doesn''t follow Ana';
  assert tests.pi_invite_error(ana, city_post, hal) = 'cant_see_post', 'can''t see it: Hal is in another city';
  assert tests.pi_invite_error(ana, ana, ben) = 'post_not_found', 'no such post';
  assert tests.pi_invite_error(ana, post, ana) = 'not_friends', 'not yourself';
  assert not exists (select 1 from public.post_invites where profile_id in (cara, dan, eve, fay, gus, jon)), 'nothing kept for a refusal';

  -- Signed out: refused.
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.invite_to_post(%L, %L)', post, hal)) like 'permission denied%', 'signed out: invite';
  assert tests.error_of(format('select * from public.post_invite_friends(%L, null)', post)) like 'permission denied%', 'signed out: list';
  perform tests.act_as_postgres();

  -- The table is read and written only through the functions.
  assert tests.error_as(ana, 'select count(*) from public.post_invites') like 'permission denied%', 'no direct read';
  assert tests.error_as(ana, format('insert into public.post_invites (post_id, profile_id, invited_by) values (%L, %L, %L)', post, hal, ana))
    like 'permission denied%', 'no direct write';
  -- Internal helper: service role only.
  assert tests.error_as(ana, format('select public.post_audience_reaches(%L, %L, %L)', ana, ben, 'everyone')) like 'permission denied%',
    'helper is internal';
  assert exists (select 1 from public.notification_types where type = 'post_invite' and not always_sent), 'type registered';
end;
$$;

rollback;
