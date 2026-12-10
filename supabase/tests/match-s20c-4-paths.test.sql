-- S20C (4): one booking, one side B (20261129200000_match_s20c_opponent_matching.sql).
--   * Offers, direct opposition invites and the public post compete for the
--     same side B; whichever completes first takes it and every other open
--     offer closes with "Opposition found".
--   * Side B lapsing (15 minutes unpaid) or cancelling before the deadline,
--     by any path: the search resumes and side A's captain is told.
--   * An offer's side B unpaid at the deadline lapses.
--   * One open offer per team: two bookings wanting the same team at once.
--   * Side A leaving ends the search.
begin;
-- N4c-1e2: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

update public.booking_v2_settings set half_pitch_enabled = true;

create temporary table s20c4 (k text primary key, v uuid) on commit drop;
grant all on s20c4 to authenticated, anon, service_role;
create function tests.s20c4(p_key text) returns uuid language sql stable as $$ select v from s20c4 where k = p_key $$;

-- Side A (6.0) and X (6.0, another booker); B (6.2), D (6.3), C (6.5).
do $$
declare
  cap_a uuid := tests.create_user('s20c4-a@futty.test');
  cap_x uuid := tests.create_user('s20c4-x@futty.test');
  cap_b uuid := tests.create_user('s20c4-b@futty.test');
  cap_c uuid := tests.create_user('s20c4-c@futty.test');
  cap_d uuid := tests.create_user('s20c4-d@futty.test');
  a uuid := tests.s20c_team('S20c4 A', cap_a, array[6.0], 'Limassol');
  x uuid := tests.s20c_team('S20c4 X', cap_x, array[6.0], 'Limassol');
  b uuid := tests.s20c_team('S20c4 B', cap_b, array[6.2], 'Limassol');
  c uuid := tests.s20c_team('S20c4 C', cap_c, array[6.5], 'Limassol');
  d uuid := tests.s20c_team('S20c4 D', cap_d, array[6.3], 'Limassol');
begin
  perform tests.s20c_looking(b);
  perform tests.s20c_looking(c);
  perform tests.s20c_looking(d);
  insert into s20c4 values ('cap_a', cap_a), ('cap_x', cap_x), ('cap_b', cap_b), ('cap_c', cap_c), ('cap_d', cap_d),
    ('a', a), ('x', x), ('b', b), ('c', c), ('d', d);
end $$;

create function tests.s20c4_reset()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.opponent_offer_locks;
  update public.opponent_offers set status = 'closed', closed_reason = 'test' where status in ('open', 'agreed');
$$;

create function tests.s20c4_booking(p_start time, p_captain text default 'cap_a', p_team text default 'a')
returns uuid
language plpgsql
as $$
begin
  return tests.s20c_booking(tests.s20c4(p_captain), tests.s20c4(p_team), tests.s20c_venue('Limassol'), p_start => p_start);
end;
$$;

create function tests.s20c4_request(p_booking uuid, p_captain text default 'cap_a')
returns void
language plpgsql
as $$
begin
  perform tests.act_as(tests.s20c4(p_captain));
  perform public.request_opponent(p_booking);
  perform tests.act_as_postgres();
end;
$$;

-- Side B's 15 minutes are up: the existing lapse job.
create function tests.s20c4_lapse(p_booking uuid)
returns void
language plpgsql
as $$
begin
  update public.booking_sides set accepted_at = now() - interval '16 minutes' where booking_id = p_booking and side = 'b';
  perform public.booking_side_b_lapse_due();
end;
$$;

-- 1. A direct opposition invite (Browse teams' challenge is one) completes
-- first: the open offer closes with "Opposition found". Then side B lapses:
-- the search resumes with the next candidate (never B again).
do $$
declare
  bk uuid := tests.s20c4_booking('10:00');
  o public.opponent_offers;
  v_invite uuid;
  told integer := tests.notified(tests.s20c4('cap_a'), 'opponent_search_resumed');
begin
  perform tests.s20c4_request(bk);
  o := tests.s20c_offer(bk);
  assert o.team_b_id = tests.s20c4('b'), 'B is offered';

  perform tests.act_as(tests.s20c4('cap_a'));
  perform public.invite_opposition(bk, '{}', array[tests.s20c4('c')], tests.s20c4('a'));
  perform tests.act_as(tests.s20c4('cap_c'));
  select invite_id into v_invite from public.my_opposition_invites() where booking_id = bk;
  perform public.accept_opposition(v_invite, 'pay_all');
  perform tests.act_as_postgres();

  assert (select team_id from public.booking_sides where booking_id = bk and side = 'b') = tests.s20c4('c'), 'C took side B';
  assert (select status || '/' || closed_reason from public.opponent_offers where id = o.id) = 'closed/opposition_found',
    'B''s offer closed: Opposition found';
  assert not exists (select 1 from public.opponent_offer_locks where offer_id = o.id), 'B and A are free';
  assert tests.notified(tests.s20c4('cap_b'), 'opposition_found') = 1, 'B''s captain told';
  assert (tests.s20c_request(bk)).status = 'closed' and (tests.s20c_request(bk)).closed_reason = 'opposition_found',
    'the search closed';
  assert tests.s20c_answer(tests.s20c4('cap_b'), o.id, true) = 'opposition_found', 'too late for B';

  perform tests.s20c4_lapse(bk);
  assert not exists (select 1 from public.booking_sides where booking_id = bk and side = 'b'), 'C lapsed';
  assert (tests.s20c_request(bk)).status = 'offered', 'the search resumed';
  o := tests.s20c_offer(bk);
  assert o.team_b_id = tests.s20c4('d') and o.status = 'open', 'D next (B never again)';
  assert tests.notified(tests.s20c4('cap_a'), 'opponent_search_resumed') = told + 1, 'side A''s captain told';
end $$;

-- 2. The public opposition post completes first: the same.
do $$
declare
  bk uuid := tests.s20c4_booking('13:00');
  o public.opponent_offers;
  v_post public.squad_posts;
begin
  perform tests.s20c4_reset();
  perform tests.s20c4_request(bk);
  o := tests.s20c_offer(bk);
  perform tests.act_as(tests.s20c4('cap_a'));
  v_post := public.publish_booking(bk, 'opposition');
  perform tests.act_as(tests.s20c4('cap_c'));
  perform public.accept_opposition_post(v_post.id, 'pay_all');
  perform tests.act_as_postgres();
  assert (select captain_id from public.booking_sides where booking_id = bk and side = 'b') = tests.s20c4('cap_c'),
    'the post''s accept took side B';
  assert (select status from public.opponent_offers where id = o.id) = 'closed', 'the offer closed';
  -- Side B cancels its half (more than 6 hours ahead): the search resumes.
  perform public.booking_side_left(bk, tests.s20c4('cap_c'));
  assert (tests.s20c_request(bk)).status in ('offered', 'exhausted'), 'the search resumed after the cancel';
end $$;

-- 3. An offer's side B lapses after 15 minutes: treated as a decline; the
-- next candidate is offered.
do $$
declare
  bk uuid := tests.s20c4_booking('16:00');
  o public.opponent_offers;
begin
  perform tests.s20c4_reset();
  perform tests.s20c4_request(bk);
  o := tests.s20c_offer(bk);
  assert tests.s20c_answer(tests.s20c4('cap_b'), o.id, true) is null and tests.s20c_answer(tests.s20c4('cap_a'), o.id, true) is null,
    'both accept';
  perform tests.s20c4_lapse(bk);
  assert (select status from public.opponent_offers where id = o.id) = 'lapsed', 'the offer lapsed';
  assert (tests.share_of(bk, tests.s20c4('cap_b'))).status = 'cancelled', 'his share is cancelled';
  o := tests.s20c_offer(bk);
  assert o.team_b_id = tests.s20c4('d') and o.status = 'open', 'D next';
end $$;

-- 4. An offer's side B unpaid at the opposition deadline: it lapses and the
-- search ends (the 24-hour choice takes over).
do $$
declare
  bk uuid := tests.s20c4_booking('19:00');
  o public.opponent_offers;
begin
  perform tests.s20c4_reset();
  perform tests.s20c4_request(bk);
  o := tests.s20c_offer(bk);
  perform tests.s20c_answer(tests.s20c4('cap_b'), o.id, true);
  perform tests.s20c_answer(tests.s20c4('cap_a'), o.id, true);
  perform public.opponent_matching_tick();
  assert exists (select 1 from public.booking_sides where booking_id = bk and side = 'b'), 'before the deadline it stays';
  perform tests.set_kickoff(bk, now() + interval '23 hours 50 minutes');
  perform public.opponent_matching_tick();
  assert not exists (select 1 from public.booking_sides where booking_id = bk and side = 'b'), 'side B lapsed at the deadline';
  assert (select status from public.opponent_offers where id = o.id) = 'lapsed', 'the offer lapsed';
  assert (tests.share_of(bk, tests.s20c4('cap_b'))).status = 'cancelled', 'his share is cancelled';
  assert not exists (select 1 from public.booking_guarantees
                     where booking_id = bk and profile_id = tests.s20c4('cap_b') and status <> 'cancelled'), 'his guarantee too';
  assert (tests.s20c_request(bk)).status = 'closed', 'no new search past the deadline';
  assert not exists (select 1 from public.opponent_offers where booking_id = bk and status = 'open'), 'no new offer';
  assert tests.notified(tests.s20c4('cap_b'), 'opposition_lapsed') >= 1, 'B''s captain told';
  perform public.opponent_matching_tick();
  assert (select status from public.opponent_offers where id = o.id) = 'lapsed', 'idempotent';
end $$;

-- 5. One open offer per team. Two bookings want B at once: the lock decides;
-- the other booking gets someone else. Side A's own team waits while it's in
-- another open offer.
do $$
declare
  bk_a uuid := tests.s20c4_booking('09:00');
  bk_x uuid := tests.s20c4_booking('09:00', 'cap_x', 'x');
  bk_a2 uuid := tests.s20c4_booking('21:00');
  o public.opponent_offers;
begin
  perform tests.s20c4_reset();
  perform tests.s20c4_request(bk_a);
  perform tests.s20c4_request(bk_x, 'cap_x');
  assert (tests.s20c_offer(bk_a)).team_b_id = tests.s20c4('b'), 'B goes to the first booking';
  assert (tests.s20c_offer(bk_x)).team_b_id = tests.s20c4('d'), 'the second gets D, not B';
  assert (select count(*) from public.opponent_offers where team_b_id = tests.s20c4('b') and status = 'open') = 1,
    'B is in one open offer';
  -- The race itself: a second lock on B is refused, whoever comes second.
  begin
    insert into public.opponent_offer_locks values (tests.s20c4('b'), (tests.s20c_offer(bk_x)).id);
    assert false, 'a second lock on B';
  exception when unique_violation then
    null;
  end;
  -- Side A's other booking waits while A is in an open offer.
  perform tests.s20c4_request(bk_a2);
  assert (tests.s20c_request(bk_a2)).status = 'searching', 'waiting';
  assert not exists (select 1 from public.opponent_offers where booking_id = bk_a2), 'no offer yet';
  -- The first booking's search ends: the job offers for the second.
  perform tests.set_kickoff(bk_a, now() + interval '23 hours');
  perform public.opponent_matching_tick();
  assert (tests.s20c_request(bk_a)).status = 'closed', 'the first search closed at its deadline';
  o := tests.s20c_offer(bk_a2);
  assert o.status = 'open' and o.team_a_id = tests.s20c4('a'), 'the second booking gets its offer';
end $$;

-- 6. Side A leaves: the search and its offer close.
do $$
declare
  bk uuid := tests.s20c4_booking('07:00');
  o public.opponent_offers;
begin
  perform tests.s20c4_reset();
  perform tests.s20c4_request(bk);
  o := tests.s20c_offer(bk);
  delete from public.booking_sides where booking_id = bk and side = 'a';
  assert (select status || '/' || closed_reason from public.opponent_offers where id = o.id) = 'closed/side_a_left', 'offer closed';
  assert (tests.s20c_request(bk)).status = 'closed', 'search closed';
  assert not exists (select 1 from public.opponent_offer_locks where offer_id = o.id), 'teams freed';
end $$;

rollback;
