-- S20C (6): changes after Panos's review of #281
-- (20261129200000_match_s20c_opponent_matching.sql).
--   A. One lock order everywhere: the booking, then the search, then the
--      offer, then the team locks. The trigger path (a direct accept, a lapse,
--      a cancel) and the offer path run on the same booking without error.
--   B. An error in opponent_matching_tick only raises a warning; the other
--      match jobs still run.
--   C. Age checks (A1, A2): a locked under-14 player and a player with no date
--      of birth can't use the four captain calls.
--   Decision 1 (Panos, 29 November): automatic matching keeps youth and adult
--      teams apart. A team is youth if anyone on its roster is under 18 on
--      today's Cyprus date.
--   Decision 2 (Panos, 29 November): a player with no level counts as 4.0 and
--      the team level is provisional.
begin;
-- N4c-1e2: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

update public.booking_v2_settings set half_pitch_enabled = true;

-- p_profile's date of birth, p_years years (and p_days days) before today's
-- Cyprus date.
create function tests.s20c6_dob(p_profile uuid, p_years integer, p_days integer default 0)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles
  set date_of_birth = ((now() at time zone 'Asia/Nicosia')::date - make_interval(years => p_years))::date + p_days
  where id = p_profile;
$$;

-- Whether p_team is a candidate for p_booking (band ±1).
create function tests.s20c6_candidate(p_booking uuid, p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.opponent_candidates(p_booking, 1) c where c.candidate_team_id = p_team);
$$;

-- ---- A. Lock order ------------------------------------------------------------------------

-- 1. The trigger path and the offer path on one booking: an offer is out, a
-- direct invite takes side B (the side B trigger), side B lapses (the delete
-- trigger) and the search resumes, both captains accept the new offer, side
-- B cancels (the delete trigger again), and the job runs. No step raises.
do $$
declare
  cap_a uuid := tests.create_user('s20c6a-a@futty.test');
  cap_b uuid := tests.create_user('s20c6a-b@futty.test');
  cap_c uuid := tests.create_user('s20c6a-c@futty.test');
  cap_d uuid := tests.create_user('s20c6a-d@futty.test');
  a uuid := tests.s20c_team('S20c6a A', cap_a, array[6.0]);
  b uuid := tests.s20c_team('S20c6a B', cap_b, array[6.2]);
  c uuid := tests.s20c_team('S20c6a C', cap_c, array[6.5]);
  d uuid := tests.s20c_team('S20c6a D', cap_d, array[6.3]);
  bk uuid := tests.s20c_booking(cap_a, a, tests.s20c_venue());
  o public.opponent_offers;
  v_invite uuid;
begin
  perform tests.s20c_looking(b);
  perform tests.s20c_looking(d);
  perform tests.act_as(cap_a);
  perform public.request_opponent(bk);
  perform public.invite_opposition(bk, '{}', array[c], a);
  perform tests.act_as_postgres();
  o := tests.s20c_offer(bk);
  assert o.team_b_id = b and o.status = 'open', 'B is offered';

  -- The trigger path: C accepts the direct invite.
  perform tests.act_as(cap_c);
  select invite_id into v_invite from public.my_opposition_invites() where booking_id = bk;
  assert tests.error_of(format('select public.accept_opposition(%L, ''pay_all'')', v_invite)) is null, 'C accepts';
  perform tests.act_as_postgres();
  assert (select status from public.opponent_offers where id = o.id) = 'closed', 'B''s offer closed';
  -- The offer path on the same booking: a clean refusal.
  assert tests.s20c_answer(cap_b, o.id, true) = 'opposition_found', 'B is told: opposition found';

  -- The delete trigger: C lapses; the search resumes with D.
  update public.booking_sides set accepted_at = now() - interval '16 minutes' where booking_id = bk and side = 'b';
  perform public.booking_side_b_lapse_due();
  o := tests.s20c_offer(bk);
  assert o.team_b_id = d and o.status = 'open', 'D is offered';

  -- The offer path: both accept, side B joins through the trigger.
  assert tests.s20c_answer(cap_d, o.id, true) is null, 'D accepts';
  assert tests.s20c_answer(cap_a, o.id, true) is null, 'A accepts';
  assert (select status from public.opponent_offers where id = o.id) = 'agreed', 'agreed';
  assert (select team_id from public.booking_sides where booking_id = bk and side = 'b') = d, 'D is side B';

  -- The job on the same booking, then side B cancels (the delete trigger)
  -- and the job runs again.
  assert tests.error_of('select public.opponent_matching_tick()') is null, 'the job runs';
  assert tests.error_of(format('select public.booking_side_left(%L, %L)', bk, cap_d)) is null, 'D cancels';
  assert (select status from public.opponent_offers where id = o.id) = 'lapsed', 'the agreed offer lapsed';
  assert tests.error_of('select public.opponent_matching_tick()') is null, 'the job runs again';
end $$;

-- 2. The order in each function's code: the booking is locked before the
-- search, and the search before the offers. Each marker must be there.
create function tests.s20c6_before(p_fn text, p_first text, p_then text)
returns boolean
language plpgsql
stable
as $$
declare
  def text := pg_get_functiondef(p_fn::regprocedure);
begin
  return strpos(def, p_first) > 0 and strpos(def, p_then) > 0 and strpos(def, p_first) < strpos(def, p_then);
end;
$$;

do $$
begin
  assert tests.s20c6_before('public.opponent_offer_next(uuid)',
    'from public.venue_bookings where id = v_booking_id for update',
    'from public.opponent_requests where id = p_request_id for update'),
    'opponent_offer_next: the booking, then the search';
  assert tests.s20c6_before('public.answer_opponent_offer(uuid, boolean, text, boolean)',
    'from public.venue_bookings where id = v_offer.booking_id for update',
    'from public.opponent_requests where id = v_offer.request_id for update')
     and tests.s20c6_before('public.answer_opponent_offer(uuid, boolean, text, boolean)',
    'from public.opponent_requests where id = v_offer.request_id for update',
    'from public.opponent_offers where id = p_offer_id for update'),
    'answer_opponent_offer: the booking, the search, the offer';
  assert tests.s20c6_before('public.widen_opponent_search(uuid)',
    'from public.venue_bookings where id = p_booking_id for update',
    'update public.opponent_requests'),
    'widen_opponent_search: the booking, then the search';
  assert tests.s20c6_before('public.opponent_on_side_removed()',
    'from public.opponent_requests where booking_id = old.booking_id for update',
    'update public.opponent_offers'),
    'opponent_on_side_removed: the search, then the offers';
  assert tests.s20c6_before('public.opponent_matching_tick()',
    'for update skip locked',
    'update public.opponent_offers'),
    'the job locks the booking first and never waits on one';
end $$;

-- ---- B. match_jobs_tick survives an opponent matching error -------------------------------

do $$
declare
  m uuid := tests.form_match(now() - interval '2 hours', 'scheduled');
  r jsonb;
begin
  -- Rolled back with the test.
  create or replace function public.opponent_matching_tick()
  returns jsonb language plpgsql security definer set search_path = '' as $f$ begin raise exception 'boom'; end $f$;

  perform tests.act_as_service_role();
  r := public.match_jobs_tick();
  perform tests.act_as_postgres();
  assert (select status from public.matches where id = m) = 'played', 'the other jobs still ran';
  assert r ? 'played' and r ? 'power_ranking' and r ? 'opponent_matching', format('every key is there: %s', r);
  assert r -> 'opponent_matching' ->> 'error' = 'boom', format('the error is reported: %s', r -> 'opponent_matching');
end $$;

-- ---- C. Age checks on the captain calls ---------------------------------------------------

-- A locked under-14 player and a player with no date of birth are refused
-- before anything else is checked.
do $$
declare
  young uuid := tests.create_user('s20c6c-young@futty.test');
  no_dob uuid := tests.create_user('s20c6c-nodob@futty.test', '{"date_of_birth": null}');
  who uuid;
  expected text;
  sql text;
begin
  perform tests.s20c6_dob(young, 13);
  foreach who in array array[young, no_dob] loop
    expected := case when who = young then 'too_young' else 'needs_dob' end;
    perform tests.act_as(who);
    foreach sql in array array[
      format('select public.set_looking_for_games(%L, true, array[''5-a-side''], ''{}'', ''{}'', array[1])', gen_random_uuid()),
      format('select public.request_opponent(%L)', gen_random_uuid()),
      format('select public.widen_opponent_search(%L)', gen_random_uuid()),
      format('select public.answer_opponent_offer(%L, true, ''pay_all'')', gen_random_uuid())
    ] loop
      assert tests.error_of(sql) = expected, format('%s: %s, got %s', sql, expected, tests.error_of(sql));
    end loop;
    perform tests.act_as_postgres();
  end loop;
end $$;

-- ---- Decision 1. Youth and adult teams apart ----------------------------------------------

do $$
declare
  cap_a uuid := tests.create_user('s20c6y-a@futty.test');
  cap_y uuid := tests.create_user('s20c6y-y@futty.test');
  cap_y2 uuid := tests.create_user('s20c6y-y2@futty.test');
  cap_z uuid := tests.create_user('s20c6y-z@futty.test');
  cap_w uuid := tests.create_user('s20c6y-w@futty.test');
  a uuid := tests.s20c_team('S20c6y Adults A', cap_a, array[6.0]);
  y uuid := tests.s20c_team('S20c6y Youth Y', cap_y, array[6.0]);
  y2 uuid := tests.s20c_team('S20c6y Youth Y2', cap_y2, array[6.0]);
  z uuid := tests.s20c_team('S20c6y Adults Z', cap_z, array[6.0]);
  w uuid := tests.s20c_team('S20c6y W', cap_w, array[6.0]);
  kid uuid := tests.create_user('s20c6y-kid@futty.test');
  birthday uuid := tests.create_user('s20c6y-bday@futty.test');
  bk_a uuid;
  bk_y uuid;
  o public.opponent_offers;
begin
  -- Y: an adult captain and one 16-year-old: youth. Y2: a 17-year-old captain.
  perform tests.join_team(y, kid, 'player');
  perform tests.s20c6_dob(kid, 16);
  perform tests.s20c6_dob(cap_y2, 17);
  -- W: one player turns 18 today.
  perform tests.join_team(w, birthday, 'player');
  perform tests.s20c6_dob(birthday, 18);
  perform tests.s20c_looking(a);
  perform tests.s20c_looking(y);
  perform tests.s20c_looking(y2);
  perform tests.s20c_looking(z);
  perform tests.s20c_looking(w);

  assert public.team_is_youth(y) and public.team_is_youth(y2), 'Y and Y2 are youth';
  assert not public.team_is_youth(a) and not public.team_is_youth(z), 'A and Z are adult';
  assert not public.team_is_youth(w), '18 today: adult from today';

  -- An adult booking: adults only.
  bk_a := tests.s20c_booking(cap_a, a, tests.s20c_venue(), p_start => '10:00');
  assert tests.s20c6_candidate(bk_a, z), 'adult v adult';
  assert tests.s20c6_candidate(bk_a, w), 'adult v a team whose player turned 18 today';
  assert not tests.s20c6_candidate(bk_a, y), 'adult v youth: never';
  assert not tests.s20c6_candidate(bk_a, y2), 'adult v youth (a minor captain): never';

  -- A youth booking: youth only.
  bk_y := tests.s20c_booking(cap_y, y, tests.s20c_venue(), p_start => '14:00');
  assert tests.s20c6_candidate(bk_y, y2), 'youth v youth';
  assert not tests.s20c6_candidate(bk_y, a) and not tests.s20c6_candidate(bk_y, z), 'youth v adult: never';
  assert not tests.s20c6_candidate(bk_y, w), 'W is adult';

  -- The day before his 18th birthday W is youth.
  perform tests.s20c6_dob(birthday, 18, 1);
  assert public.team_is_youth(w), '17 until tomorrow: youth';
  assert tests.s20c6_candidate(bk_y, w) and not tests.s20c6_candidate(bk_a, w), 'W plays youth until then';

  -- End to end: Y's search offers Y2 or W, never an adult team.
  perform tests.act_as(cap_y);
  perform public.request_opponent(bk_y);
  perform tests.act_as_postgres();
  o := tests.s20c_offer(bk_y);
  assert o.team_b_id in (y2, w), 'a youth team is offered';
  assert not exists (select 1 from public.opponent_offers where booking_id = bk_y and team_b_id in (a, z)), 'no adult offer';

  -- The roster is team_members (as in S20A): a pending team invite
  -- (public.invites, kind 'team') doesn't count until it's accepted.
  insert into public.invites (kind, team_id, team_role, invited_profile_id, invited_by)
  values ('team', z, 'player', kid, cap_z);
  assert not public.team_is_youth(z), 'a minor''s pending invite leaves Z adult';
end $$;

-- A roster member with no date of birth makes the team youth, as ads treat
-- no date of birth as under age (decided by Panos and Dimitris, 29
-- November). A deleted account on the roster doesn't count.
do $$
declare
  cap_a uuid := tests.create_user('s20c6n-a@futty.test');
  cap_y uuid := tests.create_user('s20c6n-y@futty.test');
  cap_n uuid := tests.create_user('s20c6n-n@futty.test');
  cap_d uuid := tests.create_user('s20c6n-d@futty.test');
  a uuid := tests.s20c_team('S20c6n Adults A', cap_a, array[6.0]);
  y uuid := tests.s20c_team('S20c6n Youth Y', cap_y, array[6.0]);
  n uuid := tests.s20c_team('S20c6n No DOB N', cap_n, array[6.0]);
  d uuid := tests.s20c_team('S20c6n Deleted D', cap_d, array[6.0]);
  no_dob uuid := tests.create_user('s20c6n-nodob@futty.test', '{"date_of_birth": null}');
  gone uuid := tests.create_user('s20c6n-gone@futty.test', '{"date_of_birth": null}');
  bk_a uuid;
  bk_y uuid;
begin
  -- N: an adult captain and a member with no date of birth.
  perform tests.join_team(n, no_dob, 'player');
  -- D: an adult captain and a deleted member whose date of birth was cleared.
  perform tests.join_team(d, gone, 'player');
  update auth.users set deleted_at = now() where id = gone;
  perform tests.s20c6_dob(cap_y, 16);
  perform tests.s20c_looking(a);
  perform tests.s20c_looking(y);
  perform tests.s20c_looking(n);
  perform tests.s20c_looking(d);

  assert public.team_is_youth(n), 'an adult and a member with no date of birth: youth';
  assert not public.team_is_youth(a), 'an all-adult team is still adult';
  assert not public.team_is_youth(d), 'a deleted member doesn''t make the team youth';

  bk_a := tests.s20c_booking(cap_a, a, tests.s20c_venue(), p_start => '10:00');
  assert not tests.s20c6_candidate(bk_a, n), 'N is never offered to an adult team';
  assert tests.s20c6_candidate(bk_a, d), 'D plays adults';

  bk_y := tests.s20c_booking(cap_y, y, tests.s20c_venue(), p_start => '14:00');
  assert tests.s20c6_candidate(bk_y, n), 'N plays youth';
  assert not tests.s20c6_candidate(bk_y, d), 'D is not offered to a youth team';
end $$;

-- ---- Decision 2. No level counts as 4.0, provisional --------------------------------------

do $$
declare
  cap_n uuid := tests.create_user('s20c6l-n@futty.test');
  cap_m uuid := tests.create_user('s20c6l-m@futty.test');
  cap_r uuid := tests.create_user('s20c6l-r@futty.test');
  n uuid := tests.create_team('S20c6l No levels');
  m4 uuid := tests.s20c_team('S20c6l 4.5', cap_m, array[4.5]);
  r_team uuid := tests.s20c_team('S20c6l Regulars', cap_r, array[6.0]);
  opp uuid := tests.create_team('S20c6l Opp');
  p_none uuid := tests.create_user('s20c6l-none@futty.test');
  bk uuid;
  lv record;
  mt uuid;
  i integer;
begin
  -- Nobody on the team has a level: 4.0, provisional.
  perform tests.join_team(n, cap_n, 'captain');
  perform tests.join_team(n, tests.create_user('s20c6l-n2@futty.test'), 'player');
  select * into lv from public.team_level(n, '5-a-side');
  assert lv.level = 4.0 and lv.provisional, format('no levels -> 4.0 provisional, got %s %s', lv.level, lv.provisional);

  -- And it gets candidates (4.5 is within ±1).
  perform tests.s20c_looking(m4);
  bk := tests.s20c_booking(cap_n, n, tests.s20c_venue());
  assert tests.s20c6_candidate(bk, m4), 'a team with no levels gets candidates';

  -- 5+ matches, but one regular has no level: 4.0 for him, provisional.
  perform tests.join_team(r_team, p_none, 'player');
  for i in 1 .. 5 loop
    mt := tests.form_match(now() - make_interval(days => 10 - i), 'confirmed', 1, 0, r_team, opp);
    perform tests.form_player(mt, cap_r, 'a', true, true);
    perform tests.form_player(mt, p_none, 'a', true, true);
  end loop;
  select * into lv from public.team_level(r_team, '5-a-side');
  assert lv.level = 5.0 and lv.provisional, format('6.0 and 4.0 -> 5.0 provisional, got %s %s', lv.level, lv.provisional);
  -- Once he has a level, it isn't provisional.
  perform tests.set_level(p_none, 7.0);
  select * into lv from public.team_level(r_team, '5-a-side');
  assert lv.level = 6.5 and not lv.provisional, format('6.0 and 7.0 -> 6.5, got %s %s', lv.level, lv.provisional);
end $$;

rollback;
