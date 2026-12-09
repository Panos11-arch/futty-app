-- S20C (3): offers (20261129200000_match_s20c_opponent_matching.sql).
--   * Find me an opponent sends ONE offer at a time to both captains.
--   * The window: 1 hour, capped at the opposition deadline (kickoff - 24 h);
--     nothing is sent, accepted or paid past the deadline.
--   * A decline or an expiry offers the next candidate; a pair is never
--     offered twice; none left: one notice, then the job keeps looking and
--     picks up a team that switches Looking for games on; Widen to ±2.
--   * Both accept: side B joins under Booking v2 for side B's captain; the
--     amounts are the server's (normal and Losers pay); once paid or held the
--     offer completes and the teams are free.
--   * Only captains answer.
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

create temporary table s20c3 (k text primary key, v uuid) on commit drop;
grant all on s20c3 to authenticated, anon, service_role;
create function tests.s20c3(p_key text) returns uuid language sql stable as $$ select v from s20c3 where k = p_key $$;

-- Side A (6.0); B (6.2, best), C (6.5), D (7.5, only at ±2). Each has a
-- captain and a plain player.
do $$
declare
  cap_a uuid := tests.create_user('s20c3-a@futty.test');
  cap_b uuid := tests.create_user('s20c3-b@futty.test');
  cap_c uuid := tests.create_user('s20c3-c@futty.test');
  cap_d uuid := tests.create_user('s20c3-d@futty.test');
  player_b uuid := tests.create_user('s20c3-pb@futty.test');
  stranger uuid := tests.create_user('s20c3-stranger@futty.test');
  a uuid := tests.s20c_team('S20c3 A', cap_a, array[6.0], 'Limassol');
  b uuid := tests.s20c_team('S20c3 B', cap_b, array[6.2], 'Limassol');
  c uuid := tests.s20c_team('S20c3 C', cap_c, array[6.5], 'Limassol');
  d uuid := tests.s20c_team('S20c3 D', cap_d, array[7.5], 'Limassol');
begin
  perform tests.join_team(b, player_b, 'player');
  perform tests.set_level(player_b, 6.2);
  perform tests.s20c_looking(b);
  perform tests.s20c_looking(c);
  perform tests.s20c_looking(d);
  insert into s20c3 values ('cap_a', cap_a), ('cap_b', cap_b), ('cap_c', cap_c), ('cap_d', cap_d),
    ('player_b', player_b), ('stranger', stranger), ('a', a), ('b', b), ('c', c), ('d', d);
end $$;

-- A new booking by side A, 3 days ahead (each at its own venue).
create function tests.s20c3_booking(p_losers_pay boolean default false, p_start time default '12:00')
returns uuid
language plpgsql
as $$
begin
  return tests.s20c_booking(tests.s20c3('cap_a'), tests.s20c3('a'), tests.s20c_venue('Limassol'),
                            p_start => p_start, p_losers_pay => p_losers_pay);
end;
$$;

create function tests.s20c3_request(p_booking uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(tests.s20c3('cap_a'));
  v := public.request_opponent(p_booking);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- Each case starts with no offer out (blocks share the transaction).
create function tests.s20c3_reset()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.opponent_offer_locks;
  update public.opponent_offers set status = 'closed', closed_reason = 'test' where status in ('open', 'agreed');
$$;

-- 1. Who can ask, and when.
do $$
declare
  bk uuid := tests.s20c3_booking();
  sql text := format('select public.request_opponent(%L)', bk);
begin
  assert tests.error_as(tests.s20c3('cap_b'), sql) = 'not_your_booking', 'not his booking';
  assert tests.error_as(tests.s20c3('stranger'), sql) = 'not_your_booking', 'a stranger';
  perform tests.act_as_anon();
  assert tests.error_of(sql) like 'permission denied%', 'signed out';
  perform tests.act_as_postgres();
  update public.booking_sides set team_id = null where booking_id = bk and side = 'a';
  assert tests.error_as(tests.s20c3('cap_a'), sql) = 'no_side_a_team', 'side A needs a team';
  perform public.set_booking_side_a_team(bk, tests.s20c3('cap_a'), tests.s20c3('a'));
  -- Less than 24 hours to kickoff: invites (and offers) are closed.
  perform tests.set_kickoff(bk, now() + interval '23 hours');
  assert tests.error_as(tests.s20c3('cap_a'), sql) = 'opposition_closed', 'past the opposition deadline';
  assert tests.s20c_request(bk) is null or (tests.s20c_request(bk)).id is null, 'nothing started';
end $$;

-- 2. One offer at a time, to both captains, with a 1-hour window.
do $$
declare
  bk uuid := tests.s20c3_booking();
  o public.opponent_offers;
  v jsonb;
begin
  perform tests.s20c3_reset();
  v := tests.s20c3_request(bk);
  assert v ->> 'status' = 'offered', format('offered, got %s', v);
  o := tests.s20c_offer(bk);
  assert o.team_b_id = tests.s20c3('b') and o.team_a_id = tests.s20c3('a') and o.status = 'open', 'B, the best, first';
  assert o.level_a = 6.0 and o.level_b = 6.2, 'with both levels';
  assert o.expires_at between now() + interval '59 minutes' and now() + interval '1 hour', 'a 1-hour window';
  assert tests.notified(tests.s20c3('cap_a'), 'opponent_matched') = 1, 'side A''s captain told';
  assert tests.notified(tests.s20c3('cap_b'), 'opponent_matched') = 1, 'B''s captain told';
  assert tests.notified(tests.s20c3('cap_c'), 'opponent_matched') = 0, 'C not yet';
  assert (tests.last_notification(tests.s20c3('cap_b'), 'opponent_matched')).data ->> 'offerId' = o.id::text, 'it links the offer';
  -- Asking again sends nothing new.
  v := tests.s20c3_request(bk);
  assert (select count(*) from public.opponent_offers where booking_id = bk) = 1, 'still one offer';
  assert (select count(*) from public.opponent_offer_locks where offer_id = o.id) = 2, 'both teams locked';
  perform public.opponent_matching_tick();
  assert (select count(*) from public.opponent_offers where booking_id = bk) = 1, 'the job sends no second one';
end $$;

-- 3. Close to the deadline: the window ends at kickoff - 24 hours.
do $$
declare
  bk uuid := tests.s20c3_booking();
  o public.opponent_offers;
begin
  perform tests.s20c3_reset();
  perform tests.set_kickoff(bk, now() + interval '24 hours 20 minutes');
  perform tests.s20c3_request(bk);
  o := tests.s20c_offer(bk);
  assert o.expires_at = tests.kickoff_of(bk) - interval '24 hours', format('capped at the deadline, got %s', o.expires_at);
  -- Past the deadline nobody can accept.
  perform tests.set_kickoff(bk, now() + interval '23 hours');
  update public.opponent_offers set expires_at = now() + interval '1 hour' where id = o.id;
  assert tests.s20c_answer(tests.s20c3('cap_b'), o.id, true) = 'opposition_closed', 'no accept past the deadline';
  -- The job closes the search.
  perform public.opponent_matching_tick();
  assert (tests.s20c_request(bk)).status = 'closed' and (tests.s20c_request(bk)).closed_reason = 'opposition_closed',
    'the search closes at the deadline';
  assert (tests.s20c_offer(bk)).status = 'expired', 'the offer expired';
end $$;

-- 4. Captains only; side B must give a way to pay.
do $$
declare
  bk uuid := tests.s20c3_booking();
  o public.opponent_offers;
begin
  perform tests.s20c3_reset();
  perform tests.s20c3_request(bk);
  o := tests.s20c_offer(bk);
  assert tests.s20c_answer(tests.s20c3('player_b'), o.id, true) = 'not_captain', 'B''s player can''t';
  assert tests.s20c_answer(tests.s20c3('stranger'), o.id, true) = 'offer_not_found', 'a stranger can''t';
  assert tests.s20c_answer(tests.s20c3('cap_c'), o.id, false) = 'offer_not_found', 'another team''s captain can''t';
  assert tests.s20c_answer(tests.s20c3('cap_b'), o.id, true, 'cash') = 'cash_whole_pitch_only', 'no cash on a half pitch';
  assert tests.s20c_answer(tests.s20c3('cap_b'), o.id, true, null) = 'invalid_payment_mode', 'a way to pay';
  perform tests.act_as(tests.s20c3('player_b'));
  assert tests.error_of(format('select public.opponent_offer_detail(%L)', o.id)) is null, 'B''s player sees it';
  assert not (public.opponent_offer_detail(o.id) ->> 'can_answer')::boolean, 'but can''t answer';
  perform tests.act_as(tests.s20c3('stranger'));
  assert tests.error_of(format('select public.opponent_offer_detail(%L)', o.id)) = 'offer_not_found', 'a stranger sees nothing';
  assert (select count(*) from public.opponent_offers) = 0, 'nor reads the table';
  perform tests.act_as_postgres();
  assert (tests.s20c_offer(bk)).status = 'open', 'still open';
end $$;

-- 5. A decline offers the next one; a pair is never offered twice; none
-- left: one notice; Widen to ±2.
do $$
declare
  bk uuid := tests.s20c3_booking();
  o public.opponent_offers;
begin
  perform tests.s20c3_reset();
  perform tests.s20c3_request(bk);
  o := tests.s20c_offer(bk);
  assert tests.s20c_answer(tests.s20c3('cap_b'), o.id, false) is null, 'B declines';
  assert (select status from public.opponent_offers where id = o.id) = 'declined', 'declined';
  assert not exists (select 1 from public.opponent_offer_locks where offer_id = o.id), 'B''s lock is freed';
  o := tests.s20c_offer(bk);
  assert o.team_b_id = tests.s20c3('c') and o.status = 'open', 'C is offered next';
  -- Side A declines C: nobody else at ±1.
  assert tests.s20c_answer(tests.s20c3('cap_a'), o.id, false) is null, 'A declines C';
  assert (tests.s20c_request(bk)).status = 'exhausted', 'none left';
  assert tests.notified(tests.s20c3('cap_a'), 'opponent_none_left') = 1, 'told once';
  assert (tests.last_notification(tests.s20c3('cap_a'), 'opponent_none_left')).body
    = 'No team at your level is free yet. We''re still looking.', 'the words';
  assert (tests.last_notification(tests.s20c3('cap_a'), 'opponent_none_left')).data ->> 'words' = 'values',
    'N4c-1d: the marker (fixed words, no values)';
  perform public.opponent_matching_tick();
  perform public.opponent_matching_tick();
  assert tests.notified(tests.s20c3('cap_a'), 'opponent_none_left') = 1, 'never again on the job''s retries';
  assert (select count(*) from public.opponent_offers where booking_id = bk) = 2, 'B and C never again';

  perform tests.act_as(tests.s20c3('cap_b'));
  assert tests.error_of(format('select public.widen_opponent_search(%L)', bk)) = 'not_your_booking', 'only side A widens';
  perform tests.act_as(tests.s20c3('cap_a'));
  perform public.widen_opponent_search(bk);
  perform tests.act_as_postgres();
  o := tests.s20c_offer(bk);
  assert o.team_b_id = tests.s20c3('d') and o.status = 'open', 'D at ±2';
  assert (tests.s20c_request(bk)).level_band = 2, 'widened';
end $$;

-- 6. An expiry offers the next one; a new team looking is picked up by the job.
do $$
declare
  bk uuid := tests.s20c3_booking();
  o public.opponent_offers;
  e uuid;
  told integer := tests.notified(tests.s20c3('cap_a'), 'opponent_none_left');
begin
  perform tests.s20c3_reset();
  -- Only B is looking.
  update public.team_looking_for_games set enabled = false where team_id in (tests.s20c3('c'), tests.s20c3('d'));
  perform tests.s20c3_request(bk);
  o := tests.s20c_offer(bk);
  -- B's captain accepted, side A never did: still expires.
  assert tests.s20c_answer(tests.s20c3('cap_b'), o.id, true) is null, 'B accepts';
  update public.opponent_offers set expires_at = now() - interval '1 second' where id = o.id;
  assert tests.s20c_answer(tests.s20c3('cap_a'), o.id, true) = 'offer_expired', 'too late to accept';
  perform public.opponent_matching_tick();
  assert (select status from public.opponent_offers where id = o.id) = 'expired', 'expired';
  assert (tests.s20c_request(bk)).status = 'exhausted', 'nobody else';
  assert tests.notified(tests.s20c3('cap_a'), 'opponent_none_left') = told + 1, 'told once';
  -- A team switches Looking for games on: the job offers it.
  e := tests.s20c_team('S20c3 E', tests.create_user('s20c3-e@futty.test'), array[6.1], 'Limassol');
  perform tests.s20c_looking(e);
  perform public.opponent_matching_tick();
  o := tests.s20c_offer(bk);
  assert o.team_b_id = e and o.status = 'open', 'E is picked up';
  update public.team_looking_for_games set enabled = true where team_id in (tests.s20c3('c'), tests.s20c3('d'));
  update public.team_looking_for_games set enabled = false where team_id = e;
end $$;

-- 7. Both accept: side B joins under Booking v2 for B's captain. The pop-up's
-- amounts are the server's: side B each player's pay-for-myself share (€4.45
-- on a €40 pitch), side A paying for everyone its half (€22.25, example 4).
-- Paid or held: the offer completes and the teams are free.
do $$
declare
  bk uuid := tests.s20c3_booking();
  o public.opponent_offers;
  v jsonb;
  s public.booking_sides;
  sh public.booking_payment_shares;
begin
  perform tests.s20c3_reset();
  perform tests.s20c3_request(bk);
  o := tests.s20c_offer(bk);
  perform tests.act_as(tests.s20c3('cap_b'));
  v := public.opponent_offer_detail(o.id);
  assert v -> 'your_share' = '{"kind": "per_player", "amount_cents": 445}'::jsonb, format('side B: 445 a player, got %s', v -> 'your_share');
  assert v ->> 'my_side' = 'b' and (v ->> 'can_answer')::boolean, 'B answers';
  assert v -> 'team_b' ->> 'level' = '6.2' and v -> 'team_a' ->> 'name' = 'S20c3 A', 'both teams';
  assert jsonb_array_length(v -> 'other_members') = 1, 'side A''s members';
  assert v ->> 'venue_name' is not null and v ->> 'format' = '5-a-side' and v -> 'pitch_names' = '["Pitch 1"]', 'the game';
  perform tests.act_as(tests.s20c3('cap_a'));
  v := public.opponent_offer_detail(o.id);
  assert v -> 'your_share' = '{"kind": "captain_total", "amount_cents": 2225}'::jsonb, format('side A: 2225, got %s', v -> 'your_share');
  perform tests.act_as_postgres();

  -- B first (with its way to pay), then A: side B joins at A's accept.
  assert tests.s20c_answer(tests.s20c3('cap_b'), o.id, true, 'each_pays_responsible') is null, 'B accepts';
  assert not exists (select 1 from public.booking_sides where booking_id = bk and side = 'b'), 'not yet';
  perform tests.act_as(tests.s20c3('cap_a'));
  v := public.answer_opponent_offer(o.id, true);
  perform tests.act_as_postgres();
  assert v ->> 'status' = 'agreed', format('agreed, got %s', v);
  select * into s from public.booking_sides where booking_id = bk and side = 'b';
  assert s.captain_id = tests.s20c3('cap_b') and s.team_id = tests.s20c3('b') and s.payment_mode = 'each_pays_responsible'
         and s.paid_at is null, 'side B is B, captained by B''s captain, paying for myself';
  sh := tests.share_of(bk, tests.s20c3('cap_b'));
  assert sh.amount_cents = 445 and sh.status = 'pending' and sh.side = 'b', format('his share 445, got %s', sh.amount_cents);
  assert (select amount_cents from public.booking_guarantees where booking_id = bk and profile_id = tests.s20c3('cap_b')) = 2000,
    'his guarantee: his side''s half';
  assert tests.notified(tests.s20c3('cap_b'), 'opponent_pay_now') = 1, 'B''s captain is told to pay';
  assert tests.notified(tests.s20c3('cap_a'), 'opposition_found') = 1, 'A''s captain: opposition found';
  assert (select status from public.opponent_offers where id = o.id) = 'agreed', 'agreed';
  assert (tests.s20c_request(bk)).status = 'matched', 'the search is matched';
  assert exists (select 1 from public.opponent_offer_locks where offer_id = o.id), 'locked until B pays';

  -- B's captain pays (held): the job completes the offer.
  perform tests.hold_share(sh.id, 'pi_s20c3_b_' || gen_random_uuid());
  assert (select paid_at from public.booking_sides where booking_id = bk and side = 'b') is not null, 'side B paid';
  perform public.opponent_matching_tick();
  assert (select status from public.opponent_offers where id = o.id) = 'completed', 'completed';
  assert not exists (select 1 from public.opponent_offer_locks where offer_id = o.id), 'the teams are free';
  perform public.opponent_matching_tick();
  assert (select status from public.opponent_offers where id = o.id) = 'completed', 'the job is idempotent';
end $$;

-- 8. A first, then B: B joins at his own accept and pays within 15 minutes,
-- never past the deadline.
do $$
declare
  bk uuid := tests.s20c3_booking();
  o public.opponent_offers;
  v jsonb;
  pushed integer := tests.notified(tests.s20c3('cap_b'), 'opponent_pay_now');
begin
  perform tests.s20c3_reset();
  perform tests.set_kickoff(bk, now() + interval '24 hours 10 minutes');
  perform tests.s20c3_request(bk);
  o := tests.s20c_offer(bk);
  assert tests.s20c_answer(tests.s20c3('cap_a'), o.id, true) is null, 'A accepts';
  perform tests.act_as(tests.s20c3('cap_b'));
  v := public.answer_opponent_offer(o.id, true, 'pay_all');
  perform tests.act_as_postgres();
  assert v ->> 'status' = 'agreed' and (v ->> 'share_id') is not null, 'B joins with his share';
  assert (v ->> 'amount_cents')::integer = 2225, 'paying for everyone: 2225 (example 4)';
  assert (v ->> 'pay_by')::timestamptz = tests.kickoff_of(bk) - interval '24 hours',
    format('pay by the deadline (10 minutes away), not 15 minutes: %s', v ->> 'pay_by');
  assert tests.notified(tests.s20c3('cap_b'), 'opponent_pay_now') = pushed, 'he''s on the screen: no push';
end $$;

-- 9. Losers pay: side B must accept Losers pay; the amounts are its hold
-- (twice the share: €8.90 a player; €44.50 paying for everyone).
do $$
declare
  bk uuid := tests.s20c3_booking(true, '16:00');  -- B plays case 8's game at 12:00
  o public.opponent_offers;
  v jsonb;
begin
  perform tests.s20c3_reset();
  perform tests.s20c3_request(bk);
  o := tests.s20c_offer(bk);
  perform tests.act_as(tests.s20c3('cap_b'));
  v := public.opponent_offer_detail(o.id);
  assert v -> 'your_share' = '{"kind": "losers_pay_hold", "amount_cents": 890}'::jsonb, format('B: 890 held, got %s', v -> 'your_share');
  assert (v ->> 'losers_pay')::boolean, 'shown as Losers pay';
  perform tests.act_as(tests.s20c3('cap_a'));
  v := public.opponent_offer_detail(o.id);
  assert v -> 'your_share' = '{"kind": "losers_pay_hold", "amount_cents": 4450}'::jsonb, format('A: 4450 held, got %s', v -> 'your_share');
  perform tests.act_as_postgres();
  assert tests.s20c_answer(tests.s20c3('cap_b'), o.id, true, 'pay_all', false) = 'accept_losers_pay', 'must accept Losers pay';
  assert tests.s20c_answer(tests.s20c3('cap_b'), o.id, true, 'each_pays_responsible', true) is null, 'Accept Losers pay';
  assert tests.s20c_answer(tests.s20c3('cap_a'), o.id, true) is null, 'A accepts';
  assert (tests.share_of(bk, tests.s20c3('cap_b'))).amount_cents = 890, 'his hold: 890';
end $$;

rollback;
