-- S20B: the next game on the lock screen (decided by Panos, 22 and 29
-- November). Starts 8 hours before the END of the booking (or when the
-- player joins, if later), updates on a new payment and at kick-off, ends at
-- the end of the booking, on cancelling, leaving or switching it off.
begin;

-- Start time, props, updates and the end of the booking.
do $$
declare
  v_booker uuid := tests.create_user('s20b-booker@futty.test');
  v_venue uuid := tests.create_venue();
  v_booking public.venue_bookings;
  v_p1 uuid;
  v_p2 uuid;
  v_late uuid := tests.create_user('s20b-late@futty.test');
  v_ends timestamptz;
  v_kickoff timestamptz;
  v_due jsonb;
  v_item jsonb;
  v_props jsonb;
  v_error text;
begin
  -- A 1-hour game, 20:00-21:00, the booker and two players.
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 2, tests.next_weekday(3),
                                          '20:00', '21:00', 's20b');
  v_p1 := (tests.player(v_booking.id, 1)).profile_id;
  v_p2 := (tests.player(v_booking.id, 2)).profile_id;
  -- The booker's card is held: the booking is confirmed.
  perform tests.hold_share((tests.player(v_booking.id, 0)).id, 'pi_s20b_booker');
  v_kickoff := (v_booking.booking_day + time '20:00') at time zone 'Asia/Nicosia';
  v_ends := (v_booking.booking_day + time '21:00') at time zone 'Asia/Nicosia';
  assert (select status from public.venue_bookings where id = v_booking.id) = 'confirmed', 'a confirmed booking';

  -- Only phones that sent a push-to-start token get one: the booker and p1.
  perform tests.act_as(v_booker);
  perform public.register_live_activity_start_token(repeat('a1', 32));
  perform tests.act_as(v_p1);
  perform public.register_live_activity_start_token(repeat('b1', 32));
  perform public.register_live_activity_start_token(repeat('b2', 32));
  perform tests.act_as_postgres();

  -- Start: 8 hours before the END (13:00 for a 21:00 end), not 8 before kick-off.
  assert public.live_activity_starts_at(v_ends, v_booking.created_at) = v_ends - interval '8 hours', '8 h before the end';
  assert jsonb_array_length(public.live_activities_due(v_ends - interval '8 hours' - interval '1 minute')) = 0,
    'nothing a minute before';
  assert jsonb_array_length(public.live_activities_due(v_kickoff - interval '8 hours')) = 0,
    'nothing 8 hours before kick-off';
  v_due := public.live_activities_due(v_ends - interval '8 hours');
  assert jsonb_array_length(v_due) = 2, 'the booker and p1, got ' || v_due::text;
  assert (select bool_and(e ->> 'kind' = 'start') from jsonb_array_elements(v_due) e), 'two starts';
  v_item := (select e from jsonb_array_elements(v_due) e where e ->> 'profileId' = v_p1::text);
  assert jsonb_array_length(v_item -> 'tokens') = 2, 'both of p1''s phones';
  assert not exists (select 1 from jsonb_array_elements(v_due) e where e ->> 'profileId' = v_p2::text), 'p2: no phone token';

  -- What it shows: from the server.
  v_props := v_item -> 'props';
  assert v_props ->> 'bookingId' = v_booking.id::text, 'the booking';
  assert v_props ->> 'venue' like 'Test venue %', 'the venue';
  assert v_props ->> 'format' = '5-a-side', 'the format';
  assert v_props ->> 'time' = '20:00', 'kick-off in Cyprus time';
  assert (v_props ->> 'kickoffAt')::timestamptz = v_kickoff, 'kick-off instant';
  assert (v_props ->> 'endsAt')::timestamptz = v_ends, 'end instant';
  assert (v_props ->> 'spots')::integer = 3 and (v_props ->> 'paid')::integer = 1, '1/3 paid, got ' || v_props::text;
  assert v_props ->> 'status' = 'upcoming', 'upcoming';
  assert v_props -> 'weather' = 'null'::jsonb, 'no forecast: no weather';

  -- Sent: not due again.
  perform public.live_activity_sent(v_booking.id, v_booker, 'start', v_props, null, null);
  perform public.live_activity_sent(v_booking.id, v_p1, 'start', v_item -> 'props', null, null);
  assert jsonb_array_length(public.live_activities_due(v_ends - interval '7 hours')) = 0, 'sent once';

  -- No update token yet (a push-started activity before the app ran): no update.
  perform tests.hold_share((tests.player(v_booking.id, 1)).id, 'pi_s20b_1');
  assert jsonb_array_length(public.live_activities_due(v_ends - interval '7 hours')) = 0, 'no token: nothing to update';

  -- The app sends p1's update token: a new payment is an update, "2/3 paid".
  perform tests.act_as(v_p1);
  perform public.register_live_activity_token(v_booking.id, repeat('c1', 32));
  perform tests.act_as_postgres();
  update public.live_activities set props = v_item -> 'props' where booking_id = v_booking.id and profile_id = v_p1;
  v_due := public.live_activities_due(v_ends - interval '7 hours');
  assert jsonb_array_length(v_due) = 1 and v_due -> 0 ->> 'kind' = 'update', 'an update, got ' || v_due::text;
  assert v_due -> 0 ->> 'token' = repeat('c1', 32), 'to the activity''s own token';
  assert (v_due -> 0 -> 'props' ->> 'paid')::integer = 2, '2/3 paid';
  perform public.live_activity_sent(v_booking.id, v_p1, 'update', v_due -> 0 -> 'props', 'sandbox', null);
  assert jsonb_array_length(public.live_activities_due(v_ends - interval '7 hours')) = 0, 'sent: nothing more';
  assert (select environment from public.live_activities where booking_id = v_booking.id and profile_id = v_p1) = 'sandbox',
    'the environment that took it';

  -- Kick-off: "Playing now" is an update.
  v_due := public.live_activities_due(v_kickoff);
  assert v_due -> 0 -> 'props' ->> 'status' = 'playing', 'playing, got ' || v_due::text;
  perform public.live_activity_sent(v_booking.id, v_p1, 'update', v_due -> 0 -> 'props', 'sandbox', null);

  -- The end of the booking ends both: p1's with its token, the booker's without one.
  v_due := public.live_activities_due(v_ends);
  assert jsonb_array_length(v_due) = 2, 'two ends, got ' || v_due::text;
  assert (select bool_and(e ->> 'kind' = 'end' and e ->> 'reason' = 'booking_end') from jsonb_array_elements(v_due) e), 'ended';
  assert (select e ->> 'token' from jsonb_array_elements(v_due) e where e ->> 'profileId' = v_p1::text) = repeat('c1', 32), 'p1 by push';
  assert (select e -> 'token' from jsonb_array_elements(v_due) e where e ->> 'profileId' = v_booker::text) = 'null'::jsonb,
    'the booker: no token';
  perform public.live_activity_sent(v_booking.id, v_p1, 'end', v_due -> 0 -> 'props', null, null, 'booking_end');
  perform public.live_activity_sent(v_booking.id, v_booker, 'end', v_due -> 0 -> 'props', null, null, 'booking_end');
  assert (select bool_and(status = 'ended' and end_reason = 'booking_end') from public.live_activities where booking_id = v_booking.id), 'recorded';
  assert jsonb_array_length(public.live_activities_due(v_ends)) = 0, 'and never started again';

  -- A player who joins within the window gets it when he joins.
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.next_weekday(4), '20:00', '21:00', 's20b-b');
  v_ends := (v_booking.booking_day + time '21:00') at time zone 'Asia/Nicosia';
  perform tests.hold_share((tests.player(v_booking.id, 0)).id, 'pi_s20b_booker_b');
  perform tests.act_as(v_late);
  perform public.register_live_activity_start_token(repeat('d1', 32));
  perform tests.act_as_postgres();
  perform tests.join_booking(v_booking.id, v_late);
  update public.booking_payment_shares set created_at = v_ends - interval '3 hours' where booking_id = v_booking.id and profile_id = v_late;
  assert not exists (select 1 from jsonb_array_elements(public.live_activities_due(v_ends - interval '5 hours')) e
                     where e ->> 'profileId' = v_late::text), 'not before he joined';
  assert exists (select 1 from jsonb_array_elements(public.live_activities_due(v_ends - interval '3 hours')) e
                 where e ->> 'profileId' = v_late::text and e ->> 'kind' = 'start'), 'from when he joined';

  -- Refused: bad tokens, strangers, signed out; the job's functions are the server's.
  v_error := tests.error_as(v_late, 'select public.register_live_activity_start_token(''not a token'')');
  assert v_error = 'invalid_token', 'bad token, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(v_p2, format('select public.register_live_activity_token(%L, %L)', v_booking.id, repeat('e1', 32)));
  assert v_error = 'not_in_booking', 'not his booking, got ' || coalesce(v_error, 'no error');
  perform tests.act_as_anon();
  v_error := tests.error_of(format('select public.register_live_activity_start_token(%L)', repeat('f1', 32)));
  perform tests.act_as_postgres();
  assert v_error like 'permission denied%', 'anon refused, got ' || coalesce(v_error, 'no error');
  foreach v_error in array array[
    tests.error_as(v_p1, 'select public.live_activities_due()'),
    tests.error_as(v_p1, format('select public.live_activity_sent(%L, %L, ''end'', ''{}'')', v_booking.id, v_p1)),
    tests.error_as(v_p1, format('select public.live_activity_props(%L)', v_booking.id)),
    tests.error_as(v_p1, format('select public.live_activity_start_token_result(%L, ''sandbox'')', repeat('b1', 32))),
    tests.error_as(v_p1, 'select * from public.live_activity_start_tokens'),
    tests.error_as(v_p1, 'select * from public.live_activities'),
    tests.error_as(v_p1, 'select * from public.apns_provider_tokens')
  ] loop
    assert v_error like 'permission denied%', 'server only, got ' || coalesce(v_error, 'no error');
  end loop;
end $$;

-- Ended on cancellation, on leaving, and when switched off; a failing start
-- is tried 3 times; tokens APNs refuses are forgotten.
do $$
declare
  v_booker uuid := tests.create_user('s20b-2-booker@futty.test');
  v_venue uuid := tests.create_venue();
  v_booking public.venue_bookings;
  v_p1 uuid;
  v_p2 uuid;
  v_ends timestamptz;
  v_at timestamptz;
  v_due jsonb;
  v_reason text;
  i integer;
begin
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 2, tests.next_weekday(5), '19:00', '20:00', 's20b2');
  v_p1 := (tests.player(v_booking.id, 1)).profile_id;
  v_p2 := (tests.player(v_booking.id, 2)).profile_id;
  v_ends := (v_booking.booking_day + time '20:00') at time zone 'Asia/Nicosia';
  v_at := v_ends - interval '6 hours';
  perform tests.hold_share((tests.player(v_booking.id, 0)).id, 'pi_s20b2_booker');
  perform tests.act_as(v_booker);
  perform public.register_live_activity_start_token(repeat('a2', 32));
  perform public.register_live_activity_token(v_booking.id, repeat('a3', 32));
  perform tests.act_as(v_p1);
  perform public.register_live_activity_start_token(repeat('b3', 32));
  perform public.register_live_activity_token(v_booking.id, repeat('b4', 32));
  perform tests.act_as(v_p2);
  perform public.register_live_activity_start_token(repeat('c3', 32));
  perform tests.act_as_postgres();
  -- The app started the booker's and p1's (opening the booking): no push-to-start for them.
  v_due := public.live_activities_due(v_at);
  assert jsonb_array_length(v_due) = 1 and v_due -> 0 ->> 'profileId' = v_p2::text and v_due -> 0 ->> 'kind' = 'start',
    'only p2 needs a push-to-start, got ' || v_due::text;

  -- p2's start fails 3 times, then he's recorded as failed.
  for i in 1 .. 3 loop
    assert exists (select 1 from jsonb_array_elements(public.live_activities_due(v_at)) e
                   where e ->> 'profileId' = v_p2::text and e ->> 'kind' = 'start'), format('try %s', i);
    perform public.live_activity_sent(v_booking.id, v_p2, 'start', v_due -> 0 -> 'props', null, 'BadDeviceToken');
  end loop;
  v_due := public.live_activities_due(v_at);
  assert exists (select 1 from jsonb_array_elements(v_due) e
                 where e ->> 'profileId' = v_p2::text and e ->> 'kind' = 'end' and e ->> 'reason' = 'start_failed'),
    'given up after 3, got ' || v_due::text;
  perform public.live_activity_sent(v_booking.id, v_p2, 'end', null, null, null, 'start_failed');

  -- Switched off in Settings → Notifications: the booker's ends.
  insert into public.notification_settings (profile_id, type, enabled) values (v_booker, 'next_game_lock_screen', false);
  v_due := public.live_activities_due(v_at);
  assert exists (select 1 from jsonb_array_elements(v_due) e where e ->> 'profileId' = v_booker::text
                 and e ->> 'kind' = 'end' and e ->> 'reason' = 'switched_off'), 'switched off, got ' || v_due::text;
  perform public.live_activity_sent(v_booking.id, v_booker, 'end', null, null, null, 'switched_off');
  assert not public.live_activity_wanted(v_booker), 'off';
  assert public.live_activity_wanted(v_p1), 'on by default';

  -- p1 leaves (his share is cancelled): his ends.
  update public.booking_payment_shares set status = 'cancelled' where booking_id = v_booking.id and profile_id = v_p1;
  v_due := public.live_activities_due(v_at);
  assert v_due -> 0 ->> 'reason' = 'left' and v_due -> 0 ->> 'token' = repeat('b4', 32), 'left, got ' || v_due::text;

  -- The booking is cancelled: ended, whatever else.
  update public.venue_bookings set status = 'cancelled' where id = v_booking.id;
  v_due := public.live_activities_due(v_at);
  assert v_due -> 0 ->> 'reason' = 'cancelled', 'cancelled, got ' || v_due::text;
  perform public.live_activity_sent(v_booking.id, v_p1, 'end', v_due -> 0 -> 'props', 'production', 'ExpiredToken', 'cancelled');
  assert (select status from public.live_activities where booking_id = v_booking.id and profile_id = v_p1) = 'ended',
    'ended even when APNs refused';
  assert jsonb_array_length(public.live_activities_due(v_at)) = 0, 'all done';

  -- Tokens APNs no longer takes.
  perform public.live_activity_start_token_result(repeat('c3', 32), null, true);
  assert not exists (select 1 from public.live_activity_start_tokens where token = repeat('c3', 32)), 'forgotten';
  perform public.live_activity_start_token_result(repeat('b3', 32), 'production');
  assert (select environment from public.live_activity_start_tokens where token = repeat('b3', 32)) = 'production', 'kept';
  -- A phone that changes hands moves to the new player, environment forgotten.
  perform tests.act_as(v_p2);
  perform public.register_live_activity_start_token(repeat('b3', 32));
  perform tests.act_as_postgres();
  assert (select profile_id from public.live_activity_start_tokens where token = repeat('b3', 32)) = v_p2, 'moved';
  assert (select environment from public.live_activity_start_tokens where token = repeat('b3', 32)) is null, 'reset';
end $$;

-- The weather icon when the venue's forecast is cached; the token-gone path.
do $$
declare
  v_booker uuid := tests.create_user('s20b-3-booker@futty.test');
  v_venue uuid := tests.create_venue();
  v_booking public.venue_bookings;
  v_kickoff timestamptz;
begin
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.next_weekday(6), '18:00', '19:00', 's20b3');
  v_kickoff := (v_booking.booking_day + time '18:00') at time zone 'Asia/Nicosia';
  insert into public.weather_cache (cache_key, fetched_at, body)
  values ('venue:' || v_venue, now(), jsonb_build_object('hours', jsonb_build_array(
    jsonb_build_object('forecastStart', to_char((v_kickoff - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'conditionCode', 'Rain'),
    jsonb_build_object('forecastStart', to_char(v_kickoff at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'conditionCode', 'Clear'))))
  on conflict (cache_key) do update set body = excluded.body;
  assert public.live_activity_props(v_booking.id) ->> 'weather' = 'Clear', 'the kick-off hour''s condition';

  perform tests.act_as(v_booker);
  perform public.register_live_activity_token(v_booking.id, repeat('ab', 32));
  perform tests.act_as_postgres();
  perform public.live_activity_token_gone(v_booking.id, v_booker);
  assert (select activity_token is null and status = 'starting' from public.live_activities
          where booking_id = v_booking.id and profile_id = v_booker), 'token forgotten, waits for the app';

  -- The APNs provider token is reused for 40 minutes, then signed again.
  assert public.apns_provider_token_get('KEY1') is null, 'none yet';
  perform public.apns_provider_token_put('KEY1', 'jwt-1', now() - interval '39 minutes');
  assert public.apns_provider_token_get('KEY1') = 'jwt-1', 'reused under 40 minutes';
  assert public.apns_provider_token_get('KEY1', now() + interval '2 minutes') is null, 'too old at 41 minutes';
  perform public.apns_provider_token_put('KEY1', 'jwt-2', now());
  assert public.apns_provider_token_get('KEY1') = 'jwt-2', 'the new one';
  assert tests.error_as(v_booker, 'select public.apns_provider_token_get(''KEY1'')') like 'permission denied%', 'server only';
end $$;

rollback;
