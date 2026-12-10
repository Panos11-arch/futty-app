-- N3b: public venue reviews (20261206202656_match_n3b_public_reviews.sql;
-- 05-product.md section 17 and Panos's decisions of 6 December). What counts
-- as a review, "A player" for under-18s, no profile ids, blocks both ways,
-- the rating ignores hidden reviews, the venue's replies, reports, the
-- founders' hide and restore, the one-off check of older comments, grants
-- and RLS.
begin;

create temporary table n3b (k text primary key, v uuid) on commit drop;
grant all on n3b to authenticated, anon, service_role;

create function tests.n3b(p_key text) returns uuid language sql stable as $$ select v from n3b where k = p_key $$;

-- A played pickup at p_venue with the booker and p_others players, ended an hour ago.
create function tests.n3b_game(p_venue uuid, p_others integer, p_label text)
returns uuid
language plpgsql
as $$
declare
  v_booking public.venue_bookings;
  v_match uuid;
begin
  v_booking := tests.booking_with_players(tests.create_user(format('%s-booker-%s@n3b.test', p_label, gen_random_uuid())),
                                          p_venue, 'each_pays_own_spot', p_others,
                                          tests.next_weekday(3), '12:00', '13:00', p_label);
  perform tests.act_as_postgres();
  update public.venue_bookings set status = 'confirmed' where id = v_booking.id;
  perform tests.act_as_service_role();
  v_match := public.create_match_for_booking(v_booking.id);
  perform tests.act_as_postgres();
  update public.matches
  set kickoff_at = now() - interval '2 hours', ends_at = now() - interval '1 hour', status = 'played',
      result_deadline_at = now() + interval '23 hours'
  where id = v_match;
  -- Everyone played.
  insert into public.match_attendance (match_id, profile_id, checked_in_at, method, checked_in_by)
  select v_match, mp.profile_id, now(), 'captain', mp.profile_id
  from public.match_players mp where mp.match_id = v_match and mp.profile_id is not null
  on conflict do nothing;
  return v_match;
end;
$$;

create function tests.n3b_player(p_match uuid, p_n integer)
returns uuid
language sql
stable
as $$
  select (tests.player((select booking_id from public.matches where id = p_match), p_n)).profile_id;
$$;

-- A review written straight into the table (postgres), checked unless said otherwise.
create function tests.n3b_review(p_match uuid, p_profile uuid, p_stars integer, p_comment text,
                                 p_checked boolean default true, p_ago interval default interval '30 minutes')
returns uuid
language sql
as $$
  insert into public.game_feedback (match_id, profile_id, venue_id, stars, comment, text_checked_at, created_at)
  select p_match, p_profile, m.venue_id, p_stars, p_comment, case when p_checked then now() end, now() - p_ago
  from public.matches m where m.id = p_match
  returning id;
$$;

-- What p_user gets from venue_reviews.
create function tests.n3b_reviews(p_user uuid, p_venue uuid, p_before timestamptz default null, p_limit integer default 20)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.venue_reviews(p_venue, p_before, p_limit);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- The ids of the reviews p_user sees, newest first.
create function tests.n3b_ids(p_user uuid, p_venue uuid)
returns uuid[]
language sql
as $$
  select coalesce(array_agg((r ->> 'id')::uuid order by n), '{}')
  from jsonb_array_elements(tests.n3b_reviews(p_user, p_venue) -> 'reviews') with ordinality as x(r, n);
$$;

create function tests.n3b_review_of(p_user uuid, p_venue uuid, p_id uuid)
returns jsonb
language sql
as $$
  select r from jsonb_array_elements(tests.n3b_reviews(p_user, p_venue) -> 'reviews') r where (r ->> 'id')::uuid = p_id;
$$;

-- service_role runs p_sql; the error, or null.
create function tests.n3b_service(p_sql text)
returns text
language plpgsql
as $$
declare
  v text;
begin
  perform tests.act_as_service_role();
  v := tests.error_of(p_sql);
  perform tests.act_as_postgres();
  return v;
end;
$$;

update public.app_rules set game_feedback_from = now() - interval '7 days', venue_rating_min_count = 1;

-- Set-up: a venue (live) with its owner as staff, one game with five players.
do $$
declare
  v_staff uuid := tests.create_user('n3b-staff@n3b.test', '{"full_name": "Stella Staff"}');
  v_venue uuid := tests.create_venue(v_staff);
  v_match uuid;
begin
  update public.venues set is_live = true, name = 'N3b Arena' where id = v_venue;
  v_match := tests.n3b_game(v_venue, 4, 'n3b');
  insert into n3b values ('staff', v_staff), ('venue', v_venue), ('match', v_match),
    ('ann', tests.n3b_player(v_match, 0)), ('bob', tests.n3b_player(v_match, 1)),
    ('kid', tests.n3b_player(v_match, 2)), ('dan', tests.n3b_player(v_match, 3)),
    ('eve', tests.n3b_player(v_match, 4)),
    ('viewer', tests.create_user('n3b-viewer@n3b.test', '{"full_name": "Vera Viewer"}'));
  update public.profiles set first_name = 'Ann', full_name = 'Ann Surname-Secret', username = 'ann_handle',
    avatar_style = 'player', avatar_kit_colour = 'kitRed', avatar_number = 9,
    avatar_player = '{"skin": "tone2", "hair": "shortFlat", "hairColour": "black", "facialHair": "none",
                      "secondary": "kitWhite", "pattern": "stripes"}'
  where id = tests.n3b('ann');
  update public.profiles set first_name = 'Kid', full_name = 'Kid Minor', date_of_birth = (now() - interval '16 years')::date,
    avatar_style = 'kit', avatar_kit_colour = 'kitBlue', avatar_number = 7
  where id = tests.n3b('kid');
  insert into public.guideline_agreements (profile_id, version)
  select v, (public.app_rules_now()).community_guidelines_version from n3b
  where k in ('ann', 'bob', 'kid', 'dan', 'eve', 'viewer', 'staff');
end $$;

-- 1. What counts as a review (decision 2), the under-18 (decision 1), no ids.
do $$
declare
  v_venue uuid := tests.n3b('venue');
  v_match uuid := tests.n3b('match');
  v_ann uuid := tests.n3b_review(v_match, tests.n3b('ann'), 5, 'Great pitch', true, interval '10 minutes');
  v_kid uuid := tests.n3b_review(v_match, tests.n3b('kid'), 4, 'Nice lights', true, interval '20 minutes');
  v_stars_only uuid := tests.n3b_review(v_match, tests.n3b('bob'), 3, null);
  v_unchecked uuid := tests.n3b_review(v_match, tests.n3b('dan'), 2, 'Not checked', false);
  v_old uuid;
  v_hidden uuid;
  v_not_now uuid;
  v_gone uuid;
  v_other_match uuid := tests.n3b_game(v_venue, 3, 'n3b-two');
  v_result jsonb;
  v_review jsonb;
  v_text text;
begin
  insert into public.game_feedback (match_id, profile_id, venue_id, dismissed_at)
  values (v_match, tests.n3b('eve'), v_venue, now()) returning id into v_not_now;
  v_old := tests.n3b_review(v_other_match, tests.n3b_player(v_other_match, 0), 4, 'Before the start', true, interval '10 days');
  v_hidden := tests.n3b_review(v_other_match, tests.n3b_player(v_other_match, 1), 1, 'Hidden one');
  update public.game_feedback set hidden_at = now() where id = v_hidden;
  v_gone := tests.n3b_review(v_other_match, tests.n3b_player(v_other_match, 2), 2, 'Left the game');
  update public.match_players set left_at = now()
  where match_id = v_other_match and profile_id = tests.n3b_player(v_other_match, 2);

  v_result := tests.n3b_reviews(tests.n3b('viewer'), v_venue);
  assert tests.n3b_ids(tests.n3b('viewer'), v_venue) = array[v_ann, v_kid],
    format('only checked, visible comments from eligible players since game_feedback_from, newest first: %s', v_result);
  assert (v_result ->> 'has_more')::boolean is false, 'nothing more';
  assert (v_result ->> 'can_reply')::boolean is false, 'a player can''t reply';
  assert not (v_result::text like '%' || v_stars_only || '%'), 'stars without a comment aren''t a review';
  assert not (v_result::text like '%' || v_not_now || '%'), 'Not now isn''t a review';

  -- The adult: first name and avatar.
  v_review := tests.n3b_review_of(tests.n3b('viewer'), v_venue, v_ann);
  assert v_review ->> 'name' = 'Ann', 'first name only';
  assert (v_review ->> 'stars')::integer = 5 and v_review ->> 'comment' = 'Great pitch', 'stars and comment';
  assert v_review -> 'avatar' ->> 'avatar_style' = 'player', 'the avatar look';
  assert (v_review -> 'avatar' -> 'avatar_player') ?& array['skin', 'hair', 'hairColour', 'facialHair', 'secondary', 'pattern'],
    'the six look choices';
  assert (select count(*) from jsonb_object_keys(v_review -> 'avatar' -> 'avatar_player')) = 6, 'nothing else in avatar_player';
  assert (select array_agg(k order by k) from jsonb_object_keys(v_review -> 'avatar') k)
         = array['avatar_illustration', 'avatar_kit_colour', 'avatar_number', 'avatar_player', 'avatar_style'],
    'only the five avatar columns';
  assert (v_review ->> 'can_report')::boolean, 'others can report it';

  -- The under-18: "A player" (no name) and a plain circle (no avatar).
  v_review := tests.n3b_review_of(tests.n3b('viewer'), v_venue, v_kid);
  assert v_review ? 'name' and v_review -> 'name' = 'null'::jsonb, 'an under-18 has no name';
  assert v_review -> 'avatar' = 'null'::jsonb, 'an under-18 has no avatar';

  -- No profile id, username, surname or birth date anywhere, the avatar included.
  v_text := v_result::text;
  assert position(tests.n3b('ann')::text in v_text) = 0 and position(tests.n3b('kid')::text in v_text) = 0,
    'no profile ids';
  assert position('Surname-Secret' in v_text) = 0 and position('ann_handle' in v_text) = 0 and position('Minor' in v_text) = 0,
    'no surname or username';
  assert position((select date_of_birth::text from public.profiles where id = tests.n3b('kid')) in v_text) = 0, 'no birth date';
  assert position(tests.n3b('ann')::text in (tests.n3b_review_of(tests.n3b('viewer'), v_venue, v_ann) -> 'avatar')::text) = 0,
    'no id in the avatar';
  assert not exists (select 1 from jsonb_array_elements(v_result -> 'reviews') r
                     where r ? 'profile_id' or r ? 'match_id' or r ? 'username' or r ? 'date_of_birth'),
    'no id keys';

  -- The reviewer sees their own, without Report.
  v_review := tests.n3b_review_of(tests.n3b('ann'), v_venue, v_ann);
  assert not (v_review ->> 'can_report')::boolean, 'no Report on your own review';

  -- Paging.
  v_result := tests.n3b_reviews(tests.n3b('viewer'), v_venue, null, 1);
  assert jsonb_array_length(v_result -> 'reviews') = 1 and (v_result ->> 'has_more')::boolean, 'one, and more';
  v_result := tests.n3b_reviews(tests.n3b('viewer'), v_venue,
    (v_result -> 'reviews' -> 0 ->> 'created_at')::timestamptz, 1);
  assert (v_result -> 'reviews' -> 0 ->> 'id')::uuid = v_kid and not (v_result ->> 'has_more')::boolean, 'the next page';

  -- Signed out, and a venue nobody can see.
  perform tests.act_as(null);
  assert tests.error_of(format('select public.venue_reviews(%L, null, 3)', v_venue)) = 'not_authenticated', 'no user';
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.venue_reviews(%L, null, 3)', v_venue)) is not null, 'anon can''t';
  perform tests.act_as_postgres();
  update public.venues set is_live = false where id = v_venue;
  assert tests.error_as(tests.n3b('viewer'), format('select public.venue_reviews(%L, null, 3)', v_venue)) = 'venue_not_found',
    'a venue that isn''t live';
  update public.venues set is_live = true where id = v_venue;

  -- A deleted account's review stops showing and counting (decision 8; a
  -- hard delete cascades, as N3's test checks; a soft delete hides it).
  v_gone := tests.n3b_review(v_other_match, tests.n3b_player(v_other_match, 3), 5, 'Soon deleted');
  assert v_gone = any (tests.n3b_ids(tests.n3b('viewer'), v_venue)), 'shown before';
  perform tests.act_as_service_role();
  v_review := public.venue_rating(v_venue);
  perform tests.act_as_postgres();
  update auth.users set deleted_at = now() where id = tests.n3b_player(v_other_match, 3);
  assert not (v_gone = any (tests.n3b_ids(tests.n3b('viewer'), v_venue))), 'a deleted account''s review doesn''t show';
  perform tests.act_as_service_role();
  assert (public.venue_rating(v_venue) ->> 'count')::integer = (v_review ->> 'count')::integer - 1, 'nor count';
  perform tests.act_as_postgres();
end $$;

-- 2. The rating ignores hidden reviews (decision 5) but counts blocked ones (decision 7).
do $$
declare
  v_venue uuid := tests.create_venue();
  v_match uuid := tests.n3b_game(v_venue, 2, 'n3b-rating');
  v_a uuid := tests.n3b_review(v_match, tests.n3b_player(v_match, 0), 5, 'A');
  v_b uuid := tests.n3b_review(v_match, tests.n3b_player(v_match, 1), 1, 'B');
  v_rating jsonb;
begin
  perform tests.act_as_service_role();
  v_rating := public.venue_rating(v_venue);
  perform tests.act_as_postgres();
  assert (v_rating ->> 'count')::integer = 2 and (v_rating ->> 'average')::numeric = 3.0, format('both count: %s', v_rating);

  update public.game_feedback set hidden_at = now() where id = v_b;
  perform tests.act_as_service_role();
  v_rating := public.venue_rating(v_venue);
  perform tests.act_as_postgres();
  assert (v_rating ->> 'count')::integer = 1 and (v_rating ->> 'average')::numeric = 5.0, 'a hidden review doesn''t count';

  insert into public.blocked_users (blocker_id, blocked_id) values (tests.n3b_player(v_match, 0), tests.n3b_player(v_match, 2));
  perform tests.act_as_service_role();
  assert (public.venue_rating(v_venue) ->> 'count')::integer = 1, 'blocks don''t change the count';
  perform tests.act_as_postgres();
end $$;

-- 3. Blocks hide reviews both ways on the venue page (decision 7). On the
-- dashboard the staff see every review; one between a staff member and a
-- player who blocked each other, either way, shows as "A player" there, and
-- the staff can still reply (Panos, 7 December).
create function tests.n3b_dashboard(p_user uuid, p_venue uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.venue_dashboard_reviews(p_venue, null, 20);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.n3b_dashboard_review(p_user uuid, p_venue uuid, p_id uuid)
returns jsonb
language sql
as $$
  select r from jsonb_array_elements(tests.n3b_dashboard(p_user, p_venue) -> 'reviews') r where (r ->> 'id')::uuid = p_id;
$$;

do $$
declare
  v_venue uuid := tests.n3b('venue');
  v_ann_review uuid := (select id from public.game_feedback where profile_id = tests.n3b('ann') and match_id = tests.n3b('match'));
  v_kid_review uuid := (select id from public.game_feedback where profile_id = tests.n3b('kid') and match_id = tests.n3b('match'));
  v_review jsonb;
  v_text text;
  v_blocker uuid;
  v_blocked uuid;
begin
  -- The venue page: hidden both ways.
  insert into public.blocked_users (blocker_id, blocked_id) values (tests.n3b('ann'), tests.n3b('viewer'));
  assert not (v_ann_review = any (tests.n3b_ids(tests.n3b('viewer'), v_venue))), 'the blocked player doesn''t see it';
  delete from public.blocked_users;
  insert into public.blocked_users (blocker_id, blocked_id) values (tests.n3b('viewer'), tests.n3b('ann'));
  assert not (v_ann_review = any (tests.n3b_ids(tests.n3b('viewer'), v_venue))), 'nor the one who blocked';
  delete from public.blocked_users;

  -- The dashboard, no block: the name and the avatar.
  v_review := tests.n3b_dashboard_review(tests.n3b('staff'), v_venue, v_ann_review);
  assert v_review ->> 'name' = 'Ann' and v_review -> 'avatar' <> 'null'::jsonb, 'named on the dashboard';
  assert (tests.n3b_dashboard(tests.n3b('staff'), v_venue) ->> 'can_reply')::boolean, 'staff can reply';
  assert v_kid_review = any (array(select (r ->> 'id')::uuid
                                   from jsonb_array_elements(tests.n3b_dashboard(tests.n3b('staff'), v_venue) -> 'reviews') r)),
    'the under-18''s review is there too';
  assert tests.n3b_dashboard_review(tests.n3b('staff'), v_venue, v_kid_review) -> 'name' = 'null'::jsonb, 'still "A player"';

  -- Both directions: the staff member blocked the reviewer, and the reviewer
  -- blocked the staff member.
  foreach v_blocker in array array[tests.n3b('staff'), tests.n3b('ann')] loop
    v_blocked := case when v_blocker = tests.n3b('staff') then tests.n3b('ann') else tests.n3b('staff') end;
    insert into public.blocked_users (blocker_id, blocked_id) values (v_blocker, v_blocked);

    -- The venue page hides it from the staff member, as from anyone blocked.
    assert not (v_ann_review = any (tests.n3b_ids(tests.n3b('staff'), v_venue))),
      format('blocked by %s: not on the venue page', v_blocker);

    -- The dashboard shows it, as "A player" with no avatar. Report shows too
    -- (Panos, 10 December, b: match-review-report-blocked.test.sql).
    v_review := tests.n3b_dashboard_review(tests.n3b('staff'), v_venue, v_ann_review);
    assert v_review is not null, format('blocked by %s: still on the dashboard', v_blocker);
    assert v_review -> 'name' = 'null'::jsonb and v_review -> 'avatar' = 'null'::jsonb,
      format('blocked by %s: "A player", no avatar: %s', v_blocker, v_review);
    assert v_review ->> 'comment' = 'Great pitch' and (v_review ->> 'stars')::integer = 5, 'the stars and comment still show';
    assert (v_review ->> 'can_report')::boolean, 'Report from the dashboard for a blocked review';
    v_text := tests.n3b_dashboard(tests.n3b('staff'), v_venue)::text;
    assert position('Ann' in v_text) = 0 and position(tests.n3b('ann')::text in v_text) = 0,
      'no name or id anywhere';

    -- The staff can still reply.
    assert tests.n3b_service(format('select public.venue_review_reply_check_internal(%L, %L, %L)',
                                    tests.n3b('staff'), v_ann_review, 'Thanks')) is null,
      format('blocked by %s: the staff can reply', v_blocker);

    delete from public.blocked_users;
  end loop;

  -- Only the venue's staff read the dashboard.
  assert tests.error_as(tests.n3b('viewer'), format('select public.venue_dashboard_reviews(%L, null, 3)', v_venue)) = 'not_found',
    'a player: not_found';
  assert tests.error_as(tests.n3b('ann'), format('select public.venue_dashboard_reviews(%L, null, 3)', v_venue)) = 'not_found',
    'the reviewer: not_found';
  perform tests.act_as(null);
  assert tests.error_of(format('select public.venue_dashboard_reviews(%L, null, 3)', v_venue)) = 'not_authenticated', 'no user';
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.venue_dashboard_reviews(%L, null, 3)', v_venue)) is not null, 'anon can''t';
  perform tests.act_as_postgres();

  -- Hidden by the founders: not on the dashboard either.
  update public.game_feedback set hidden_at = now() where id = v_ann_review;
  assert tests.n3b_dashboard_review(tests.n3b('staff'), v_venue, v_ann_review) is null, 'a hidden review isn''t there';
  update public.game_feedback set hidden_at = null where id = v_ann_review;

  assert v_ann_review = any (tests.n3b_ids(tests.n3b('viewer'), v_venue)), 'shown again';
end $$;

-- 4. The venue's reply (decision 6).
do $$
declare
  v_venue uuid := tests.n3b('venue');
  v_review uuid := (select id from public.game_feedback where profile_id = tests.n3b('ann') and match_id = tests.n3b('match'));
  v_other_staff uuid := tests.create_user('n3b-other-staff@n3b.test');
  v_other_venue uuid := tests.create_venue(v_other_staff);
  v_reply uuid;
  v_again uuid;
  v_json jsonb;
begin
  -- Only the venue's staff.
  assert tests.n3b_service(format('select public.venue_review_reply_check_internal(%L, %L, %L)',
                                  tests.n3b('viewer'), v_review, 'Hi')) = 'not_found', 'a player can''t reply';
  assert tests.n3b_service(format('select public.venue_review_reply_check_internal(%L, %L, %L)',
                                  v_other_staff, v_review, 'Hi')) = 'not_found', 'another venue''s staff can''t';
  assert tests.n3b_service(format('select public.venue_review_reply_check_internal(%L, %L, %L)',
                                  tests.n3b('staff'), v_review, '   ')) = 'reply_empty', 'an empty reply';
  assert tests.n3b_service(format('select public.venue_review_reply_check_internal(%L, %L, %L)',
                                  tests.n3b('staff'), v_review, repeat('x', 201))) = 'reply_too_long',
    'the comment limit (200)';
  assert tests.n3b_service(format('select public.venue_review_reply_check_internal(%L, %L, %L)',
                                  tests.n3b('staff'), v_review, repeat('x', 200))) is null, '200 is fine';

  perform tests.act_as_service_role();
  v_reply := public.save_venue_review_reply_internal(tests.n3b('staff'), v_review, '  Thanks, Ann!  ');
  perform tests.act_as_postgres();
  v_json := tests.n3b_review_of(tests.n3b('viewer'), v_venue, v_review) -> 'reply';
  assert v_json ->> 'body' = 'Thanks, Ann!' and v_json ->> 'venue_name' = 'N3b Arena', format('the reply: %s', v_json);
  assert (v_json ->> 'id')::uuid = v_reply and (v_json ->> 'can_report')::boolean, 'players can report it';
  assert not (tests.n3b_review_of(tests.n3b('staff'), v_venue, v_review) -> 'reply' ->> 'can_report')::boolean,
    'not the staff who wrote it';
  assert (tests.n3b_reviews(tests.n3b('staff'), v_venue) ->> 'can_reply')::boolean, 'staff can reply';
  assert position(tests.n3b('staff')::text in v_json::text) = 0, 'no staff id';

  -- One per review: an edit keeps the same reply.
  perform tests.act_as_service_role();
  v_again := public.save_venue_review_reply_internal(tests.n3b('staff'), v_review, 'Edited');
  perform tests.act_as_postgres();
  assert v_again = v_reply, 'the same reply';
  assert (select count(*) from public.venue_review_replies where id = v_reply) = 1
     and (select body from public.venue_review_replies where id = v_reply) = 'Edited', 'edited';

  -- The app can't write it or read the table.
  assert tests.error_as(tests.n3b('staff'), format('select public.save_venue_review_reply_internal(%L, %L, %L)',
                                                  tests.n3b('staff'), v_review, 'x')) is not null, 'internal only';
  assert tests.error_as(tests.n3b('staff'), 'select count(*) from public.venue_review_replies') is not null, 'no table read';
  assert tests.error_as(tests.n3b('staff'), format(
    'insert into public.venue_review_replies (match_id, profile_id, venue_id, body, text_checked_at) values (%L, %L, %L, %L, now())',
    tests.n3b('match'), tests.n3b('bob'), v_venue, 'x')) is not null, 'no direct insert';

  -- Hidden by the founders: can't be edited, and doesn't show.
  update public.venue_review_replies set hidden_at = now() where id = v_reply;
  assert tests.n3b_review_of(tests.n3b('viewer'), v_venue, v_review) -> 'reply' = 'null'::jsonb, 'a hidden reply doesn''t show';
  assert tests.n3b_service(format('select public.save_venue_review_reply_internal(%L, %L, %L)',
                                  tests.n3b('staff'), v_review, 'Again')) = 'not_found', 'a hidden reply can''t be edited';
  update public.venue_review_replies set hidden_at = null where id = v_reply;

  -- Delete: staff only.
  perform tests.act_as(null);
  assert tests.error_of(format('select public.delete_venue_review_reply(%L)', v_review)) = 'not_authenticated', 'no user';
  perform tests.act_as_postgres();
  assert tests.error_as(tests.n3b('ann'), format('select public.delete_venue_review_reply(%L)', v_review)) = 'not_found',
    'the reviewer can''t delete it';
  assert tests.error_as(v_other_staff, format('select public.delete_venue_review_reply(%L)', v_review)) = 'not_found',
    'another venue''s staff can''t';
  assert tests.error_as(tests.n3b('staff'), format('select public.delete_venue_review_reply(%L)', v_review)) is null, 'deleted';
  assert not exists (select 1 from public.venue_review_replies where id = v_reply), 'gone';
  assert tests.error_as(tests.n3b('staff'), format('select public.delete_venue_review_reply(%L)', v_review)) = 'not_found',
    'nothing left to delete';
  assert v_other_venue is not null;
end $$;

-- 5. The feedback the Edge Function writes after the check.
do $$
declare
  v_venue uuid := tests.create_venue();
  v_match uuid := tests.n3b_game(v_venue, 2, 'n3b-submit');
  v_p uuid := tests.n3b_player(v_match, 1);
  v_q uuid := tests.n3b_player(v_match, 2);
  v_stranger uuid := tests.create_user('n3b-stranger@n3b.test');
begin
  update public.venues set is_live = true where id = v_venue;
  assert tests.n3b_service(format('select public.game_feedback_precheck_internal(%L, %L, 4, %L)', v_stranger, v_match, 'Hi'))
         = 'not_found', 'not on the game';
  assert tests.n3b_service(format('select public.game_feedback_precheck_internal(%L, %L, 9, %L)', v_p, v_match, 'Hi'))
         = 'invalid_stars', 'stars';
  assert tests.n3b_service(format('select public.game_feedback_precheck_internal(%L, %L, 4, %L)', v_p, v_match, repeat('x', 201)))
         = 'comment_too_long', 'length';
  assert tests.n3b_service(format('select public.submit_checked_game_feedback_internal(%L, %L, 4, %L)', v_p, v_match, ' Good '))
         is null, 'saved';
  assert (select comment = 'Good' and text_checked_at is not null from public.game_feedback
          where match_id = v_match and profile_id = v_p), 'checked';
  assert tests.n3b_service(format('select public.submit_checked_game_feedback_internal(%L, %L, 4, %L)', v_p, v_match, 'Again'))
         = 'already_answered', 'once';
  assert tests.error_as(v_p, format('select public.submit_checked_game_feedback_internal(%L, %L, 4, %L)', v_p, v_match, 'x'))
         is not null, 'internal only';

  -- A comment sent straight to submit_game_feedback stays unchecked and never shows.
  assert tests.error_as(v_q, format('select public.submit_game_feedback(%L, 5, %L)', v_match, 'Sneaky')) is null, 'saved';
  assert (select text_checked_at is null from public.game_feedback where match_id = v_match and profile_id = v_q), 'unchecked';
  assert tests.n3b_ids(v_stranger, v_venue) = array[(select id from public.game_feedback where match_id = v_match and profile_id = v_p)],
    'only the checked one shows';
end $$;

-- 6. The under-18 line (decision 1).
do $$
begin
  perform tests.act_as(tests.n3b('kid'));
  assert public.my_review_shows_name() is false, 'under-18: without your name';
  perform tests.act_as(tests.n3b('ann'));
  assert public.my_review_shows_name() is true, 'adult: with your first name';
  perform tests.act_as(null);
  assert tests.error_of('select public.my_review_shows_name()') = 'not_authenticated', 'no user';
  perform tests.act_as_postgres();
end $$;

-- 7. Reports (decision 5).
do $$
declare
  v_venue uuid := tests.n3b('venue');
  v_ann_review uuid := (select id from public.game_feedback where profile_id = tests.n3b('ann') and match_id = tests.n3b('match'));
  v_kid_review uuid := (select id from public.game_feedback where profile_id = tests.n3b('kid') and match_id = tests.n3b('match'));
  v_reply uuid;
  v_report public.reports;
begin
  perform tests.act_as_service_role();
  v_reply := public.save_venue_review_reply_internal(tests.n3b('staff'), v_ann_review, 'Thank you');
  perform tests.act_as_postgres();

  -- A review: bound to the reviewer, whatever the app sends.
  assert tests.error_as(tests.n3b('viewer'), format(
    'insert into public.reports (reporter_id, reported_user_id, context, context_id, reason) values (%L, %L, %L, %L, %L)',
    tests.n3b('viewer'), tests.n3b('bob'), 'venue_review', v_ann_review, 'Spam')) is null, 'reported';
  select * into v_report from public.reports where context = 'venue_review' and context_id = v_ann_review;
  assert v_report.reported_user_id = tests.n3b('ann'), 'the reviewer, not what the app sent';
  assert not v_report.urgent, 'adults: not urgent';
  -- A second open report from the same person is dropped.
  perform tests.error_as(tests.n3b('viewer'), format(
    'insert into public.reports (reporter_id, context, context_id, reason) values (%L, %L, %L, %L)',
    tests.n3b('viewer'), 'venue_review', v_ann_review, 'Spam'));
  assert (select count(*) from public.reports where context = 'venue_review' and context_id = v_ann_review) = 1, 'one';
  -- Not your own; not one you can't see.
  assert tests.error_as(tests.n3b('ann'), format(
    'insert into public.reports (reporter_id, context, context_id, reason) values (%L, %L, %L, %L)',
    tests.n3b('ann'), 'venue_review', v_ann_review, 'Spam')) = 'cannot_report_self', 'self';
  insert into public.blocked_users (blocker_id, blocked_id) values (tests.n3b('ann'), tests.n3b('dan'));
  assert tests.error_as(tests.n3b('dan'), format(
    'insert into public.reports (reporter_id, context, context_id, reason) values (%L, %L, %L, %L)',
    tests.n3b('dan'), 'venue_review', v_ann_review, 'Spam')) = 'not_found', 'blocked: not_found';
  delete from public.blocked_users;
  assert tests.error_as(tests.n3b('viewer'), format(
    'insert into public.reports (reporter_id, context, context_id, reason) values (%L, %L, %L, %L)',
    tests.n3b('viewer'), 'venue_review', gen_random_uuid(), 'Spam')) = 'not_found', 'no such review';
  assert tests.error_as(tests.n3b('viewer'), format(
    'insert into public.reports (reporter_id, context, reason) values (%L, %L, %L)',
    tests.n3b('viewer'), 'venue_review', 'Spam')) = 'report_target_required', 'no target';

  -- An under-18's review: urgent.
  assert tests.error_as(tests.n3b('viewer'), format(
    'insert into public.reports (reporter_id, context, context_id, reason) values (%L, %L, %L, %L)',
    tests.n3b('viewer'), 'venue_review', v_kid_review, 'Hate')) is null, 'reported';
  assert (select urgent from public.reports where context = 'venue_review' and context_id = v_kid_review), 'urgent';

  -- A reply: bound to the staff member who wrote it.
  assert tests.error_as(tests.n3b('viewer'), format(
    'insert into public.reports (reporter_id, context, context_id, reason) values (%L, %L, %L, %L)',
    tests.n3b('viewer'), 'venue_review_reply', v_reply, 'Harassment')) is null, 'reply reported';
  assert (select reported_user_id from public.reports where context = 'venue_review_reply' and context_id = v_reply)
         = tests.n3b('staff'), 'the writer';
  assert tests.error_as(tests.n3b('staff'), format(
    'insert into public.reports (reporter_id, context, context_id, reason) values (%L, %L, %L, %L)',
    tests.n3b('staff'), 'venue_review_reply', v_reply, 'Spam')) = 'cannot_report_self', 'not your own reply';
  -- Reviews don't hide themselves after reports ((my call): the founders hide).
  assert (select hidden_at is null from public.game_feedback where id = v_ann_review), 'still shown';
end $$;

-- 8. The founders hide and restore (decision 5).
do $$
declare
  v_admin uuid := tests.s10a_admin('n3b-admin@n3b.test');
  v_venue uuid := tests.n3b('venue');
  v_ann_review uuid := (select id from public.game_feedback where profile_id = tests.n3b('ann') and match_id = tests.n3b('match'));
  v_reply uuid := (select rr.id from public.venue_review_replies rr where rr.profile_id = tests.n3b('ann'));
  v_queue record;
  v_item jsonb;
  v_rating_before integer;
begin
  -- Not a founder.
  assert tests.error_as(tests.n3b('viewer'), format('select public.admin_moderate(%L, %L, %L, %L)',
    'venue_review', v_ann_review, 'remove', 'x')) = 'not_admin', 'players can''t hide';

  perform tests.act_as(v_admin);
  select * into v_queue from public.admin_moderation_queue() q where q.target_kind = 'venue_review' and q.target_id = v_ann_review;
  assert v_queue.preview = 'Great pitch' and not v_queue.hidden and v_queue.report_count = 1, format('in the queue: %s', v_queue);
  select * into v_queue from public.admin_moderation_queue() q where q.target_kind = 'venue_review_reply' and q.target_id = v_reply;
  assert v_queue.preview = 'Thank you', 'the reply in the queue';
  v_item := public.admin_moderation_item('venue_review', v_ann_review);
  assert v_item -> 'review' ->> 'comment' = 'Great pitch' and v_item -> 'review' ->> 'venueName' = 'N3b Arena', 'the item';
  assert jsonb_array_length(v_item -> 'reports') = 1, 'its report';
  v_item := public.admin_moderation_item('venue_review_reply', v_reply);
  assert v_item -> 'reply' ->> 'body' = 'Thank you' and v_item -> 'reply' ->> 'reviewComment' = 'Great pitch', 'the reply item';
  perform tests.act_as_postgres();

  perform tests.act_as_service_role();
  v_rating_before := (public.venue_rating(v_venue) ->> 'count')::integer;
  perform tests.act_as_postgres();

  -- Hide the review: gone from the page, the count and its reply with it.
  perform tests.act_as(v_admin);
  perform public.admin_moderate('venue_review', v_ann_review, 'remove', 'Spam');
  perform tests.act_as_postgres();
  assert (select hidden_at is not null and hidden_by = v_admin from public.game_feedback where id = v_ann_review), 'hidden';
  assert not (v_ann_review = any (tests.n3b_ids(tests.n3b('viewer'), v_venue))), 'doesn''t show';
  perform tests.act_as_service_role();
  assert (public.venue_rating(v_venue) ->> 'count')::integer = v_rating_before - 1, 'doesn''t count';
  perform tests.act_as_postgres();
  assert not exists (select 1 from public.reports where context = 'venue_review' and context_id = v_ann_review and resolved_at is null),
    'its reports are resolved';
  assert exists (select 1 from public.moderation_actions where target_kind = 'venue_review' and target_id = v_ann_review
                 and action = 'remove'), 'logged';
  assert (tests.last_notification(tests.n3b('ann'), 'content_removed')).body like 'Your content was removed: Spam.%', 'the existing notice';
  -- N4c-1b: a venue review is the "content" variant.
  assert (tests.last_notification(tests.n3b('ann'), 'content_removed')).data - array['venue_review_id', 'action_id', 'reason']
    = '{"words": "values", "variant": "content", "appeal_email": "safety@futty.app"}'::jsonb,
    format('N4c-1b values, got %s', (tests.last_notification(tests.n3b('ann'), 'content_removed')).data);
  assert tests.n3b_service(format('select public.venue_review_reply_check_internal(%L, %L, %L)',
                                  tests.n3b('staff'), v_ann_review, 'x')) = 'not_found', 'no reply to a hidden review';

  -- Restore.
  perform tests.act_as(v_admin);
  perform public.admin_moderate('venue_review', v_ann_review, 'restore', 'Fine');
  perform tests.act_as_postgres();
  assert v_ann_review = any (tests.n3b_ids(tests.n3b('viewer'), v_venue)), 'shown again';

  -- The reply alone.
  perform tests.act_as(v_admin);
  perform public.admin_moderate('venue_review_reply', v_reply, 'remove', 'Rude');
  perform tests.act_as_postgres();
  assert tests.n3b_review_of(tests.n3b('viewer'), v_venue, v_ann_review) -> 'reply' = 'null'::jsonb, 'reply hidden';
  assert (tests.last_notification(tests.n3b('staff'), 'content_removed')).id is not null, 'the writer is told';
  perform tests.act_as(v_admin);
  perform public.admin_moderate('venue_review_reply', v_reply, 'restore', 'Fine');
  assert tests.error_of(format('select public.admin_moderate(%L, %L, %L, %L)',
    'venue_review', gen_random_uuid(), 'remove', 'x')) = 'not_found', 'no such review';
  perform tests.act_as_postgres();
  assert tests.n3b_review_of(tests.n3b('viewer'), v_venue, v_ann_review) -> 'reply' ->> 'body' = 'Thank you', 'reply back';
end $$;

-- 9. The one-off check of older comments: founders only, and a refused one
-- is recorded once and never picked up again.
do $$
declare
  v_admin uuid := (select profile_id from public.app_admins limit 1);
  v_venue uuid := tests.create_venue();
  v_match uuid := tests.n3b_game(v_venue, 2, 'n3b-backfill');
  v_good uuid := tests.n3b_review(v_match, tests.n3b_player(v_match, 0), 4, 'Lovely evening', false);
  v_bad uuid := tests.n3b_review(v_match, tests.n3b_player(v_match, 1), 1, 'Refused words', false);
  v_flags_before integer := (select count(*) from public.moderation_flags);
  v_ids uuid[];
begin
  update public.venues set is_live = true where id = v_venue;
  assert tests.n3b_service(format('select * from public.unchecked_review_comments_internal(%L, 10)', tests.n3b('viewer')))
         = 'not_admin', 'founders only';
  assert tests.n3b_service(format('select public.mark_review_comment_checked_internal(%L, %L, true, null)',
                                  tests.n3b('viewer'), v_good)) = 'not_admin', 'founders only: mark';
  assert tests.error_as(v_admin, format('select * from public.unchecked_review_comments_internal(%L, 10)', v_admin)) is not null,
    'service role only';

  perform tests.act_as_service_role();
  select array_agg(u.id) into v_ids from public.unchecked_review_comments_internal(v_admin, 100) u;
  assert v_good = any (v_ids) and v_bad = any (v_ids), 'both unchecked';
  perform public.mark_review_comment_checked_internal(v_admin, v_good, true, null);
  perform public.mark_review_comment_checked_internal(v_admin, v_bad, false, '{"category": "harassment", "source": "model"}');
  -- A repeat call (a retried batch) changes nothing and adds no flag.
  perform public.mark_review_comment_checked_internal(v_admin, v_bad, false, '{"category": "harassment"}');
  perform public.mark_review_comment_checked_internal(v_admin, v_bad, true, null);
  select coalesce(array_agg(u.id), '{}') into v_ids from public.unchecked_review_comments_internal(v_admin, 100) u;
  assert not (v_bad = any (v_ids)) and not (v_good = any (v_ids)), 'neither is returned on the next run';
  assert public.unchecked_review_comments_count_internal(v_admin) = cardinality(v_ids), 'remaining counts what''s left';
  perform tests.act_as_postgres();

  assert (select text_flagged_at is not null and text_checked_at is null from public.game_feedback where id = v_bad), 'refused';
  assert (select count(*) from public.moderation_flags where kind = 'auto_text' and details ->> 'text' = 'Refused words') = 1,
    'one auto_text flag';
  assert (select count(*) from public.moderation_flags) = v_flags_before + 1, 'only one';
  assert tests.n3b_ids(tests.n3b('viewer'), v_venue) = array[v_good], 'the passed one shows; the refused one never';
end $$;

-- 10. Grants and RLS.
do $$
begin
  assert not has_function_privilege('authenticated', 'public.venue_review_visible(public.game_feedback, uuid)', 'execute'), 'visible';
  assert not has_function_privilege('authenticated', 'public.venue_review_json(public.game_feedback, uuid, boolean)', 'execute'), 'json';
  assert has_function_privilege('authenticated', 'public.venue_dashboard_reviews(uuid, timestamptz, integer)', 'execute'), 'dashboard';
  assert not has_function_privilege('anon', 'public.venue_dashboard_reviews(uuid, timestamptz, integer)', 'execute'), 'anon: dashboard';
  assert not has_function_privilege('authenticated', 'public.game_feedback_precheck_internal(uuid, uuid, integer, text)', 'execute'), 'precheck';
  assert not has_function_privilege('authenticated', 'public.submit_checked_game_feedback_internal(uuid, uuid, integer, text)', 'execute'), 'submit';
  assert not has_function_privilege('authenticated', 'public.venue_review_reply_check_internal(uuid, uuid, text)', 'execute'), 'reply check';
  assert not has_function_privilege('authenticated', 'public.save_venue_review_reply_internal(uuid, uuid, text)', 'execute'), 'reply save';
  assert not has_function_privilege('authenticated', 'public.unchecked_review_comments_internal(uuid, integer)', 'execute'), 'backfill list';
  assert not has_function_privilege('authenticated', 'public.unchecked_review_comments_count_internal(uuid)', 'execute'), 'backfill count';
  assert not has_function_privilege('authenticated', 'public.mark_review_comment_checked_internal(uuid, uuid, boolean, jsonb)', 'execute'), 'backfill mark';
  assert has_function_privilege('service_role', 'public.save_venue_review_reply_internal(uuid, uuid, text)', 'execute'), 'service role';
  assert has_function_privilege('authenticated', 'public.venue_reviews(uuid, timestamptz, integer)', 'execute'), 'reviews';
  assert not has_function_privilege('anon', 'public.venue_reviews(uuid, timestamptz, integer)', 'execute'), 'anon: reviews';
  assert not has_function_privilege('anon', 'public.my_review_shows_name()', 'execute'), 'anon: line';
  assert not has_function_privilege('anon', 'public.delete_venue_review_reply(uuid)', 'execute'), 'anon: delete';
  assert (select relrowsecurity from pg_class where oid = 'public.venue_review_replies'::regclass), 'RLS on';
  assert not has_table_privilege('authenticated', 'public.venue_review_replies', 'select'), 'no read';
  assert not has_table_privilege('anon', 'public.venue_review_replies', 'select'), 'anon: no read';
  assert not has_table_privilege('authenticated', 'public.game_feedback', 'update'), 'game_feedback stays read-own';
end $$;

rollback;
