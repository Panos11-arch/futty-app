-- N2: security for venue player requests (CLAUDE.md working rule 4), the
-- venue's "We offer players" switch, and the staff list of open requests.
--   venue_player_requests has RLS and no direct access for the app; every
--   function is security definer with search_path = ''; the app calls only
--   the request, cancel, read, list and switch functions; the helpers are
--   service_role only; anon can call nothing.
begin;

do $$
declare
  v_fn text;
begin
  assert (select relrowsecurity from pg_class where oid = 'public.venue_player_requests'::regclass), 'RLS is on';
  assert not has_table_privilege('authenticated', 'public.venue_player_requests', 'select'), 'authenticated can''t read';
  assert not has_table_privilege('authenticated', 'public.venue_player_requests', 'insert'), 'authenticated can''t insert';
  assert not has_table_privilege('authenticated', 'public.venue_player_requests', 'update'), 'authenticated can''t update';
  assert not has_table_privilege('anon', 'public.venue_player_requests', 'select'), 'anon can''t read';
  assert not has_column_privilege('authenticated', 'public.venues', 'offers_venue_players', 'update'),
    'the app can''t set the switch directly';

  foreach v_fn in array array[
    'public.set_venue_offers_players(uuid, boolean)', 'public.request_venue_player(uuid, integer)',
    'public.cancel_venue_player_request(uuid)', 'public.booking_venue_player_request(uuid)',
    'public.venue_open_player_requests(uuid)', 'public.offer_venue_player(uuid, text)',
    'public.answer_venue_player(uuid, boolean)', 'public.venue_player_accept_internal(uuid)',
    'public.booking_venue_player_room(uuid)', 'public.venue_player_request_refusal(public.venue_bookings)',
    'public.venue_player_request_json(public.venue_player_requests)'
  ] loop
    assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = v_fn::regprocedure),
      format('%s is security definer with search_path = ''''', v_fn);
    assert not has_function_privilege('anon', v_fn, 'execute'), format('anon can''t run %s', v_fn);
  end loop;

  foreach v_fn in array array[
    'public.set_venue_offers_players(uuid, boolean)', 'public.request_venue_player(uuid, integer)',
    'public.cancel_venue_player_request(uuid)', 'public.booking_venue_player_request(uuid)',
    'public.venue_open_player_requests(uuid)', 'public.offer_venue_player(uuid, text)',
    'public.answer_venue_player(uuid, boolean)'
  ] loop
    assert has_function_privilege('authenticated', v_fn, 'execute'), format('the app calls %s', v_fn);
  end loop;

  foreach v_fn in array array[
    'public.venue_player_accept_internal(uuid)', 'public.booking_venue_player_room(uuid)',
    'public.venue_player_request_refusal(public.venue_bookings)',
    'public.venue_player_request_json(public.venue_player_requests)'
  ] loop
    assert not has_function_privilege('authenticated', v_fn, 'execute'), format('%s is internal', v_fn);
    assert has_function_privilege('service_role', v_fn, 'execute'), format('service_role runs %s', v_fn);
  end loop;
end $$;

-- The switch: off by default; only the venue's staff turn it on or off.
do $$
declare
  v_owner uuid := tests.create_user('rqs-switch-owner@futty.test');
  v_other uuid := tests.create_user('rqs-switch-other@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_theirs uuid := tests.create_venue(p_owner => v_other, p_pitches => 1);
begin
  assert not (select offers_venue_players from public.venues where id = v_venue), 'off until turned on';

  assert tests.error_as(v_owner, format('select public.set_venue_offers_players(%L, true)', v_venue)) is null, 'staff turn it on';
  assert (select offers_venue_players from public.venues where id = v_venue), 'on';
  assert tests.error_as(v_owner, format('select public.set_venue_offers_players(%L, false)', v_venue)) is null, 'and off';
  assert not (select offers_venue_players from public.venues where id = v_venue), 'off';

  assert tests.error_as(v_owner, format('select public.set_venue_offers_players(%L, null)', v_venue)) = 'invalid_setting',
    'not null';
  assert tests.error_as(v_owner, format('select public.set_venue_offers_players(%L, true)', v_theirs)) = 'not_venue_staff',
    'not another venue';
  assert tests.error_as(tests.create_user('rqs-switch-player@futty.test'),
                        format('select public.set_venue_offers_players(%L, true)', v_venue)) = 'not_venue_staff',
    'not a player';
  perform tests.act_as_postgres();
  assert tests.error_of(format('select public.set_venue_offers_players(%L, true)', v_venue)) = 'not_authenticated',
    'signed out';
  assert not (select offers_venue_players from public.venues where id = v_theirs), 'theirs unchanged';
end $$;

-- The staff list: open requests for games not started, their own venue only.
do $$
declare
  v_owner uuid := tests.create_user('rqs-list-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_b public.venue_bookings;
  v_cancelled public.venue_bookings;
  v_req uuid;
  v_list jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  update public.venues set offers_venue_players = true where id = v_venue;
  v_b := tests.booking_with_players(tests.create_user('rqs-list-booker@futty.test'), v_venue, 'each_pays_own_spot',
                                    6, tests.cyprus_today() + 3, '19:00', '20:00', 'rqs-list');
  perform tests.pay_ago((tests.player(v_b.id, 0)).id, 'pi_rqs_list_0');
  v_cancelled := tests.booking_with_players(tests.create_user('rqs-list-booker2@futty.test'), v_venue,
                                            'each_pays_own_spot', 6, tests.cyprus_today() + 4, '19:00', '20:00',
                                            'rqs-list2');
  perform tests.pay_ago((tests.player(v_cancelled.id, 0)).id, 'pi_rqs_list2_0');

  perform tests.act_as(v_b.created_by);
  v_req := (public.request_venue_player(v_b.id, 2) ->> 'id')::uuid;
  perform tests.act_as(v_cancelled.created_by);
  perform public.request_venue_player(v_cancelled.id, 1);
  perform tests.act_as(v_cancelled.created_by);
  perform public.cancel_venue_player_request(
    (public.booking_venue_player_request(v_cancelled.id) -> 'request' ->> 'id')::uuid);
  perform tests.act_as(v_owner);
  v_list := public.venue_open_player_requests(v_venue);
  perform tests.act_as_postgres();

  assert jsonb_array_length(v_list) = 1, format('only the open one, got %s', v_list);
  assert v_list -> 0 = jsonb_build_object(
           'id', v_req, 'booking_id', v_b.id, 'booking_day', v_b.booking_day, 'start_time', '19:00',
           'end_time', '20:00', 'requested_by', public.profile_display_name(v_b.created_by),
           'players', 2, 'players_added', 0),
    format('the request, got %s', v_list -> 0);

  -- Not after kickoff.
  perform tests.set_kickoff(v_b.id, now() - interval '1 minute');
  perform tests.act_as(v_owner);
  assert public.venue_open_player_requests(v_venue) = '[]'::jsonb, 'gone after kickoff';
  perform tests.act_as_postgres();

  assert tests.error_as(v_b.created_by, format('select public.venue_open_player_requests(%L)', v_venue))
         = 'not_venue_staff', 'a player can''t list them';
  perform tests.act_as_postgres();
  assert tests.error_of(format('select public.venue_open_player_requests(%L)', v_venue)) = 'not_authenticated',
    'signed out';
end $$;

-- Acting as anon, as the app would without signing in.
do $$
begin
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.request_venue_player(%L, 1)', gen_random_uuid())) like 'permission denied%',
    'anon can''t ask';
  assert tests.error_of(format('select public.cancel_venue_player_request(%L)', gen_random_uuid())) like 'permission denied%',
    'anon can''t cancel';
  assert tests.error_of(format('select public.set_venue_offers_players(%L, true)', gen_random_uuid())) like 'permission denied%',
    'anon can''t switch';
  perform tests.act_as_postgres();
end $$;

rollback;
