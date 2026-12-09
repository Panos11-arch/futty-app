-- S20C (9): server follow-up 2 (decided by Panos, 29 November).
--   1. accept_opposition, accept_opposition_post and publish_booking check
--      the caller's age right after not_authenticated (assert_age_ok), as
--      invite_opposition does: under 14 → too_young, no date of birth →
--      needs_dob. Nothing else changes.
--   2. stop_looking: an open offer closed with 'stopped' tells side B's
--      captain(s) (opponent_search_stopped, not always sent): "Offer closed",
--      "<side A team> stopped looking for an opponent.", with offerId and
--      bookingId. Nobody is told when no offer was out.
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

create temporary table s20c9 (k text primary key, v uuid) on commit drop;
grant all on s20c9 to authenticated, anon, service_role;
create function tests.s20c9(p_key text) returns uuid language sql stable as $$ select v from s20c9 where k = p_key $$;

-- cap_a captains A1 (6.0). B (6.2) has two captains and a player. Both
-- looking for games. An adult, a 13-year-old and a player with no date of birth.
do $$
declare
  cap_a uuid := tests.create_user('s20c9-a@futty.test');
  cap_b uuid := tests.create_user('s20c9-b@futty.test');
  cap_b2 uuid := tests.create_user('s20c9-b2@futty.test');
  player_b uuid := tests.create_user('s20c9-pb@futty.test');
  adult uuid := tests.create_user('s20c9-adult@futty.test');
  young uuid := tests.create_user('s20c9-young@futty.test');
  no_dob uuid := tests.create_user('s20c9-nodob@futty.test', '{"date_of_birth": null}');
  a1 uuid := tests.s20c_team('S20c9 A1', cap_a, array[6.0], 'Limassol');
  b uuid := tests.s20c_team('S20c9 B', cap_b, array[6.2], 'Limassol');
begin
  perform tests.join_team(b, cap_b2, 'captain');
  perform tests.set_level(cap_b2, 6.2);
  perform tests.join_team(b, player_b, 'player');
  perform tests.set_level(player_b, 6.2);
  perform tests.s20c_looking(b);
  update public.profiles
  set date_of_birth = ((now() at time zone 'Asia/Nicosia')::date - make_interval(years => 13))::date
  where id = young;
  insert into s20c9 values ('cap_a', cap_a), ('cap_b', cap_b), ('cap_b2', cap_b2), ('player_b', player_b),
    ('adult', adult), ('young', young), ('no_dob', no_dob), ('a1', a1), ('b', b);
end $$;

-- ---- 1. Age checks -------------------------------------------------------------------------

do $$
declare
  calls text[] := array[
    format('select public.accept_opposition(%L, %L)', gen_random_uuid(), 'pay_all'),
    format('select public.accept_opposition_post(%L, %L)', gen_random_uuid(), 'pay_all'),
    format('select public.publish_booking(%L, %L)', gen_random_uuid(), 'opposition'),
    format('select public.publish_booking(%L, %L)', gen_random_uuid(), 'players')];
  -- An adult gets the same refusal as before: the age check passes him.
  adult_errors text[] := array['not_invited', 'post_not_found', 'not_found', 'not_found'];
  i integer;
begin
  for i in 1 .. cardinality(calls) loop
    assert tests.error_as(tests.s20c9('young'), calls[i]) = 'too_young', format('%s: under 14', calls[i]);
    assert tests.error_as(tests.s20c9('no_dob'), calls[i]) = 'needs_dob', format('%s: no date of birth', calls[i]);
    assert tests.error_as(tests.s20c9('adult'), calls[i]) = adult_errors[i],
      format('%s: an adult, got %s', calls[i], tests.error_as(tests.s20c9('adult'), calls[i]));
  end loop;
end $$;

-- Signed out is still not_authenticated (checked before the age).
do $$
declare
  f text;
begin
  foreach f in array array['public.accept_opposition(uuid, text, boolean)', 'public.accept_opposition_post(uuid, text, boolean)',
                           'public.publish_booking(uuid, text)'] loop
    -- The age check right after not_authenticated, before anything is read.
    declare
      def text := pg_get_functiondef(f::regprocedure);
    begin
      assert strpos(def, 'raise exception ''not_authenticated''') > 0
         and strpos(def, 'raise exception ''not_authenticated''') < strpos(def, 'perform public.assert_age_ok()'),
        format('%s: not_authenticated first', f);
      assert strpos(def, 'perform public.assert_age_ok()') < strpos(def, 'select * into'),
        format('%s: the age check before anything is read', f);
      assert (select prosecdef from pg_proc where oid = f::regprocedure), format('%s: security definer', f);
      assert (select proconfig from pg_proc where oid = f::regprocedure) = array['search_path=""'], format('%s: search_path', f);
      assert has_function_privilege('authenticated', f::regprocedure, 'execute')
         and not has_function_privilege('anon', f::regprocedure, 'execute'), format('%s: grants unchanged', f);
    end;
  end loop;
end $$;

-- A real accept still works for an adult: side B's captain accepts an
-- invite from side A (the normal case).
do $$
declare
  bk uuid := tests.s20c_booking(tests.s20c9('cap_a'), tests.s20c9('a1'), tests.s20c_venue('Limassol'), p_start => '09:00');
  inv uuid;
  r jsonb;
begin
  perform tests.act_as(tests.s20c9('cap_a'));
  perform public.invite_opposition(bk, '{}', array[tests.s20c9('b')], tests.s20c9('a1'));
  perform tests.act_as_postgres();
  select id into inv from public.booking_opposition_invites where booking_id = bk and invited_team_id = tests.s20c9('b');
  perform tests.act_as(tests.s20c9('cap_b'));
  r := public.accept_opposition(inv, 'pay_all');
  perform tests.act_as_postgres();
  assert r ->> 'side' = 'b', format('side B accepted, got %s', r);
end $$;

-- ---- 2. stop_looking tells side B's captains -----------------------------------------------

-- An offer out (A1 v B): both of B's captains are told once; B's player and
-- side A's captain aren't.
do $$
declare
  bk uuid := tests.s20c_booking(tests.s20c9('cap_a'), tests.s20c9('a1'), tests.s20c_venue('Limassol'), p_start => '10:00');
  o public.opponent_offers;
  n public.notifications;
  cap uuid;
begin
  perform tests.act_as(tests.s20c9('cap_a'));
  perform public.request_opponent(bk);
  perform tests.act_as_postgres();
  o := tests.s20c_offer(bk);
  assert o.status = 'open' and o.team_b_id = tests.s20c9('b'), 'an offer to B is out';

  perform tests.act_as(tests.s20c9('cap_a'));
  perform public.stop_looking(bk);
  perform tests.act_as_postgres();

  foreach cap in array array[tests.s20c9('cap_b'), tests.s20c9('cap_b2')] loop
    assert tests.notified(cap, 'opponent_search_stopped') = 1, 'each of B''s captains is told once';
    n := tests.last_notification(cap, 'opponent_search_stopped');
    assert n.title = 'Offer closed', format('title, got %s', n.title);
    assert n.body = 'S20c9 A1 stopped looking for an opponent.', format('body, got %s', n.body);
    assert n.data ->> 'offerId' = o.id::text and n.data ->> 'bookingId' = bk::text, format('data, got %s', n.data);
    assert n.data ->> 'words' = 'values' and n.data ->> 'team' = 'S20c9 A1', format('N4c-1d: the values, got %s', n.data);
  end loop;
  assert tests.notified(tests.s20c9('player_b'), 'opponent_search_stopped') = 0, 'B''s player isn''t told';
  assert tests.notified(tests.s20c9('cap_a'), 'opponent_search_stopped') = 0, 'side A''s captain isn''t told';
end $$;

-- No offer out (searching, none left): nobody is told.
do $$
declare
  bk uuid := tests.s20c_booking(tests.s20c9('cap_a'), tests.s20c9('a1'), tests.s20c_venue('Limassol'), p_start => '11:00');
  st text;
  before_b integer := tests.notified(tests.s20c9('cap_b'), 'opponent_search_stopped');
begin
  foreach st in array array['searching', 'exhausted'] loop
    delete from public.opponent_offer_locks;
    update public.opponent_offers set status = 'closed', closed_reason = 'test' where status in ('open', 'agreed');
    perform tests.act_as(tests.s20c9('cap_a'));
    perform public.request_opponent(bk);
    perform tests.act_as_postgres();
    delete from public.opponent_offer_locks;
    update public.opponent_offers set status = 'closed', closed_reason = 'test' where status in ('open', 'agreed');
    update public.opponent_requests set status = st, closed_reason = null where booking_id = bk;
    assert tests.error_as(tests.s20c9('cap_a'), format('select public.stop_looking(%L)', bk)) is null, format('%s: stopped', st);
  end loop;
  assert tests.notified(tests.s20c9('cap_b'), 'opponent_search_stopped') = before_b, 'nobody is told';
  assert not exists (select 1 from public.notifications where type = 'opponent_search_stopped'
                     and data ->> 'bookingId' = bk::text), 'no notification for this booking';
end $$;

-- The type: switchable, not always sent.
do $$
begin
  assert exists (select 1 from public.notification_types where type = 'opponent_search_stopped' and not always_sent),
    'opponent_search_stopped exists and is switchable';
end $$;

rollback;
