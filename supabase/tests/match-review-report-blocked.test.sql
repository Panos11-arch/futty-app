-- REVIEW-REPORT (match_review_report_blocked; Panos, 10 December, option b):
-- on the dashboard, a review between a staff member and a player who blocked
-- each other (either way) shows as "A player", and that staff member can now
-- report it. The report is stored with the real author for the founders; the
-- staff member still sees no name, avatar or id anywhere. Everyone else, the
-- public venue page and replies are unchanged.
begin;

create temporary table rrb (k text primary key, v uuid) on commit drop;
grant all on rrb to authenticated, anon, service_role;

create function tests.rrb(p_key text) returns uuid language sql stable as $$ select v from rrb where k = p_key $$;

-- A played pickup at p_venue with the booker and p_others players, ended an hour ago.
create function tests.rrb_game(p_venue uuid, p_others integer, p_label text)
returns uuid
language plpgsql
as $$
declare
  v_booking public.venue_bookings;
  v_match uuid;
begin
  v_booking := tests.booking_with_players(tests.create_user(format('%s-booker-%s@rrb.test', p_label, gen_random_uuid())),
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
  insert into public.match_attendance (match_id, profile_id, checked_in_at, method, checked_in_by)
  select v_match, mp.profile_id, now(), 'captain', mp.profile_id
  from public.match_players mp where mp.match_id = v_match and mp.profile_id is not null
  on conflict do nothing;
  return v_match;
end;
$$;

create function tests.rrb_player(p_match uuid, p_n integer)
returns uuid
language sql
stable
as $$
  select (tests.player((select booking_id from public.matches where id = p_match), p_n)).profile_id;
$$;

-- A checked review written straight into the table (postgres).
create function tests.rrb_review(p_match uuid, p_profile uuid, p_stars integer, p_comment text, p_ago interval)
returns uuid
language sql
as $$
  insert into public.game_feedback (match_id, profile_id, venue_id, stars, comment, text_checked_at, created_at)
  select p_match, p_profile, m.venue_id, p_stars, p_comment, now(), now() - p_ago
  from public.matches m where m.id = p_match
  returning id;
$$;

-- What p_user gets from venue_reviews (the public page) and venue_dashboard_reviews.
create function tests.rrb_page(p_user uuid, p_venue uuid, p_dashboard boolean)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := case when p_dashboard then public.venue_dashboard_reviews(p_venue, null, 20)
            else public.venue_reviews(p_venue, null, 20) end;
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.rrb_row(p_user uuid, p_venue uuid, p_dashboard boolean, p_id uuid)
returns jsonb
language sql
as $$
  select r from jsonb_array_elements(tests.rrb_page(p_user, p_venue, p_dashboard) -> 'reviews') r
  where (r ->> 'id')::uuid = p_id;
$$;

-- p_user reports p_context p_id (as the app does: no reported_user_id); the error, or null.
create function tests.rrb_report(p_user uuid, p_context text, p_id uuid)
returns text
language sql
as $$
  select tests.error_as(p_user, format(
    'insert into public.reports (reporter_id, context, context_id, reason) values (%L, %L, %L, %L)',
    p_user, p_context, p_id, 'Spam'));
$$;

update public.app_rules set game_feedback_from = now() - interval '7 days', venue_rating_min_count = 1;

-- Set-up: a live venue with its owner as staff, another venue's staff, one game
-- with an adult reviewer (Ann), an under-18 reviewer (Kid) and two others.
do $$
declare
  v_staff uuid := tests.create_user('rrb-staff@rrb.test', '{"full_name": "Stella Staff"}');
  v_venue uuid := tests.create_venue(v_staff);
  v_other_staff uuid := tests.create_user('rrb-other-staff@rrb.test', '{"full_name": "Otto Other"}');
  v_other_venue uuid := tests.create_venue(v_other_staff);
  v_match uuid;
begin
  update public.venues set is_live = true, name = 'RRB Arena' where id = v_venue;
  v_match := tests.rrb_game(v_venue, 4, 'rrb');
  insert into rrb values ('staff', v_staff), ('venue', v_venue), ('match', v_match),
    ('other_staff', v_other_staff), ('other_venue', v_other_venue),
    ('ann', tests.rrb_player(v_match, 0)), ('kid', tests.rrb_player(v_match, 2)),
    ('dan', tests.rrb_player(v_match, 3)),
    ('viewer', tests.create_user('rrb-viewer@rrb.test', '{"full_name": "Vera Viewer"}'));
  update public.profiles set first_name = 'Annabel', full_name = 'Annabel Surname-Secret', username = 'annabel_handle',
    avatar_style = 'kit', avatar_kit_colour = 'kitRed', avatar_number = 9
  where id = tests.rrb('ann');
  update public.profiles set first_name = 'Kiddo', full_name = 'Kiddo Minor', date_of_birth = (now() - interval '16 years')::date
  where id = tests.rrb('kid');
  insert into public.guideline_agreements (profile_id, version)
  select v, (public.app_rules_now()).community_guidelines_version from rrb
  where k in ('ann', 'kid', 'dan', 'viewer', 'staff', 'other_staff');
  insert into rrb values
    ('ann_review', tests.rrb_review(v_match, tests.rrb('ann'), 2, 'Dirty changing rooms', interval '10 minutes')),
    ('kid_review', tests.rrb_review(v_match, tests.rrb('kid'), 3, 'Too dark', interval '20 minutes'));
end $$;

-- 1. A staff member who blocked the reviewer, and one the reviewer blocked:
-- Report shows on the "A player" row, the report goes in with the real author,
-- and nothing the staff member gets names the author.
do $$
declare
  v_venue uuid := tests.rrb('venue');
  v_review uuid := tests.rrb('ann_review');
  v_blocker uuid;
  v_blocked uuid;
  v_row jsonb;
  v_text text;
  v_report public.reports;
begin
  foreach v_blocker in array array[tests.rrb('staff'), tests.rrb('ann')] loop
    v_blocked := case when v_blocker = tests.rrb('staff') then tests.rrb('ann') else tests.rrb('staff') end;
    insert into public.blocked_users (blocker_id, blocked_id) values (v_blocker, v_blocked);

    -- The dashboard row: "A player", no avatar, and Report.
    v_row := tests.rrb_row(tests.rrb('staff'), v_venue, true, v_review);
    assert v_row is not null, format('blocked by %s: on the dashboard', v_blocker);
    assert v_row -> 'name' = 'null'::jsonb and v_row -> 'avatar' = 'null'::jsonb,
      format('blocked by %s: "A player", no avatar: %s', v_blocker, v_row);
    assert (v_row ->> 'can_report')::boolean, format('blocked by %s: Report shows on the dashboard', v_blocker);
    v_text := tests.rrb_page(tests.rrb('staff'), v_venue, true)::text;
    assert position('Annabel' in v_text) = 0 and position('annabel_handle' in v_text) = 0
       and position(tests.rrb('ann')::text in v_text) = 0,
      format('blocked by %s: no name, username or id on the dashboard', v_blocker);

    -- The public page still hides it from the staff member.
    assert tests.rrb_row(tests.rrb('staff'), v_venue, false, v_review) is null,
      format('blocked by %s: not on the venue page', v_blocker);

    -- The report call gives nothing back: an insert asking for the row back
    -- (RETURNING) is refused, before any report of theirs exists.
    assert tests.error_as(tests.rrb('staff'), format(
      'insert into public.reports (reporter_id, context, context_id, reason) values (%L, %L, %L, %L) returning reported_user_id',
      tests.rrb('staff'), 'venue_review', v_review, 'Spam')) is not null, 'no RETURNING of the author';
    assert not exists (select 1 from public.reports), 'nothing stored by the refused insert';

    -- The report: accepted, bound to the real author, not urgent (adults).
    assert tests.rrb_report(tests.rrb('staff'), 'venue_review', v_review) is null,
      format('blocked by %s: the staff member can report it', v_blocker);
    select * into v_report from public.reports
    where reporter_id = tests.rrb('staff') and context = 'venue_review' and context_id = v_review;
    assert v_report.reported_user_id = tests.rrb('ann'), format('blocked by %s: the real author', v_blocker);
    assert not v_report.urgent, 'adults: not urgent';

    -- A second open report from the same staff member is dropped.
    assert tests.rrb_report(tests.rrb('staff'), 'venue_review', v_review) is null, 'a repeat is no error';
    assert (select count(*) from public.reports
            where reporter_id = tests.rrb('staff') and context = 'venue_review' and context_id = v_review) = 1,
      'a repeat is dropped';

    -- Nor can they read it afterwards.
    perform tests.act_as(tests.rrb('staff'));
    assert (select count(*) from public.reports) = 0, 'the staff member reads no reports';
    perform tests.act_as_postgres();

    delete from public.reports;
    delete from public.blocked_users;
  end loop;
end $$;

-- 2. Everyone else is unchanged: a blocked non-staff player, a blocked staff
-- member of another venue, a hidden review, and the reviewer themselves.
do $$
declare
  v_review uuid := tests.rrb('ann_review');
  v_who uuid;
begin
  foreach v_who in array array[tests.rrb('dan'), tests.rrb('other_staff')] loop
    insert into public.blocked_users (blocker_id, blocked_id) values (v_who, tests.rrb('ann'));
    assert tests.rrb_report(v_who, 'venue_review', v_review) = 'not_found', format('%s blocked the reviewer: not_found', v_who);
    delete from public.blocked_users;
    insert into public.blocked_users (blocker_id, blocked_id) values (tests.rrb('ann'), v_who);
    assert tests.rrb_report(v_who, 'venue_review', v_review) = 'not_found', format('the reviewer blocked %s: not_found', v_who);
    delete from public.blocked_users;
  end loop;

  -- Staff can report only what their dashboard shows: not a hidden review.
  insert into public.blocked_users (blocker_id, blocked_id) values (tests.rrb('staff'), tests.rrb('ann'));
  update public.game_feedback set hidden_at = now() where id = v_review;
  assert tests.rrb_report(tests.rrb('staff'), 'venue_review', v_review) = 'not_found', 'a hidden review: not_found';
  update public.game_feedback set hidden_at = null where id = v_review;
  delete from public.blocked_users;

  assert tests.rrb_report(tests.rrb('ann'), 'venue_review', v_review) = 'cannot_report_self', 'not your own';
  assert tests.rrb_report(tests.rrb('staff'), 'venue_review', gen_random_uuid()) = 'not_found', 'no such review';
  assert (select count(*) from public.reports) = 0, 'nothing stored';
end $$;

-- 3. The public venue page is unchanged.
do $$
declare
  v_venue uuid := tests.rrb('venue');
  v_review uuid := tests.rrb('ann_review');
  v_row jsonb;
begin
  v_row := tests.rrb_row(tests.rrb('viewer'), v_venue, false, v_review);
  assert v_row ->> 'name' = 'Annabel' and (v_row ->> 'can_report')::boolean, 'a player sees the name and Report';
  assert not (tests.rrb_row(tests.rrb('ann'), v_venue, false, v_review) ->> 'can_report')::boolean, 'no Report on your own';
  assert (tests.rrb_row(tests.rrb('staff'), v_venue, false, v_review) ->> 'can_report')::boolean, 'staff, no block: Report';
  insert into public.blocked_users (blocker_id, blocked_id) values (tests.rrb('ann'), tests.rrb('viewer'));
  assert tests.rrb_row(tests.rrb('viewer'), v_venue, false, v_review) is null, 'blocked: hidden on the venue page';
  delete from public.blocked_users;

  -- The dashboard without a block: named, and Report as before.
  v_row := tests.rrb_row(tests.rrb('staff'), v_venue, true, v_review);
  assert v_row ->> 'name' = 'Annabel' and (v_row ->> 'can_report')::boolean, 'no block: named, with Report';
end $$;

-- 4. Replies are unchanged.
do $$
declare
  v_review uuid := tests.rrb('ann_review');
  v_reply uuid;
begin
  perform tests.act_as_service_role();
  v_reply := public.save_venue_review_reply_internal(tests.rrb('staff'), v_review, 'Sorry, cleaned now');
  perform tests.act_as_postgres();

  insert into public.blocked_users (blocker_id, blocked_id) values (tests.rrb('ann'), tests.rrb('dan'));
  assert tests.rrb_report(tests.rrb('dan'), 'venue_review_reply', v_reply) = 'not_found', 'blocked player: reply not_found';
  delete from public.blocked_users;
  assert tests.rrb_report(tests.rrb('dan'), 'venue_review_reply', v_reply) is null, 'no block: the reply is reported';
  assert (select reported_user_id from public.reports where context = 'venue_review_reply' and context_id = v_reply)
         = tests.rrb('staff'), 'bound to the writer';
  assert tests.rrb_report(tests.rrb('staff'), 'venue_review_reply', v_reply) = 'cannot_report_self', 'not your own reply';
  delete from public.reports;
end $$;

-- 5. An under-18's review, reported by a staff member they blocked: urgent
-- (report_involves_minor), with the real author stored.
do $$
declare
  v_venue uuid := tests.rrb('venue');
  v_review uuid := tests.rrb('kid_review');
  v_row jsonb;
  v_report public.reports;
begin
  insert into public.blocked_users (blocker_id, blocked_id) values (tests.rrb('kid'), tests.rrb('staff'));
  v_row := tests.rrb_row(tests.rrb('staff'), v_venue, true, v_review);
  assert v_row -> 'name' = 'null'::jsonb and v_row -> 'avatar' = 'null'::jsonb and (v_row ->> 'can_report')::boolean,
    format('"A player" with Report: %s', v_row);
  assert tests.rrb_report(tests.rrb('staff'), 'venue_review', v_review) is null, 'reported';
  select * into v_report from public.reports where context = 'venue_review' and context_id = v_review;
  assert v_report.reported_user_id = tests.rrb('kid'), 'the real author';
  assert v_report.urgent, 'an under-18: urgent';
  assert public.report_involves_minor(v_report), 'report_involves_minor';
  delete from public.blocked_users;
end $$;

-- 6. Grants are as before.
do $$
begin
  assert not has_function_privilege('authenticated', 'public.venue_review_json(public.game_feedback, uuid, boolean)', 'execute'), 'json';
  assert not has_function_privilege('anon', 'public.venue_review_json(public.game_feedback, uuid, boolean)', 'execute'), 'anon: json';
  assert has_function_privilege('service_role', 'public.venue_review_json(public.game_feedback, uuid, boolean)', 'execute'), 'service role';
  assert not has_function_privilege('authenticated', 'public.reports_bind_target()', 'execute'), 'trigger';
  assert not has_function_privilege('anon', 'public.reports_bind_target()', 'execute'), 'anon: trigger';
  assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.reports_bind_target()'::regprocedure),
    'definer, empty search_path';
  assert (select prosecdef and proconfig @> array['search_path=""']
          from pg_proc where oid = 'public.venue_review_json(public.game_feedback, uuid, boolean)'::regprocedure),
    'definer, empty search_path';
end $$;

rollback;
