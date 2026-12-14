-- The booking's cancel timeline (booking_cancellation_moments, spec 13 "What
-- players see") never promises more than a cancel gives (iPhone retest, 14
-- December): it counts what is left of the payment and the players exactly
-- as the cancellation quote does. 7-a-side €100.00 on Pitch 1 + 2, 5-a-side
-- €60.00, service fee €0.45 per player, €0.50 kept per player in window 2:
--   1. a 7 v 7 the booker paid for everyone (€106.30) switched to 5 v 5
--      (€40.00 back to the card): window 2 shows €7.00 kept, €59.30 back,
--      as the quote; «Who's playing» shows his net paid, €66.30 (Panos, 14
--      December); Your payments shows the €40.00 refund and €66.30 paid;
--   2. the same booking after a goodwill refund (€60.00 back to the card):
--      window 2 shows €6.30 kept and nothing back, as the quote;
--   3. spec 13 worked example E then I: a 5 v 5 moved to a 7 v 7 (€106.30
--      in total): window 2 shows €7.00 kept, €99.30 back, as the quote;
--      «Who's playing» shows €106.30 (both payments);
--   4. worked example G: a 7 v 7 moved to a 5 v 5 (€40.00 back): the
--      timeline matches the quote;
--   5. a half pitch where each side paid for everyone (€22.25): each
--      captain's fee counts his side's 5 players, as the quote.
begin;

-- The caller's three moments.
create function tests.cml_moments(p_user uuid, p_booking uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.booking_cancellation_moments(p_booking);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- The amount «Who's playing» shows p_user for the booking's booker.
create function tests.cml_roster_booker(p_user uuid, p_booking uuid)
returns integer
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.booking_detail(p_booking);
  perform tests.act_as_postgres();
  return (select (e ->> 'amount_cents')::integer from jsonb_array_elements(v -> 'roster') e
          where (e ->> 'is_booker')::boolean);
end;
$$;

-- What the quote keeps and gives back (card, credit) over all its lines.
create function tests.cml_quote(p_plan jsonb, out kept integer, out card_back integer, out credit_back integer)
language sql
immutable
as $$
  select sum((l ->> 'kept_cents')::integer)::integer, sum((l ->> 'refund_cents')::integer)::integer,
         sum((l ->> 'credit_cents')::integer)::integer
  from jsonb_array_elements(p_plan -> 'lines') l;
$$;

-- The timeline's window 2 says what the quote does now (in window 2).
create function tests.cml_same(p_booking uuid, p_scope text, p_user uuid)
returns void
language plpgsql
as $$
declare
  m jsonb := tests.cml_moments(p_user, p_booking);
  p jsonb := tests.plan(p_booking, p_scope, p_user);
  q record := tests.cml_quote(p);
begin
  assert (select bool_and(l ->> 'window' = 'middle') from jsonb_array_elements(p -> 'lines') l
          where (l ->> 'value_cents')::integer > 0), format('the quote is in window 2, got %s', p);
  assert ((m ->> 'fee_cents')::integer, (m ->> 'card_back_cents')::integer, (m ->> 'credit_back_cents')::integer)
         = (q.kept, q.card_back, q.credit_back),
    format('the timeline (%s) says what the quote does (%s)', m, row_to_json(q));
end;
$$;

-- A €100 7-a-side booking on Pitch 1 + 2, 5-a-side €60, the booker paying
-- for everyone two hours ago (taken), and 13 players joined.
create function tests.cml_seven(p_label text)
returns public.venue_bookings
language plpgsql
as $$
declare
  v_owner uuid := tests.create_user(p_label || '-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_booking public.venue_bookings;
  v_player uuid;
  i integer;
begin
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '7-a-side', 10000);
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.act_as(tests.create_user(p_label || '-booker@futty.test'));
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 2, '7-a-side', 5, 'pay_all');
  perform tests.act_as_postgres();
  for i in 1 .. 13 loop
    v_player := tests.create_user(format('%s-%s@futty.test', p_label, i));
    perform public.add_booking_share_internal(v_booking.id, v_player);
    update public.booking_payment_shares set created_at = created_at + make_interval(secs => i)
    where booking_id = v_booking.id and profile_id = v_player;
  end loop;
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_' || p_label, interval '2 hours');
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  return v_booking;
end;
$$;

-- The booker switches it to 5 v 5 (the last 4 to join go), and
-- run-payment-jobs gives the €40.00 back, Stripe answering.
create function tests.cml_switch_to_five(p_booking uuid)
returns void
language plpgsql
as $$
declare
  v record;
begin
  perform tests.act_as((select created_by from public.venue_bookings where id = p_booking));
  perform public.switch_players_per_side(p_booking, 5, (
    select jsonb_object_agg((tests.player(p_booking, n)).id::text, 'remove') from unnest(array[10, 11, 12, 13]) n));
  perform tests.act_as_postgres();
  for v in select * from public.cancellation_work(null) loop
    if v.kind = 'release' then
      perform public.cancellation_line_done(v.line_id, case when v.stripe_intent_id is null then 'nothing' else 'cancelled' end);
    else
      perform public.cancellation_line_card_refunded(v.line_id,
        case when v.amount_cents > 0 then 're_cml_' || replace(v.line_id::text, '-', '') end, v.amount_cents);
    end if;
  end loop;
  for v in select * from public.switch_refunds_due() loop
    perform public.switch_refund_done(v.share_id, 're_cmlsw_' || replace(v.share_id::text, '-', ''), v.amount_cents);
  end loop;
end;
$$;

-- Pitch 1 and Pitch 2 (5-a-side, €60.00) and "Pitch 1 + 2" (7-a-side,
-- €100.00), as in spec 13's examples.
create function tests.cml_venue(p_label text, out venue uuid, out owner uuid, out p1 uuid, out p2 uuid)
language plpgsql
as $$
begin
  owner := tests.create_user(p_label || '-owner@futty.test');
  venue := tests.create_venue(p_owner => owner, p_pitches => 0);
  p1 := tests.create_pitch(venue, 'Pitch 1', '5-a-side', null, 1);
  p2 := tests.create_pitch(venue, 'Pitch 2', '5-a-side', null, 2);
  insert into public.pitch_combinations (venue_id, format, pitch_ids) values (venue, '7-a-side', array[p1, p2]);
  perform tests.set_price(venue, '5-a-side', 6000);
  perform tests.set_price(venue, '7-a-side', 10000);
end;
$$;

-- A whole-pitch booking p_booker paid for everyone two hours ago (taken).
create function tests.cml_book(p_venue uuid, p_booker uuid, p_pitches uuid[], p_format text, p_intent text)
returns public.venue_bookings
language plpgsql
as $$
declare
  v public.venue_bookings;
begin
  perform tests.act_as(p_booker);
  v := public.book_slot(p_venue, tests.cyprus_today() + 3, '18:00', '19:00', cardinality(p_pitches), p_format, 5,
                        'pay_all', null, p_pitches);
  perform tests.act_as_postgres();
  perform tests.pay_ago((tests.player(v.id, 0)).id, p_intent, interval '2 hours');
  select * into v from public.venue_bookings where id = v.id;
  return v;
end;
$$;

-- The venue moves the booking onto p_pitches at the same time; a bigger
-- format's difference is charged and paid (worked example E), a smaller
-- one's refunded (worked example G).
create function tests.cml_move(p record, p_booking uuid, p_pitches uuid[], p_intent text)
returns public.booking_format_moves
language plpgsql
as $$
declare
  v_change public.booking_format_moves;
  v_day date := (select booking_day from public.venue_bookings where id = p_booking);
begin
  perform tests.act_as(p.owner);
  perform public.booking_move(p_booking, v_day, '18:00', p_pitches);
  perform tests.act_as_postgres();
  select * into v_change from public.booking_format_moves where booking_id = p_booking order by created_at desc, id desc limit 1;
  perform tests.act_as_service_role();
  if v_change.direction = 'bigger' then
    perform public.move_format_charge_sent(v_change.id, p_intent);
    perform public.booking_move_format_paid(v_change.id, p_intent, v_change.amount_cents, tests.stripe_fee(v_change.amount_cents));
  end if;
  perform tests.act_as_postgres();
  select * into v_change from public.booking_format_moves where id = v_change.id;
  return v_change;
end;
$$;

-- 1. 7 v 7 for everyone (€106.30) switched to 5 v 5, €40.00 back.
do $$
declare
  v_booking public.venue_bookings := tests.cml_seven('cml-sw');
  v_booker uuid := v_booking.created_by;
  m jsonb;
  y jsonb;
begin
  assert (tests.player(v_booking.id, 0)).amount_cents = 10630, 'the booker paid €106.30';
  m := tests.cml_moments(v_booker, v_booking.id);
  assert m @> '{"fee_cents": 700, "card_back_cents": 9930, "credit_back_cents": 0}',
    format('before the switch: €7.00 kept, €99.30 back, got %s', m);
  perform tests.cml_same(v_booking.id, 'whole_team', v_booker);

  perform tests.cml_switch_to_five(v_booking.id);
  assert (tests.player(v_booking.id, 0)).switch_refund_cents = 4000, '€40.00 back to the card';
  m := tests.cml_moments(v_booker, v_booking.id);
  assert m @> '{"fee_cents": 700, "card_back_cents": 5930, "credit_back_cents": 0}',
    format('after it: €7.00 kept, €59.30 back, got %s', m);
  perform tests.cml_same(v_booking.id, 'whole_team', v_booker);

  -- «Who's playing»: his net paid, €66.30 (Panos, 14 December).
  assert tests.cml_roster_booker(v_booker, v_booking.id) = 6630,
    format('the booker''s row says €66.30, got %s', tests.cml_roster_booker(v_booker, v_booking.id));
  assert tests.cml_roster_booker((tests.player(v_booking.id, 1)).profile_id, v_booking.id) is null,
    'another player doesn''t see his amount';

  -- Your payments: the €40.00 came back, €66.30 paid.
  perform tests.act_as(v_booker);
  y := public.my_booking_payments(v_booking.id);
  perform tests.act_as_postgres();
  assert exists (select 1 from jsonb_array_elements(y -> 'lines') l
                 where l @> '{"kind": "refund", "amount_cents": 4000, "sign": -1, "counts_in_total": true}'),
    format('a €40.00 refund line, got %s', y -> 'lines');
  assert (y ->> 'total_paid_cents')::integer = 6630, format('Total paid €66.30, got %s', y ->> 'total_paid_cents');
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 2. The same booking after a goodwill refund: his €60.00 pitch part back
--    to the card, Futty keeping the €6.30 fee.
do $$
declare
  v_booking public.venue_bookings := tests.cml_seven('cml-gw');
  v_booker uuid := v_booking.created_by;
  v_owner uuid := (select owner_profile_id from public.venues where id = v_booking.venue_id);
  v_kickoff timestamptz := tests.kickoff_of(v_booking.id);
  v_due record;
  v_result jsonb;
  m jsonb;
begin
  perform tests.cml_switch_to_five(v_booking.id);
  -- After the cutoff, the venue refunds him.
  perform tests.set_kickoff(v_booking.id, now() + interval '2 hours');
  perform tests.act_as(v_owner);
  v_result := public.refund_player_goodwill((tests.player(v_booking.id, 0)).id);
  perform tests.act_as_postgres();
  assert v_result @> '{"card_back_cents": 6000, "credit_back_cents": 0}', format('€60.00 back to the card, got %s', v_result);
  perform tests.act_as_service_role();
  for v_due in select * from public.late_share_refunds_due() where booking_id = v_booking.id loop
    perform public.late_share_refund_done(v_due.refund_id, 're_' || replace(v_due.refund_id::text, '-', ''), v_due.amount_cents);
  end loop;
  perform tests.act_as_postgres();

  m := tests.cml_moments(v_booker, v_booking.id);
  assert m @> '{"fee_cents": 630, "card_back_cents": 0, "credit_back_cents": 0}',
    format('€6.30 left: all of it would be kept, nothing back, got %s', m);
  -- Had window 2 still been open, the quote would say the same.
  perform tests.set_kickoff(v_booking.id, v_kickoff);
  perform tests.cml_same(v_booking.id, 'whole_team', v_booker);
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 3. Worked example E, then I: €7.00 kept (14 × €0.50), €99.30 back.
do $$
declare
  v record := tests.cml_venue('cml-e');
  v_booker uuid := tests.create_user('cml-e-booker@futty.test');
  v_booking public.venue_bookings;
  v_change public.booking_format_moves;
  m jsonb;
begin
  v_booking := tests.cml_book(v.venue, v_booker, array[v.p1], '5-a-side', 'pi_cml_e');
  assert (tests.player(v_booking.id, 0)).amount_cents = 6450, 'the booker paid €64.50';
  v_change := tests.cml_move(v, v_booking.id, array[v.p1, v.p2], 'pi_cml_e_move');
  assert (v_change.direction, v_change.status, v_change.amount_cents) = ('bigger', 'moved', 4180),
    format('E: €41.80 paid, got %s', row_to_json(v_change));
  m := tests.cml_moments(v_booker, v_booking.id);
  assert m @> '{"fee_cents": 700, "card_back_cents": 9930, "credit_back_cents": 0}',
    format('I: €7.00 kept, €99.30 back, got %s', m);
  perform tests.cml_same(v_booking.id, 'whole_team', v_booker);
  assert tests.cml_roster_booker(v_booker, v_booking.id) = 10630,
    format('«Who''s playing»: both payments, €106.30, got %s', tests.cml_roster_booker(v_booker, v_booking.id));
end $$;

-- 4. Worked example G: €40.00 back after a move to a 5 v 5; the timeline
--    counts what is left, as the quote.
do $$
declare
  v record := tests.cml_venue('cml-g');
  v_booker uuid := tests.create_user('cml-g-booker@futty.test');
  v_booking public.venue_bookings;
  v_change public.booking_format_moves;
  m jsonb;
begin
  v_booking := tests.cml_book(v.venue, v_booker, array[v.p1, v.p2], '7-a-side', 'pi_cml_g');
  assert (tests.player(v_booking.id, 0)).amount_cents = 10630, 'the booker paid €106.30';
  v_change := tests.cml_move(v, v_booking.id, array[v.p1], null);
  assert (v_change.direction, v_change.status, v_change.amount_cents) = ('smaller', 'refund_due', 4000),
    format('G: €40.00 back, got %s', row_to_json(v_change));
  m := tests.cml_moments(v_booker, v_booking.id);
  assert (m ->> 'fee_cents')::integer + (m ->> 'card_back_cents')::integer = 6630,
    format('what is left: €66.30, got %s', m);
  assert tests.cml_roster_booker(v_booker, v_booking.id) = 6630, '«Who''s playing»: €66.30';
  perform tests.cml_same(v_booking.id, 'whole_team', v_booker);
end $$;

-- 5. A half pitch (€40.00), each side paying for everyone (€22.25): each
--    captain's fee is €0.50 for each of his side's 5 players, as the quote.
update public.booking_v2_settings set half_pitch_enabled = true;
do $$
declare
  a uuid := tests.create_user('cml-half-a@futty.test');
  b uuid := tests.create_user('cml-half-b@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 0);
  v_booking public.venue_bookings;
  r jsonb;
  m jsonb;
begin
  perform tests.create_pitch(v_venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.act_as(a);
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, 'pay_all', p_kind => 'half');
  perform tests.act_as_postgres();
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cml_half_a', interval '2 hours');
  perform tests.act_as(a);
  perform public.invite_opposition(v_booking.id, array[b]);
  perform tests.act_as(b);
  r := public.accept_opposition((select id from public.booking_opposition_invites
                                 where booking_id = v_booking.id and invited_profile_id = b), 'pay_all');
  perform tests.act_as_postgres();
  perform tests.pay_ago((r ->> 'share_id')::uuid, 'pi_cml_half_b', interval '2 hours');

  foreach r in array array[to_jsonb(a), to_jsonb(b)] loop
    m := tests.cml_moments((r #>> '{}')::uuid, v_booking.id);
    assert m @> '{"fee_cents": 250, "card_back_cents": 1975}', format('€2.50 kept (5 × €0.50), €19.75 back, got %s', m);
    perform tests.cml_same(v_booking.id, 'whole_team', (r #>> '{}')::uuid);
  end loop;
end $$;

-- 6. Who may call the two new functions: the server only.
do $$
begin
  assert not has_function_privilege('authenticated', 'public.cancellation_share_left(public.booking_payment_shares)', 'execute'),
    'cancellation_share_left is internal';
  assert not has_function_privilege('anon', 'public.cancellation_share_left(public.booking_payment_shares)', 'execute'),
    'not for anon';
  assert not has_function_privilege('authenticated',
    'public.cancellation_team_players(public.venue_bookings, public.booking_sides)', 'execute'),
    'cancellation_team_players is internal';
  assert has_function_privilege('authenticated', 'public.booking_cancellation_moments(uuid)', 'execute'),
    'a player reads his moments';
end $$;

rollback;
