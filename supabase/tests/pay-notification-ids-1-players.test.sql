-- Notification ids (1): player notices name the player who caused them
-- (20261201110754_pay_notification_ids.sql), so the inbox disc shows them.
--   * notice_ids: only the ids that are set; never "profileId": null.
--   * message_new (the sender), booking_invite (the inviter) and squad_post
--     (the poster; the player who joined) carry data.profileId, only when the
--     recipient may see that player: never across a block, adult to minor, or
--     from a deleted account.
--   * Every other field is kept: each check lists the notice's exact keys.
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

create temporary table nid1 (k text primary key, v uuid) on commit drop;
grant all on nid1 to authenticated, anon, service_role;
create function tests.nid1(p_key text) returns uuid language sql stable as $$ select v from nid1 where k = p_key $$;

-- A player of this age, named p_key.
create function tests.nid1_user(p_key text, p_age integer default 30)
returns uuid
language plpgsql
as $$
declare
  v uuid := tests.create_user(format('nid1-%s@futty.test', p_key), jsonb_build_object(
    'date_of_birth', (tests.cyprus_today() - make_interval(years => p_age) - interval '1 day')::date,
    'full_name', 'Nid ' || initcap(p_key), 'username', 'nid1_' || p_key));
begin
  insert into nid1 values (p_key, v);
  return v;
end;
$$;

-- The latest notice of this type to p_profile (postgres sees every row).
create function tests.nid1_last(p_profile uuid, p_type text, p_where text default 'true')
returns public.notifications
language plpgsql
as $$
declare
  v public.notifications;
begin
  execute format('select * from public.notifications n where n.profile_id = %L and n.type = %L and %s
                  order by n.created_at desc, clock_timestamp() limit 1', p_profile, p_type, p_where) into v;
  return v;
end;
$$;

-- A notice's keys, sorted.
create function tests.nid1_keys(p_data jsonb)
returns text
language sql
immutable
as $$ select string_agg(k, ',' order by k) from jsonb_object_keys(p_data) k $$;

-- N4c-1b: the keys squad_post's values add (checked on their own).
create function tests.nid1_values()
returns text[]
language sql
immutable
as $$ select array['words', 'variant', 'name', 'team', 'position_code', 'level_code', 'format_code', 'venue',
                   'kickoff_weekday', 'time'] $$;

-- How many notices of this type to p_profile name any player.
create function tests.nid1_named(p_profile uuid, p_type text)
returns integer
language sql
as $$ select count(*)::integer from public.notifications where profile_id = p_profile and type = p_type and data ? 'profileId' $$;

-- ---- 1. notice_ids --------------------------------------------------------------
do $$
declare
  p uuid := gen_random_uuid();
  t uuid := gen_random_uuid();
begin
  assert public.notice_ids(p, t) = jsonb_build_object('profileId', p, 'teamId', t), 'both';
  assert public.notice_ids(p, null) = jsonb_build_object('profileId', p), 'a player only: no teamId key';
  assert public.notice_ids(null, t) = jsonb_build_object('teamId', t), 'a team only: no profileId key';
  assert public.notice_ids(null, null) = '{}'::jsonb, 'neither: nothing';
  assert '{"a": 1}'::jsonb || public.notice_ids(null, null) = '{"a": 1}'::jsonb, 'adds nothing to a notice';
  -- Internal: the app never calls it.
  assert not has_function_privilege('authenticated', 'public.notice_ids(uuid, uuid)', 'execute'), 'not for signed-in players';
  assert not has_function_privilege('anon', 'public.notice_ids(uuid, uuid)', 'execute'), 'not for anon';
  assert has_function_privilege('service_role', 'public.notice_ids(uuid, uuid)', 'execute'), 'for the service role';
end $$;

-- ---- 2. message_new: the sender ------------------------------------------------
-- Two captains of teams in one league (S13).
do $$
declare
  ana uuid := tests.nid1_user('ana');
  ben uuid := tests.nid1_user('ben');
  mia uuid := tests.nid1_user('mia', 16);
  tigers uuid := tests.create_team('Nid Tigers');
  lions uuid := tests.create_team('Nid Lions');
  minors uuid := tests.create_team('Nid Minors');
  v_league uuid;
  conv uuid;
  n public.notifications;
begin
  perform tests.join_team(tigers, ana, 'captain');
  perform tests.join_team(lions, ben, 'captain');
  perform tests.join_team(minors, mia, 'captain');
  insert into public.leagues (format, scope, name, capacity) values ('5-a-side', 'Island-wide', 'Nid league', 8)
  returning id into v_league;
  insert into public.league_teams (league_id, team_id) values (v_league, tigers), (v_league, lions), (v_league, minors);

  perform tests.act_as(ana);
  conv := public.open_captain_conversation(tigers, lions);
  perform public.send_message(conv, 'Kick off at 8?', gen_random_uuid());
  perform tests.act_as_postgres();

  n := tests.nid1_last(ben, 'message_new');
  assert n.data ->> 'profileId' = ana::text, format('the sender, got %s', n.data);
  -- N4c-1b: plus the values the words are built from (sender, message as typed).
  assert tests.nid1_keys(n.data) = 'conversationId,message,profileId,sender,words', format('every other key kept, got %s', n.data);
  assert n.data ->> 'conversationId' = conv::text, 'the conversation';
  assert n.title = 'Nid Ana' and n.body = 'Kick off at 8?', 'title and body unchanged';
  assert (n.data ->> 'sender', n.data ->> 'message') = ('Nid Ana'::text, 'Kick off at 8?'::text), 'N4c-1b: the values, as typed';

  -- Blocked (either way): no message, so no notice names Ana.
  perform tests.act_as(ben);
  perform public.mark_conversation_read(conv);
  perform tests.act_as_postgres();
  delete from public.notifications where profile_id = ben and type = 'message_new';
  insert into public.blocked_users (blocker_id, blocked_id) values (ben, ana);
  perform tests.error_as(ana, format('select * from public.send_message(%L, %L, %L)', conv, 'Still on?', gen_random_uuid()));
  assert tests.nid1_named(ben, 'message_new') = 0, 'blocked: no notice names the sender';
  delete from public.blocked_users where blocker_id = ben and blocked_id = ana;

  -- Adult and minor: the chat can't even open, either way; nobody is named.
  assert tests.error_as(ana, format('select public.open_captain_conversation(%L, %L)', tigers, minors)) = 'age_pair_refused',
    'adult to minor is refused';
  assert tests.error_as(mia, format('select public.open_captain_conversation(%L, %L)', minors, tigers)) = 'age_pair_refused',
    'minor to adult is refused';
  assert tests.nid1_named(mia, 'message_new') = 0 and tests.nid1_named(ana, 'message_new') = 0, 'adult and minor: none named';

  -- A deleted account never shows on a notice, even if a send went through.
  update auth.users set deleted_at = now() where id = ana;
  perform tests.error_as(ana, format('select * from public.send_message(%L, %L, %L)', conv, 'Gone', gen_random_uuid()));
  assert tests.nid1_named(ben, 'message_new') = 0, 'deleted: no notice names the sender';
  update auth.users set deleted_at = null where id = ana;
end $$;

-- ---- 3. booking_invite: the inviter --------------------------------------------
create function tests.nid1_book(p_booker uuid)
returns uuid
language plpgsql
as $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 0);
  v public.venue_bookings;
begin
  perform tests.create_pitch(v_venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.act_as(p_booker);
  v := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, 'each_pays_responsible',
                        p_kind => 'whole');
  perform tests.act_as_postgres();
  perform tests.hold_share((tests.share_of(v.id, p_booker)).id, 'pi_nid1_' || gen_random_uuid());
  return v.id;
end;
$$;

create function tests.nid1_invite(p_booking uuid, p_as uuid, p_profile uuid)
returns text
language sql
as $$
  select tests.error_as(p_as, format('select public.add_booking_player(%L, %L)', p_booking,
                                     (select username from public.profiles where id = p_profile)));
$$;

do $$
declare
  booker uuid := tests.nid1_user('booker');
  guest uuid := tests.nid1_user('guest');
  blocker uuid := tests.nid1_user('blocker');
  kid uuid := tests.nid1_user('kid', 15);
  gone uuid := tests.nid1_user('gone');
  gone_guest uuid := tests.nid1_user('goneguest');
  kid_guest uuid := tests.nid1_user('kidguest');
  bk uuid := tests.nid1_book(booker);
  n public.notifications;
begin
  assert tests.nid1_invite(bk, booker, guest) is null, 'invited';
  n := tests.nid1_last(guest, 'booking_invite');
  assert n.data ->> 'profileId' = booker::text, format('the inviter, got %s', n.data);
  -- N4c-1d: plus the values the words are built from and the marker.
  assert tests.nid1_keys(n.data) = 'bookingId,cashOk,game_padday,inviteId,inviter,profileId,time,venue,words',
    format('every other key kept, got %s', n.data);
  assert n.data ->> 'bookingId' = bk::text
     and n.data ->> 'inviteId' = (select id::text from public.invites where booking_id = bk and invited_profile_id = guest),
    'the booking and the invite';
  assert n.title = 'Game invite' and n.body like 'nid1_booker invited you to play at %', format('words unchanged, got %s', n.body);

  -- Blocked: refused or not, no notice names the booker.
  insert into public.blocked_users (blocker_id, blocked_id) values (blocker, booker);
  perform tests.nid1_invite(bk, booker, blocker);
  assert tests.nid1_named(blocker, 'booking_invite') = 0, 'blocked: no notice names the inviter';

  -- A minor may see an adult (visible_profile_id): if the invite goes, it names him.
  perform tests.nid1_invite(bk, booker, kid);
  assert not exists (select 1 from public.notifications where profile_id = kid and type = 'booking_invite'
                     and data ->> 'profileId' is distinct from booker::text), 'a minor: only ever the adult inviter';

  -- Adult to minor: an adult is never told a minor's id.
  perform tests.nid1_invite(tests.nid1_book(kid), kid, kid_guest);
  assert tests.nid1_named(kid_guest, 'booking_invite') = 0, 'adult to minor: no notice names the minor';

  -- A deleted inviter.
  bk := tests.nid1_book(gone);
  update auth.users set deleted_at = now() where id = gone;
  perform tests.nid1_invite(bk, gone, gone_guest);
  assert tests.nid1_named(gone_guest, 'booking_invite') = 0, 'deleted: no notice names the inviter';
end $$;

-- ---- 4. squad_post: the poster; the player who joined --------------------------
-- Recipients are team players in the venue's city with a 5-a-side roster.
create function tests.nid1_post(p_poster uuid, p_venue uuid)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  insert into public.squad_posts (type, venue_id, scheduled_at, format, total, players_needed, posted_by, status)
  values ('players', p_venue, now() + interval '2 days', '5-a-side', 10, 3, p_poster, 'open')
  returning id into v;
  return v;
end;
$$;

do $$
declare
  poster uuid := tests.nid1_user('poster');
  kid_poster uuid := tests.nid1_user('kidposter', 15);
  gone_poster uuid := tests.nid1_user('goneposter');
  seen uuid := tests.nid1_user('seen');
  hidden uuid := tests.nid1_user('hidden');
  young uuid := tests.nid1_user('young', 16);
  joiner uuid := tests.nid1_user('joiner');
  blocked_joiner uuid := tests.nid1_user('blockedjoiner');
  kid_joiner uuid := tests.nid1_user('kidjoiner', 15);
  gone_joiner uuid := tests.nid1_user('gonejoiner');
  team uuid := tests.create_team('Nid Fives');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  post uuid;
  n public.notifications;
begin
  update public.venues set city = 'Paphos' where id = v_venue;
  update public.profiles set city = 'Paphos' where id in (seen, hidden, young);
  update public.teams set roster_size = 5 where id = team;
  perform tests.join_team(team, seen, 'player');
  perform tests.join_team(team, hidden, 'player');
  perform tests.join_team(team, young, 'player');
  insert into public.blocked_users (blocker_id, blocked_id) values (hidden, poster), (poster, blocked_joiner);

  -- A new post: each recipient is told who posted, when they may see them.
  post := tests.nid1_post(poster, v_venue);
  n := tests.nid1_last(seen, 'squad_post', format($w$ n.data ->> 'postId' = %L $w$, post));
  assert n.data ->> 'profileId' = poster::text, format('the poster, got %s', n.data);
  assert tests.nid1_keys(n.data - tests.nid1_values()) = 'postId,postType,profileId', format('every other key kept, got %s', n.data);
  assert n.data ->> 'postType' = 'players' and n.title = 'Looking for players', 'type and title unchanged';
  assert n.data - array['postId', 'postType', 'profileId', 'kickoff_weekday', 'time'] = jsonb_build_object(
           'words', 'values', 'variant', 'players', 'name', 'nid1_poster', 'format_code', '5-a-side',
           'venue', (select name from public.venues where id = v_venue)),
    format('N4c-1b values, got %s', n.data);
  assert (tests.nid1_last(young, 'squad_post')).data ->> 'profileId' = poster::text, 'a minor may see an adult';
  n := tests.nid1_last(hidden, 'squad_post');
  assert n.id is not null and not n.data ? 'profileId', format('blocked: still told, but not who, got %s', n.data);
  assert tests.nid1_keys(n.data - tests.nid1_values()) = 'postId,postType', 'the other keys';

  -- N4c-1b: each created variant, with its values; the English unchanged.
  insert into public.squad_posts (type, venue_id, scheduled_at, format, total, players_needed, posted_by, status, position_needed)
  values ('players', v_venue, now() + interval '2 days', '5-a-side', 10, 3, poster, 'open', 'Goalkeeper')
  returning id into post;
  n := tests.nid1_last(seen, 'squad_post', format($w$ n.data ->> 'postId' = %L $w$, post));
  assert (n.title, n.data ->> 'variant', n.data ->> 'position_code', n.data ->> 'name')
       = ('Needs a Goalkeeper', 'players_position', 'Goalkeeper', 'nid1_poster'), format('a position, got %s', n.data);
  assert n.body = format('nid1_poster needs a Goalkeeper — 5-a-side at %s, %s %s', n.data ->> 'venue',
                         to_char((n.data ->> 'kickoff_weekday')::date, 'Dy'), n.data ->> 'time'),
    format('the English shows the values: %s', n.body);
  assert n.data ->> 'kickoff_weekday' = to_char((now() + interval '2 days') at time zone 'Asia/Nicosia', 'YYYY-MM-DD')
     and n.data ->> 'time' = to_char((now() + interval '2 days') at time zone 'Asia/Nicosia', 'HH24:MI'), 'the kickoff in Cyprus time';
  insert into public.squad_posts (type, venue_id, scheduled_at, format, total, posted_by, status, team_id, level_needed)
  values ('opposition', v_venue, now() + interval '2 days', '5-a-side', 10, poster, 'open', team, 'Gold')
  returning id into post;
  n := tests.nid1_last(seen, 'squad_post', format($w$ n.data ->> 'postId' = %L $w$, post));
  assert (n.title, n.data ->> 'variant', n.data ->> 'team', n.data ->> 'level_code', n.data ->> 'format_code')
       = ('Looking for a Gold-level opponent', 'opposition_level', 'Nid Fives', 'Gold', '5-a-side'),
    format('a level, got %s', n.data);
  assert n.body like 'Nid Fives is looking for a Gold-level opponent — 5-a-side at %', format('English unchanged: %s', n.body);
  insert into public.squad_posts (type, venue_id, scheduled_at, format, total, posted_by, status, team_id)
  values ('opposition', v_venue, now() + interval '2 days', '5-a-side', 10, poster, 'open', team)
  returning id into post;
  n := tests.nid1_last(seen, 'squad_post', format($w$ n.data ->> 'postId' = %L $w$, post));
  assert (n.title, n.data ->> 'variant', n.data ? 'level_code') = ('Looking for opposition', 'opposition', false),
    format('no level, got %s', n.data);
  assert n.body like 'Nid Fives wants a match — 5-a-side at %', format('English unchanged: %s', n.body);
  update public.squad_posts set status = 'matched' where id = post;
  n := tests.nid1_last(poster, 'squad_post', format($w$ n.data ->> 'postId' = %L $w$, post));
  assert (n.body, n.data ->> 'variant') = ('Your "opposition" post found a match.', 'matched_opposition'),
    format('matched opposition, got %s', n.data);

  -- A minor's post: an adult is told, without the minor.
  post := tests.nid1_post(kid_poster, v_venue);
  n := tests.nid1_last(seen, 'squad_post', format($w$ n.data ->> 'postId' = %L $w$, post));
  assert n.id is not null and not n.data ? 'profileId', format('adult to minor: not who, got %s', n.data);
  assert (tests.nid1_last(young, 'squad_post', format($w$ n.data ->> 'postId' = %L $w$, post))).data ->> 'profileId'
         = kid_poster::text, 'a minor may see a minor';

  -- A deleted poster.
  update auth.users set deleted_at = now() where id = gone_poster;
  post := tests.nid1_post(gone_poster, v_venue);
  n := tests.nid1_last(seen, 'squad_post', format($w$ n.data ->> 'postId' = %L $w$, post));
  assert n.id is not null and not n.data ? 'profileId', format('deleted: not who, got %s', n.data);

  -- Joiners: the poster is told who joined.
  post := tests.nid1_post(poster, v_venue);
  insert into public.squad_post_joiners (post_id, profile_id) values (post, joiner);
  n := tests.nid1_last(poster, 'squad_post', $w$ n.title = 'New player joined' $w$);
  assert n.data ->> 'profileId' = joiner::text, format('the joiner, got %s', n.data);
  assert tests.nid1_keys(n.data - tests.nid1_values()) = 'postId,postType,profileId' and n.data ->> 'postId' = post::text,
    format('every other key kept, got %s', n.data);
  assert n.body = 'nid1_joiner joined your "need players" post', 'body unchanged';
  assert (n.data ->> 'words', n.data ->> 'variant', n.data ->> 'name') = ('values', 'joined', 'nid1_joiner'),
    format('N4c-1b values, got %s', n.data);
  delete from public.notifications where profile_id = poster and type = 'squad_post';
  insert into public.squad_post_joiners (post_id, profile_id) values (post, blocked_joiner);
  insert into public.squad_post_joiners (post_id, profile_id) values (post, kid_joiner);
  update auth.users set deleted_at = now() where id = gone_joiner;
  insert into public.squad_post_joiners (post_id, profile_id) values (post, gone_joiner);
  assert (select count(*) from public.notifications where profile_id = poster and type = 'squad_post') = 3, 'told of all three';
  assert tests.nid1_named(poster, 'squad_post') = 0, 'blocked, minor and deleted joiners: none named';

  -- Matched: each joiner is told, with the poster; the poster's own notice names nobody.
  update public.squad_posts set status = 'matched' where id = post;
  n := tests.nid1_last(joiner, 'squad_post', $w$ n.title = 'Game confirmed' $w$);
  assert n.data ->> 'profileId' = poster::text, format('the poster, got %s', n.data);
  assert tests.nid1_keys(n.data - tests.nid1_values()) = 'postId,postType,profileId', format('every other key kept, got %s', n.data);
  assert (n.data ->> 'words', n.data ->> 'variant') = ('values', 'confirmed'), format('N4c-1b values, got %s', n.data);
  assert (tests.nid1_last(kid_joiner, 'squad_post', $w$ n.title = 'Game confirmed' $w$)).data ->> 'profileId' = poster::text,
    'a minor may see the adult poster';
  n := tests.nid1_last(blocked_joiner, 'squad_post', $w$ n.title = 'Game confirmed' $w$);
  assert n.id is not null and not n.data ? 'profileId', format('blocked: not who, got %s', n.data);
  n := tests.nid1_last(poster, 'squad_post', $w$ n.title = 'Your post was matched' $w$);
  assert n.id is not null and tests.nid1_keys(n.data - tests.nid1_values()) = 'postId,postType', format('the poster''s own: unchanged, got %s', n.data);
  assert (n.body, n.data ->> 'words', n.data ->> 'variant') = ('Your "players" post found a match.', 'values', 'matched_players'),
    format('N4c-1b values, got %s', n.data);
end $$;

rollback;
