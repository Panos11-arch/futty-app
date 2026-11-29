-- S20C (5): security (20261129200000_match_s20c_opponent_matching.sql).
--   * RLS on every new table; writes only through the functions; the locks
--     table is never readable from the app.
--   * Internal functions are service_role only, accept_opposition_internal
--     included; its old 4-argument overload is gone and the callers resolve
--     to the new one.
--   * search_path pinned on every new security definer function.
--   * The booking_sides triggers never make an opposition accept fail.
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

-- 1. RLS on, and the app can't write.
do $$
declare
  v_missing text;
  u uuid := tests.create_user('s20c5-u@futty.test');
  t uuid := tests.s20c_team('S20c5 T', u, array[6.0]);
begin
  select string_agg(c.relname, ', ') into v_missing
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and c.relname in ('team_looking_for_games', 'city_centres', 'opponent_requests', 'opponent_offers', 'opponent_offer_locks')
    and not c.relrowsecurity;
  assert v_missing is null, format('RLS off on %s', v_missing);

  perform tests.act_as(u);
  assert (select count(*) from public.city_centres) = 4, 'the four city centres are readable';
  assert tests.error_of('insert into public.city_centres values (''X'', 0, 0)') like 'permission denied%', 'not writable';
  assert tests.error_of('select count(*) from public.opponent_offer_locks') like 'permission denied%', 'locks unreadable';
  assert tests.error_of(format('insert into public.opponent_requests (booking_id, requested_by) values (%L, %L)',
                               gen_random_uuid(), u)) like 'permission denied%', 'requests not writable';
  assert tests.error_of(format('update public.opponent_offers set status = ''agreed'' where team_b_id = %L', t))
    like 'permission denied%', 'offers not writable';
  perform tests.act_as_anon();
  assert tests.error_of('select count(*) from public.opponent_offers') like 'permission denied%', 'anon reads no offers';
  assert tests.error_of('select count(*) from public.team_looking_for_games') like 'permission denied%', 'nor settings';
  perform tests.act_as_postgres();
end $$;

-- 2. Internal functions: service_role only. The old accept_opposition_internal
-- overload is gone.
do $$
declare
  u uuid := tests.create_user('s20c5-int@futty.test');
  fn text;
begin
  assert to_regprocedure('public.accept_opposition_internal(uuid, uuid, text, boolean)') is null, 'the old overload is dropped';
  assert to_regprocedure('public.accept_opposition_internal(uuid, uuid, text, boolean, uuid)') is not null, 'the new one';
  assert (select count(*) from pg_proc where proname = 'accept_opposition_internal'
          and pronamespace = 'public'::regnamespace) = 1, 'exactly one';

  foreach fn in array array[
    'public.accept_opposition_internal(uuid, uuid, text, boolean, uuid)',
    'public.opponent_candidates(uuid, integer)',
    'public.opponent_offer_next(uuid)',
    'public.opponent_lapse_side_b(uuid)',
    'public.opponent_matching_tick()',
    'public.opponent_free_locks(uuid)',
    'public.opponent_team_captains(uuid)',
    'public.team_is_youth(uuid)',
    'public.opponent_deadline(public.venue_bookings)',
    'public.match_jobs_tick()'
  ] loop
    assert not has_function_privilege('authenticated', fn, 'execute'), format('%s: not for authenticated', fn);
    assert not has_function_privilege('anon', fn, 'execute'), format('%s: not for anon', fn);
    assert has_function_privilege('service_role', fn, 'execute'), format('%s: service_role', fn);
  end loop;

  perform tests.act_as(u);
  assert tests.error_of(format('select public.accept_opposition_internal(%L, null, ''pay_all'', false, %L)', gen_random_uuid(), u))
    like 'permission denied%', 'authenticated can''t call accept_opposition_internal';
  assert tests.error_of(format('select public.accept_opposition_internal(%L, null, ''pay_all'')', gen_random_uuid()))
    like 'permission denied%', 'nor with the defaults';
  assert tests.error_of('select public.opponent_matching_tick()') like 'permission denied%', 'nor run the job';
  perform tests.act_as_postgres();

  foreach fn in array array[
    'public.team_level(uuid, text)',
    'public.set_looking_for_games(uuid, boolean, text[], text[], uuid[], integer[], time, time)',
    'public.request_opponent(uuid)',
    'public.widen_opponent_search(uuid)',
    'public.opponent_request_status(uuid)',
    'public.answer_opponent_offer(uuid, boolean, text, boolean)',
    'public.opponent_offer_detail(uuid)',
    'public.my_open_opponent_offers()',
    'public.browse_looking_teams(text, text, integer, numeric, numeric)',
    'public.accept_opposition(uuid, text, boolean)',
    'public.accept_opposition_post(uuid, text, boolean)'
  ] loop
    assert has_function_privilege('authenticated', fn, 'execute'), format('%s: signed in', fn);
    assert not has_function_privilege('anon', fn, 'execute'), format('%s: not signed out', fn);
  end loop;
end $$;

-- 3. search_path pinned on every new security definer function.
do $$
declare
  v_missing text;
begin
  select string_agg(p.proname, ', ') into v_missing
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prosecdef
    and (p.proname like 'opponent%' or p.proname in ('team_level', 'set_looking_for_games', 'request_opponent',
         'widen_opponent_search', 'answer_opponent_offer', 'my_open_opponent_offers', 'browse_looking_teams',
         'accept_opposition_internal', 'team_is_youth'))
    and not coalesce('search_path=""' = any (p.proconfig), false);
  assert v_missing is null, format('security definer without search_path = '''': %s', v_missing);
end $$;

-- 4. The triggers never raise: even if closing the offers fails, accepting
-- the opposition invite goes through.
do $$
declare
  cap_a uuid := tests.create_user('s20c5-a@futty.test');
  cap_b uuid := tests.create_user('s20c5-b@futty.test');
  cap_c uuid := tests.create_user('s20c5-c@futty.test');
  a uuid := tests.s20c_team('S20c5 A', cap_a, array[6.0]);
  b uuid := tests.s20c_team('S20c5 B', cap_b, array[6.0]);
  c uuid := tests.s20c_team('S20c5 C', cap_c, array[6.0]);
  bk uuid := tests.s20c_booking(cap_a, a, tests.s20c_venue());
  v_invite uuid;
begin
  perform tests.s20c_looking(b);
  perform tests.act_as(cap_a);
  perform public.request_opponent(bk);
  perform public.invite_opposition(bk, '{}', array[c], a);
  perform tests.act_as_postgres();
  -- Break the trigger's helper (rolled back with the test).
  create or replace function public.opponent_free_locks(p_offer_id uuid)
  returns void language plpgsql security definer set search_path = '' as $f$ begin raise exception 'broken'; end $f$;

  perform tests.act_as(cap_c);
  select invite_id into v_invite from public.my_opposition_invites() where booking_id = bk;
  assert tests.error_of(format('select public.accept_opposition(%L, ''pay_all'')', v_invite)) is null,
    'the accept goes through';
  perform tests.act_as_postgres();
  assert (select captain_id from public.booking_sides where booking_id = bk and side = 'b') = cap_c, 'C is side B';
end $$;

rollback;
