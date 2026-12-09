-- P2: switching a 7 v 7 booking to 5 v 5 (docs/specs/13-payments-bookings.md,
-- "7 v 7 → 5 v 5", decided by Panos on 7 and 8 December). The worked
-- example: 7-a-side €100.00 on Pitch 1 + 2, 5-a-side €60.00, 14 players at
-- €7.14 (the booker €7.18) + €0.45:
--   1. 4 removed: 10 at €6.00, €1.14 back to each card (the booker €1.18),
--      the 4 removed get €7.59 back; the venue gets €60.00 less €0.05 x 10;
--   2. 2 benched + 2 removed: 12 at €5.00, €2.14 back (the booker €2.18);
--      the venue gets €60.00 less €0.05 x 12;
--   3. 1 benched + 3 removed: 11 at €5.45 (the booker €5.50), €1.69 back
--      (the booker €1.68);
--   4. a removed Premium player gets €7.14 back; a removed player who paid
--      with credit gets it back to that credit; a removed ticked cash player
--      is handed his cash back; a removed hold is released; players who
--      stay get the difference back to their credit, in cash, or when their
--      held payment is taken;
--   5. pay-all: removed spots go, €40.00 back to the booker's card;
--   6. a booking made before the venue cancellation policy: the same, to
--      the card (Panos, 8 December);
--   7. fewer than 10 players: nobody is marked;
--   8. refusals, and who may call what.
-- Every booking still balances, Pitch 1 stays the game's and Pitch 2 can be
-- booked at once.
begin;
-- N4c-1e2: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

-- A €100 7-a-side booking on Pitch 1 + 2 (the venue's combination), 5-a-side
-- €60, the booker and p_others players joined in order (those in p_premium
-- Premium when they join).
create or replace function tests.p2_booking(p_label text, p_mode text default 'each_pays_own_spot',
                                            p_others integer default 13, p_policy text default 'new',
                                            p_premium integer[] default '{}')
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
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 2, '7-a-side', 5, p_mode);
  perform tests.act_as_postgres();
  if p_policy = 'old' then
    v_booking := tests.old_cancel_policy(v_booking.id);
  end if;
  for i in 1 .. p_others loop
    v_player := tests.create_user(format('%s-%s@futty.test', p_label, i));
    if i = any (p_premium) then
      perform tests.make_premium(v_player);
    end if;
    perform public.add_booking_share_internal(v_booking.id, v_player);
    update public.booking_payment_shares set created_at = created_at + make_interval(secs => i)
    where booking_id = v_booking.id and profile_id = v_player;
  end loop;
  return v_booking;
end;
$$;

-- A share paid all with credit, its card saved 2 hours ago (as the app does).
create or replace function tests.p2_pay_credit(p_share uuid, p_label text)
returns public.booking_payment_shares
language plpgsql
as $$
declare
  v_profile uuid := (select profile_id from public.booking_payment_shares where id = p_share);
begin
  perform tests.act_as_service_role();
  perform public.plan_share_payment(p_share, v_profile, 'card', false, true);
  perform public.attach_share_setup(p_share, v_profile, 'card', 'seti_' || p_label, null, true);
  perform public.share_card_saved(p_share, 'seti_' || p_label, 'pm_' || p_label, now() - interval '2 hours');
  perform tests.act_as_postgres();
  return (select s from public.booking_payment_shares s where s.id = p_share);
end;
$$;

-- The booker's marks: players (by join order, 0 = the booker) removed and benched.
create or replace function tests.p2_choices(p_booking uuid, p_remove integer[], p_bench integer[] default '{}')
returns jsonb
language sql
as $$
  select coalesce(jsonb_object_agg((tests.player(p_booking, n)).id::text, 'remove'), '{}'::jsonb)
         || coalesce((select jsonb_object_agg((tests.player(p_booking, n)).id::text, 'bench') from unnest(p_bench) n),
                     '{}'::jsonb)
  from unnest(p_remove) n;
$$;

-- The booker switches to 5 v 5 with his marks, as the app does.
create or replace function tests.p2_switch(p_booking uuid, p_choices jsonb)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform tests.act_as((select created_by from public.venue_bookings where id = p_booking));
  v_result := public.switch_players_per_side(p_booking, 5, p_choices);
  perform tests.act_as_postgres();
  return v_result;
end;
$$;

-- What run-payment-jobs does next, Stripe answering everything: the removed
-- players' lines (a hold released, a card refunded) and the switch refunds.
create or replace function tests.p2_jobs()
returns void
language plpgsql
as $$
declare
  v record;
begin
  for v in select * from public.cancellation_work(null) loop
    if v.kind = 'release' then
      perform public.cancellation_line_done(v.line_id, case when v.stripe_intent_id is null then 'nothing' else 'cancelled' end);
    elsif v.kind = 'refund_part' then
      perform public.cancellation_line_card_refunded(v.line_id,
        case when v.amount_cents > 0 then 're_p2_' || replace(v.line_id::text, '-', '') end, v.amount_cents);
    else
      raise exception 'unexpected work %', v.kind;
    end if;
  end loop;
  for v in select * from public.switch_refunds_due() loop
    perform public.switch_refund_done(v.share_id, 're_p2sw_' || replace(v.share_id::text, '-', ''), v.amount_cents);
  end loop;
end;
$$;

-- The pitches a booking holds, by name.
create or replace function tests.p2_pitches(p_booking uuid)
returns text[]
language sql
stable
as $$
  select coalesce(array_agg(p.name order by p.name), '{}')
  from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id where bp.booking_id = p_booking;
$$;

-- Someone else books a 5-a-side game on p_pitch for the same slot: null when
-- it can, else the error.
create or replace function tests.p2_book_pitch(p_booking uuid, p_pitch text, p_label text)
returns text
language plpgsql
as $$
declare
  v_booking public.venue_bookings;
  v_pitch uuid;
begin
  select * into v_booking from public.venue_bookings where id = p_booking;
  select id into v_pitch from public.pitches where venue_id = v_booking.venue_id and name = p_pitch;
  return tests.error_as(tests.create_user(p_label || '@futty.test'),
    format('select public.book_slot(%L, %L, %L, %L, 1, %L, 5, %L, p_pitch_ids => array[%L]::uuid[])',
           v_booking.venue_id, v_booking.booking_day, v_booking.start_time, v_booking.end_time, '5-a-side',
           'each_pays_own_spot', v_pitch));
end;
$$;

-- 1. All 4 removed: 10 at €6.00, €1.14 back each (the booker €1.18); the 4
--    removed get €7.59 back; the venue €60.00 less €0.05 x 10.
do $$
declare
  v_booking public.venue_bookings := tests.p2_booking('p2-four');
  v_info jsonb;
  v_result jsonb;
  v_share public.booking_payment_shares;
  v_books record;
  v_owner uuid;
  i integer;
begin
  for i in 0 .. 13 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_p2four_' || i, interval '2 hours');
  end loop;
  assert ((tests.player(v_booking.id, 0)).pitch_cents, (tests.player(v_booking.id, 1)).pitch_cents,
          (tests.player(v_booking.id, 1)).amount_cents) = (718, 714, 759),
    '7 v 7: 714 each (the booker 718) + 45';
  assert tests.p2_pitches(v_booking.id) = array['Pitch 1', 'Pitch 2'], 'on Pitch 1 + 2';

  -- What the booker sees first, from the server.
  v_info := public.booking_switch_info(v_booking.id, v_booking.created_by);
  assert v_info @> jsonb_build_object('can_switch', true, 'from_players_per_side', 7, 'to_players_per_side', 5,
                                      'extras_needed', 4, 'new_price_cents', 6000,
                                      'kept_pitch', 'Pitch 1', 'freed_pitch', 'Pitch 2'),
    format('the 7 v 7 switch, got %s', v_info);
  assert jsonb_array_length(v_info -> 'extra_players') = 13, 'any player but the booker can be marked';
  assert (v_info -> 'extra_players' -> 0) @> jsonb_build_object('refund_cents', 759, 'held_cents', 0, 'cash_back_cents', 0),
    format('a removed player would get 759 back, got %s', v_info -> 'extra_players' -> 0);
  assert (v_info -> 'money_by_benched') = jsonb_build_array(
    jsonb_build_object('benched', 0, 'players', 10, 'money', 'refund', 'each_cents', 114, 'booker_money', 'refund', 'booker_cents', 118),
    jsonb_build_object('benched', 1, 'players', 11, 'money', 'refund', 'each_cents', 169, 'booker_money', 'refund', 'booker_cents', 168),
    jsonb_build_object('benched', 2, 'players', 12, 'money', 'refund', 'each_cents', 214, 'booker_money', 'refund', 'booker_cents', 218),
    jsonb_build_object('benched', 3, 'players', 13, 'money', 'refund', 'each_cents', 253, 'booker_money', 'refund', 'booker_cents', 250),
    jsonb_build_object('benched', 4, 'players', 14, 'money', 'refund', 'each_cents', 286, 'booker_money', 'refund', 'booker_cents', 282)),
    format('each number benched, got %s', v_info -> 'money_by_benched');
  assert public.booking_switch_info(v_booking.id, (tests.player(v_booking.id, 1)).profile_id) -> 'extra_players' = '[]'::jsonb,
    'only the booker sees the players he can mark';

  v_result := tests.p2_switch(v_booking.id, tests.p2_choices(v_booking.id, array[10, 11, 12, 13]));
  assert v_result @> jsonb_build_object('players_per_side', 5, 'capacity', 10, 'removed', 4, 'benched', 0,
                                        'credit_cents', 0, 'freed_pitch', 'Pitch 2'),
    format('switched, got %s', v_result);
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert (v_booking.format, v_booking.amount_cents, v_booking.capacity, v_booking.switch_benched, v_booking.pitches,
          v_booking.booked_amount_cents, v_booking.booked_format) = ('5-a-side', 6000, 10, 0, 1, 10000, '7-a-side'),
    format('a €60 5 v 5 for 10, got %s', row_to_json(v_booking));
  assert tests.p2_pitches(v_booking.id) = array['Pitch 1'], 'the game keeps Pitch 1';

  -- Each player who stays: 714 -> 600, 114 back to the card (the booker 118).
  assert (tests.player(v_booking.id, 0)).switch_refund_cents = 118, 'the booker: 118 back';
  for i in 1 .. 9 loop
    v_share := tests.player(v_booking.id, i);
    assert (v_share.switch_credit_cents, v_share.switch_refund_cents) = (114, 114),
      format('player %s: 114 back to the card, got %s', i, row_to_json(v_share));
  end loop;
  -- The 4 removed: everything back, the fee included.
  for v_share in select * from public.booking_payment_shares where booking_id = v_booking.id and switch_choice = 'remove' loop
    assert v_share.status = 'refund_due', 'removed: refund due';
    assert exists (select 1 from public.booking_cancellation_lines l
                   where l.share_id = v_share.id and l."window" = 'switch' and l.action = 'refund'
                     and l.paid_cents = 759 and l.refund_cents = 759 and l.kept_cents = 0
                     and l.reason = 'switch_removed_refund' and l.work = 'pending'),
      'a refund line of 759';
  end loop;
  assert not exists (select 1 from public.booking_cancellations where booking_id = v_booking.id and ends_booking),
    'the booking isn''t cancelled';
  assert (select status from public.venue_bookings where id = v_booking.id) = 'confirmed', 'still confirmed';

  perform tests.p2_jobs();
  for v_share in select * from public.booking_payment_shares where booking_id = v_booking.id and switch_choice = 'remove' loop
    assert v_share.status = 'refunded', 'removed: refunded';
    select * into v_books from tests.share_books(v_share.id);
    assert (v_books.venue, v_books.futty, v_books.stripe, v_books.refunded)
           = (0, -tests.stripe_fee(759), tests.stripe_fee(759), 759),
      format('759 back; Futty bears Stripe''s fee; got %s', row_to_json(v_books));
  end loop;
  assert (select sum(m.amount_cents) from public.money_ledger m
          where m.booking_id = v_booking.id and m.kind = 'refund' and m.reason = 'format_switch_refund') = 9 * 114 + 118,
    'the differences refunded with their reason';
  assert tests.venue_earned(v_booking.id) = 6000, 'the venue gets the 5-a-side price';
  assert public.venue_app_fee_players(v_booking) = 10, 'its €0.05 is counted on the 10 left';
  assert tests.venue_earned(v_booking.id) - public.venue_app_fee_players(v_booking) * v_booking.venue_fee_per_player_cents = 5950,
    'the venue''s payout: €60.00 - €0.05 x 10';
  assert not exists (select 1 from public.venue_payables where booking_id = v_booking.id), 'the venue owes nothing for it';
  assert not exists (select 1 from public.venue_credits where source_booking_id = v_booking.id), 'no credit';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';

  -- Pitch 2 is free at once; Pitch 1 isn't.
  assert tests.p2_book_pitch(v_booking.id, 'Pitch 2', 'p2-four-next') is null, 'Pitch 2 can be booked';
  assert tests.p2_book_pitch(v_booking.id, 'Pitch 1', 'p2-four-other') = 'pitch_not_free', 'Pitch 1 is still the game''s';

  -- Everyone is told; the venue's staff too.
  select owner_profile_id into v_owner from public.venues where id = v_booking.venue_id;
  assert exists (select 1 from public.notifications where profile_id = v_owner and type = 'venue_pitch_freed'
                 and data ->> 'bookingId' = v_booking.id::text and title = 'Pitch 2 is free'
                 and body like '%to 5 v 5 on Pitch 1, so Pitch 2 is free to book.'),
    'the staff are told Pitch 2 is free';
  assert (select count(*) from public.notifications where type = 'booking_switched' and title = 'Now 5 v 5'
          and data ->> 'bookingId' = v_booking.id::text and body like '%to 5 v 5 on Pitch 1. You get €1.14 back to your card.') = 9,
    'the 9 others are told €1.14 back';
  assert (select count(*) from public.notifications where type = 'booking_switched'
          and data ->> 'bookingId' = v_booking.id::text
          and body like '%to 5 v 5 on Pitch 1 and took you off it. You get €7.59 back to your card.') = 4,
    'the 4 removed are told €7.59 back';
  assert (select players_per_side from public.matches where booking_id = v_booking.id) is distinct from 7,
    'the match (if any) is 5 v 5';
end $$;

-- 2. 2 benched + 2 removed: 12 at €5.00, €2.14 back (the booker €2.18).
do $$
declare
  v_booking public.venue_bookings := tests.p2_booking('p2-bench');
  v_share public.booking_payment_shares;
  v_detail jsonb;
  i integer;
begin
  for i in 0 .. 13 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_p2bench_' || i, interval '2 hours');
  end loop;
  perform tests.p2_switch(v_booking.id, tests.p2_choices(v_booking.id, array[12, 13], array[10, 11]));
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert (v_booking.amount_cents, v_booking.capacity, v_booking.switch_benched, public.booking_players_per_side(v_booking))
         = (6000, 12, 2, 5),
    format('€60 split by 12, still 5 v 5; got %s', row_to_json(v_booking));
  assert (tests.player(v_booking.id, 0)).switch_refund_cents = 218, 'the booker: 718 -> 500, 218 back';
  for i in 1 .. 11 loop
    assert (tests.player(v_booking.id, i)).switch_refund_cents = 214, format('player %s: 714 -> 500, 214 back', i);
  end loop;
  assert (select array_agg(switch_choice order by created_at) from public.booking_payment_shares
          where booking_id = v_booking.id and switch_choice is not null) = array['bench', 'bench', 'remove', 'remove'],
    'the booker''s marks are recorded';
  assert (select sum(due_pitch_cents) from public.collection_amounts(v_booking.id)) = 6000, 'the 12 owe exactly €60';
  assert not exists (select 1 from public.collection_amounts(v_booking.id) c where c.due_pitch_cents > c.paid_pitch_cents),
    'nobody owes a top-up';

  perform tests.act_as(v_booking.created_by);
  v_detail := public.booking_detail(v_booking.id);
  perform tests.act_as_postgres();
  assert (v_detail -> 'booking' ->> 'players_per_side')::integer = 5, 'the booking reads 5 v 5, not 6 v 6';

  perform tests.p2_jobs();
  assert tests.venue_earned(v_booking.id) = 6000, 'the venue gets €60.00';
  assert public.venue_app_fee_players(v_booking) = 12, 'its €0.05 is counted on the 12 left';
  assert tests.venue_earned(v_booking.id) - public.venue_app_fee_players(v_booking) * v_booking.venue_fee_per_player_cents = 5940,
    'the venue''s payout: €60.00 - €0.05 x 12';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  assert tests.p2_book_pitch(v_booking.id, 'Pitch 2', 'p2-bench-next') is null, 'Pitch 2 can be booked';
  assert (select count(*) from public.notifications where type = 'booking_switched'
          and data ->> 'bookingId' = v_booking.id::text
          and body like '%You''re on the bench and pay an equal share. You get €2.14 back to your card.') = 2,
    'the 2 benched are told';
end $$;

-- 3. 1 benched + 3 removed: 11 at €5.45 (the booker €5.50).
do $$
declare
  v_booking public.venue_bookings := tests.p2_booking('p2-eleven');
  i integer;
begin
  for i in 0 .. 13 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_p2eleven_' || i, interval '2 hours');
  end loop;
  perform tests.p2_switch(v_booking.id, tests.p2_choices(v_booking.id, array[11, 12, 13], array[10]));
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert (v_booking.capacity, v_booking.switch_benched) = (11, 1), '11 players, 1 benched';
  assert (tests.player(v_booking.id, 0)).switch_refund_cents = 168, 'the booker: 718 -> 550, 168 back';
  for i in 1 .. 10 loop
    assert (tests.player(v_booking.id, i)).switch_refund_cents = 169, format('player %s: 714 -> 545, 169 back', i);
  end loop;
  perform tests.p2_jobs();
  assert tests.venue_earned(v_booking.id) = 6000, 'the venue gets €60.00 (10 x 545 + 550)';
  assert public.venue_app_fee_players(v_booking) = 11, 'its €0.05 is counted on the 11 left';
  assert tests.venue_earned(v_booking.id) - public.venue_app_fee_players(v_booking) * v_booking.venue_fee_per_player_cents = 5945,
    'the venue''s payout: €60.00 - €0.05 x 11';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 4. Removed: a Premium player (€7.14), credit, ticked cash, a hold. Staying:
--    credit, ticked cash, a hold.
do $$
declare
  v_booking public.venue_bookings := tests.p2_booking('p2-ways', p_premium => array[13]);
  v_owner uuid;
  v_premium public.booking_payment_shares;
  v_credit_gone public.booking_payment_shares;
  v_cash_gone public.booking_payment_shares;
  v_held_gone public.booking_payment_shares;
  v_credit_stays public.booking_payment_shares;
  v_cash_stays public.booking_payment_shares;
  v_held_stays public.booking_payment_shares;
  v_credit uuid;
  v_credit2 uuid;
  v_list jsonb;
  i integer;
begin
  select owner_profile_id into v_owner from public.venues where id = v_booking.venue_id;
  for i in 0 .. 6 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_p2ways_' || i, interval '2 hours');
  end loop;
  -- Staying: 7 held (paid just now), 8 ticked cash, 9 with credit.
  v_held_stays := tests.pay_ago((tests.player(v_booking.id, 7)).id, 'pi_p2ways_7');
  v_cash_stays := tests.pay_ago((tests.player(v_booking.id, 8)).id, 'pi_p2ways_8', interval '2 hours', 'cash');
  v_credit2 := tests.give_credit((tests.player(v_booking.id, 9)).profile_id, v_booking.venue_id, 1000, interval '1 day');
  v_credit_stays := tests.p2_pay_credit((tests.player(v_booking.id, 9)).id, 'p2ways_9');
  -- Removed: 10 held, 11 ticked cash, 12 with credit, 13 Premium.
  v_held_gone := tests.pay_ago((tests.player(v_booking.id, 10)).id, 'pi_p2ways_10');
  v_cash_gone := tests.pay_ago((tests.player(v_booking.id, 11)).id, 'pi_p2ways_11', interval '2 hours', 'cash');
  v_credit := tests.give_credit((tests.player(v_booking.id, 12)).profile_id, v_booking.venue_id, 1000, interval '1 day');
  v_credit_gone := tests.p2_pay_credit((tests.player(v_booking.id, 12)).id, 'p2ways_12');
  v_premium := tests.pay_ago((tests.player(v_booking.id, 13)).id, 'pi_p2ways_13', interval '2 hours');
  perform tests.act_as(v_owner);
  perform public.mark_cash_received(v_cash_stays.id);
  perform public.mark_cash_received(v_cash_gone.id);
  perform tests.act_as_postgres();

  assert (v_held_stays.status, v_held_gone.status) = ('authorized', 'authorized'), 'two holds';
  assert (v_cash_gone.amount_cents, v_cash_gone.cash_cents) = (45, 714), 'cash: 45 by card, 714 at the venue';
  assert (v_credit_gone.amount_cents, v_credit_gone.credit_cents, v_credit_gone.status) = (0, 759, 'paid'),
    format('paid with credit, got %s', row_to_json(v_credit_gone));
  assert (v_premium.amount_cents, v_premium.pitch_cents, v_premium.fee_cents) = (714, 714, 0),
    format('Premium: no fee on his own spot, got %s', row_to_json(v_premium));

  perform tests.p2_switch(v_booking.id, tests.p2_choices(v_booking.id, array[10, 11, 12, 13]));

  -- The removed Premium player gets €7.14 back.
  assert exists (select 1 from public.booking_cancellation_lines l where l.share_id = v_premium.id
                 and l.action = 'refund' and l.paid_cents = 714 and l.refund_cents = 714),
    'the Premium player: 714 back';
  -- Credit: back to that credit at once, same expiry.
  v_credit_gone := tests.player(v_booking.id, 12);
  assert v_credit_gone.status = 'refunded', format('the credit share is refunded at once, got %s', v_credit_gone.status);
  assert (select remaining_cents from public.venue_credits where id = v_credit) = 1000, 'all 759 back to his credit';
  -- Ticked cash: 714 handed back by the venue, the 45 fee refunded.
  assert (select (amount_cents, reason) from public.venue_cash_hand_backs where share_id = v_cash_gone.id)
         = (714, 'switch_removed'::text), 'the venue hands back 714';
  assert exists (select 1 from public.booking_cancellation_lines l where l.share_id = v_cash_gone.id
                 and l.action = 'refund' and l.paid_cents = 45 and l.cash_back_cents = 714),
    'and the 45 fee goes back to the card';
  -- A hold: released.
  assert exists (select 1 from public.booking_cancellation_lines l where l.share_id = v_held_gone.id
                 and l.action = 'release' and l.work = 'pending'),
    'the hold is released';
  assert (tests.player(v_booking.id, 10)).status = 'cancelled', 'the held share is cancelled';

  -- Staying: credit gets its 114 back to the credit; ticked cash 114 in
  -- cash; the hold gets it when taken.
  assert (select remaining_cents from public.venue_credits where id = v_credit2) = 1000 - 759 + 114,
    'the 114 goes back to the credit that paid';
  assert (select (amount_cents, reason) from public.venue_cash_hand_backs where share_id = v_cash_stays.id)
         = (114, 'format_switch'::text), 'the venue hands back 114 to the ticked cash player';
  v_held_stays := tests.player(v_booking.id, 7);
  assert (v_held_stays.switch_credit_cents, v_held_stays.switch_refund_cents) = (114, 0), '114 owed, given when taken';
  perform public.share_captured(v_held_stays.id, v_held_stays.amount_cents, tests.stripe_fee(v_held_stays.amount_cents));
  assert (tests.player(v_booking.id, 7)).switch_refund_cents = 114, 'taken: 114 back to the card';

  -- Staff see both hand-backs.
  perform tests.act_as(v_owner);
  v_list := public.venue_cash_to_hand_back(v_booking.venue_id);
  perform tests.act_as_postgres();
  assert jsonb_array_length(v_list) = 2, format('two hand-backs listed, got %s', v_list);

  perform tests.p2_jobs();
  assert (tests.player(v_booking.id, 10)).status = 'cancelled', 'still cancelled';
  assert (select status from public.booking_payment_shares where id = v_premium.id) = 'refunded', 'Premium refunded';
  assert (select status from public.booking_payment_shares where id = v_cash_gone.id) = 'refunded', 'cash player refunded';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 5. Pay-all: removed spots just go; the €40.00 difference goes back to the
--    booker's card.
do $$
declare
  v_booking public.venue_bookings := tests.p2_booking('p2-payall', 'pay_all');
  v_booker public.booking_payment_shares;
  v_info jsonb;
begin
  v_booker := tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_p2payall_0', interval '2 hours');
  assert (v_booker.pitch_cents, v_booker.amount_cents) = (10000, 10000 + 14 * 45), 'the booker paid €100 + 14 x €0.45';
  v_info := public.booking_switch_info(v_booking.id, v_booking.created_by);
  assert (v_info -> 'money_by_benched' -> 0) @> jsonb_build_object('each_cents', 0, 'booker_money', 'refund', 'booker_cents', 4000),
    format('€40.00 back to the booker, got %s', v_info -> 'money_by_benched');

  perform tests.p2_switch(v_booking.id, tests.p2_choices(v_booking.id, array[10, 11, 12, 13]));
  assert (select count(*) from public.booking_payment_shares
          where booking_id = v_booking.id and switch_choice = 'remove' and status = 'cancelled') = 4, 'the 4 spots go';
  assert not exists (select 1 from public.booking_cancellation_lines l
                     where l.booking_id = v_booking.id and l.value_cents > 0), 'no money for removed spots';
  assert (tests.player(v_booking.id, 0)).switch_refund_cents = 4000, '€40.00 back to the booker''s card';
  perform tests.p2_jobs();
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert tests.venue_earned(v_booking.id) = 6000, 'the venue gets €60.00';
  assert public.venue_app_fee_players(v_booking) = 10, 'its €0.05 is counted on the 10 left';
  assert tests.venue_earned(v_booking.id) - public.venue_app_fee_players(v_booking) * v_booking.venue_fee_per_player_cents = 5950,
    'the venue''s payout: €60.00 - €0.05 x 10';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  assert (select count(*) from public.notifications where type = 'booking_switched' and data ->> 'bookingId' = v_booking.id::text
          and body like '%You get €40.00 back to your card.') = 1, 'the booker is told €40.00 back';
end $$;

-- 6. A booking made before the venue cancellation policy: the same, to the
--    card, never credit (Panos, 8 December).
do $$
declare
  v_booking public.venue_bookings := tests.p2_booking('p2-old', p_policy => 'old');
  v_share public.booking_payment_shares;
  i integer;
begin
  assert not v_booking.no_credit_refunds, 'the old policy';
  for i in 0 .. 13 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_p2old_' || i, interval '2 hours');
  end loop;
  perform tests.p2_switch(v_booking.id, tests.p2_choices(v_booking.id, array[10, 11, 12, 13]));
  assert (tests.player(v_booking.id, 1)).switch_refund_cents = 114, '114 back to the card, not credit';
  for v_share in select * from public.booking_payment_shares where booking_id = v_booking.id and switch_choice = 'remove' loop
    assert exists (select 1 from public.booking_cancellation_lines l where l.share_id = v_share.id
                   and l.action = 'refund' and l.paid_cents = 759 and l.choose_by is null),
      'removed: 759 back to the card, no card-or-credit choice';
  end loop;
  perform tests.p2_jobs();
  assert not exists (select 1 from public.venue_credits where source_booking_id = v_booking.id), 'no credit';
  assert tests.venue_earned(v_booking.id) = 6000, 'the venue gets €60.00';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 7. Fewer than 10 players: nobody to mark; €60 split by 10.
do $$
declare
  v_booking public.venue_bookings := tests.p2_booking('p2-eight', p_others => 7);
  i integer;
begin
  for i in 0 .. 7 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_p2eight_' || i, interval '2 hours');
  end loop;
  assert (public.booking_switch_info(v_booking.id, v_booking.created_by) ->> 'extras_needed')::integer = 0, 'nobody to mark';
  assert tests.error_as(v_booking.created_by, format('select public.switch_players_per_side(%L, 5, %L)', v_booking.id,
                        tests.p2_choices(v_booking.id, array[7]))) = 'invalid_choices',
    'no marks when nobody is extra';
  perform tests.p2_switch(v_booking.id, null);
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert (v_booking.capacity, v_booking.amount_cents) = (10, 6000), '€60 for 10 spots';
  assert (tests.player(v_booking.id, 1)).switch_refund_cents = 114, '714 -> 600: 114 back';
  perform tests.p2_jobs();
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 8. Refusals.
do $$
declare
  v_booking public.venue_bookings := tests.p2_booking('p2-no');
  v_player uuid;
  v_choices jsonb;
  v_venue uuid;
  v_single public.venue_bookings;
  v_late public.venue_bookings;
  v_at public.venue_bookings;
  v_half public.venue_bookings;
  i integer;
begin
  for i in 0 .. 13 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_p2no_' || i, interval '2 hours');
  end loop;
  v_player := (tests.player(v_booking.id, 1)).profile_id;
  v_choices := tests.p2_choices(v_booking.id, array[10, 11, 12, 13]);

  assert tests.error_as(v_player, format('select public.switch_players_per_side(%L, 5, %L)', v_booking.id, v_choices))
         = 'not_booker', 'only the booker';
  assert tests.error_as(v_booking.created_by, format('select public.switch_players_per_side(%L, 5)', v_booking.id))
         = 'choices_needed', 'the 4 extra players must be marked';
  assert tests.error_as(v_booking.created_by, format('select public.switch_players_per_side(%L, 5, %L)', v_booking.id,
                        tests.p2_choices(v_booking.id, array[11, 12, 13]))) = 'invalid_choices', 'all 4, not 3';
  assert tests.error_as(v_booking.created_by, format('select public.switch_players_per_side(%L, 5, %L)', v_booking.id,
                        tests.p2_choices(v_booking.id, array[0, 11, 12, 13]))) = 'invalid_choices', 'never the booker';
  assert tests.error_as(v_booking.created_by, format('select public.switch_players_per_side(%L, 5, %L)', v_booking.id,
                        tests.p2_choices(v_booking.id, array[11, 12, 13])
                        || jsonb_build_object(gen_random_uuid()::text, 'remove'))) = 'invalid_choices',
    'only players in this booking';
  assert tests.error_as(v_booking.created_by, format('select public.switch_players_per_side(%L, 5, %L)', v_booking.id,
                        tests.p2_choices(v_booking.id, array[11, 12, 13])
                        || jsonb_build_object((tests.player(v_booking.id, 10)).id::text, 'keep'))) = 'invalid_choices',
    'bench or remove only';
  assert tests.error_as(v_booking.created_by, format('select public.switch_players_per_side(%L, 5, %L)', v_booking.id,
                        '[1, 2]')) = 'invalid_choices', 'an object only';
  assert tests.error_as(v_booking.created_by, format('select public.switch_players_per_side(%L, 6, %L)', v_booking.id,
                        v_choices)) = 'not_switchable', 'a 7 v 7 goes to 5 v 5 only';
  assert (select status from public.booking_payment_shares where id = (tests.player(v_booking.id, 13)).id) = 'paid',
    'a refused switch changes nothing';

  perform tests.p2_switch(v_booking.id, v_choices);
  assert tests.error_as(v_booking.created_by, format('select public.switch_players_per_side(%L, 5, %L)', v_booking.id,
                        '{}')) = 'already_switched', 'once per booking';
  assert public.booking_switch_info(v_booking.id, v_booking.created_by) @> '{"switched": true, "can_switch": false}',
    'switched';

  -- 6 hours before kickoff (app_rules', not the venue's 12): exactly then
  -- still allowed, a minute later not.
  v_late := tests.p2_booking('p2-late', p_others => 0);
  perform tests.pay_ago((tests.player(v_late.id, 0)).id, 'pi_p2late_0', interval '2 hours');
  perform tests.set_kickoff(v_late.id, now() + public.rule_refund_cutoff() - interval '1 minute');
  assert tests.error_as(v_late.created_by, format('select public.switch_players_per_side(%L, 5)', v_late.id))
         = 'switch_closed', 'closed less than 6 hours before kickoff';
  v_at := tests.p2_booking('p2-at', p_others => 0);
  perform tests.pay_ago((tests.player(v_at.id, 0)).id, 'pi_p2at_0', interval '2 hours');
  perform tests.set_kickoff(v_at.id, now() + public.rule_refund_cutoff());
  assert (select refund_cutoff_hours from public.venue_bookings where id = v_at.id) = 12, 'the venue''s cutoff is 12 hours';
  assert tests.error_as(v_at.created_by, format('select public.switch_players_per_side(%L, 5)', v_at.id)) is null,
    'exactly 6 hours before kickoff is still allowed';

  -- A single 7-a-side pitch can't switch, and isn't offered.
  v_venue := tests.create_venue(p_pitches => 1);
  perform tests.create_pitch(v_venue, 'Big', '7-a-side', p_sort => 5);
  perform tests.set_price(v_venue, '7-a-side', 10000);
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.act_as(v_booking.created_by);
  v_single := public.book_slot(v_venue, tests.cyprus_today() + 3, '18:00', '19:00', 1, '7-a-side', 5, 'each_pays_own_spot');
  perform tests.act_as_postgres();
  perform tests.pay_ago((tests.player(v_single.id, 0)).id, 'pi_p2single_0', interval '2 hours');
  assert tests.p2_pitches(v_single.id) = array['Big'], 'on the 7-a-side pitch';
  assert tests.error_as(v_single.created_by, format('select public.switch_players_per_side(%L, 5)', v_single.id))
         = 'not_switchable', 'a single 7-a-side pitch can''t switch';
  assert public.booking_switch_info(v_single.id, v_single.created_by) is null, 'and isn''t offered';

  -- No 5-a-side price for the slot.
  v_half := tests.p2_booking('p2-noprice', p_others => 0);
  perform tests.pay_ago((tests.player(v_half.id, 0)).id, 'pi_p2noprice_0', interval '2 hours');
  delete from public.price_rules where venue_id = v_half.venue_id and format = '5-a-side';
  assert tests.error_as(v_half.created_by, format('select public.switch_players_per_side(%L, 5)', v_half.id))
         = 'not_switchable', 'no 5-a-side price, no switch';
  assert public.booking_switch_info(v_half.id, v_half.created_by) @> '{"can_switch": false, "refusal": "not_switchable"}',
    'shown as not switchable';

  -- A half pitch follows P2b (pay-switching-7-half-pitch.test.sql): its
  -- captains switch, so a booker who captains no side can't.
  v_half := tests.p2_booking('p2-half', p_others => 0);
  perform tests.pay_ago((tests.player(v_half.id, 0)).id, 'pi_p2half_0', interval '2 hours');
  update public.venue_bookings set booking_kind = 'half' where id = v_half.id;
  assert tests.error_as(v_half.created_by, format('select public.switch_players_per_side(%L, 5)', v_half.id))
         = 'not_captain', 'a half pitch: its captains only';
end $$;

-- Who may call what.
do $$
begin
  assert not has_function_privilege('authenticated', 'public.switch_remove_share(uuid, uuid)', 'execute'), 'internal';
  assert not has_function_privilege('authenticated', 'public.switch_seven_pitches(public.venue_bookings)', 'execute'), 'internal';
  assert not has_function_privilege('authenticated', 'public.booking_players_per_side(public.venue_bookings)', 'execute'), 'internal';
  assert not has_function_privilege('anon', 'public.switch_players_per_side(uuid, integer, jsonb)', 'execute'), 'not anon';
  assert has_function_privilege('authenticated', 'public.switch_players_per_side(uuid, integer, jsonb)', 'execute'), 'the app';
  assert not exists (select 1 from pg_proc where proname = 'switch_players_per_side' and pronargs = 2), 'one switch function';
end $$;

rollback;
