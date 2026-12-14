-- Changing a booking's format while the booker's card payment is only held
-- (Android retest, 14 December, item 7; spec 13 "Moving bookings, refunds
-- until kickoff and phone numbers", section 5: only once the booker's
-- payment is taken). A card payment held in its free hour is taken at the
-- end of it, so the refusal is temporary: payment_not_taken_yet, with the
-- time it is taken (HH:MM, Cyprus time), from booking_move_check
-- (payment_taken_at) and booking_move (the error's detail). Paid with venue
-- credit, or not paid at all, stays not_paid_by_card.
--   1. held by card only: payment_not_taken_yet and the time, both calls;
--   2. held with venue credit, taken with venue credit, not paid at all:
--      not_paid_by_card, no time;
--   3. once taken: the change is allowed, no time;
--   4. a move within the format isn't affected while the payment is held;
--   5. security.
begin;

-- Pitch 1 and Pitch 2 (5-a-side, €60.00) and "Pitch 1 + 2" (7-a-side,
-- €100.00), as in spec 13's examples.
create function tests.nty_venue(p_label text, out venue uuid, out owner uuid, out p1 uuid, out p2 uuid)
language plpgsql
as $$
begin
  owner := tests.create_user(p_label || '-owner-' || left(gen_random_uuid()::text, 8) || '@futty.test');
  venue := tests.create_venue(p_owner => owner, p_pitches => 0);
  p1 := tests.create_pitch(venue, 'Pitch 1', '5-a-side', null, 1);
  p2 := tests.create_pitch(venue, 'Pitch 2', '5-a-side', null, 2);
  insert into public.pitch_combinations (venue_id, format, pitch_ids) values (venue, '7-a-side', array[p1, p2]);
  perform tests.set_price(venue, '5-a-side', 6000);
  perform tests.set_price(venue, '7-a-side', 10000);
end;
$$;

-- A 5 v 5 on Pitch 1, the booker paying for everyone (not paid yet).
create function tests.nty_book(p_venue uuid, p_booker uuid, p_day date, p_start time, p_pitch uuid)
returns public.venue_bookings
language plpgsql
as $$
declare
  v public.venue_bookings;
begin
  perform tests.act_as(p_booker);
  v := public.book_slot(p_venue, p_day, p_start, p_start + interval '1 hour', 1, '5-a-side', 5, 'pay_all', null,
                        array[p_pitch]);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.nty_check(p_user uuid, p_booking uuid, p_day date, p_start time, p_pitches uuid[])
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.booking_move_check(p_booking, p_day, p_start, p_pitches);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- booking_move as p_user: its answer, or its refusal and the refusal's detail.
create function tests.nty_move(p_user uuid, p_booking uuid, p_day date, p_start time, p_pitches uuid[])
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
  v_message text;
  v_detail text;
begin
  perform tests.act_as(p_user);
  begin
    v := public.booking_move(p_booking, p_day, p_start, p_pitches);
  exception when others then
    get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
    v := jsonb_build_object('error', v_message, 'detail', nullif(v_detail, ''));
  end;
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- The time a share is taken, as the dashboard shows it: HH:MM in Cyprus.
create function tests.nty_cyprus_hhmm(p_at timestamptz)
returns text
language sql
immutable
as $$
  select to_char(p_at at time zone 'Asia/Nicosia', 'HH24:MI');
$$;

-- 1. Held by card only (paid 10 minutes ago, in its free hour).
do $$
declare
  v record := tests.nty_venue('nty-held');
  v_day date := tests.cyprus_today() + 3;
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_check jsonb;
  v_move jsonb;
begin
  v_booking := tests.nty_book(v.venue, tests.create_user('nty-held@futty.test'), v_day, '18:00', v.p1);
  v_share := tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_nty_held', interval '10 minutes');
  assert v_share.status = 'authorized', format('only held, got %s', v_share.status);
  assert v_share.capture_due_at > now(), 'taken later, at the end of its free hour';

  v_check := tests.nty_check(v.owner, v_booking.id, v_day, '18:00', array[v.p1, v.p2]);
  assert v_check @> '{"ok": false, "reason": "payment_not_taken_yet"}', format('temporary refusal, got %s', v_check);
  assert v_check ->> 'payment_taken_at' = tests.nty_cyprus_hhmm(v_share.capture_due_at),
    format('taken at %s (Cyprus), got %s', tests.nty_cyprus_hhmm(v_share.capture_due_at), v_check ->> 'payment_taken_at');
  assert v_check ->> 'payment_taken_at' ~ '^\d{2}:\d{2}$', 'HH:MM';

  v_move := tests.nty_move(v.owner, v_booking.id, v_day, '18:00', array[v.p1, v.p2]);
  assert v_move ->> 'error' = 'payment_not_taken_yet', format('booking_move refuses the same, got %s', v_move);
  assert v_move ->> 'detail' = tests.nty_cyprus_hhmm(v_share.capture_due_at),
    format('with the same time, got %s', v_move);
  assert not exists (select 1 from public.booking_format_moves where booking_id = v_booking.id), 'nothing started';
  assert (select format from public.venue_bookings where id = v_booking.id) = '5-a-side', 'nothing changed';
end $$;

-- 2. Credit, or nothing paid: not_paid_by_card, as before, with no time.
do $$
declare
  v record := tests.nty_venue('nty-credit');
  v_day date := tests.cyprus_today() + 3;
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_check jsonb;
  v_move jsonb;
begin
  -- Held, partly with venue credit.
  v_booking := tests.nty_book(v.venue, tests.create_user('nty-credit-held@futty.test'), v_day, '10:00', v.p1);
  perform tests.give_credit(v_booking.created_by, v.venue, 1000);
  v_share := tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_nty_credit_held', interval '10 minutes', 'card', true);
  assert v_share.status = 'authorized' and v_share.credit_cents > 0, format('held with credit, got %s', to_jsonb(v_share));
  v_check := tests.nty_check(v.owner, v_booking.id, v_day, '10:00', array[v.p1, v.p2]);
  assert v_check @> '{"ok": false, "reason": "not_paid_by_card"}', format('credit: not by card, got %s', v_check);
  assert v_check -> 'payment_taken_at' = 'null'::jsonb, format('no time, got %s', v_check);
  v_move := tests.nty_move(v.owner, v_booking.id, v_day, '10:00', array[v.p1, v.p2]);
  assert v_move ->> 'error' = 'not_paid_by_card' and v_move ->> 'detail' is null, format('booking_move too, got %s', v_move);

  -- Taken, partly with venue credit.
  v_booking := tests.nty_book(v.venue, tests.create_user('nty-credit-taken@futty.test'), v_day, '11:00', v.p1);
  perform tests.give_credit(v_booking.created_by, v.venue, 1000);
  v_share := tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_nty_credit_taken', interval '2 hours', 'card', true);
  assert v_share.status = 'paid', format('taken, got %s', v_share.status);
  v_check := tests.nty_check(v.owner, v_booking.id, v_day, '11:00', array[v.p1, v.p2]);
  assert v_check @> '{"ok": false, "reason": "not_paid_by_card"}', format('credit: not by card, got %s', v_check);
  assert v_check -> 'payment_taken_at' = 'null'::jsonb, format('no time, got %s', v_check);

  -- Not paid at all.
  v_booking := tests.nty_book(v.venue, tests.create_user('nty-unpaid@futty.test'), v_day, '12:00', v.p1);
  assert (tests.player(v_booking.id, 0)).status = 'pending', 'not paid';
  v_check := tests.nty_check(v.owner, v_booking.id, v_day, '12:00', array[v.p1, v.p2]);
  assert v_check ->> 'reason' is distinct from 'payment_not_taken_yet', format('nothing held to wait for, got %s', v_check);
  assert v_check -> 'payment_taken_at' = 'null'::jsonb, format('no time, got %s', v_check);
end $$;

-- 3. Once taken (paid 2 hours ago), the change is allowed, with no time.
do $$
declare
  v record := tests.nty_venue('nty-taken');
  v_day date := tests.cyprus_today() + 3;
  v_booking public.venue_bookings;
  v_check jsonb;
begin
  v_booking := tests.nty_book(v.venue, tests.create_user('nty-taken@futty.test'), v_day, '18:00', v.p1);
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_nty_taken', interval '2 hours');
  assert (tests.player(v_booking.id, 0)).status = 'paid', 'taken';
  v_check := tests.nty_check(v.owner, v_booking.id, v_day, '18:00', array[v.p1, v.p2]);
  assert v_check @> '{"ok": true}' and v_check -> 'reason' = 'null'::jsonb, format('allowed, got %s', v_check);
  assert v_check -> 'payment_taken_at' = 'null'::jsonb, format('no time, got %s', v_check);
  -- Worked example E's €41.80, unchanged.
  assert (v_check -> 'format_change' ->> 'charge_cents')::integer = 4180, format('€41.80, got %s', v_check);
end $$;

-- 4. Within its format, a held payment doesn't stop a move.
do $$
declare
  v record := tests.nty_venue('nty-same');
  v_day date := tests.cyprus_today() + 3;
  v_booking public.venue_bookings;
  v_check jsonb;
begin
  v_booking := tests.nty_book(v.venue, tests.create_user('nty-same@futty.test'), v_day, '18:00', v.p1);
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_nty_same', interval '10 minutes');
  v_check := tests.nty_check(v.owner, v_booking.id, v_day, '18:00', array[v.p2]);
  assert v_check @> '{"ok": true}', format('Pitch 1 -> Pitch 2 is fine, got %s', v_check);
  assert v_check -> 'payment_taken_at' = 'null'::jsonb, format('no time, got %s', v_check);
end $$;

-- 5. Security: the time is worked out by an internal function.
do $$
declare
  v_fn text := 'booking_move_payment_taken_at(uuid)';
begin
  assert not has_function_privilege('authenticated', 'public.' || v_fn, 'execute'), 'internal';
  assert not has_function_privilege('anon', 'public.' || v_fn, 'execute'), 'internal (anon)';
  assert has_function_privilege('service_role', 'public.' || v_fn, 'execute'), 'the server''s';
  assert (select p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = ('public.' || v_fn)::regprocedure),
    'sets search_path';
  assert has_function_privilege('authenticated', 'public.booking_move(uuid, date, time, uuid[], text)', 'execute'),
    'the dashboard still moves';
  assert has_function_privilege('authenticated', 'public.booking_move_check(uuid, date, time, uuid[], text)', 'execute'),
    'and asks first';
end $$;

select 'pay-move-payment-not-taken-yet: passed';

rollback;
