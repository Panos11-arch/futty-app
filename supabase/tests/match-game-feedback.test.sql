-- N3: "How was the game?" (docs/specs/05-product.md section 17; Anghelo's
-- answers of 5 December). Players who played a venue's game rate it once,
-- 1 to 5 stars and an optional comment, or say "Not now". Home lists it for
-- game_feedback_hours; one game's status and the answer itself have no time
-- limit. A game with nothing to log gets one notification. The stars make
-- the venue's rating once it has venue_rating_min_count of them, counting
-- only players who still count. Staff set the Google review link, which
-- every answer returns.
begin;

-- A booking's pickup with the booker and p_others players at p_venue (a new
-- venue if null), that ended p_ended ago.
create function tests.gf_game(p_others integer, p_label text, p_venue uuid default null,
                              p_ended interval default interval '1 hour')
returns uuid
language plpgsql
as $$
declare
  v_booking public.venue_bookings;
  v_match uuid;
begin
  v_booking := tests.booking_with_players(tests.create_user(format('%s-booker-%s@futty.test', p_label, gen_random_uuid())),
                                          coalesce(p_venue, tests.create_venue()), 'each_pays_own_spot', p_others,
                                          tests.next_weekday(3), '12:00', '13:00', p_label);
  perform tests.act_as_postgres();
  update public.venue_bookings set status = 'confirmed' where id = v_booking.id;
  perform tests.act_as_service_role();
  v_match := public.create_match_for_booking(v_booking.id);
  perform tests.act_as_postgres();
  update public.matches
  set kickoff_at = now() - p_ended - interval '1 hour', ends_at = now() - p_ended, status = 'played',
      result_deadline_at = now() - p_ended + interval '24 hours'
  where id = v_match;
  return v_match;
end;
$$;

-- The n-th player of p_match's booking (0 = the booker).
create function tests.gf_player(p_match uuid, p_n integer)
returns uuid
language sql
stable
as $$
  select (tests.player((select booking_id from public.matches where id = p_match), p_n)).profile_id;
$$;

-- p_profile played p_match (their captain's tick).
create function tests.gf_played(p_match uuid, p_profile uuid)
returns void
language sql
as $$
  insert into public.match_attendance (match_id, profile_id, checked_in_at, method, checked_in_by)
  values (p_match, p_profile, now(), 'captain', p_profile)
  on conflict do nothing;
$$;

-- Is p_match on p_user's Home list?
create function tests.gf_listed(p_user uuid, p_match uuid)
returns boolean
language plpgsql
as $$
declare
  v boolean;
begin
  perform tests.act_as(p_user);
  v := exists (select 1 from public.get_my_game_feedback_due() d where d.match_id = p_match);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- p_user's status for p_match.
create function tests.gf_status(p_user uuid, p_match uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.get_game_feedback_status(p_match);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.gf_submit(p_user uuid, p_match uuid, p_stars integer, p_comment text default null)
returns text
language sql
as $$
  select tests.error_as(p_user, format('select public.submit_game_feedback(%L, %s, %L)',
                                       p_match, coalesce(p_stars::text, 'null'), p_comment));
$$;

create function tests.gf_dismiss(p_user uuid, p_match uuid)
returns text
language sql
as $$
  select tests.error_as(p_user, format('select public.dismiss_game_feedback(%L)', p_match));
$$;

-- Notifications go only for games that ended from game_feedback_from.
update public.app_rules set game_feedback_from = now() - interval '7 days';

-- 1. Who is asked, and the answer.
do $$
declare
  v_match uuid := tests.gf_game(3, 'gf-who');
  v_booker uuid := tests.gf_player(v_match, 0);
  v_one uuid := tests.gf_player(v_match, 1);
  v_two uuid := tests.gf_player(v_match, 2);
  v_benched uuid := tests.gf_player(v_match, 3);
  v_stranger uuid := tests.create_user('gf-stranger@futty.test');
  v_result jsonb;
begin
  perform tests.gf_played(v_match, v_booker);
  perform tests.gf_played(v_match, v_one);
  perform tests.gf_played(v_match, v_two);
  perform tests.guest_player(v_match, 'a', 'Guest');
  update public.venues set google_review_url = 'https://g.page/r/test/review'
  where id = (select venue_id from public.matches where id = v_match);

  -- Signed out.
  perform tests.act_as_anon();
  assert tests.error_of('select * from public.get_my_game_feedback_due()') is not null, 'anon can''t list';
  perform tests.act_as_postgres();
  perform tests.act_as(null);
  assert tests.error_of('select * from public.get_my_game_feedback_due()') = 'not_authenticated', 'no user: list';
  assert tests.error_of(format('select public.get_game_feedback_status(%L)', v_match)) = 'not_authenticated',
    'no user: status';
  assert tests.error_of(format('select public.submit_game_feedback(%L, 4, null)', v_match)) = 'not_authenticated',
    'no user: submit';
  assert tests.error_of(format('select public.dismiss_game_feedback(%L)', v_match)) = 'not_authenticated',
    'no user: dismiss';
  perform tests.act_as_postgres();

  -- Someone else's game is not_found, never its data.
  assert tests.error_as(v_stranger, format('select public.get_game_feedback_status(%L)', v_match)) = 'not_found',
    'a stranger''s status';
  assert tests.gf_submit(v_stranger, v_match, 4) = 'not_found', 'a stranger can''t answer';
  assert tests.gf_dismiss(v_stranger, v_match) = 'not_found', 'nor dismiss';
  assert tests.gf_submit(v_stranger, gen_random_uuid(), 4) = 'not_found', 'an unknown game';
  assert not tests.gf_listed(v_stranger, v_match), 'not on a stranger''s Home';

  -- Marked "Didn't play": not asked.
  assert not tests.gf_listed(v_benched, v_match), 'Didn''t play: not on Home';
  assert not (tests.gf_status(v_benched, v_match) ->> 'due')::boolean, 'Didn''t play: not due';
  assert tests.gf_submit(v_benched, v_match, 4) = 'not_played', 'Didn''t play: can''t answer';
  assert tests.gf_dismiss(v_benched, v_match) = 'not_played', 'Didn''t play: can''t dismiss';

  -- Venue staff who played aren't asked.
  update public.venues set owner_profile_id = v_two where id = (select venue_id from public.matches where id = v_match);
  assert not (tests.gf_status(v_two, v_match) ->> 'due')::boolean, 'venue staff: not due';
  assert tests.gf_submit(v_two, v_match, 5) = 'not_played', 'venue staff can''t answer';
  update public.venues set owner_profile_id = null where id = (select venue_id from public.matches where id = v_match);

  -- A player who played is asked.
  assert tests.gf_listed(v_booker, v_match), 'on Home';
  v_result := tests.gf_status(v_booker, v_match);
  assert (v_result ->> 'due')::boolean, 'due';
  assert v_result ->> 'venue_name' = (select v.name from public.venues v join public.matches m on m.venue_id = v.id
                                       where m.id = v_match), 'with the venue''s name';

  -- Bad answers.
  assert tests.gf_submit(v_booker, v_match, 0) = 'invalid_stars', '0 stars';
  assert tests.gf_submit(v_booker, v_match, 6) = 'invalid_stars', '6 stars';
  assert tests.gf_submit(v_booker, v_match, null) = 'invalid_stars', 'no stars';
  assert tests.gf_submit(v_booker, v_match, 4, repeat('a', 201)) = 'comment_too_long', '201 characters';
  assert not exists (select 1 from public.game_feedback where match_id = v_match), 'nothing saved';

  -- The answer: trimmed, the Google link back whatever the stars.
  perform tests.act_as(v_booker);
  v_result := public.submit_game_feedback(v_match, 1, '  Great pitch, cold showers  ' || repeat(' ', 3));
  perform tests.act_as_postgres();
  assert v_result = jsonb_build_object('google_review_url', 'https://g.page/r/test/review'),
    format('the Google link comes back at 1 star: %s', v_result);
  assert (select comment from public.game_feedback where match_id = v_match and profile_id = v_booker)
         = 'Great pitch, cold showers', 'comment trimmed';
  assert tests.gf_submit(v_booker, v_match, 5) = 'already_answered', 'once per game';
  assert tests.gf_dismiss(v_booker, v_match) = 'already_answered', 'no Not now after answering';
  assert not tests.gf_listed(v_booker, v_match), 'off Home once answered';
  assert not (tests.gf_status(v_booker, v_match) ->> 'due')::boolean, 'not due once answered';

  -- 200 characters is fine; a blank comment is none.
  perform tests.act_as(v_two);
  perform public.submit_game_feedback(v_match, 5, '   ');
  perform tests.act_as_postgres();
  assert (select comment is null from public.game_feedback where match_id = v_match and profile_id = v_two),
    'blank comment saved as none';

  -- "Not now".
  assert tests.gf_dismiss(v_one, v_match) is null, 'Not now';
  assert (select stars is null and dismissed_at is not null from public.game_feedback
          where match_id = v_match and profile_id = v_one), 'saved as Not now';
  assert tests.gf_submit(v_one, v_match, 4) = 'already_answered', 'not asked again after Not now';
  assert tests.gf_dismiss(v_one, v_match) = 'already_answered', 'Not now once';
  assert not tests.gf_listed(v_one, v_match), 'off Home after Not now';

  -- RLS: your own rows only; no direct writes.
  perform tests.act_as(v_one);
  assert (select count(*) from public.game_feedback) = 1, 'a player reads only their own';
  assert tests.error_of(format('insert into public.game_feedback (match_id, profile_id, venue_id, stars) values (%L, %L, %L, 5)',
                               v_match, v_benched, (select venue_id from public.matches where id = v_match))) is not null,
    'no direct insert';
  assert tests.error_of('update public.game_feedback set stars = 5') is not null, 'no direct update';
  assert tests.error_of('delete from public.game_feedback') is not null, 'no direct delete';
  perform tests.act_as_postgres();
end $$;

-- 2. A comment of exactly game_feedback_comment_max characters.
do $$
declare
  v_match uuid := tests.gf_game(1, 'gf-long');
  v_booker uuid := tests.gf_player(v_match, 0);
begin
  perform tests.gf_played(v_match, v_booker);
  assert tests.gf_submit(v_booker, v_match, 3, repeat('b', 200)) is null, '200 characters';
end $$;

-- 3. Before the end, a void game, a player who left.
do $$
declare
  v_match uuid := tests.gf_game(2, 'gf-early', null, interval '-1 hour');
  v_booker uuid := tests.gf_player(v_match, 0);
  v_one uuid := tests.gf_player(v_match, 1);
  v_two uuid := tests.gf_player(v_match, 2);
begin
  perform tests.gf_played(v_match, v_booker);
  perform tests.gf_played(v_match, v_one);
  perform tests.gf_played(v_match, v_two);
  assert tests.gf_submit(v_booker, v_match, 4) = 'too_early', 'not before the end';
  assert not tests.gf_listed(v_booker, v_match), 'not on Home before the end';
  assert not (tests.gf_status(v_booker, v_match) ->> 'due')::boolean, 'not due before the end';

  update public.matches set ends_at = now() - interval '1 hour', kickoff_at = now() - interval '2 hours'
  where id = v_match;
  update public.match_players set left_at = now() - interval '1 day' where match_id = v_match and profile_id = v_two;
  assert tests.gf_submit(v_two, v_match, 4) = 'not_played', 'a player who left';
  update public.matches set status = 'void' where id = v_match;
  assert tests.gf_submit(v_booker, v_match, 4) = 'not_played', 'a void game';
  assert not tests.gf_listed(v_booker, v_match), 'a void game isn''t on Home';
end $$;

-- 4. Home lists it for game_feedback_hours; the status and the answer have no limit.
do $$
declare
  v_match uuid := tests.gf_game(1, 'gf-late', null, interval '47 hours');
  v_booker uuid := tests.gf_player(v_match, 0);
  v_one uuid := tests.gf_player(v_match, 1);
begin
  perform tests.gf_played(v_match, v_booker);
  perform tests.gf_played(v_match, v_one);
  assert tests.gf_listed(v_booker, v_match), 'on Home at 47 hours';
  update public.matches set ends_at = now() - interval '49 hours', kickoff_at = now() - interval '50 hours'
  where id = v_match;
  assert not tests.gf_listed(v_booker, v_match), 'off Home after 48 hours';
  assert (tests.gf_status(v_booker, v_match) ->> 'due')::boolean, 'still due after 48 hours (sheet, notification)';
  assert tests.gf_submit(v_booker, v_match, 4) is null, 'an answer after 48 hours is accepted';
  update public.app_rules set game_feedback_hours = 72;
  assert tests.gf_listed(v_one, v_match), 'the hours are a rule';
  update public.app_rules set game_feedback_hours = 48;
end $$;

-- 5. A game with nothing to log: every Futty player on it, and one notification.
do $$
declare
  v_match uuid := tests.gf_game(0, 'gf-alone');
  v_booker uuid := tests.gf_player(v_match, 0);
  v_counts jsonb;
  v_note public.notifications;
begin
  assert (tests.gf_status(v_booker, v_match) ->> 'due')::boolean, 'nothing to log: due without a tick';
  assert tests.gf_listed(v_booker, v_match), 'nothing to log: on Home';

  -- (The tick's counts cover every game in this transaction, so count this player's.)
  v_counts := tests.reminders_at(now());
  assert (v_counts ->> 'game_feedback')::integer >= 1, format('counted: %s', v_counts);
  assert tests.notified(v_booker, 'match_after_game', v_match) = 0, 'no after-game push';
  assert tests.notified(v_booker, 'game_feedback', v_match) = 1, 'the booker hears';
  v_note := tests.last_notification(v_booker, 'game_feedback');
  assert v_note.title = format('How was the game at %s?',
                               (select v.name from public.venues v join public.matches m on m.venue_id = v.id where m.id = v_match)),
    format('title: %s', v_note.title);
  assert v_note.data ->> 'matchId' = v_match::text, 'opens the game';
  -- N4c-1c: title only (no body, as before); the venue is the value.
  assert v_note.body = '' and v_note.data = jsonb_build_object('matchId', v_match, 'words', 'values', 'venue',
           (select v.name from public.venues v join public.matches m on m.venue_id = v.id where m.id = v_match)),
    format('values: %s', v_note.data);
  perform tests.reminders_at(now() + interval '1 hour');
  assert tests.notified(v_booker, 'game_feedback', v_match) = 1, 'once only';
end $$;

-- 6. The notification: not for logged games, old games, games past the window,
-- players who answered or said Not now, players who left, void games.
do $$
declare
  v_logged uuid := tests.gf_game(1, 'gf-n-logged');
  v_old uuid := tests.gf_game(0, 'gf-n-old', null, interval '10 days');
  v_past uuid := tests.gf_game(0, 'gf-n-past');
  v_answered uuid := tests.gf_game(0, 'gf-n-answered');
  v_dismissed uuid := tests.gf_game(0, 'gf-n-dismissed');
  v_void uuid := tests.gf_game(0, 'gf-n-void');
  v_left uuid := tests.gf_game(0, 'gf-n-left');
begin
  perform tests.gf_played(v_logged, tests.gf_player(v_logged, 0));
  -- An old game: ended before game_feedback_from, still inside its window.
  update public.matches set result_deadline_at = now() + interval '1 hour' where id = v_old;
  update public.matches set result_deadline_at = now() - interval '1 minute' where id = v_past;
  assert tests.gf_submit(tests.gf_player(v_answered, 0), v_answered, 5) is null, 'answered first';
  assert tests.gf_dismiss(tests.gf_player(v_dismissed, 0), v_dismissed) is null, 'Not now first';
  update public.matches set status = 'void' where id = v_void;
  update public.match_players set left_at = now() - interval '1 day' where match_id = v_left;

  perform tests.reminders_at(now());
  assert tests.notified(tests.gf_player(v_logged, 0), 'game_feedback', v_logged) = 0, 'a game with an opponent';
  assert tests.notified(tests.gf_player(v_logged, 0), 'match_after_game', v_logged) = 1, 'gets the after-game push';
  assert tests.notified(tests.gf_player(v_old, 0), 'game_feedback', v_old) = 0, 'an old game';
  assert tests.notified(tests.gf_player(v_past, 0), 'game_feedback', v_past) = 0, 'past the window';
  assert tests.notified(tests.gf_player(v_answered, 0), 'game_feedback', v_answered) = 0, 'already answered';
  assert tests.notified(tests.gf_player(v_dismissed, 0), 'game_feedback', v_dismissed) = 0, 'already said Not now';
  assert tests.notified(tests.gf_player(v_void, 0), 'game_feedback', v_void) = 0, 'a void game';
  assert tests.notified(tests.gf_player(v_left, 0), 'game_feedback', v_left) = 0, 'a player who left';
end $$;

-- 7. The venue's rating: from venue_rating_min_count answers, counting only
-- players who still count.
do $$
declare
  v_venue uuid := tests.create_venue();
  v_match uuid := tests.gf_game(5, 'gf-rating', v_venue);
  v_viewer uuid := tests.create_user('gf-viewer@futty.test');
  v_rating jsonb;
  i integer;
begin
  for i in 0 .. 5 loop
    perform tests.gf_played(v_match, tests.gf_player(v_match, i));
  end loop;
  -- 5, 4, 4, 5 stars.
  assert tests.gf_submit(tests.gf_player(v_match, 0), v_match, 5) is null;
  assert tests.gf_submit(tests.gf_player(v_match, 1), v_match, 4, 'Nice') is null;
  assert tests.gf_submit(tests.gf_player(v_match, 2), v_match, 4) is null;
  assert tests.gf_submit(tests.gf_player(v_match, 3), v_match, 5) is null;
  assert tests.gf_dismiss(tests.gf_player(v_match, 5), v_match) is null, 'a Not now doesn''t count';
  perform tests.act_as(v_viewer);
  assert public.venue_page(v_venue) -> 'rating' = 'null'::jsonb, '4 ratings: none shown';
  perform tests.act_as_postgres();

  -- The fifth: 5+4+4+5+5 = 23 / 5 = 4.6.
  assert tests.gf_submit(tests.gf_player(v_match, 4), v_match, 5) is null;
  perform tests.act_as(v_viewer);
  v_rating := public.venue_page(v_venue) -> 'rating';
  perform tests.act_as_postgres();
  assert v_rating = jsonb_build_object('average', 4.6, 'count', 5), format('5 ratings: %s', v_rating);
  assert not (v_rating ? 'comments'), 'no comments, no names';

  -- The captain takes a tick away: kept, but not counted.
  delete from public.match_attendance where match_id = v_match and profile_id = tests.gf_player(v_match, 4);
  assert exists (select 1 from public.game_feedback where match_id = v_match and profile_id = tests.gf_player(v_match, 4)),
    'the answer is kept';
  assert public.venue_rating(v_venue) is null, 'not counted without the tick';
  perform tests.gf_played(v_match, tests.gf_player(v_match, 4));
  assert public.venue_rating(v_venue) = jsonb_build_object('average', 4.6, 'count', 5), 'counted again with the tick';

  update public.app_rules set venue_rating_min_count = 6;
  assert public.venue_rating(v_venue) is null, 'the minimum is a rule';
  update public.app_rules set venue_rating_min_count = 5;
end $$;

-- 8. A demo venue's game isn't asked about.
do $$
declare
  v_match uuid := tests.gf_game(0, 'gf-demo');
  v_booker uuid := tests.gf_player(v_match, 0);
begin
  update public.venues set is_demo = true where id = (select venue_id from public.matches where id = v_match);
  assert not tests.gf_listed(v_booker, v_match), 'not on Home';
  assert not (tests.gf_status(v_booker, v_match) ->> 'due')::boolean, 'not due';
  assert tests.gf_submit(v_booker, v_match, 4) = 'demo_not_available', 'refused';
  perform tests.reminders_at(now());
  assert tests.notified(v_booker, 'game_feedback', v_match) = 0, 'no push';
end $$;

-- 9. The Google review link: the venue's staff only, checked like the website.
do $$
declare
  v_owner uuid := tests.create_user('gf-owner@futty.test');
  v_other uuid := tests.create_user('gf-other@futty.test');
  v_venue uuid := tests.create_venue(v_owner);
  v_result jsonb;
begin
  perform tests.act_as(v_owner);
  v_result := public.set_venue_contact(v_venue, null, null, ' g.page/r/abc/review ');
  perform tests.act_as_postgres();
  assert v_result ->> 'google_review_url' = 'https://g.page/r/abc/review', format('https added: %s', v_result);
  assert (select google_review_url from public.venues where id = v_venue) = 'https://g.page/r/abc/review', 'saved';

  perform tests.act_as(v_other);
  assert public.venue_page(v_venue) -> 'venue' ->> 'google_review_url' = 'https://g.page/r/abc/review',
    'on the venue page';
  perform tests.act_as_postgres();

  assert tests.error_as(v_owner, format('select public.set_venue_contact(%L, null, null, %L)', v_venue, 'not a link'))
         = 'invalid_review_link', 'not a link';
  assert tests.error_as(v_owner, format('select public.set_venue_contact(%L, null, null, %L)', v_venue,
                                        'https://g.page/' || repeat('a', 200))) = 'invalid_review_link', 'too long';
  assert tests.error_as(v_other, format('select public.set_venue_contact(%L, null, null, %L)', v_venue,
                                        'https://g.page/r/x')) = 'not_venue_staff', 'not staff';

  perform tests.act_as(v_owner);
  perform public.set_venue_contact(v_venue, null, null, '  ');
  perform tests.act_as_postgres();
  assert (select google_review_url is null from public.venues where id = v_venue), 'blank clears it';
end $$;

-- 10. Grants.
do $$
declare
  fn text;
begin
  foreach fn in array array['get_my_game_feedback_due()', 'get_game_feedback_status(uuid)',
                            'submit_game_feedback(uuid,integer,text)', 'dismiss_game_feedback(uuid)',
                            'set_venue_contact(uuid,text,text,text,text)'] loop
    assert has_function_privilege('authenticated', 'public.' || fn, 'execute'), fn || ': players call it';
    assert not has_function_privilege('anon', 'public.' || fn, 'execute'), fn || ': anon can''t';
  end loop;
  foreach fn in array array['game_feedback_eligible(uuid,uuid)', 'venue_rating(uuid)',
                            'game_feedback_check(uuid,uuid)'] loop
    assert not has_function_privilege('authenticated', 'public.' || fn, 'execute'), fn || ': internal';
    assert not has_function_privilege('anon', 'public.' || fn, 'execute'), fn || ': internal (anon)';
    assert has_function_privilege('service_role', 'public.' || fn, 'execute'), fn || ': service_role';
  end loop;
  assert not exists (select 1 from pg_proc where proname = 'set_venue_contact' and pronargs <> 5), 'no older overload';
  assert not has_table_privilege('anon', 'public.game_feedback', 'select'), 'anon reads nothing';
end $$;

rollback;
