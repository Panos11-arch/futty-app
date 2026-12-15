-- Player phone numbers for venues (docs/specs/13-payments-bookings.md
-- "Moving bookings, refunds until kickoff and phone numbers", section 1;
-- spec 05 section 18; decided by Panos, 13 December).
--   Phone is required: sign-up stores it, one account per number (compared
--   in one normalised form; numbers already shared stay until changed), and
--   the server refuses to create or join a booking without one
--   (phone_required).
--   venue_booking_phones: a venue's staff see the phone of every player on a
--   booking at their venue (booker and every player with a share). Adults
--   (18 or over on the booking day): upcoming and the last 90 days.
--   Under-18s, and a player with no date of birth: upcoming only, until the
--   booking ends. Anyone else gets nothing.
begin;

-- ---- 1. Sign-up stores the phone; one account per number ------------------

do $$
declare
  v_a uuid := tests.create_user('pp-signup-a@futty.test', '{"phone": "+357 99 123456"}');
  v_b uuid := tests.create_user('pp-signup-b@futty.test', '{"phone": "99123456"}');
begin
  assert (select phone from public.profiles where id = v_a) = '+357 99 123456', 'sign-up stores the phone';
  -- The same number in another form: the account is made, without the number
  -- (asked again before booking).
  assert (select phone from public.profiles where id = v_b) is null, 'a taken number is not copied at sign-up';

  perform tests.act_as(v_b);
  assert tests.error_of(format('update public.profiles set phone = %L where id = %L', '+35799123456', v_b))
         = 'phone_taken', 'another account already uses this mobile';
  assert tests.error_of(format('update public.profiles set phone = %L where id = %L', '0035799123456', v_b))
         = 'phone_taken', '00 is +';
  assert tests.error_of(format('update public.profiles set phone = %L where id = %L', '+357 99 654321', v_b)) is null,
         'a free number saves';
  perform tests.act_as_postgres();
  assert (select phone from public.profiles where id = v_b) = '+357 99 654321', 'saved';
end $$;

-- Numbers two accounts already share stay; each can still save the rest of
-- their profile, and save the same number again.
do $$
declare
  v_a uuid := tests.create_user('pp-dup-a@futty.test', '{"phone": "+357 96 111111"}');
  v_b uuid := tests.create_user('pp-dup-b@futty.test');
begin
  alter table public.profiles disable trigger profiles_phone_unique;
  update public.profiles set phone = '96111111' where id = v_b;
  alter table public.profiles enable trigger profiles_phone_unique;

  perform tests.act_as(v_b);
  assert tests.error_of(format('update public.profiles set city = %L, phone = %L where id = %L',
                               'Limassol', '96111111', v_b)) is null, 'the same number again is fine';
  perform tests.act_as_postgres();
  assert (select city from public.profiles where id = v_b) = 'Limassol', 'the rest of the profile saved';
end $$;

-- ---- 2. No phone: the server refuses to create or join a booking -----------

do $$
declare
  v_owner uuid := tests.create_user('pp-req-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_booker uuid := tests.create_user('pp-req-booker@futty.test');
  v_joiner uuid := tests.create_user('pp-req-joiner@futty.test');
  v_booking public.venue_bookings;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  update public.profiles set phone = null where id in (v_booker, v_joiner);

  perform tests.act_as(v_booker);
  assert tests.error_of(format(
           'select public.book_slot(%L, %L, %L, %L, 1, %L, 5, %L)',
           v_venue, tests.cyprus_today() + 3, '19:00', '20:00', '5-a-side', 'each_pays_own_spot'))
         = 'phone_required', 'no booking without a phone';
  perform tests.act_as_postgres();
  assert not exists (select 1 from public.venue_bookings where venue_id = v_venue), 'nothing was booked';

  update public.profiles set phone = '+357 96 222222' where id = v_booker;
  perform tests.act_as(v_booker);
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 3, '19:00', '20:00', 1, '5-a-side', 5, 'each_pays_own_spot');
  perform tests.act_as_postgres();
  assert v_booking.id is not null, 'with a phone the booking is made';

  perform tests.act_as(v_joiner);
  assert tests.error_of(format('select tests.join_booking(%L, %L)', v_booking.id, v_joiner)) = 'phone_required',
         'no joining without a phone';
  perform tests.act_as_postgres();
  update public.profiles set phone = '+357 96 333333' where id = v_joiner;
  perform tests.act_as(v_joiner);
  assert (tests.join_booking(v_booking.id, v_joiner)).id is not null, 'with a phone the player joins';
  perform tests.act_as_postgres();
end $$;

-- ---- 3. What a venue's staff see -------------------------------------------

-- A booking at p_venue with the booker and p_others players, its 30-minute
-- game moved to kick off at p_kickoff. Booked p_day days ahead first, so one
-- booker's games don't clash.
create or replace function tests.pp_game(p_venue uuid, p_booker uuid, p_others integer, p_label text,
                                         p_kickoff timestamptz, p_day integer default 3)
returns public.venue_bookings
language plpgsql
as $$
declare
  v_booking public.venue_bookings;
begin
  v_booking := tests.booking_with_players(p_booker, p_venue, 'each_pays_own_spot', p_others,
                                          tests.cyprus_today() + p_day, '19:00', '20:00', p_label);
  perform tests.set_kickoff(v_booking.id, p_kickoff);
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  return v_booking;
end;
$$;

do $$
declare
  v_owner uuid := tests.create_user('pp-see-owner@futty.test');
  v_other_owner uuid := tests.create_user('pp-see-other-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_other_venue uuid := tests.create_venue(p_owner => v_other_owner, p_pitches => 1);
  v_booker uuid := tests.create_user('pp-see-booker@futty.test',
                                     '{"full_name": "Booker Adult", "phone": "+357 96 444444"}');
  v_minor uuid := tests.create_user('pp-see-minor@futty.test',
                                    jsonb_build_object('full_name', 'Young Player', 'phone', '+357 96 555555',
                                                       'date_of_birth', (tests.cyprus_today() - interval '16 years')::date));
  v_b public.venue_bookings;
  v_rows jsonb;
  v_row jsonb;
  v_player uuid;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.set_price(v_other_venue, '5-a-side', 6000);
  v_b := tests.pp_game(v_venue, v_booker, 2, 'pp-see', now() + interval '2 days');
  perform tests.act_as(v_minor);
  perform tests.join_booking(v_b.id, v_minor);
  perform tests.act_as_postgres();

  -- Staff: booker, both players and the under-18, with name and phone.
  perform tests.act_as(v_owner);
  select jsonb_agg(to_jsonb(r)) into v_rows from public.venue_booking_phones(v_venue) r;
  perform tests.act_as_postgres();
  assert jsonb_array_length(v_rows) = 4, format('everyone on the booking: %s', v_rows);
  select r into v_row from jsonb_array_elements(v_rows) r where r ->> 'profile_id' = v_booker::text;
  assert v_row ->> 'booking_id' = v_b.id::text and v_row ->> 'name' = 'Booker Adult'
         and v_row ->> 'phone' = '+357 96 444444' and (v_row ->> 'is_booker')::boolean
         and not (v_row ->> 'is_minor')::boolean, format('the booker: %s', v_row);
  select r into v_row from jsonb_array_elements(v_rows) r where r ->> 'profile_id' = v_minor::text;
  assert v_row ->> 'phone' = '+357 96 555555' and (v_row ->> 'is_minor')::boolean
         and not (v_row ->> 'is_booker')::boolean, format('the under-18: %s', v_row);
  assert not exists (select 1 from jsonb_array_elements(v_rows) r where r ? 'email'), 'never the email';

  -- One booking only.
  perform tests.act_as(v_owner);
  assert (select count(*) from public.venue_booking_phones(v_venue, v_b.id)) = 4, 'one booking';
  assert (select count(*) from public.venue_booking_phones(v_venue, gen_random_uuid())) = 0, 'not this booking';
  perform tests.act_as_postgres();

  -- Another venue's staff, a non-staff player, someone signed out: nothing.
  perform tests.act_as(v_other_owner);
  assert (select count(*) from public.venue_booking_phones(v_venue)) = 0, 'another venue''s staff get nothing';
  assert (select count(*) from public.venue_booking_phones(v_other_venue)) = 0, 'their own venue has no such players';
  assert (select count(*) from public.venue_booking_phones(v_venue, v_b.id)) = 0, 'nor by booking id';
  perform tests.act_as(v_booker);
  assert (select count(*) from public.venue_booking_phones(v_venue)) = 0, 'a player who isn''t staff gets nothing';
  perform tests.act_as_anon();
  assert tests.error_of(format('select * from public.venue_booking_phones(%L)', v_venue)) is not null,
         'signed out can''t call it';
  perform tests.act_as_postgres();

  -- A cancelled player isn't listed.
  v_player := (tests.player(v_b.id, 1)).profile_id;
  update public.booking_payment_shares set status = 'cancelled' where booking_id = v_b.id and profile_id = v_player;
  perform tests.act_as(v_owner);
  assert not exists (select 1 from public.venue_booking_phones(v_venue) r where r.profile_id = v_player),
         'a cancelled player isn''t listed';
  assert (select count(*) from public.venue_booking_phones(v_venue)) = 3, 'the rest stay';
  perform tests.act_as_postgres();

  -- A cancelled booking isn't listed.
  update public.venue_bookings set status = 'cancelled' where id = v_b.id;
  perform tests.act_as(v_owner);
  assert (select count(*) from public.venue_booking_phones(v_venue)) = 0, 'a cancelled booking isn''t listed';
  perform tests.act_as_postgres();
end $$;

-- Adults: the last 90 days. Under-18s: until the booking ends.
do $$
declare
  v_owner uuid := tests.create_user('pp-time-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_adult uuid := tests.create_user('pp-time-adult@futty.test');
  v_minor uuid := tests.create_user('pp-time-minor@futty.test',
                                    jsonb_build_object('date_of_birth', (tests.cyprus_today() - interval '17 years')::date));
  v_no_dob uuid := tests.create_user('pp-time-nodob@futty.test');
  -- 18 today: an adult on a booking today, a minor on one a year ago.
  v_turns uuid := tests.create_user('pp-time-turns@futty.test',
                                    jsonb_build_object('date_of_birth', (tests.cyprus_today() - interval '18 years')::date));
  v_ended public.venue_bookings;
  v_old public.venue_bookings;
  v_recent public.venue_bookings;
  v_playing public.venue_bookings;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  update public.profiles set date_of_birth = null where id = v_no_dob;

  -- Ended an hour ago: the adult booker stays, the under-18 and the player
  -- with no date of birth are gone.
  v_ended := tests.pp_game(v_venue, v_adult, 0, 'pp-ended', now() - interval '90 minutes', 1);
  perform tests.act_as(v_minor);
  perform tests.join_booking(v_ended.id, v_minor);
  perform tests.act_as(v_no_dob);
  perform tests.join_booking(v_ended.id, v_no_dob);
  perform tests.act_as(v_owner);
  assert exists (select 1 from public.venue_booking_phones(v_venue, v_ended.id) r where r.profile_id = v_adult),
         'an adult stays after the game';
  assert not exists (select 1 from public.venue_booking_phones(v_venue, v_ended.id) r where r.profile_id = v_minor),
         'an under-18 is gone once the game ends';
  assert not exists (select 1 from public.venue_booking_phones(v_venue, v_ended.id) r where r.profile_id = v_no_dob),
         'no date of birth counts as under 18';
  perform tests.act_as_postgres();

  -- Being played now (ends in 10 minutes): the under-18 is still listed.
  v_playing := tests.pp_game(v_venue, v_adult, 0, 'pp-playing', now() - interval '20 minutes', 2);
  perform tests.act_as(v_minor);
  perform tests.join_booking(v_playing.id, v_minor);
  perform tests.act_as(v_owner);
  assert exists (select 1 from public.venue_booking_phones(v_venue, v_playing.id) r
                 where r.profile_id = v_minor and r.is_minor), 'an under-18 is listed until the booking ends';
  perform tests.act_as_postgres();

  -- 89 days ago: listed. 91 days ago: gone.
  v_recent := tests.pp_game(v_venue, v_adult, 0, 'pp-recent', now() - interval '89 days', 3);
  v_old := tests.pp_game(v_venue, v_adult, 0, 'pp-old', now() - interval '91 days', 4);
  perform tests.act_as(v_owner);
  assert exists (select 1 from public.venue_booking_phones(v_venue, v_recent.id)), 'an adult 89 days ago is listed';
  assert not exists (select 1 from public.venue_booking_phones(v_venue, v_old.id)), 'an adult at 91 days is gone';
  perform tests.act_as_postgres();

  -- Age on the booking day: 18 today, but 17 on yesterday's game, so gone
  -- once it ended (the adult booker stays). Yesterday at 12:00 Cyprus time,
  -- not now() - 1 day: late in the evening that game ran past midnight into
  -- today, when the player is already 18, and the test failed.
  v_old := tests.pp_game(v_venue, v_adult, 0, 'pp-yesterday',
                         ((tests.cyprus_today() - 1)::timestamp + time '12:00') at time zone 'Asia/Nicosia', 5);
  perform tests.act_as(v_turns);
  perform tests.join_booking(v_old.id, v_turns);
  perform tests.act_as(v_owner);
  assert exists (select 1 from public.venue_booking_phones(v_venue, v_old.id) r where r.profile_id = v_adult)
         and not exists (select 1 from public.venue_booking_phones(v_venue, v_old.id) r where r.profile_id = v_turns),
         'under 18 on the booking day: gone once it ended';
  perform tests.act_as_postgres();
end $$;

-- ---- 4. Grants -------------------------------------------------------------

do $$
begin
  assert has_function_privilege('authenticated', 'public.venue_booking_phones(uuid, uuid)', 'execute'), 'staff call it';
  assert not has_function_privilege('anon', 'public.venue_booking_phones(uuid, uuid)', 'execute'), 'not signed out';
  assert not has_function_privilege('authenticated', 'public.profile_phone_key(text)', 'execute'), 'internal';
  assert not has_function_privilege('authenticated', 'public.profile_has_phone(uuid)', 'execute'), 'internal';
  assert (select prosecdef and proconfig @> array['search_path=""']
          from pg_proc where oid = 'public.venue_booking_phones(uuid, uuid)'::regprocedure),
         'security definer, empty search_path';
end $$;

rollback;
