-- S20C (8): server follow-ups (decided by Panos, 29 November).
--   1. stop_looking: side A's captain (or the booker, as set_my_side_a_team)
--      closes the open search ('stopped'); an open offer closes too and both
--      teams' locks are freed. Refused once an offer is agreed (offer_agreed)
--      and with no open search (no_search). Afterwards he can change Play as
--      and search again. Follow-up 2 (match-s20c-9): side B's captain is told
--      (opponent_search_stopped).
--   2. invite_opposition: changing Play as is refused (opponent_search_open)
--      only while an offer is out, the same rule as set_my_side_a_team.
--      Inviting without changing Play as always works. Age checks first
--      (decided by Anghelo, 29 November: a behaviour change).
--   3. opponent_offer_detail: your_share_all, side B's pay-for-everyone
--      figure, for side B's captain only, from the money functions.
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

create temporary table s20c8 (k text primary key, v uuid) on commit drop;
grant all on s20c8 to authenticated, anon, service_role;
create function tests.s20c8(p_key text) returns uuid language sql stable as $$ select v from s20c8 where k = p_key $$;

-- cap_a captains A1 and A2 (both just him: 6.0). B (6.2, with player_b) and C (6.5)
-- are looking for games. A friend and a stranger are in nothing.
do $$
declare
  cap_a uuid := tests.create_user('s20c8-a@futty.test');
  cap_b uuid := tests.create_user('s20c8-b@futty.test');
  cap_c uuid := tests.create_user('s20c8-c@futty.test');
  player_b uuid := tests.create_user('s20c8-pb@futty.test');
  friend uuid := tests.create_user('s20c8-friend@futty.test');
  stranger uuid := tests.create_user('s20c8-stranger@futty.test');
  a1 uuid := tests.s20c_team('S20c8 A1', cap_a, array[6.0], 'Limassol');
  a2 uuid := tests.create_team('S20c8 A2');
  b uuid := tests.s20c_team('S20c8 B', cap_b, array[6.2], 'Limassol');
  c uuid := tests.s20c_team('S20c8 C', cap_c, array[6.5], 'Limassol');
begin
  perform tests.join_team(a2, cap_a, 'captain');
  perform tests.join_team(b, player_b, 'player');
  perform tests.set_level(player_b, 6.2);
  perform tests.s20c_looking(b);
  perform tests.s20c_looking(c);
  insert into s20c8 values ('cap_a', cap_a), ('cap_b', cap_b), ('cap_c', cap_c), ('player_b', player_b),
    ('friend', friend), ('stranger', stranger), ('a1', a1), ('a2', a2), ('b', b), ('c', c);
end $$;

-- A half-pitch booking by cap_a playing as A1, at its own venue. Ends as postgres.
create function tests.s20c8_booking(p_start time default '12:00', p_losers_pay boolean default false)
returns uuid
language plpgsql
as $$
begin
  return tests.s20c_booking(tests.s20c8('cap_a'), tests.s20c8('a1'), tests.s20c_venue('Limassol'),
                            p_start => p_start, p_losers_pay => p_losers_pay);
end;
$$;

create function tests.s20c8_side_a(p_booking uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select team_id from public.booking_sides where booking_id = p_booking and side = 'a' $$;

create function tests.s20c8_request(p_booking uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(tests.s20c8('cap_a'));
  v := public.request_opponent(p_booking);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.s20c8_stop(p_user uuid, p_booking uuid)
returns text
language sql
as $$ select tests.error_as(p_user, format('select public.stop_looking(%L)', p_booking)) $$;

create function tests.s20c8_invite(p_booking uuid, p_profiles uuid[], p_teams uuid[], p_side_a uuid)
returns text
language sql
as $$
  select tests.error_as(tests.s20c8('cap_a'),
    format('select public.invite_opposition(%L, %L, %L, %L)', p_booking, p_profiles, p_teams, p_side_a))
$$;

create function tests.s20c8_invites(p_booking uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$ select count(*)::integer from public.booking_opposition_invites where booking_id = p_booking $$;

create function tests.s20c8_notifications(p_profile uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$ select count(*)::integer from public.notifications where profile_id = p_profile $$;

-- Each case starts with no offer out (blocks share the transaction).
create function tests.s20c8_reset()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.opponent_offer_locks;
  update public.opponent_offers set status = 'closed', closed_reason = 'test' where status in ('open', 'agreed');
$$;

-- ---- 1. stop_looking -----------------------------------------------------------------------

-- 1a. Offered: the open offer and the search close ('stopped'), both locks are
-- freed. Only side B's captain is told (follow-up 2). Side B's card shows the
-- offer closed.
do $$
declare
  bk uuid := tests.s20c8_booking('10:00');
  o public.opponent_offers;
  r jsonb;
  n_a integer;
  n_b integer;
  n_pb integer;
begin
  perform tests.s20c8_reset();
  perform tests.s20c8_request(bk);
  o := tests.s20c_offer(bk);
  assert o.status = 'open' and o.team_b_id = tests.s20c8('b'), 'an offer to B is out';
  -- Side A's captain has accepted: still open, still stoppable.
  assert tests.s20c_answer(tests.s20c8('cap_a'), o.id, true) is null, 'A accepts first';
  n_a := tests.s20c8_notifications(tests.s20c8('cap_a'));
  n_b := tests.s20c8_notifications(tests.s20c8('cap_b'));
  n_pb := tests.s20c8_notifications(tests.s20c8('player_b'));

  perform tests.act_as(tests.s20c8('cap_a'));
  r := public.stop_looking(bk);
  perform tests.act_as_postgres();
  assert r ->> 'status' = 'closed' and r ->> 'closed_reason' = 'stopped', format('stopped, got %s', r);
  assert (tests.s20c_request(bk)).status = 'closed' and (tests.s20c_request(bk)).closed_reason = 'stopped',
    'the search is closed: stopped';
  o := tests.s20c_offer(bk);
  assert o.status = 'closed' and o.closed_reason = 'stopped', format('the offer is closed: stopped, got %s %s', o.status, o.closed_reason);
  assert not exists (select 1 from public.opponent_offer_locks k
                     where k.team_id in (tests.s20c8('a1'), tests.s20c8('b'))), 'both teams'' locks freed';
  assert tests.s20c8_notifications(tests.s20c8('cap_a')) = n_a
     and tests.s20c8_notifications(tests.s20c8('player_b')) = n_pb, 'side A''s captain and B''s player aren''t told';
  assert tests.s20c8_notifications(tests.s20c8('cap_b')) = n_b + 1
     and tests.notified(tests.s20c8('cap_b'), 'opponent_search_stopped') = 1, 'side B''s captain is told once';

  perform tests.act_as(tests.s20c8('cap_b'));
  r := public.opponent_offer_detail(o.id);
  perform tests.act_as_postgres();
  assert r ->> 'status' = 'closed' and not (r ->> 'can_answer')::boolean, 'side B sees the offer closed';
  assert tests.s20c_answer(tests.s20c8('cap_b'), o.id, true, 'pay_all') = 'offer_closed', 'B can''t accept it';

  -- Stopped twice: no open search.
  assert tests.s20c8_stop(tests.s20c8('cap_a'), bk) = 'no_search', 'already stopped';
end $$;

-- 1b. Searching and exhausted: the search closes.
do $$
declare
  bk uuid := tests.s20c8_booking('11:00');
  st text;
begin
  foreach st in array array['searching', 'exhausted'] loop
    perform tests.s20c8_reset();
    perform tests.s20c8_request(bk);
    perform tests.s20c8_reset();
    update public.opponent_requests set status = st, closed_reason = null where booking_id = bk;
    assert tests.s20c8_stop(tests.s20c8('cap_a'), bk) is null, format('%s: stopped', st);
    assert (tests.s20c_request(bk)).status = 'closed' and (tests.s20c_request(bk)).closed_reason = 'stopped',
      format('%s: closed, stopped', st);
  end loop;
end $$;

-- 1c. No search at all, a matched search: no_search.
do $$
declare
  bk uuid := tests.s20c8_booking('13:00');
begin
  perform tests.s20c8_reset();
  assert tests.s20c8_stop(tests.s20c8('cap_a'), bk) = 'no_search', 'never searched';
  perform tests.s20c8_request(bk);
  update public.opponent_requests set status = 'matched' where booking_id = bk;
  assert tests.s20c8_stop(tests.s20c8('cap_a'), bk) = 'no_search', 'matched';
end $$;

-- 1d. Agreed (side B is paying): refused, nothing changes.
do $$
declare
  bk uuid := tests.s20c8_booking('14:00');
  o public.opponent_offers;
begin
  perform tests.s20c8_reset();
  perform tests.s20c8_request(bk);
  o := tests.s20c_offer(bk);
  assert tests.s20c_answer(tests.s20c8('cap_b'), o.id, true, 'pay_all') is null, 'B accepts';
  assert tests.s20c_answer(tests.s20c8('cap_a'), o.id, true) is null, 'A accepts';
  assert (select status from public.opponent_offers where id = o.id) = 'agreed', 'agreed';
  -- Even with the search forced open, an agreed offer refuses.
  update public.opponent_requests set status = 'offered' where booking_id = bk;
  assert tests.s20c8_stop(tests.s20c8('cap_a'), bk) = 'offer_agreed', 'agreed: refused';
  assert (select status from public.opponent_offers where id = o.id) = 'agreed', 'still agreed';
  assert exists (select 1 from public.opponent_offer_locks where offer_id = o.id), 'still locked';
  assert (tests.s20c_request(bk)).status = 'offered', 'the search untouched';
end $$;

-- 1e. Who: side A's captain (or the booker); not side B's captain, not a stranger.
do $$
declare
  bk uuid := tests.s20c8_booking('15:00');
begin
  perform tests.s20c8_reset();
  perform tests.s20c8_request(bk);
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.stop_looking(%L)', bk)) like 'permission denied%', 'signed out';
  perform tests.act_as_postgres();
  assert tests.s20c8_stop(tests.s20c8('cap_b'), bk) = 'not_your_booking', 'side B''s captain';
  assert tests.s20c8_stop(tests.s20c8('stranger'), bk) = 'not_your_booking', 'a stranger';
  assert tests.s20c8_stop(tests.s20c8('cap_a'), gen_random_uuid()) = 'not_found', 'no such booking';
  assert (tests.s20c_request(bk)).status = 'offered', 'still offered';
end $$;

-- 1f. After stopping he changes Play as and a new search works: the new offer
-- is for A2. B was offered before for this booking, so C (6.5) is next.
do $$
declare
  bk uuid := tests.s20c8_booking('16:00');
  o public.opponent_offers;
  r jsonb;
begin
  perform tests.s20c8_reset();
  perform tests.s20c8_request(bk);
  assert (tests.s20c_offer(bk)).team_b_id = tests.s20c8('b'), 'A1 v B is out';
  perform tests.act_as(tests.s20c8('cap_a'));
  assert tests.error_of(format('select public.set_my_side_a_team(%L, %L)', bk, tests.s20c8('a2'))) = 'opponent_search_open',
    'Play as refused while the offer is out';
  perform public.stop_looking(bk);
  perform public.set_my_side_a_team(bk, tests.s20c8('a2'));
  r := public.request_opponent(bk);
  perform tests.act_as_postgres();
  assert r ->> 'status' = 'offered', format('a new search, got %s', r);
  o := tests.s20c_offer(bk);
  assert o.status = 'open' and o.team_a_id = tests.s20c8('a2') and o.team_b_id = tests.s20c8('c'),
    format('the new offer: A2 v C, got %s v %s', o.team_a_id, o.team_b_id);
end $$;

-- 1g. Age checks come first.
do $$
declare
  young uuid := tests.create_user('s20c8-young@futty.test');
  no_dob uuid := tests.create_user('s20c8-nodob@futty.test', '{"date_of_birth": null}');
begin
  update public.profiles
  set date_of_birth = ((now() at time zone 'Asia/Nicosia')::date - make_interval(years => 13))::date
  where id = young;
  assert tests.s20c8_stop(young, gen_random_uuid()) = 'too_young', 'under 14';
  assert tests.s20c8_stop(no_dob, gen_random_uuid()) = 'needs_dob', 'no date of birth';
end $$;

-- ---- 2. invite_opposition: Play as only while no offer is out ------------------------------

do $$
declare
  bk uuid := tests.s20c8_booking('17:00');
  n integer;
begin
  -- No search: unchanged, the team changes.
  perform tests.s20c8_reset();
  assert tests.s20c8_invite(bk, '{}', array[tests.s20c8('c')], tests.s20c8('a2')) is null, 'no search: allowed';
  assert tests.s20c8_side_a(bk) = tests.s20c8('a2'), 'side a is A2';
  assert tests.s20c8_invite(bk, '{}', array[tests.s20c8('c')], tests.s20c8('a1')) is null, 'and back';
  assert tests.s20c8_side_a(bk) = tests.s20c8('a1'), 'side a is A1';

  -- An offer is out (A1 v B).
  perform tests.s20c8_request(bk);
  assert (tests.s20c_offer(bk)).status = 'open', 'an offer is out';
  n := tests.s20c8_invites(bk);
  assert tests.s20c8_invite(bk, '{}', array[tests.create_team('S20c8 X')], tests.s20c8('a2')) = 'opponent_search_open',
    'offer out + another team: refused';
  assert tests.s20c8_invite(bk, '{}', array[tests.create_team('S20c8 Y')], null) = 'opponent_search_open',
    'offer out + no team: refused';
  assert tests.s20c8_invites(bk) = n, 'no invites sent';
  assert tests.s20c8_side_a(bk) = tests.s20c8('a1'), 'still A1';
  -- An open offer alone is enough, whatever the search says.
  update public.opponent_requests set status = 'searching' where booking_id = bk;
  assert tests.s20c8_invite(bk, '{}', array[tests.create_team('S20c8 Z')], tests.s20c8('a2')) = 'opponent_search_open',
    'open offer: refused';
  update public.opponent_requests set status = 'offered' where booking_id = bk;

  assert tests.s20c8_invite(bk, '{}', array[tests.create_team('S20c8 W')], tests.s20c8('a1')) is null,
    'offer out + the same team: allowed';
  assert tests.s20c8_invites(bk) = n + 1, 'the team is invited';
  assert tests.s20c8_invite(bk, array[tests.s20c8('friend')], '{}', tests.s20c8('a2')) is null,
    'offer out + players only: allowed (Play as untouched)';
  assert tests.s20c8_invites(bk) = n + 2 and tests.s20c8_side_a(bk) = tests.s20c8('a1'), 'the friend is invited; still A1';

  -- Searching or none left: changing it is allowed.
  perform tests.s20c8_reset();
  update public.opponent_requests set status = 'searching' where booking_id = bk;
  assert tests.s20c8_invite(bk, '{}', array[tests.create_team('S20c8 V')], tests.s20c8('a2')) is null, 'searching: allowed';
  assert tests.s20c8_side_a(bk) = tests.s20c8('a2'), 'side a is A2';
  update public.opponent_requests set status = 'exhausted' where booking_id = bk;
  assert tests.s20c8_invite(bk, '{}', array[tests.create_team('S20c8 U')], tests.s20c8('a1')) is null, 'exhausted: allowed';
  assert tests.s20c8_side_a(bk) = tests.s20c8('a1'), 'side a is A1';
end $$;

-- invite_opposition checks age first (behaviour change, decided by Anghelo).
do $$
declare
  young uuid := tests.create_user('s20c8-young2@futty.test');
  no_dob uuid := tests.create_user('s20c8-nodob2@futty.test', '{"date_of_birth": null}');
begin
  update public.profiles
  set date_of_birth = ((now() at time zone 'Asia/Nicosia')::date - make_interval(years => 13))::date
  where id = young;
  assert tests.error_as(young, format('select public.invite_opposition(%L)', gen_random_uuid())) = 'too_young', 'under 14';
  assert tests.error_as(no_dob, format('select public.invite_opposition(%L)', gen_random_uuid())) = 'needs_dob',
    'no date of birth';
end $$;

-- ---- 3. your_share_all: side B's pay-for-everyone figure -----------------------------------

-- €40 5-a-side half pitch. Side B's captain: €20.00 + 5 × €0.45 = €22.25
-- (spec 13, example 4). Premium: "only the booker's own spot is fee-free;
-- the others still carry €0.45" (spec 13, Premium rule): €20.00 + 4 × €0.45
-- = €22.20. Everyone else gets null; your_share is unchanged.
do $$
declare
  bk uuid := tests.s20c8_booking('19:00');
  o public.opponent_offers;
  v jsonb;
begin
  perform tests.s20c8_reset();
  perform tests.s20c8_request(bk);
  o := tests.s20c_offer(bk);
  assert o.team_b_id = tests.s20c8('b'), 'A1 v B';

  perform tests.act_as(tests.s20c8('cap_b'));
  v := public.opponent_offer_detail(o.id);
  assert v -> 'your_share_all' = '{"kind": "captain_total", "amount_cents": 2225}'::jsonb,
    format('side B''s captain: 2225, got %s', v -> 'your_share_all');
  assert v -> 'your_share' = '{"kind": "per_player", "amount_cents": 445}'::jsonb, 'your_share unchanged';

  perform tests.act_as(tests.s20c8('player_b'));
  v := public.opponent_offer_detail(o.id);
  assert v ? 'your_share_all' and v -> 'your_share_all' = 'null'::jsonb, format('side B''s player: null, got %s', v);
  assert v -> 'your_share' = '{"kind": "per_player", "amount_cents": 445}'::jsonb, 'his your_share unchanged';

  perform tests.act_as(tests.s20c8('cap_a'));
  v := public.opponent_offer_detail(o.id);
  assert v -> 'your_share_all' = 'null'::jsonb, format('side A''s captain: null, got %s', v -> 'your_share_all');
  assert v -> 'your_share' = '{"kind": "captain_total", "amount_cents": 2225}'::jsonb, 'side A''s your_share unchanged';
  perform tests.act_as_postgres();

  perform tests.make_premium(tests.s20c8('cap_b'));
  perform tests.act_as(tests.s20c8('cap_b'));
  v := public.opponent_offer_detail(o.id);
  perform tests.act_as_postgres();
  assert v -> 'your_share_all' = '{"kind": "captain_total", "amount_cents": 2180}'::jsonb,
    format('Premium side B captain: 2000 + 4 × 45 = 2180, got %s', v -> 'your_share_all');
  assert (v -> 'your_share_all' ->> 'amount_cents')::integer
         = (select m.card_cents from public.money_share(2000, 5, 'pay_all', true, true, 'card') m),
    'the same as money_share';
  update public.profiles set is_premium = false where id = tests.s20c8('cap_b');
end $$;

-- Losers pay: side B's captain paying for everyone is held €40.00 + 10 ×
-- €0.45 = €44.50 (spec 13, example 7a); a Premium captain €44.05 (spec 13,
-- examples 7c and 11).
do $$
declare
  bk uuid := tests.s20c8_booking('21:00', true);
  o public.opponent_offers;
  v jsonb;
begin
  perform tests.s20c8_reset();
  perform tests.s20c8_request(bk);
  o := tests.s20c_offer(bk);
  assert o.status = 'open' and o.team_b_id = tests.s20c8('b'), 'A1 v B, Losers pay';

  perform tests.act_as(tests.s20c8('cap_b'));
  v := public.opponent_offer_detail(o.id);
  perform tests.act_as_postgres();
  assert v -> 'your_share_all' = '{"kind": "losers_pay_hold", "amount_cents": 4450}'::jsonb,
    format('Losers pay: 4450, got %s', v -> 'your_share_all');
  assert v -> 'your_share' = '{"kind": "losers_pay_hold", "amount_cents": 890}'::jsonb, 'your_share unchanged';

  perform tests.make_premium(tests.s20c8('cap_b'));
  perform tests.act_as(tests.s20c8('cap_b'));
  v := public.opponent_offer_detail(o.id);
  perform tests.act_as_postgres();
  assert v -> 'your_share_all' = '{"kind": "losers_pay_hold", "amount_cents": 4405}'::jsonb,
    format('Losers pay, Premium: 4405, got %s', v -> 'your_share_all');
end $$;

-- ---- 4. Security ---------------------------------------------------------------------------

do $$
declare
  f oid := 'public.stop_looking(uuid)'::regprocedure;
begin
  assert has_function_privilege('authenticated', f, 'execute'), 'authenticated can call stop_looking';
  assert not has_function_privilege('anon', f, 'execute'), 'anon can''t';
  assert (select prosecdef from pg_proc where oid = f), 'security definer';
  assert (select proconfig from pg_proc where oid = f) = array['search_path=""'], 'search_path pinned';
end $$;

-- Lock order: the booking, then the search, then the offers.
do $$
declare
  def text := pg_get_functiondef('public.stop_looking(uuid)'::regprocedure);
begin
  assert strpos(def, 'perform public.assert_age_ok()') > 0
     and strpos(def, 'perform public.assert_age_ok()') < strpos(def, 'from public.venue_bookings where id = p_booking_id for update'),
    'age check first';
  assert strpos(def, 'from public.venue_bookings where id = p_booking_id for update')
         < strpos(def, 'from public.opponent_requests where booking_id = p_booking_id for update')
     and strpos(def, 'from public.opponent_requests where booking_id = p_booking_id for update')
         < strpos(def, 'update public.opponent_offers'),
    'the booking, the search, the offers';
end $$;

rollback;
