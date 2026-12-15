-- The cancel quote's people: one line per person, their payments already
-- added up by the server, for the sheet's words (Dimitris's review on #535;
-- CLAUDE.md rule 2: the app only shows amounts the server returns). After a
-- format change to a bigger size the plan has two lines for the booker (the
-- original payment and the difference, docs/specs/13-payments-bookings.md
-- worked example E: €64.50 + €41.80); cancellation_quote now also sends
-- `people`, one line per person with those totals, beside the lines the
-- cancel itself uses, which don't change.
--   1. worked example J: after E, the venue cancels: one line for the
--      booker, €106.30 back to the card; the lines and the quote token are
--      the plan's, unchanged;
--   2. worked example I: after E, the booker cancels in window 2: one line,
--      €7.00 kept and €99.30 back;
--   3. an ordinary booking (no format change): each person's line is their
--      share line's amounts, unchanged; a guarantee stays out of people.
begin;

-- Pitch 1 and Pitch 2 (5-a-side, €60.00) and "Pitch 1 + 2" (7-a-side,
-- €100.00), as in spec 13's examples.
create function tests.qp_venue(p_label text, out venue uuid, out owner uuid, out p1 uuid, out p2 uuid)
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

-- A whole-pitch booking p_booker paid for everyone at p_paid_ago (taken),
-- with p_players more players who joined a day ago.
create function tests.qp_book(p_venue uuid, p_booker uuid, p_day date, p_pitches uuid[], p_intent text,
                              p_players integer default 0, p_paid_ago interval default interval '2 hours')
returns public.venue_bookings
language plpgsql
as $$
declare
  v public.venue_bookings;
  i integer;
begin
  perform tests.act_as(p_booker);
  v := public.book_slot(p_venue, p_day, '18:00', '19:00', cardinality(p_pitches), '5-a-side', 5, 'pay_all', null, p_pitches);
  perform tests.act_as_postgres();
  perform tests.pay_ago((tests.player(v.id, 0)).id, p_intent, p_paid_ago);
  for i in 1 .. p_players loop
    perform public.add_booking_share_internal(v.id, tests.create_user(format('qp-p%s-%s@futty.test', i, gen_random_uuid())));
  end loop;
  update public.booking_payment_shares s set created_at = now() - interval '1 day' where s.booking_id = v.id;
  select * into v from public.venue_bookings where id = v.id;
  return v;
end;
$$;

-- Worked example E: the venue moves it to a 7 v 7 on Pitch 1 + 2 and the
-- €41.80 difference is paid (the webhook). Returns the format change.
create function tests.qp_upsize(p record, p_booking uuid, p_day date, p_intent text)
returns public.booking_format_moves
language plpgsql
as $$
declare
  v_change public.booking_format_moves;
begin
  perform tests.act_as(p.owner);
  perform public.booking_move(p_booking, p_day, '18:00', array[p.p1, p.p2]);
  perform tests.act_as_postgres();
  select * into v_change from public.booking_format_moves where booking_id = p_booking order by created_at desc, id desc limit 1;
  perform tests.act_as_service_role();
  perform public.move_format_charge_sent(v_change.id, p_intent);
  perform public.booking_move_format_paid(v_change.id, p_intent, v_change.amount_cents, tests.stripe_fee(v_change.amount_cents));
  perform tests.act_as_postgres();
  select * into v_change from public.booking_format_moves where id = v_change.id;
  return v_change;
end;
$$;

-- The quote the screen reads, as p_profile.
create function tests.qp_quote(p_booking uuid, p_scope text, p_profile uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_profile);
  v := public.cancellation_quote(p_booking, p_scope);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- The person line for one profile.
create function tests.qp_person(p_quote jsonb, p_profile uuid)
returns jsonb
language sql
immutable
as $$
  select p from jsonb_array_elements(p_quote -> 'people') p where p ->> 'profile_id' = p_profile::text;
$$;

-- 1. Worked example J: after E, the venue cancels.
do $$
declare
  v record := tests.qp_venue('qp-j');
  v_day date := tests.cyprus_today() + 3;
  v_booker uuid := tests.create_user('qp-j-booker@futty.test');
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_change public.booking_format_moves;
  v_quote jsonb;
  v_plan jsonb;
  v_person jsonb;
begin
  v_booking := tests.qp_book(v.venue, v_booker, v_day, array[v.p1], 'pi_qp_j');
  v_share := tests.player(v_booking.id, 0);
  v_change := tests.qp_upsize(v, v_booking.id, v_day, 'pi_qp_j_move');
  assert v_change.amount_cents = 4180, format('example E''s difference is €41.80, got %s', v_change.amount_cents);

  v_quote := tests.qp_quote(v_booking.id, 'venue', v.owner);
  v_plan := tests.plan(v_booking.id, 'venue', v.owner);

  -- The lines the cancel uses are the plan's, unchanged: two for the booker.
  assert v_quote -> 'lines' = v_plan -> 'lines', format('the lines are the plan''s, got %s', v_quote -> 'lines');
  assert v_quote ->> 'quote' = v_plan ->> 'quote', 'the quote token is the plan''s';
  assert tests.quote_line(v_quote, v_share.id) @> '{"refund_cents": 6450}', 'the original payment line still says €64.50';
  assert exists (select 1 from jsonb_array_elements(v_quote -> 'lines') l
                 where l @> jsonb_build_object('move_charge_id', v_change.id, 'refund_cents', 4180)),
    'the difference line still says €41.80';

  -- People: one line for the booker, already added up.
  assert jsonb_array_length(v_quote -> 'people') = 1, format('one person, got %s', v_quote -> 'people');
  v_person := tests.qp_person(v_quote, v_booker);
  assert v_person @> jsonb_build_object('share_id', v_share.id, 'is_booker', true, 'window', 'venue', 'action', 'refund',
                                        'paid_cents', 10630, 'refund_cents', 10630, 'value_cents', 10630,
                                        'kept_cents', 0, 'credit_used_cents', 0, 'cash_back_cents', 0),
    format('€106.30 back to the booker''s card, got %s', v_person);

  -- Cancelling with the same quote still works, and gives €106.30 back.
  perform tests.cancel(v_booking.id, 'venue', v.owner);
  assert (select status from public.venue_bookings where id = v_booking.id) = 'cancelled', 'cancelled';
end $$;

-- 2. Worked example I: after E, the booker cancels in window 2 (the
-- difference has no free hour of its own): €7.00 kept, €99.30 back.
do $$
declare
  v record := tests.qp_venue('qp-i');
  v_day date := tests.cyprus_today() + 3;
  v_booker uuid := tests.create_user('qp-i-booker@futty.test');
  v_booking public.venue_bookings;
  v_change public.booking_format_moves;
  v_quote jsonb;
  v_person jsonb;
begin
  v_booking := tests.qp_book(v.venue, v_booker, v_day, array[v.p1], 'pi_qp_i');
  v_change := tests.qp_upsize(v, v_booking.id, v_day, 'pi_qp_i_move');
  assert v_change.status = 'moved', 'E done';

  v_quote := tests.qp_quote(v_booking.id, 'whole_team', v_booker);
  assert (select count(*) from jsonb_array_elements(v_quote -> 'lines') l
          where l ->> 'profile_id' = v_booker::text and (l ->> 'share_id' is not null or l ? 'move_charge_id')) = 2,
    format('two lines for the booker, got %s', v_quote -> 'lines');
  v_person := tests.qp_person(v_quote, v_booker);
  assert v_person @> '{"window": "middle", "action": "keep_and_refund", "paid_cents": 10630, "kept_cents": 700, "refund_cents": 9930}',
    format('€7.00 kept and €99.30 back, got %s', v_person);
end $$;

-- 3. An ordinary booking: no format change. Each person's line is their
-- share line's amounts.
do $$
declare
  v record := tests.qp_venue('qp-o');
  v_day date := tests.cyprus_today() + 3;
  v_booker uuid := tests.create_user('qp-o-booker@futty.test');
  v_booking public.venue_bookings;
  v_quote jsonb;
  v_line jsonb;
  v_person jsonb;
  k text;
begin
  v_booking := tests.qp_book(v.venue, v_booker, v_day, array[v.p1], 'pi_qp_o', p_players => 2);
  v_quote := tests.qp_quote(v_booking.id, 'venue', v.owner);
  assert v_quote -> 'lines' = tests.plan(v_booking.id, 'venue', v.owner) -> 'lines', 'the lines are the plan''s';
  assert jsonb_array_length(v_quote -> 'people') = 3, format('the booker and the two who joined, got %s', v_quote -> 'people');
  assert (v_quote -> 'people' -> 0 ->> 'profile_id')::uuid = v_booker, 'in the lines'' order: the booker first';

  for v_line in select l from jsonb_array_elements(v_quote -> 'lines') l where l ->> 'share_id' is not null loop
    v_person := tests.qp_person(v_quote, (v_line ->> 'profile_id')::uuid);
    assert v_person ->> 'share_id' = v_line ->> 'share_id', 'the person''s share';
    foreach k in array array['is_booker', 'window', 'action', 'paid_cents', 'fee_cents', 'credit_used_cents', 'value_cents',
                             'kept_cents', 'credit_cents', 'refund_cents', 'cash_back_cents', 'cash_kept_cents'] loop
      assert v_person -> k = v_line -> k, format('%s is the share line''s: %s, got %s', k, v_line -> k, v_person -> k);
    end loop;
  end loop;
  assert (tests.qp_person(v_quote, v_booker) ->> 'refund_cents')::integer = 6450, 'the booker: €64.50 back';
end $$;

rollback;
