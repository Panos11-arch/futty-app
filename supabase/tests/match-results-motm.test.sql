-- Results and man of the match after a game (decided by Panos, 30
-- November). Logging opens at the end of the match: log_match_result,
-- get_match_log and get_my_matches_to_log from ends_at, not kickoff, until
-- result_deadline_at; before ends_at log_match_result refuses with
-- too_early. get_my_motm_votes lists the caller's games whose man of the
-- match vote is open, that he played and hasn't voted in.
begin;

-- The error log_match_result raises for p_user on a pickup scored 0-0, or null.
create function tests.rm_log_error(p_user uuid, p_match uuid)
returns text
language sql
as $$
  select tests.s13b_log_error(p_user, p_match, 0, 0,
    jsonb_build_object('a', '{"players": [], "ownGoals": 0}'::jsonb, 'b', '{"players": [], "ownGoals": 0}'::jsonb));
$$;

-- get_match_log for p_user.
create function tests.rm_match_log(p_user uuid, p_match uuid)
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

-- Whether p_match is in p_user's Home "Log the score".
create function tests.rm_to_log(p_user uuid, p_match uuid)
returns boolean
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.get_my_matches_to_log();
  perform tests.act_as_postgres();
  return exists (select 1 from jsonb_array_elements(v) e where e ->> 'matchId' = p_match::text);
end;
$$;

-- p_user's get_my_motm_votes entry for p_match, or null.
create function tests.rm_vote_card(p_user uuid, p_match uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.get_my_motm_votes();
  perform tests.act_as_postgres();
  return (select e from jsonb_array_elements(v) e where e ->> 'matchId' = p_match::text);
end;
$$;

-- 1. The window: too early before ends_at (before and after kickoff), open
-- exactly at ends_at, closed at and after the deadline.
do $$
declare
  s record := tests.s13b_match(2, 2);
  v_log jsonb;
begin
  -- Not kicked off yet.
  update public.matches set kickoff_at = now() + interval '1 hour', ends_at = now() + interval '2 hours',
                            status = 'scheduled', result_deadline_at = now() + interval '26 hours' where id = s.match;
  assert tests.rm_log_error(s.cap_a, s.match) = 'too_early', 'before kickoff: too early';
  v_log := tests.rm_match_log(s.cap_a, s.match);
  assert (v_log ->> 'canLog')::boolean = false, 'get_match_log: not yet';
  assert (v_log ->> 'logOpensAt')::timestamptz = now() + interval '2 hours', 'logOpensAt is the end';
  assert not tests.rm_to_log(s.cap_a, s.match), 'Home: not yet';

  -- Kicked off, still playing: still too early (it was open from kickoff before).
  update public.matches set kickoff_at = now() - interval '30 minutes', ends_at = now() + interval '30 minutes'
  where id = s.match;
  assert tests.rm_log_error(s.cap_a, s.match) = 'too_early', 'during the game: too early';
  assert (tests.rm_match_log(s.cap_a, s.match) ->> 'canLog')::boolean = false, 'get_match_log: not during the game';
  assert not tests.rm_to_log(s.cap_a, s.match), 'Home: not during the game';

  -- One second before the end.
  update public.matches set ends_at = now() + interval '1 second' where id = s.match;
  assert tests.rm_log_error(s.cap_a, s.match) = 'too_early', 'one second before the end: too early';

  -- Exactly at the end: open.
  update public.matches set ends_at = now(), status = 'played' where id = s.match;
  v_log := tests.rm_match_log(s.cap_a, s.match);
  assert (v_log ->> 'canLog')::boolean, 'get_match_log: open at the end';
  assert v_log -> 'logOpensAt' = 'null'::jsonb and v_log -> 'logOpensLocal' = 'null'::jsonb,
    'no "from" time once open';
  assert tests.rm_to_log(s.cap_a, s.match), 'Home: Log the score at the end';
  assert tests.s13b_log(s.cap_a, s.match, 0, 0, jsonb_build_object(
    'a', '{"players": [], "ownGoals": 0}'::jsonb, 'b', '{"players": [], "ownGoals": 0}'::jsonb)) ->> 'status' = 'confirmed',
    'at the end the booker logs';
end $$;

do $$
declare
  s record := tests.s13b_match(2, 2);
begin
  -- Exactly at the deadline, and after it: closed.
  update public.matches set result_deadline_at = now() where id = s.match;
  assert tests.rm_log_error(s.cap_a, s.match) = 'result_window_closed', 'at the deadline: closed';
  assert (tests.rm_match_log(s.cap_a, s.match) ->> 'canLog')::boolean = false, 'get_match_log: closed at the deadline';
  assert not tests.rm_to_log(s.cap_a, s.match), 'Home: closed at the deadline';
  update public.matches set result_deadline_at = now() - interval '1 hour' where id = s.match;
  assert tests.rm_log_error(s.cap_a, s.match) = 'result_window_closed', 'after the deadline: closed';
  assert tests.rm_match_log(s.cap_a, s.match) -> 'logOpensAt' = 'null'::jsonb, 'no "from" time after the deadline';
end $$;

-- 2. Who is refused is unchanged, and checked before the time: a player,
-- the other side of a pickup and a stranger get their own refusal even
-- before the end; a void match is closed, not too early.
do $$
declare
  s record := tests.s13b_match(2, 2);
  v_stranger uuid := tests.create_user('rm-stranger-' || gen_random_uuid() || '@futty.test');
begin
  update public.matches set kickoff_at = now() + interval '1 hour', ends_at = now() + interval '2 hours',
                            status = 'scheduled', result_deadline_at = now() + interval '26 hours' where id = s.match;
  assert tests.rm_log_error(s.a[2], s.match) = 'not_captain', 'a player can''t log';
  assert tests.rm_log_error(s.b[1], s.match) = 'not_captain', 'nor the other side in a pickup';
  assert tests.rm_log_error(v_stranger, s.match) = 'not_in_match', 'a stranger';
  assert tests.rm_match_log(s.a[2], s.match) -> 'logOpensLocal' = 'null'::jsonb,
    'a player who can''t log isn''t told when logging opens';
  update public.matches set status = 'void' where id = s.match;
  assert tests.rm_log_error(s.cap_a, s.match) = 'result_window_closed', 'a void match is closed';
  assert tests.rm_match_log(s.cap_a, s.match) -> 'logOpensLocal' = 'null'::jsonb, 'void: no "from" time';
end $$;

-- 3. A named game: each captain is too early before the end, and logs at it.
do $$
declare
  s record := tests.s13b_match(2, 2, false);
begin
  update public.matches set ends_at = now() + interval '10 minutes' where id = s.match;
  assert tests.s13b_log_error(s.cap_b, s.match, 1, 0, jsonb_build_object('b', tests.s13b_side(s.match, '{}', '{}')))
         = 'too_early', 'the other captain too';
  update public.matches set ends_at = now() where id = s.match;
  assert tests.s13b_log(s.cap_b, s.match, 1, 0, jsonb_build_object('b', tests.s13b_side(s.match, '{}', '{}')))
         ->> 'status' = 'waiting', 'at the end he logs, waiting for the other captain';
end $$;

-- 4. "Log the score from 17:00": the end in Cyprus time, summer (UTC+3)
-- and winter (UTC+2).
do $$
declare
  s record := tests.s13b_match(2, 2);
begin
  update public.matches set kickoff_at = timestamptz '2099-07-01 13:00:00+00', ends_at = timestamptz '2099-07-01 14:00:00+00',
                            status = 'scheduled', result_deadline_at = timestamptz '2099-07-02 14:00:00+00'
  where id = s.match;
  assert tests.rm_match_log(s.cap_a, s.match) ->> 'logOpensLocal' = '17:00', 'summer: 14:00 UTC is 17:00 in Cyprus';
  update public.matches set kickoff_at = timestamptz '2099-01-15 14:00:00+00', ends_at = timestamptz '2099-01-15 15:00:00+00',
                            result_deadline_at = timestamptz '2099-01-16 15:00:00+00'
  where id = s.match;
  assert tests.rm_match_log(s.cap_a, s.match) ->> 'logOpensLocal' = '17:00', 'winter: 15:00 UTC is 17:00 in Cyprus';
end $$;

-- 5. get_my_motm_votes: open, played, not voted, someone to vote for.
do $$
declare
  s record := tests.s13b_match(2, 2);
  v_late uuid := tests.create_user('rm-late-' || gen_random_uuid() || '@futty.test');
  v_card jsonb;
begin
  perform tests.form_player(s.match, v_late, 'b', true, false);
  -- Before a confirmed result there's no vote.
  assert tests.rm_vote_card(s.a[2], s.match) is null, 'no vote before the result';

  update public.matches set status = 'confirmed', side_a_score = 2, side_b_score = 1, confirmed_at = now(),
                            confirmed_via = 'agreed'
  where id = s.match;
  v_card := tests.rm_vote_card(s.a[2], s.match);
  assert v_card is not null, 'a player who played gets the card';
  assert v_card ->> 'labelA' = 'Bibs' and v_card ->> 'labelB' = 'Non-bibs', 'with both sides';
  assert (v_card ->> 'closesAt')::timestamptz = now() + interval '24 hours', 'and when the vote closes';
  assert tests.rm_vote_card(s.cap_a, s.match) is not null, 'the captain who played too';
  assert tests.rm_vote_card(v_late, s.match) is null, 'not a player who didn''t play';

  perform tests.act_as(s.a[2]);
  perform public.cast_motm_vote(s.match, tests.player_id(s.match, s.b[1]));
  perform tests.act_as_postgres();
  assert tests.rm_vote_card(s.a[2], s.match) is null, 'gone once he voted';
  assert tests.rm_vote_card(s.b[1], s.match) is not null, 'still there for the others';

  -- Closed 24 hours after the result.
  update public.matches set confirmed_at = now() - interval '24 hours' where id = s.match;
  assert tests.rm_vote_card(s.b[1], s.match) is null, 'gone once the vote closes';
end $$;

do $$
declare
  s record := tests.s13b_match(1, 0);
  f record := tests.s13b_match(2, 2);
begin
  -- Nobody else played: nobody to vote for.
  update public.matches set status = 'confirmed', side_a_score = 1, side_b_score = 0, confirmed_at = now(),
                            confirmed_via = 'agreed'
  where id = s.match;
  assert tests.rm_vote_card(s.cap_a, s.match) is null, 'no card with nobody to vote for';
  -- A forfeit has no vote.
  update public.matches set status = 'confirmed', forfeit_side = 'b', forfeit_reason = 'no_show', confirmed_at = now(),
                            confirmed_via = 'forfeit'
  where id = f.match;
  assert tests.rm_vote_card(f.a[2], f.match) is null, 'no card for a forfeit';
end $$;

-- 6. Your activity reads player_recent_matches (lib/use-recent-results.ts):
-- a pickup the booker logged is there at once, for every player who played;
-- a named game only once its score is confirmed.
-- p_user's score line for p_match in player_recent_matches ("2-1", his side
-- first), or null.
create function tests.rm_recent(p_user uuid, p_match uuid)
returns text
language plpgsql
as $$
declare
  v text;
begin
  perform tests.act_as(p_user);
  select r.goals_for || '-' || r.goals_against into v from public.player_recent_matches r
  where r.profile_id = p_user and r.match_id = p_match;
  perform tests.act_as_postgres();
  return v;
end;
$$;

do $$
declare
  s record := tests.s13b_match(2, 2);
  n record := tests.s13b_match(2, 2, false);
begin
  assert tests.rm_recent(s.a[2], s.match) is null, 'no result before the score';
  perform tests.s13b_log(s.cap_a, s.match, 2, 1, jsonb_build_object(
    'a', tests.s13b_side(s.match, array[s.a[2]], array[2]), 'b', tests.s13b_side(s.match, array[s.b[2]], array[1])));
  assert tests.rm_recent(s.a[2], s.match) = '2-1', 'a pickup: the booker''s score at once';
  assert tests.rm_recent(s.b[2], s.match) = '1-2', 'from the other side too';

  perform tests.s13b_log(n.cap_a, n.match, 1, 0, jsonb_build_object('a', tests.s13b_side(n.match, array[n.a[2]], array[1])));
  assert tests.rm_recent(n.a[2], n.match) is null, 'a named game: not while one captain has logged';
  perform tests.s13b_log(n.cap_b, n.match, 1, 0, jsonb_build_object('b', tests.s13b_side(n.match, '{}', '{}')));
  assert tests.rm_recent(n.a[2], n.match) = '1-0', 'a named game: once both captains agree';
end $$;

-- 7. Grants: the app calls the new function; anon doesn't.
do $$
begin
  assert has_function_privilege('authenticated', 'public.get_my_motm_votes()', 'execute'), 'authenticated may call it';
  assert not has_function_privilege('anon', 'public.get_my_motm_votes()', 'execute'), 'anon may not';
  assert not has_function_privilege('anon', 'public.log_match_result(uuid, integer, integer, jsonb, integer, integer)',
                                    'execute'), 'log_match_result: still not anon';
end $$;

rollback;
