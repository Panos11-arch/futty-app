-- S20C (7): Play as without inviting a team (set_my_side_a_team).
--   * Side A's captain picks the team he plays as on a half pitch, so Find me
--     an opponent works without inviting anyone first.
--   * It goes through set_booking_side_a_team (#264): a team he captains, not
--     deleted, never a team invited to the booking, locked once side B exists.
--   * Half pitch only, before the opposition deadline (opposition_open_error).
--   * Refused while the booking's opponent search is open: searching, an
--     offer out, or none left but still retried (decided by Anghelo,
--     29 November; for Panos to confirm). Allowed again once it's closed.
--   * Age checks first (A1/A2). Signed in only; the helper stays service_role.
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

create temporary table s20c7 (k text primary key, v uuid) on commit drop;
grant all on s20c7 to authenticated, anon, service_role;
create function tests.s20c7(p_key text) returns uuid language sql stable as $$ select v from s20c7 where k = p_key $$;

-- cap_a captains A1 (6.0) and A2 and only plays for A3; cap_b captains B
-- (6.2, looking for games). loner is in nothing.
do $$
declare
  cap_a uuid := tests.create_user('s20c7-a@futty.test');
  cap_b uuid := tests.create_user('s20c7-b@futty.test');
  loner uuid := tests.create_user('s20c7-loner@futty.test');
  a1 uuid := tests.s20c_team('S20c7 A1', cap_a, array[6.0], 'Limassol');
  a2 uuid := tests.create_team('S20c7 A2');
  a3 uuid := tests.create_team('S20c7 A3');
  b uuid := tests.s20c_team('S20c7 B', cap_b, array[6.2], 'Limassol');
begin
  perform tests.join_team(a2, cap_a, 'captain');
  perform tests.join_team(a3, loner, 'captain');
  perform tests.join_team(a3, cap_a, 'player');
  perform tests.s20c_looking(b);
  insert into s20c7 values ('cap_a', cap_a), ('cap_b', cap_b), ('loner', loner),
    ('a1', a1), ('a2', a2), ('a3', a3), ('b', b);
end $$;

-- A half-pitch booking by cap_a with no side A team yet. Ends as postgres.
create function tests.s20c7_booking(p_start time default '12:00')
returns uuid
language plpgsql
as $$
declare
  v uuid := tests.s20c_booking(tests.s20c7('cap_a'), tests.s20c7('a1'), tests.s20c_venue('Limassol'), p_start => p_start);
begin
  update public.booking_sides set team_id = null where booking_id = v and side = 'a';
  return v;
end;
$$;

create function tests.s20c7_side_a(p_booking uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select team_id from public.booking_sides where booking_id = p_booking and side = 'a' $$;

create function tests.s20c7_set(p_user uuid, p_booking uuid, p_team uuid)
returns text
language sql
as $$ select tests.error_as(p_user, format('select public.set_my_side_a_team(%L, %L)', p_booking, p_team)) $$;

-- Each case starts with no offer out (blocks share the transaction).
create function tests.s20c7_reset()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.opponent_offer_locks;
  update public.opponent_offers set status = 'closed', closed_reason = 'test' where status in ('open', 'agreed');
$$;

-- 1. Allowed: he picks A1, changes it to A2, and Find me an opponent then works.
do $$
declare
  bk uuid := tests.s20c7_booking();
  v uuid;
  r jsonb;
begin
  perform tests.s20c7_reset();
  assert tests.error_as(tests.s20c7('cap_a'), format('select public.request_opponent(%L)', bk)) = 'no_side_a_team',
    'no team yet: no search';
  perform tests.act_as(tests.s20c7('cap_a'));
  v := public.set_my_side_a_team(bk, tests.s20c7('a2'));
  perform tests.act_as_postgres();
  assert v = tests.s20c7('a2') and tests.s20c7_side_a(bk) = tests.s20c7('a2'), 'side a is A2';
  assert tests.s20c7_set(tests.s20c7('cap_a'), bk, tests.s20c7('a1')) is null, 'changed before any search';
  assert tests.s20c7_side_a(bk) = tests.s20c7('a1'), 'side a is A1';
  perform tests.act_as(tests.s20c7('cap_a'));
  r := public.request_opponent(bk);
  perform tests.act_as_postgres();
  assert r ->> 'status' = 'offered', format('the search starts, got %s', r);
  assert (tests.s20c_offer(bk)).team_a_id = tests.s20c7('a1'), 'the offer is for A1';
end $$;

-- 2. Who: signed in, side A's captain, a team he captains.
do $$
declare
  bk uuid := tests.s20c7_booking();
begin
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.set_my_side_a_team(%L, %L)', bk, tests.s20c7('a1'))) like 'permission denied%',
    'signed out';
  perform tests.act_as_postgres();
  assert tests.s20c7_set(tests.s20c7('cap_b'), bk, tests.s20c7('b')) = 'not_your_booking', 'another captain';
  assert tests.s20c7_set(tests.s20c7('loner'), bk, tests.s20c7('a3')) = 'not_your_booking', 'a stranger';
  assert tests.s20c7_set(tests.s20c7('cap_a'), gen_random_uuid(), tests.s20c7('a1')) = 'not_found', 'no such booking';
  assert tests.s20c7_set(tests.s20c7('cap_a'), bk, tests.s20c7('a3')) = 'not_team_captain', 'a team he only plays for';
  assert tests.s20c7_set(tests.s20c7('cap_a'), bk, tests.s20c7('b')) = 'not_team_captain', 'someone else''s team';
  assert tests.s20c7_set(tests.s20c7('cap_a'), bk, null) = 'team_not_found', 'no team given';
  update public.teams set deleted_at = now() where id = tests.s20c7('a2');
  assert tests.s20c7_set(tests.s20c7('cap_a'), bk, tests.s20c7('a2')) = 'team_not_found', 'a deleted team';
  update public.teams set deleted_at = null where id = tests.s20c7('a2');
  perform tests.act_as(tests.s20c7('cap_a'));
  perform public.invite_opposition(bk, '{}', array[tests.s20c7('a2')], tests.s20c7('a1'));
  perform tests.act_as_postgres();
  assert tests.s20c7_set(tests.s20c7('cap_a'), bk, tests.s20c7('a2')) = 'team_invited', 'a team invited to this booking';
  assert tests.s20c7_side_a(bk) = tests.s20c7('a1'), 'side a untouched by the refusals';
end $$;

-- 3. Half pitch only, before the opposition deadline, until side B joins.
do $$
declare
  v_venue uuid := tests.s20c_venue('Limassol');
  whole public.venue_bookings;
  bk uuid := tests.s20c7_booking();
  late uuid := tests.s20c7_booking();
  v_invite uuid;
begin
  perform tests.act_as(tests.s20c7('cap_a'));
  whole := public.book_slot(v_venue, tests.cyprus_today() + 3, '15:00', '16:00', 1, '5-a-side', 5, 'pay_all',
                            p_kind => 'whole');
  perform tests.act_as_postgres();
  assert tests.s20c7_set(tests.s20c7('cap_a'), whole.id, tests.s20c7('a1')) = 'not_half_pitch',
    'whole pitch refused';

  perform tests.set_kickoff(late, now() + interval '23 hours');
  assert tests.s20c7_set(tests.s20c7('cap_a'), late, tests.s20c7('a1')) = 'opposition_closed', 'past the deadline';

  perform tests.act_as(tests.s20c7('cap_a'));
  perform public.invite_opposition(bk, '{}', array[tests.s20c7('b')], tests.s20c7('a1'));
  perform tests.act_as(tests.s20c7('cap_b'));
  select invite_id into v_invite from public.my_opposition_invites() where booking_id = bk and team_id = tests.s20c7('b');
  perform public.accept_opposition(v_invite, 'pay_all');
  perform tests.act_as_postgres();
  assert tests.s20c7_set(tests.s20c7('cap_a'), bk, tests.s20c7('a2')) = 'side_a_team_locked',
    'locked once side B accepted';
  assert tests.s20c7_side_a(bk) = tests.s20c7('a1'), 'still A1';
end $$;

-- 4. Refused while the search is open (an offer out, searching, none left);
-- allowed once it's closed (decided by Anghelo, 29 November). At 18:00: B
-- already plays at 12:00 that day (block 3).
do $$
declare
  bk uuid := tests.s20c7_booking('18:00');
  st text;
begin
  perform tests.s20c7_reset();
  assert tests.s20c7_set(tests.s20c7('cap_a'), bk, tests.s20c7('a1')) is null, 'set before the search';
  perform tests.act_as(tests.s20c7('cap_a'));
  perform public.request_opponent(bk);
  perform tests.act_as_postgres();
  assert (tests.s20c_request(bk)).status = 'offered' and (tests.s20c_offer(bk)).status = 'open', 'an offer is out';
  assert tests.s20c7_set(tests.s20c7('cap_a'), bk, tests.s20c7('a2')) = 'opponent_search_open', 'offer out: refused';
  assert tests.s20c7_side_a(bk) = tests.s20c7('a1'), 'still A1';

  foreach st in array array['searching', 'exhausted'] loop
    update public.opponent_requests set status = st where booking_id = bk;
    assert tests.s20c7_set(tests.s20c7('cap_a'), bk, tests.s20c7('a2')) = 'opponent_search_open',
      format('%s: refused', st);
  end loop;

  update public.opponent_requests set status = 'closed', closed_reason = 'test' where booking_id = bk;
  perform tests.s20c7_reset();
  assert tests.s20c7_set(tests.s20c7('cap_a'), bk, tests.s20c7('a2')) is null, 'closed: allowed';
  assert tests.s20c7_side_a(bk) = tests.s20c7('a2'), 'side a is A2';
end $$;

-- 5. Age checks come first.
do $$
declare
  young uuid := tests.create_user('s20c7-young@futty.test');
  no_dob uuid := tests.create_user('s20c7-nodob@futty.test', '{"date_of_birth": null}');
begin
  update public.profiles
  set date_of_birth = ((now() at time zone 'Asia/Nicosia')::date - make_interval(years => 13))::date
  where id = young;
  assert tests.s20c7_set(young, gen_random_uuid(), gen_random_uuid()) = 'too_young', 'under 14';
  assert tests.s20c7_set(no_dob, gen_random_uuid(), gen_random_uuid()) = 'needs_dob', 'no date of birth';
end $$;

-- 6. Security: signed in only, search_path pinned, the helper stays internal.
do $$
declare
  f oid := 'public.set_my_side_a_team(uuid, uuid)'::regprocedure;
begin
  assert has_function_privilege('authenticated', f, 'execute'), 'authenticated can call it';
  assert not has_function_privilege('anon', f, 'execute'), 'anon can''t';
  assert (select prosecdef from pg_proc where oid = f), 'security definer';
  assert (select proconfig from pg_proc where oid = f) = array['search_path=""'], 'search_path pinned';
  assert not has_function_privilege('authenticated', 'public.set_booking_side_a_team(uuid, uuid, uuid)'::regprocedure, 'execute'),
    'set_booking_side_a_team stays service_role only';
end $$;

rollback;
