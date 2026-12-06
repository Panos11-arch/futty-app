-- V1: recurring training slots that really block the pitches (decided by
-- Panos 6 December; spec 05 section 12 item 4, spec 13 "Blocking pitches").
-- A series is venue blocks on exactly the chosen pitches, every chosen
-- weekday (Cyprus dates), so venue_free_pitches and book_slot stop offering
-- those pitches then and still offer the others. A clash with a booked game
-- follows the single block's rule. Cancelling removes only that series'
-- blocks from today on. Nothing creates owner_block rows any more.
begin;

-- The venue's pitch n (1-based, in the venue's order).
create function tests.v1_pitch(p_venue uuid, p_n integer)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.pitches where venue_id = p_venue order by sort_order, name offset p_n - 1 limit 1;
$$;

-- The pitch ids a free layout lists at this time to a player, flattened.
create function tests.v1_free(p_venue uuid, p_day date, p_start time, p_end time)
returns uuid[]
language plpgsql
as $$
declare
  v_ids uuid[];
begin
  perform tests.act_as(tests.create_user('v1-free-' || gen_random_uuid() || '@futty.test'));
  select coalesce(array_agg(distinct x), '{}') into v_ids
  from public.venue_free_pitches(p_venue, p_day, p_start, p_end, '5-a-side') f
  cross join unnest(f.pitch_ids) as x;
  perform tests.act_as_postgres();
  return v_ids;
end;
$$;

-- Lists the clashes and saves the series with that quote, as p_user.
create function tests.v1_create(p_user uuid, p_venue uuid, p_weekday integer, p_start time, p_minutes integer,
                                p_weeks integer, p_pitches uuid[], p_note text default null)
returns jsonb
language plpgsql
as $$
declare
  v_list jsonb;
  v_result jsonb;
begin
  perform tests.act_as(p_user);
  v_list := public.training_series_clashes(p_venue, p_weekday, p_start, p_minutes, p_weeks, p_pitches);
  v_result := public.create_training_series(p_venue, p_weekday, p_start, p_minutes, p_weeks, p_pitches, p_note,
                                            v_list ->> 'quote');
  perform tests.act_as_postgres();
  return v_result;
end;
$$;

-- 1. Exactly the chosen pitches, on every date; the rest stay bookable.
do $$
declare
  v_owner uuid := tests.create_user('v1-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 3);
  v_p1 uuid := tests.v1_pitch(v_venue, 1);
  v_p2 uuid := tests.v1_pitch(v_venue, 2);
  v_p3 uuid := tests.v1_pitch(v_venue, 3);
  v_day date := tests.cyprus_today() + 2;
  v_weekday integer := extract(isodow from tests.cyprus_today() + 2)::integer - 1;
  v_result jsonb;
  v_series uuid;
  v_booking public.venue_bookings;
  v_free uuid[];
  v_list jsonb;
  v_entry jsonb;
  v_error text;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_result := tests.v1_create(v_owner, v_venue, v_weekday, '18:00', 60, 4, array[v_p2, v_p1], ' U14 academy training ');
  v_series := (v_result ->> 'series_id')::uuid;

  assert v_result -> 'dates' = jsonb_build_array(v_day, v_day + 7, v_day + 14, v_day + 21),
    format('four Cyprus dates from the next such weekday, got %s', v_result -> 'dates');
  assert (v_result ->> 'cancelled')::integer = 0 and v_result -> 'call_them' = '[]'::jsonb, 'nothing to cancel';
  assert (select count(*) from public.venue_blocks where series_id = v_series) = 8, 'one block per pitch per date';
  assert not exists (select 1 from public.venue_blocks
                     where series_id = v_series
                       and (pitch_id not in (v_p1, v_p2) or starts_at <> '18:00' or ends_at <> '19:00'
                            or reason <> 'U14 academy training' or created_by <> v_owner or venue_id <> v_venue)),
    'every block: a chosen pitch, 18:00-19:00, the note as its reason';
  assert (select count(distinct block_day) from public.venue_blocks where series_id = v_series) = 4, 'four dates';
  assert not exists (select 1 from public.venue_bookings where venue_id = v_venue and booking_type = 'owner_block'),
    'no owner_block row';

  -- Availability: only pitch 3 at 18:00 on each date; pitch 1 free again at 19:00.
  v_free := tests.v1_free(v_venue, v_day, '18:00', '19:00');
  assert v_free = array[v_p3], format('only pitch 3 offered during training, got %s', v_free);
  -- The last date is past the booking window: the block check every availability uses.
  assert public.slot_is_blocked(v_venue, array[v_p1], v_day + 21, '18:30', '19:30')
     and public.slot_is_blocked(v_venue, array[v_p2], v_day + 21, '18:30', '19:30')
     and not public.slot_is_blocked(v_venue, array[v_p3], v_day + 21, '18:30', '19:30'),
    'the last date, overlapping: pitches 1 and 2 blocked, pitch 3 not';
  assert v_p1 = any (tests.v1_free(v_venue, v_day, '19:00', '20:00')), 'pitch 1 free after training';
  assert v_p1 = any (tests.v1_free(v_venue, v_day + 1, '18:00', '19:00')), 'pitch 1 free on another day';

  -- book_slot: a chosen pitch is refused, and a game still lands on pitch 3.
  v_error := tests.error_as(tests.create_user('v1-p1@futty.test'),
    format($q$ select public.book_slot(%L, %L, '18:00', '19:00', 1, '5-a-side', 5, 'each_pays_own_spot', null, %L) $q$,
           v_venue, v_day, array[v_p1]));
  assert v_error = 'slot_blocked', 'booking pitch 1 during training: got ' || coalesce(v_error, 'no error');
  perform tests.act_as(tests.create_user('v1-p3@futty.test'));
  v_booking := public.book_slot(v_venue, v_day, '18:00', '19:00', 1, '5-a-side', 5, 'each_pays_own_spot');
  perform tests.act_as_postgres();
  assert (select array_agg(pitch_id) from public.booking_pitches where booking_id = v_booking.id) = array[v_p3],
    'the game goes on pitch 3';
  v_error := tests.error_as(tests.create_user('v1-p4@futty.test'),
    format($q$ select public.book_slot(%L, %L, '18:00', '19:00', 1, '5-a-side', 5, 'each_pays_own_spot') $q$, v_venue, v_day));
  assert v_error is not null, 'no pitch left during training';

  -- The list: the series, with its weekday, times, pitches, note and dates left.
  perform tests.act_as(v_owner);
  v_list := public.venue_training_series(v_venue);
  perform tests.act_as_postgres();
  assert jsonb_array_length(v_list -> 'series') = 1, format('one series, got %s', v_list);
  v_entry := v_list -> 'series' -> 0;
  assert (v_entry ->> 'id')::uuid = v_series and not (v_entry ->> 'old')::boolean
     and (v_entry ->> 'weekday')::integer = v_weekday
     and v_entry ->> 'start_time' = '18:00:00' and v_entry ->> 'end_time' = '19:00:00'
     and v_entry -> 'pitch_names' = '["Pitch 1", "Pitch 2"]'::jsonb
     and v_entry ->> 'note' = 'U14 academy training'
     and (v_entry ->> 'dates_left')::integer = 4,
    format('the series as listed, got %s', v_entry);
  assert v_list -> 'pitches' = jsonb_build_array(jsonb_build_object('id', v_p1, 'name', 'Pitch 1'),
                                                 jsonb_build_object('id', v_p2, 'name', 'Pitch 2'),
                                                 jsonb_build_object('id', v_p3, 'name', 'Pitch 3')),
    format('the venue''s open pitches, got %s', v_list -> 'pitches');
end $$;

-- 2. Cyprus weekdays: today's weekday starts today; yesterday's starts in
-- six days; dates cross week boundaries, every one the same weekday.
do $$
declare
  v_owner uuid := tests.create_user('v1-days@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_today date := tests.cyprus_today();
  v_wd integer := extract(isodow from tests.cyprus_today())::integer - 1;
  v_result jsonb;
  v_day text;
  i integer := 0;
begin
  v_result := tests.v1_create(v_owner, v_venue, v_wd, '08:00', 90, 4, array[tests.v1_pitch(v_venue, 1)]);
  assert (v_result -> 'dates' ->> 0)::date = v_today, format('today''s weekday starts today (Cyprus), got %s', v_result);
  assert (select ends_at from public.venue_blocks where series_id = (v_result ->> 'series_id')::uuid limit 1) = '09:30',
    '90 minutes';

  v_result := tests.v1_create(v_owner, v_venue, (v_wd + 6) % 7, '22:00', 120, 26, array[tests.v1_pitch(v_venue, 2)]);
  assert (v_result -> 'dates' ->> 0)::date = v_today + 6, format('yesterday''s weekday starts in six days, got %s', v_result);
  assert jsonb_array_length(v_result -> 'dates') = 26, '26 weeks';
  for v_day in select jsonb_array_elements_text(v_result -> 'dates') loop
    assert v_day::date = v_today + 6 + 7 * i, format('every 7 days, got %s', v_day);
    assert extract(isodow from v_day::date)::integer - 1 = (v_wd + 6) % 7, 'the same weekday';
    i := i + 1;
  end loop;
  assert (select ends_at from public.venue_blocks where series_id = (v_result ->> 'series_id')::uuid limit 1) = '24:00',
    '22:00 for 2 hours ends at midnight';
end $$;

-- 3. A second series at the same time on other pitches, and one where the
-- same staff member already has an owner_block row: both work.
do $$
declare
  v_owner uuid := tests.create_user('v1-second@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 3);
  v_wd integer := extract(isodow from tests.cyprus_today() + 3)::integer - 1;
  v_day date := tests.cyprus_today() + 3;
  v_old uuid;
  v_list jsonb;
  v_entry jsonb;
  v_result jsonb;
begin
  -- An old training row (made by the app before V1) at that day and time.
  insert into public.venue_bookings (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status,
                                     created_by, amount_cents, booking_type, note)
  values (v_venue, v_day, '18:00', '19:00', 1, 0, 'Training', 'confirmed', v_owner, 0, 'owner_block', 'Old academy')
  returning id into v_old;

  perform tests.v1_create(v_owner, v_venue, v_wd, '18:00', 60, 8, array[tests.v1_pitch(v_venue, 1)]);
  v_result := tests.v1_create(v_owner, v_venue, v_wd, '18:00', 60, 8, array[tests.v1_pitch(v_venue, 2)]);
  assert (select count(*) from public.venue_blocks where venue_id = v_venue) = 16, 'both series saved, no unique-index error';
  assert tests.v1_free(v_venue, v_day, '18:00', '19:00') = array[tests.v1_pitch(v_venue, 3)], 'pitch 3 still offered';

  -- The old row is still listed (marked old) and can be cancelled.
  perform tests.act_as(v_owner);
  v_list := public.venue_training_series(v_venue);
  perform tests.act_as_postgres();
  assert jsonb_array_length(v_list -> 'series') = 3, format('two series and the old one, got %s', v_list);
  select e into v_entry from jsonb_array_elements(v_list -> 'series') e where (e ->> 'old')::boolean;
  assert v_entry ->> 'note' = 'Old academy' and v_entry -> 'booking_ids' = jsonb_build_array(v_old)
     and (v_entry ->> 'dates_left')::integer = 1 and (v_entry ->> 'weekday')::integer = v_wd,
    format('the old series, got %s', v_entry);
  perform tests.act_as(v_owner);
  v_result := public.cancel_training_series(v_venue, null, array[v_old]);
  perform tests.act_as_postgres();
  assert (v_result ->> 'removed')::integer = 1, 'the old one cancelled';
  assert (select status from public.venue_bookings where id = v_old) = 'cancelled', 'its row cancelled';

  -- Nothing makes owner_block rows from the app any more.
  perform tests.act_as(v_owner);
  assert tests.error_of(format(
    $q$ insert into public.venue_bookings (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status,
                                           created_by, amount_cents, booking_type)
        values (%L, %L, '20:00', '21:00', 1, 0, 'Training', 'confirmed', %L, 0, 'owner_block') $q$,
    v_venue, v_day, v_owner)) like '%row-level security%', 'the app can no longer insert an owner_block row';
  perform tests.act_as_postgres();
end $$;

-- 4. A booked game on a chosen pitch and date: the single block's rule. It is
-- listed with its day, the quote must match, and saving cancels it by the
-- venue and tells its players.
do $$
declare
  v_owner uuid := tests.create_user('v1-clash@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_day date := tests.cyprus_today() + 2;
  v_wd integer := extract(isodow from tests.cyprus_today() + 2)::integer - 1;
  v_game public.venue_bookings;
  v_pitch uuid;
  v_list jsonb;
  v_result jsonb;
  v_profile uuid;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_game := tests.booking_with_players(tests.create_user('v1-booker@futty.test'), v_venue, 'each_pays_own_spot', 2,
                                       v_day, '20:00', '21:00', 'v1c');
  perform tests.pay_ago((tests.player(v_game.id, 0)).id, 'pi_v1_0', interval '2 hours');
  perform tests.pay_ago((tests.player(v_game.id, 1)).id, 'pi_v1_1', interval '2 hours');
  select pitch_id into v_pitch from public.booking_pitches where booking_id = v_game.id;

  perform tests.act_as(v_owner);
  v_list := public.training_series_clashes(v_venue, v_wd, '19:30', 90, 4, array[v_pitch]);
  assert jsonb_array_length(v_list -> 'clashes') = 1
     and (v_list -> 'clashes' -> 0 ->> 'id')::uuid = v_game.id
     and (v_list -> 'clashes' -> 0 ->> 'day')::date = v_day
     and v_list -> 'clashes' -> 0 ->> 'kind' = 'app'
     and not (v_list -> 'clashes' -> 0 ? 'moves'),
    format('the game, with its day, no moves, got %s', v_list);
  assert (v_list ->> 'venue_stripe_fee_cents')::integer = 2 * 35,
    format('Stripe''s fees as the single block''s: €0.70, got %s', v_list -> 'venue_stripe_fee_cents');
  assert tests.error_of(format($q$ select public.create_training_series(%L, %s, '19:30', 90, 4, %L, null, 'stale') $q$,
                               v_venue, v_wd, array[v_pitch])) = 'clashes_changed', 'a quote not shown is refused';
  assert tests.error_of(format($q$ select public.create_training_series(%L, %s, '19:30', 90, 4, %L, null, null) $q$,
                               v_venue, v_wd, array[v_pitch])) = 'quote_required', 'a quote is needed';
  v_result := public.create_training_series(v_venue, v_wd, '19:30', 90, 4, array[v_pitch], null, v_list ->> 'quote');
  perform tests.act_as_postgres();

  assert (v_result ->> 'cancelled')::integer = 1, format('one game cancelled, got %s', v_result);
  assert (select status from public.venue_bookings where id = v_game.id) = 'cancelled', 'the game is cancelled';
  assert (select scope from public.booking_cancellations where booking_id = v_game.id) = 'venue', 'by the venue';
  for v_profile in select profile_id from public.booking_payment_shares where booking_id = v_game.id loop
    assert (select count(*) from public.notifications where profile_id = v_profile and type = 'booking_cancelled') = 1,
      'each player is told once it was cancelled';
  end loop;
  assert not exists (select 1 from public.saved_search_events where booking_id = v_game.id and processed_at is null),
    'no slot-freed alert';
  assert (select count(*) from public.venue_blocks where series_id = (v_result ->> 'series_id')::uuid) = 4, 'saved';
end $$;

-- 5. Cancel removes only that series' blocks from today on.
do $$
declare
  v_owner uuid := tests.create_user('v1-cancel@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_p1 uuid := tests.v1_pitch(v_venue, 1);
  v_wd integer := extract(isodow from tests.cyprus_today() + 1)::integer - 1;
  v_a uuid;
  v_b uuid;
  v_past uuid;
  v_single uuid;
  v_result jsonb;
  v_list jsonb;
begin
  v_a := (tests.v1_create(v_owner, v_venue, v_wd, '10:00', 60, 4, array[v_p1]) ->> 'series_id')::uuid;
  v_b := (tests.v1_create(v_owner, v_venue, v_wd, '12:00', 60, 4, array[v_p1]) ->> 'series_id')::uuid;
  insert into public.venue_blocks (venue_id, pitch_id, block_day, starts_at, ends_at, created_by, series_id)
  values (v_venue, v_p1, tests.cyprus_today() - 6, '10:00', '11:00', v_owner, v_a) returning id into v_past;
  insert into public.venue_blocks (venue_id, pitch_id, block_day, starts_at, ends_at, created_by)
  values (v_venue, v_p1, tests.cyprus_today() + 1, '10:00', '11:00', v_owner) returning id into v_single;

  perform tests.act_as(v_owner);
  v_result := public.cancel_training_series(v_venue, v_a);
  v_list := public.venue_training_series(v_venue);
  perform tests.act_as_postgres();

  assert (v_result ->> 'removed')::integer = 4, format('four future blocks removed, got %s', v_result);
  assert (select array_agg(id) from public.venue_blocks where series_id = v_a) = array[v_past], 'the past one stays';
  assert exists (select 1 from public.venue_blocks where id = v_single), 'a single block stays';
  assert (select count(*) from public.venue_blocks where series_id = v_b) = 4, 'the other series stays';
  assert jsonb_array_length(v_list -> 'series') = 1 and (v_list -> 'series' -> 0 ->> 'id')::uuid = v_b,
    format('only the other series is listed, got %s', v_list);
  assert not public.slot_is_blocked(v_venue, array[v_p1], tests.cyprus_today() + 8, '10:00', '11:00'), 'pitch 1 open again';
  assert public.slot_is_blocked(v_venue, array[v_p1], tests.cyprus_today() + 8, '12:00', '13:00'), 'the other series still blocks';
end $$;

-- 6. Who and what is refused.
do $$
declare
  v_owner uuid := tests.create_user('v1-refuse@futty.test');
  v_other_owner uuid := tests.create_user('v1-refuse-other@futty.test');
  v_player uuid := tests.create_user('v1-refuse-player@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_other uuid := tests.create_venue(p_owner => v_other_owner, p_pitches => 2);
  v_p1 uuid := tests.v1_pitch(v_venue, 1);
  v_closed uuid := tests.v1_pitch(v_venue, 2);
  v_series uuid;
  v_old uuid;
  v_error text;
  v_args text;
begin
  update public.pitches set is_open = false where id = v_closed;
  v_series := (tests.v1_create(v_owner, v_venue, 2, '18:00', 60, 4, array[v_p1]) ->> 'series_id')::uuid;
  insert into public.venue_bookings (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status,
                                     created_by, amount_cents, booking_type)
  values (v_venue, tests.cyprus_today() + 1, '09:00', '10:00', 1, 0, 'Training', 'confirmed', v_owner, 0, 'owner_block')
  returning id into v_old;

  -- The inputs, through both the list and the save.
  foreach v_args in array array[
    format('%L, 2, ''18:00'', 60, 4, %L', v_venue, array[tests.v1_pitch(v_other, 1)]) || '|invalid_pitches',
    format('%L, 2, ''18:00'', 60, 4, %L', v_venue, array[v_closed]) || '|invalid_pitches',
    format('%L, 2, ''18:00'', 60, 4, %L', v_venue, array[v_p1, tests.v1_pitch(v_other, 1)]) || '|invalid_pitches',
    format('%L, 2, ''18:00'', 60, 4, ''{}''', v_venue) || '|no_pitches',
    format('%L, 2, ''18:00'', 60, 4, null', v_venue) || '|no_pitches',
    format('%L, 2, ''18:00'', 60, 5, %L', v_venue, array[v_p1]) || '|invalid_weeks',
    format('%L, 2, ''18:00'', 60, null, %L', v_venue, array[v_p1]) || '|invalid_weeks',
    format('%L, 7, ''18:00'', 60, 4, %L', v_venue, array[v_p1]) || '|invalid_weekday',
    format('%L, 2, ''18:00'', 45, 4, %L', v_venue, array[v_p1]) || '|invalid_training_time',
    format('%L, 2, ''18:15'', 60, 4, %L', v_venue, array[v_p1]) || '|invalid_training_time',
    format('%L, 2, ''23:30'', 60, 4, %L', v_venue, array[v_p1]) || '|invalid_training_time',
    format('%L, 2, null, 60, 4, %L', v_venue, array[v_p1]) || '|invalid_training_time'
  ] loop
    v_error := tests.error_as(v_owner, format('select public.training_series_clashes(%s)', split_part(v_args, '|', 1)));
    assert v_error = split_part(v_args, '|', 2), format('list %s: got %s', v_args, coalesce(v_error, 'no error'));
    v_error := tests.error_as(v_owner, format('select public.create_training_series(%s, null, ''q'')', split_part(v_args, '|', 1)));
    assert v_error = split_part(v_args, '|', 2), format('save %s: got %s', v_args, coalesce(v_error, 'no error'));
  end loop;
  assert not exists (select 1 from public.venue_training_series where venue_id = v_venue and id <> v_series),
    'nothing refused was saved';

  -- Not staff: a player, and another venue's owner.
  foreach v_args in array array[v_player::text, v_other_owner::text] loop
    v_error := tests.error_as(v_args::uuid, format($q$ select public.training_series_clashes(%L, 2, '18:00', 60, 4, %L) $q$,
                                                    v_venue, array[v_p1]));
    assert v_error = 'not_venue_staff', 'list, not staff: ' || coalesce(v_error, 'no error');
    v_error := tests.error_as(v_args::uuid, format($q$ select public.create_training_series(%L, 2, '18:00', 60, 4, %L, null, 'q') $q$,
                                                    v_venue, array[v_p1]));
    assert v_error = 'not_venue_staff', 'save, not staff: ' || coalesce(v_error, 'no error');
    v_error := tests.error_as(v_args::uuid, format('select public.cancel_training_series(%L, %L)', v_venue, v_series));
    assert v_error = 'not_venue_staff', 'cancel, not staff: ' || coalesce(v_error, 'no error');
    v_error := tests.error_as(v_args::uuid, format('select public.venue_training_series(%L)', v_venue));
    assert v_error = 'not_venue_staff', 'series list, not staff: ' || coalesce(v_error, 'no error');
  end loop;

  -- Another venue's owner, through their own venue: this venue's series and old rows stay.
  v_error := tests.error_as(v_other_owner, format('select public.cancel_training_series(%L, %L)', v_other, v_series));
  assert v_error = 'series_not_found', 'another venue''s series: ' || coalesce(v_error, 'no error');
  perform tests.act_as(v_other_owner);
  assert (public.cancel_training_series(v_other, null, array[v_old]) ->> 'removed')::integer = 0, 'another venue''s rows';
  perform tests.act_as_postgres();
  assert (select status from public.venue_bookings where id = v_old) = 'confirmed', 'the old row stays';
  assert (select count(*) from public.venue_blocks where series_id = v_series) = 4, 'the series stays';
  v_error := tests.error_as(v_owner, format('select public.cancel_training_series(%L, null)', v_venue));
  assert v_error = 'series_not_found', 'nothing to cancel: ' || coalesce(v_error, 'no error');

  -- Signed out, and anon.
  foreach v_args in array array[
    format($q$ select public.training_series_clashes(%L, 2, '18:00', 60, 4, %L) $q$, v_venue, array[v_p1]),
    format($q$ select public.create_training_series(%L, 2, '18:00', 60, 4, %L, null, 'q') $q$, v_venue, array[v_p1]),
    format('select public.cancel_training_series(%L, %L)', v_venue, v_series),
    format('select public.venue_training_series(%L)', v_venue)
  ] loop
    v_error := tests.error_as(null, v_args);
    assert v_error = 'not_authenticated', format('signed out %s: got %s', v_args, coalesce(v_error, 'no error'));
    perform tests.act_as_anon();
    v_error := tests.error_of(v_args);
    perform tests.act_as_postgres();
    assert v_error like 'permission denied%', format('anon %s: got %s', v_args, coalesce(v_error, 'no error'));
  end loop;

  -- The internals and the table are not the app's.
  v_error := tests.error_as(v_owner, format($q$ select public.training_series_checked(%L, 2, '18:00', 60, 4, %L) $q$,
                                            v_venue, array[v_p1]));
  assert v_error like 'permission denied%', 'training_series_checked is internal: ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(v_owner, format($q$ select public.training_series_clashes_internal(%L, %L, %L, '18:00', '19:00') $q$,
                                            v_venue, array[v_p1], array[tests.cyprus_today()]));
  assert v_error like 'permission denied%', 'training_series_clashes_internal is internal: ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(v_owner, 'select count(*) from public.venue_training_series');
  assert v_error like 'permission denied%', 'the series table is read through the functions: ' || coalesce(v_error, 'no error');
  assert (select relrowsecurity from pg_class where oid = 'public.venue_training_series'::regclass), 'RLS on';
end $$;

rollback;
