-- The no-opponent choice closes 6 hours before kickoff on every booking
-- (docs/specs/13-payments-bookings.md, "Venue cancellation policy": only the
-- refund timings follow the booking's cutoff; Panos kept the no-opponent
-- deadline on app_rules' 6 hours, 7 and 10 December). On a venue with a
-- 12-hour cutoff:
--   1. booking_v2_detail: 10 hours before kickoff the choice is still due,
--      and "Choose by" is 6 hours before kickoff, the same moment as
--      booking_no_opponent_quote;
--   2. booking_side_left ("No opponent any more"), 18 hours before kickoff:
--      the notice says 6 hours and carries cutoff_minutes 360;
--   3. a side leaving 10 hours before kickoff is still late on a 12-hour
--      booking (unchanged): the game goes ahead.
begin;
-- Each notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

update public.booking_v2_settings set half_pitch_enabled = true;

-- A half pitch on a venue with the default 12-hour cutoff, booked by side A
-- paying for everyone, its hold taken.
create function tests.nos_book(p_label text, out booking uuid, out booker uuid, out venue uuid)
language plpgsql
as $$
declare
  v public.venue_bookings;
begin
  booker := tests.create_user('nos-' || p_label || '-a@futty.test');
  venue := tests.create_venue(p_pitches => 0);
  perform tests.create_pitch(venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(venue, '5-a-side', 4000);
  perform tests.act_as(booker);
  v := public.book_slot(venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, 'pay_all', p_kind => 'half');
  perform tests.act_as_postgres();
  booking := v.id;
  perform tests.hold_share((tests.share_of(booking, booker)).id, 'pi_nos_' || p_label || '_' || gen_random_uuid());
end;
$$;

-- Side B joins, paying for everyone.
create function tests.nos_side_b(p_booking uuid, p_booker uuid, p_label text)
returns uuid
language plpgsql
as $$
declare
  v_b uuid := tests.create_user('nos-' || p_label || '-b@futty.test');
  v_post public.squad_posts;
begin
  perform tests.act_as(p_booker);
  v_post := public.publish_booking(p_booking, 'opposition');
  perform tests.act_as(v_b);
  perform public.accept_opposition_post(v_post.id, 'pay_all');
  perform tests.act_as_postgres();
  perform tests.hold_share((tests.share_of(p_booking, v_b)).id, 'pi_nos_' || p_label || '_b_' || gen_random_uuid());
  return v_b;
end;
$$;

-- 1. The booking screen: due until 6 hours before kickoff, not the 12-hour cutoff.
do $$
declare
  s record := tests.nos_book('screen');
  v_kickoff timestamptz;
  d jsonb;
  q jsonb;
begin
  assert (select refund_cutoff_hours from public.venue_bookings where id = s.booking) = 12,
    'the booking has the venue''s 12-hour cutoff';
  perform tests.set_kickoff(s.booking, now() + interval '10 hours');
  update public.venue_bookings set no_opponent_at = now(), no_opponent_choice = null where id = s.booking;
  v_kickoff := tests.kickoff_of(s.booking);

  d := public.booking_v2_detail(s.booking, s.booker) -> 'no_opponent';
  assert d is not null, 'the booking shows the no-opponent choice';
  assert (d ->> 'due')::boolean, format('10 hours before kickoff the choice is still due, got %s', d);
  assert (d ->> 'choose_by')::timestamptz = v_kickoff - interval '6 hours',
    format('"Choose by" is 6 hours before kickoff, got %s', d);

  perform tests.act_as(s.booker);
  q := public.booking_no_opponent_quote(s.booking);
  perform tests.act_as_postgres();
  assert (q ->> 'choose_by')::timestamptz = (d ->> 'choose_by')::timestamptz,
    format('the screen and the quote agree, got %s and %s', d ->> 'choose_by', q ->> 'choose_by');

  -- 5 hours before kickoff: past the 6 hours, no longer due.
  perform tests.set_kickoff(s.booking, now() + interval '5 hours');
  d := public.booking_v2_detail(s.booking, s.booker) -> 'no_opponent';
  assert not (d ->> 'due')::boolean, format('5 hours before kickoff the choice has closed, got %s', d);
end $$;

-- 2. "No opponent any more": side B leaves 18 hours before kickoff.
do $$
declare
  s record := tests.nos_book('left');
  v_b uuid := tests.nos_side_b(s.booking, s.booker, 'left');
  n public.notifications;
begin
  perform tests.set_kickoff(s.booking, now() + interval '18 hours');
  perform public.booking_side_left(s.booking, v_b);
  select * into n from public.notifications
  where profile_id = s.booker and type = 'no_opponent' and data ->> 'bookingId' = s.booking::text
  order by created_at desc limit 1;
  assert n.id is not null, 'the booker hears there is no opponent any more';
  assert n.title = 'No opponent any more', format('the title, got %s', n.title);
  assert n.data ->> 'variant' = 'any_more', format('the variant, got %s', n.data);
  assert (n.data ->> 'cutoff_minutes')::integer = 360, format('6 hours = 360 minutes, got %s', n.data ->> 'cutoff_minutes');
  assert n.body like '%If you don''t choose by 6 hours before kickoff, it''s cancelled free.',
    format('the notice says 6 hours, got %s', n.body);
  assert n.body not like '%12 hours%', format('never the booking''s 12 hours, got %s', n.body);
end $$;

-- 3. Unchanged: a side leaving inside the booking's 12-hour cutoff is late,
-- and the game goes ahead.
do $$
declare
  s record := tests.nos_book('late');
  v_b uuid := tests.nos_side_b(s.booking, s.booker, 'late');
  n public.notifications;
begin
  perform tests.set_kickoff(s.booking, now() + interval '10 hours');
  perform public.booking_side_left(s.booking, v_b);
  select * into n from public.notifications
  where profile_id = s.booker and type = 'opposition_left' and data ->> 'bookingId' = s.booking::text
  order by created_at desc limit 1;
  assert n.data ->> 'variant' = 'late', format('inside the 12 hours: late, got %s', n.data);
  assert (n.data ->> 'cutoff_minutes')::integer = 720, format('the booking''s 12 hours, got %s', n.data);
  assert not exists (select 1 from public.notifications
                     where profile_id = s.booker and type = 'no_opponent' and data ->> 'bookingId' = s.booking::text),
    'no no-opponent choice: the game goes ahead';
end $$;

rollback;
