-- S22 server follow-up (match_s22_followup):
--   get_public_profile refuses what player_profile_card refuses (blocks either
--   way, an adult looking up a minor, a deleted account), returning no row,
--   after assert_age_ok; visible_profile_id holds that one rule;
--   post_liked and post_commented carry the actor's profileId only when the
--   recipient may see the actor.
-- The competition Stats ids are in match-s10-11-awards.test.sql.
begin;

create temporary table s22 (k text primary key, v uuid) on commit drop;
grant all on s22 to authenticated, anon, service_role;

create function tests.s22(p_key text) returns uuid language sql stable as $$ select v from s22 where k = p_key $$;

-- A player born on p_dob (null: none yet).
create function tests.s22_user(p_key text, p_dob date)
returns uuid
language plpgsql
as $$
declare
  v uuid := tests.create_user(p_key || '@s22.test', jsonb_build_object(
    'full_name', initcap(p_key) || ' Surname', 'username', 's22_' || p_key, 'date_of_birth', '1990-01-01'));
begin
  update public.profiles set date_of_birth = p_dob where id = v;
  insert into s22 values (p_key, v);
  return v;
end;
$$;

-- How many rows get_public_profile(p_target) gives p_viewer.
create function tests.s22_rows(p_viewer uuid, p_target uuid)
returns integer
language plpgsql
as $$
declare
  v integer;
begin
  perform tests.act_as(p_viewer);
  select count(*) into v from public.get_public_profile(p_target);
  perform tests.act_as_postgres();
  return v;
end;
$$;

do $$
declare
  v_today date := tests.cyprus_today();
  adult uuid := tests.s22_user('adult', '1990-01-01');
  adult2 uuid := tests.s22_user('adult2', '1991-02-02');
  minor uuid := tests.s22_user('minor', (v_today - interval '15 years')::date);
  minor2 uuid := tests.s22_user('minor2', (v_today - interval '16 years')::date);
  blocker uuid := tests.s22_user('blocker', '1992-03-03');
  gone uuid := tests.s22_user('gone', '1993-04-04');
  no_dob uuid := tests.s22_user('nodob', null);
  young uuid := tests.s22_user('young', (v_today - interval '14 years')::date + 1);
  v_row record;
  v_error text;
begin
  insert into public.blocked_users (blocker_id, blocked_id) values (blocker, adult);
  update auth.users set deleted_at = now() where id = gone;

  -- Allowed.
  assert tests.s22_rows(adult, adult2) = 1, 'an adult reads an adult';
  assert tests.s22_rows(adult, adult) = 1, 'a player reads themselves';
  assert tests.s22_rows(minor, adult) = 1, 'a minor reads an adult';
  assert tests.s22_rows(minor, minor2) = 1, 'a minor reads a minor';
  assert tests.s22_rows(minor, minor) = 1, 'a minor reads themselves';
  -- Every column, in its order, unchanged.
  perform tests.act_as(adult);
  select * into v_row from public.get_public_profile(adult2);
  perform tests.act_as_postgres();
  assert v_row.id = adult2 and v_row.full_name = 'Adult2 Surname' and v_row.username = 's22_adult2',
    format('the row: %s', row_to_json(v_row));
  assert (select array_agg(p.parameter_name::text order by p.ordinal_position)
          from information_schema.routines r
          join information_schema.parameters p on p.specific_name = r.specific_name
          where r.routine_schema = 'public' and r.routine_name = 'get_public_profile' and p.parameter_mode = 'OUT')
       = array['id', 'username', 'full_name', 'city', 'position', 'preferred_foot', 'xp', 'played', 'won', 'drawn',
               'lost', 'goals', 'avatar_style', 'avatar_kit_colour', 'avatar_number', 'avatar_illustration',
               'avatar_player', 'can_follow'], 'the columns and their order (R8 core adds can_follow)';
  perform tests.act_as(minor);
  select * into v_row from public.get_public_profile(minor2);
  perform tests.act_as_postgres();
  assert v_row.full_name = 'Minor2' and v_row.username is null, 'a minor reads another minor''s first name only';

  -- Refused: no row.
  assert tests.s22_rows(adult, blocker) = 0, 'blocked: the blocked player reads the blocker';
  assert tests.s22_rows(blocker, adult) = 0, 'blocked: the blocker reads the blocked player';
  assert tests.s22_rows(blocker, blocker) = 1, 'a blocker still reads themselves';
  assert tests.s22_rows(adult, minor) = 0, 'an adult reads a minor';
  assert tests.s22_rows(adult, gone) = 0, 'a deleted account';
  assert tests.s22_rows(minor, gone) = 0, 'a deleted account, as a minor';
  assert tests.s22_rows(adult, gen_random_uuid()) = 0, 'nobody';
  assert tests.s22_rows(adult, null) = 0, 'no id';

  -- Signed out: no row with no caller; anon can't call it at all.
  perform tests.set_claims('authenticated', null);
  assert (select count(*) from public.get_public_profile(adult2)) = 0, 'no caller';
  perform tests.act_as_postgres();
  perform tests.act_as_anon();
  v_error := tests.error_of(format('select * from public.get_public_profile(%L)', adult2));
  perform tests.act_as_postgres();
  assert v_error like '%permission denied%', format('anon: %s', v_error);

  -- assert_age_ok first.
  v_error := tests.error_as(no_dob, format('select * from public.get_public_profile(%L)', adult2));
  assert v_error = 'needs_dob', format('no date of birth: %s', v_error);
  v_error := tests.error_as(young, format('select * from public.get_public_profile(%L)', adult2));
  assert v_error = 'too_young', format('under 14: %s', v_error);

  -- The rule on its own.
  assert public.visible_profile_id(adult, adult2) = adult2, 'helper: adult, adult';
  assert public.visible_profile_id(adult, adult) = adult, 'helper: self';
  assert public.visible_profile_id(minor, adult) = adult, 'helper: minor, adult';
  assert public.visible_profile_id(adult, minor) is null, 'helper: adult, minor';
  assert public.visible_profile_id(adult, blocker) is null, 'helper: blocked one way';
  assert public.visible_profile_id(blocker, adult) is null, 'helper: blocked the other way';
  assert public.visible_profile_id(adult, gone) is null, 'helper: deleted';
  assert public.visible_profile_id(null, adult) is null, 'helper: no viewer';
  assert public.visible_profile_id(adult, null) is null, 'helper: no target';
  v_error := tests.error_as(adult, format('select public.visible_profile_id(%L, %L)', adult, adult2));
  assert v_error like '%permission denied%', format('the helper is internal: %s', v_error);
  assert (select p.proconfig from pg_catalog.pg_proc p
          where p.oid = 'public.visible_profile_id(uuid, uuid)'::regprocedure) = array['search_path=""'],
    'the helper sets search_path';
end $$;

-- post_liked and post_commented: the actor's profileId.
do $$
declare
  v_today date := tests.cyprus_today();
  ada uuid := tests.s22_user('ada', '1990-01-01');
  ben uuid := tests.s22_user('ben', '1991-01-01');
  -- Posted while under 18; 18 by the time a minor likes and comments.
  kim uuid := tests.s22_user('kim', (v_today - interval '17 years')::date);
  leo uuid := tests.s22_user('leo', (v_today - interval '15 years')::date);
  p uuid;
  q uuid;
  n public.notifications;
begin
  update public.app_rules set posts_enabled = true;
  insert into public.guideline_agreements (profile_id, version)
  select u, (public.app_rules_now()).community_guidelines_version from unnest(array[ada, ben, kim, leo]) u;
  perform tests.act_as_service_role();
  p := public.create_post_internal(ada, gen_random_uuid(), 'Good game', 'everyone', null, 0);
  q := public.create_post_internal(kim, gen_random_uuid(), 'Good game', 'everyone', null, 0);
  perform tests.act_as_postgres();

  -- Seen: the id is there, next to every field that was there before.
  perform tests.act_as(ben);
  perform public.toggle_like(p);
  perform tests.act_as_postgres();
  n := tests.last_notification(ada, 'post_liked');
  assert n.data ->> 'profileId' = ben::text, format('post_liked carries the liker: %s', n.data);
  assert n.data ->> 'post_id' = p::text and n.title = 'New like'
     and n.body = 'Ben Surname liked your post', format('post_liked keeps its fields: %s', n.data);
  assert (n.data ->> 'words', n.data ->> 'name') = ('values', 'Ben Surname'), format('N4c-1b values: %s', n.data);
  -- Still one like notice per post per hour: unlike and like again, nothing new.
  perform tests.act_as(ben);
  perform public.toggle_like(p);
  perform public.toggle_like(p);
  perform tests.act_as_postgres();
  assert (select count(*) from public.notifications where profile_id = ada and type = 'post_liked'
          and data ->> 'post_id' = p::text) = 1, 'N4c-1b: the hourly like dedupe still reads post_id';

  perform tests.act_as_service_role();
  perform public.add_comment_internal(ben, p, 'Great');
  perform tests.act_as_postgres();
  n := tests.last_notification(ada, 'post_commented');
  assert n.data ->> 'profileId' = ben::text, format('post_commented carries the commenter: %s', n.data);
  assert n.data ->> 'post_id' = p::text and n.data ->> 'comment_id' is not null and n.title = 'New comment'
     and n.body = 'Ben Surname commented on your post', format('post_commented keeps its fields: %s', n.data);
  assert (n.data ->> 'words', n.data ->> 'name') = ('values', 'Ben Surname'), format('N4c-1b values: %s', n.data);

  -- Across the age line: kim is 18 now, leo is 15. Left out.
  -- Under-18s' posts take comments from followers only.
  insert into public.user_follows (follower_id, target_type, target_id) values (leo, 'player', kim);
  update public.profiles set date_of_birth = (v_today - interval '18 years')::date where id = kim;
  assert not public.is_minor(kim) and public.is_minor(leo), 'kim is an adult, leo a minor';
  perform tests.act_as(leo);
  perform public.toggle_like(q);
  perform tests.act_as_postgres();
  n := tests.last_notification(kim, 'post_liked');
  assert n.id is not null and not (n.data ? 'profileId'), format('an adult isn''t sent a minor''s id (like): %s', n.data);
  assert n.data ->> 'post_id' = q::text, 'the like notice is still sent';

  perform tests.act_as_service_role();
  perform public.add_comment_internal(leo, q, 'Nice');
  perform tests.act_as_postgres();
  n := tests.last_notification(kim, 'post_commented');
  assert n.id is not null and not (n.data ? 'profileId'), format('an adult isn''t sent a minor''s id (comment): %s', n.data);
  assert n.data ->> 'post_id' = q::text, 'the comment notice is still sent';
end $$;

rollback;
