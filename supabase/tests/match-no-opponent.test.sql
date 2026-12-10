-- No score without an opponent (decided by Panos, 2 December;
-- docs/specs/match-record.md decision 1l item 12). A booking's game where
-- nobody could have played against the captain isn't offered for logging:
-- not on Home, not on the match page, no after-game push, and
-- log_match_result refuses it with no_opponent. A pickup needs two Futty
-- players who haven't left; a named game one on each side; guests and venue
-- players don't count; a match without a booking always has an opponent.
begin;
-- N4c-1e2: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

-- A booking's pickup with the booker and p_others players, that ended an
-- hour ago and waits for its result.
create function tests.no_opp_match(p_others integer, p_label text)
returns uuid
language plpgsql
as $$
declare
  v_booking public.venue_bookings;
  v_match uuid;
begin
  v_booking := tests.booking_with_players(tests.create_user(format('%s-booker-%s@futty.test', p_label, gen_random_uuid())),
                                          tests.create_venue(), 'each_pays_own_spot', p_others,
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
  return v_match;
end;
$$;

-- The booker (side a's captain).
create function tests.no_opp_booker(p_match uuid)
returns uuid
language sql
stable
as $$
  select b.created_by from public.matches m join public.venue_bookings b on b.id = m.booking_id where m.id = p_match;
$$;

-- What p_user sees: is p_match on Home's "Log the score", and can he log it on the match page?
create function tests.no_opp_listed(p_user uuid, p_match uuid)
returns boolean
language plpgsql
as $$
declare
  v boolean;
begin
  perform tests.act_as(p_user);
  v := exists (select 1 from jsonb_array_elements(public.get_my_matches_to_log()) e
               where e ->> 'matchId' = p_match::text);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.no_opp_log(p_user uuid, p_match uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.get_match_log(p_match);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- 1. A pickup where only the booker joined: nothing to log.
do $$
declare
  v_match uuid := tests.no_opp_match(0, 'noopp1');
  v_booker uuid := tests.no_opp_booker(v_match);
  v_log jsonb;
begin
  assert not public.match_has_opponent(v_match), 'the booker alone has no opponent';
  assert not tests.no_opp_listed(v_booker, v_match), 'not on Home''s Log the score';
  v_log := tests.no_opp_log(v_booker, v_match);
  assert not (v_log ->> 'canLog')::boolean, format('the match page can''t log (%s)', v_log);
  assert v_log -> 'logOpensLocal' = 'null'::jsonb, 'and says nothing about when';
  assert tests.error_as(v_booker, format('select public.log_match_result(%L, 3, 0, %L)', v_match, '{}')) = 'no_opponent',
    'the server refuses it';
  perform tests.reminders_at(now());
  assert tests.notified(v_booker, 'match_after_game', v_match) = 0, 'no after-game push';

  -- Before the end, he isn't told "Log the score from …" either.
  update public.matches set kickoff_at = now() + interval '1 hour', ends_at = now() + interval '2 hours',
                            status = 'scheduled', result_deadline_at = now() + interval '26 hours'
  where id = v_match;
  assert tests.no_opp_log(v_booker, v_match) -> 'logOpensLocal' = 'null'::jsonb, 'no "Log the score from"';
end $$;

-- 2. Guests and venue players don't count; a player who left doesn't either.
do $$
declare
  v_match uuid := tests.no_opp_match(1, 'noopp2');
  v_booker uuid := tests.no_opp_booker(v_match);
  v_player uuid := (select mp.profile_id from public.match_players mp
                    where mp.match_id = v_match and mp.profile_id <> tests.no_opp_booker(v_match));
begin
  update public.match_players set left_at = now() - interval '1 day' where match_id = v_match and profile_id = v_player;
  perform tests.guest_player(v_match, 'b', 'Venue player');
  assert not public.match_has_opponent(v_match), 'a guest and a player who left aren''t an opponent';
  assert not tests.no_opp_listed(v_booker, v_match), 'not listed';
  assert tests.error_as(v_booker, format('select public.log_match_result(%L, 1, 0, %L)', v_match, '{}')) = 'no_opponent',
    'refused';
end $$;

-- 3. A pickup with a second Futty player: logged as before.
do $$
declare
  v_match uuid := tests.no_opp_match(1, 'noopp3');
  v_booker uuid := tests.no_opp_booker(v_match);
  v_player uuid := (select mp.profile_id from public.match_players mp
                    where mp.match_id = v_match and mp.profile_id <> tests.no_opp_booker(v_match));
begin
  assert public.match_has_opponent(v_match), 'two players: an opponent';
  assert tests.no_opp_listed(v_booker, v_match), 'on Home''s Log the score';
  assert (tests.no_opp_log(v_booker, v_match) ->> 'canLog')::boolean, 'the match page can log';
  perform tests.reminders_at(now());
  assert tests.notified(v_booker, 'match_after_game', v_match) = 1, 'the booker gets the after-game push';
  assert tests.notified(v_player, 'match_after_game', v_match) = 1, 'and so does the player';
  assert tests.log_result(v_booker, v_match, 2, 1) ->> 'status' = 'confirmed', 'the booker logs it';
end $$;

-- 4. A named game needs a Futty player on each side.
do $$
declare
  v_match uuid := tests.no_opp_match(2, 'noopp4');
  v_booker uuid := tests.no_opp_booker(v_match);
begin
  update public.matches set kind = 'named' where id = v_match;
  update public.match_players set side = 'a' where match_id = v_match;
  assert not public.match_has_opponent(v_match), 'everyone on side a: no opponent';
  assert not tests.no_opp_listed(v_booker, v_match), 'not listed';
  perform tests.guest_player(v_match, 'b', 'Guest');
  assert not public.match_has_opponent(v_match), 'a guest on side b isn''t one';
  update public.match_players set side = 'b'
  where id = (select id from public.match_players where match_id = v_match and profile_id is not null
              and profile_id <> v_booker limit 1);
  assert public.match_has_opponent(v_match), 'a Futty player on side b is';
  assert tests.no_opp_listed(v_booker, v_match), 'listed again';
end $$;

-- 5. A match without a booking (a league or tournament fixture) always has one.
do $$
declare
  s record := tests.s13b_match(1, 0, false);
begin
  assert public.match_has_opponent(s.match), 'no booking: unchanged';
  assert tests.no_opp_listed(s.cap_a, s.match), 'listed as before';
end $$;

-- 6. Internal: the app can't call it.
do $$
begin
  assert not has_function_privilege('authenticated', 'public.match_has_opponent(uuid)', 'execute'), 'not authenticated';
  assert not has_function_privilege('anon', 'public.match_has_opponent(uuid)', 'execute'), 'not anon';
  assert has_function_privilege('service_role', 'public.match_has_opponent(uuid)', 'execute'), 'service_role';
end $$;

select 'match no opponent passed' as result;

rollback;
