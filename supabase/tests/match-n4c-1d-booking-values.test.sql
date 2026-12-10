-- N4c-1d (20261209120100_match_n4c_1d_notification_values.sql): the booking,
-- opponent and Gipedo Pano notifications store their values and the
-- "words": "values" marker, and keep today's English in title and body.
--   1. The two helpers (booking_label_values, rule_duration_minutes) are
--      internal, with one definition each; the 21 writers still have one each.
--   2. A duration's minutes give rule_duration_words's English with the words'
--      rule (whole hours in hours, anything else in minutes).
--   3. A booking at 00:30 Cyprus time (still the day before in UTC) stores its
--      Cyprus day in every date style, and the English built from the values
--      is the stored English (booking_label, booking_invite_send,
--      notify_closed_new_bookings).
--   4. Every notice of the batch written here carries one date value at most.
-- The other writers are checked beside the English their own tests already
-- pin (pay-notification-ids-2-teams, pay-s20a-booking-invites,
-- pay-cancellations-1-my-spot, pay-block-clashes-5-notifications,
-- pay-slot-notice-date, match-s20c-3-offers, match-s20c-9-followups-2,
-- pay-saved-searches-1-matching, pay-gipedo-2-opposition).
begin;
-- N4c-1e2: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

-- A user booking at the venue on p_day at p_start, booked by p_by (no shares:
-- the booker is its only player).
create function pg_temp.booking(p_venue uuid, p_day date, p_start time, p_by uuid)
returns public.venue_bookings
language sql
as $$
  insert into public.venue_bookings (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status,
                                     created_by, booking_type, booking_kind, payment_mode, amount_cents)
  values (p_venue, p_day, p_start, p_start + interval '1 hour', 1, 10, '5-a-side', 'confirmed', p_by,
          'user_booking', 'whole', 'each_pays_responsible', 6000)
  returning *;
$$;

-- The booking label's English, built from its values as the words do.
create function pg_temp.label_en(p jsonb)
returns text
language sql
immutable
as $$
  select concat(p ->> 'venue', ' on ', to_char((p ->> 'game_fullday')::date, 'FMDay DD Mon'), ' at ', p ->> 'time');
$$;

-- A duration's English from its minutes, by the words' rule (push.durations).
create function pg_temp.duration_en(p_minutes integer)
returns text
language sql
immutable
as $$
  select case when p_minutes > 0 and p_minutes % 60 = 0
              then (p_minutes / 60) || case when p_minutes = 60 then ' hour' else ' hours' end
              else p_minutes || case when p_minutes = 1 then ' minute' else ' minutes' end end;
$$;

-- How many date values a notice's data carries (day, *_day, *_fullday,
-- *_padday, *_longdate). saved_search_match's "day" is its own key from
-- before N4c-1d (not shown by its words), so it isn't counted.
create function pg_temp.date_values(p_type text, p_data jsonb)
returns integer
language sql
immutable
as $$
  select count(*)::integer from jsonb_object_keys(p_data) k
  where k ~ '(^day$|_day$|_fullday$|_padday$|_longdate$)'
    and not (p_type = 'saved_search_match' and k = 'day');
$$;

-- ---- 1. The helpers are internal, one definition each --------------------------
do $$
declare
  v_writers text[] := array['cancel_booking_internal_modes', 'booking_player_lapse_due', 'notify_closed_new_bookings',
    'notify_venue_block', 'venue_move_booking', 'notify_booking_slot_freed', 'booking_invite_send', 'invite_opposition',
    'accept_opposition_internal', 'opponent_on_side_b_joined', 'booking_side_left', 'losers_pay_pull_out',
    'booking_side_b_lapse_due', 'opponent_lapse_side_b', 'opponent_offer_next', 'answer_opponent_offer',
    'opponent_on_side_removed', 'stop_looking', 'saved_searches_tick', 'gipedo_withdraw_offer', 'gipedo_pull_out'];
  v_fn text;
begin
  assert (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname in ('booking_label_values', 'rule_duration_minutes')) = 2,
    'one definition of each helper';
  assert (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = any(v_writers)) = 21,
    'the 21 writers have one definition each (no overload)';
  foreach v_fn in array array['public.booking_label_values(public.venue_bookings)', 'public.rule_duration_minutes(interval)'] loop
    assert not has_function_privilege('anon', v_fn, 'execute'), v_fn || ': not for anon';
    assert not has_function_privilege('authenticated', v_fn, 'execute'), v_fn || ': not for players';
    assert has_function_privilege('service_role', v_fn, 'execute'), v_fn || ': for the service role';
  end loop;
  assert (select p.prosecdef and p.proconfig @> array['search_path=""']
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = 'booking_label_values'),
    'booking_label_values: security definer with an empty search_path';
end $$;

-- ---- 2. Durations ----------------------------------------------------------------
do $$
declare
  m integer;
begin
  foreach m in array array[0, 1, 30, 60, 90, 120, 360, 1440] loop
    assert public.rule_duration_minutes(make_interval(mins => m)) = m, format('%s minutes', m);
    assert pg_temp.duration_en(m) = public.rule_duration_words(make_interval(mins => m)),
      format('%s minutes: %s, rule_duration_words says %s', m, pg_temp.duration_en(m),
             public.rule_duration_words(make_interval(mins => m)));
  end loop;
  -- The app rules the writers pass, as minutes.
  assert pg_temp.duration_en(public.rule_duration_minutes(public.rule_payment_window()))
         = public.rule_duration_words(public.rule_payment_window()), 'the payment window';
  assert pg_temp.duration_en(public.rule_duration_minutes(public.rule_gipedo_opponent_lead()))
         = public.rule_duration_words(public.rule_gipedo_opponent_lead()), 'the Gipedo Pano lead';
  assert pg_temp.duration_en(public.rule_duration_minutes(public.rule_refund_cutoff()))
         = public.rule_duration_words(public.rule_refund_cutoff()), 'the refund cutoff';
end $$;

-- ---- 3. A booking at 00:30 Cyprus time ------------------------------------------------
do $$
declare
  v_booker uuid := tests.create_user('n4c1d-booker@futty.test', '{"username": "n4c1d_booker"}');
  v_guest uuid := tests.create_user('n4c1d-guest@futty.test');
  v_venue uuid := tests.create_venue();
  v_name text := (select name from public.venues where id = v_venue);
  v_day date := tests.cyprus_today() + 7;
  b public.venue_bookings;
  v jsonb;
  n public.notifications;
begin
  b := pg_temp.booking(v_venue, v_day, '00:30', v_booker);
  assert (((v_day + time '00:30') at time zone 'Asia/Nicosia') at time zone 'UTC')::date = v_day - 1,
    'the kickoff is still the day before in UTC';

  -- The booking label's values: the Cyprus day.
  v := public.booking_label_values(b);
  assert v = jsonb_build_object('venue', v_name, 'game_fullday', to_char(v_day, 'YYYY-MM-DD'), 'time', '00:30'),
    format('the label values, got %s', v);
  assert pg_temp.label_en(v) = public.booking_label(b),
    format('the English built from the values is booking_label: %s / %s', pg_temp.label_en(v), public.booking_label(b));

  -- booking_invite_send: the day as 'Dy DD Mon'.
  perform public.booking_invite_send(b, v_booker, v_guest);
  n := tests.last_notification(v_guest, 'booking_invite');
  assert n.data ->> 'words' = 'values' and n.data ->> 'inviter' = 'n4c1d_booker' and n.data ->> 'venue' = v_name
     and n.data ->> 'game_padday' = to_char(v_day, 'YYYY-MM-DD') and n.data ->> 'time' = '00:30',
    format('booking_invite: the values, got %s', n.data);
  assert n.title = 'Game invite'
     and n.body = format('n4c1d_booker invited you to play at %s on %s at 00:30.', v_name, to_char(v_day, 'Dy DD Mon')),
    format('booking_invite: the English unchanged, got %s', n.body);
  assert n.body = format('%s invited you to play at %s on %s at %s.', n.data ->> 'inviter', n.data ->> 'venue',
                         to_char((n.data ->> 'game_padday')::date, 'Dy DD Mon'), n.data ->> 'time'),
    'booking_invite: the English built from the values';

  -- notify_closed_new_bookings: the day as 'FMDay FMDD FMMonth'; the event's keys kept.
  perform public.notify_closed_new_bookings(v_venue, array[b.id], jsonb_build_object('closureId', 'c1'));
  n := tests.last_notification(v_booker, 'venue_closed_new_bookings');
  assert n.data ->> 'words' = 'values' and n.data ->> 'venue' = v_name
     and n.data ->> 'game_longdate' = to_char(v_day, 'YYYY-MM-DD') and n.data ->> 'time' = '00:30'
     and n.data ->> 'closureId' = 'c1' and n.data ->> 'bookingId' = b.id::text,
    format('venue closed: the values, got %s', n.data);
  assert n.title = v_name || ' has closed new bookings'
     and n.body = 'Your game on ' || to_char(v_day, 'FMDay FMDD FMMonth') || ' at 00:30 is still on.',
    format('venue closed: the English unchanged, got %s / %s', n.title, n.body);
  assert n.title = (n.data ->> 'venue') || ' has closed new bookings'
     and n.body = format('Your game on %s at %s is still on.', to_char((n.data ->> 'game_longdate')::date, 'FMDay FMDD FMMonth'),
                         n.data ->> 'time'),
    'venue closed: the English built from the values';
end $$;

-- ---- 4. One date value per notice ---------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select type, data from public.notifications
    where data ->> 'words' = 'values'
      and type in ('booking_spot_released', 'booking_spot_lapsed', 'venue_closed_new_bookings', 'booking_pitch_moved',
                   'booking_slot', 'booking_invite', 'opposition_invite', 'opposition_found', 'opposition_left',
                   'opposition_lapsed', 'opponent_none_left', 'opponent_matched', 'opponent_pay_now',
                   'opponent_search_resumed', 'opponent_search_stopped', 'saved_search_match', 'gipedo_opponent_left',
                   'gipedo_pulled_out')
  loop
    assert pg_temp.date_values(r.type, r.data) <= 1, format('%s: one date value at most, got %s', r.type, r.data);
  end loop;
  assert (select count(*) from public.notifications where data ->> 'words' = 'values'
            and type in ('booking_invite', 'venue_closed_new_bookings')) >= 2, 'the check saw the notices above';
end $$;

rollback;
