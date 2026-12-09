-- P1d: a late canceller whose spot is filled (docs/specs/13-payments-bookings.md,
-- "Venue cancellation policy", Panos 8 December; Panos's answers of 9
-- December). On a €60 5 v 5 at a venue on the default 12-hour cutoff,
-- each share €6.45 (€6.00 + €0.45), the €0.50 fee:
--   1. a €6.45 card share cancelled late, then a new player pays: €5.95
--      back to his card; the venue still gets exactly the pitch price;
--   2. €5.00 credit + €1.45 card: €0.95 to the card, €5.00 back to the credit;
--   3. ticked cash: €5.95 handed back (€0.45 card fee + €0.05 of the cash
--      kept, the venue owes the €0.05); a cash joiner counts once his cash
--      is ticked, even after kickoff;
--   4. two late cancels and one new payer: only the earliest is refunded; a
--      second new payer refunds the second;
--   5. no new payer: nothing back; a new player who joins but whose payment
--      isn't taken: nothing back yet;
--   6. a refund that would make the others pay more (9 of 10, one cancels
--      late, one joins): nothing until a second new player pays;
--   7. an old-policy booking, and Losers pay: no refund (today's rule);
--   8. a half pitch: per side.
-- Each money case checks that the booking balances, and the notice is sent once.
begin;

-- A 5 v 5 of p_players (10: full; each pays own spot, new policy) at a
-- venue with an owner, everyone paid by card two hours ago and taken,
-- except the players in p_skip (join order), which the caller pays.
create or replace function tests.p1d_full(p_label text, p_players integer default 10, p_policy text default 'new',
                                          p_skip integer[] default '{}')
returns public.venue_bookings
language plpgsql
as $$
declare
  v_owner uuid := tests.create_user(p_label || '-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booking public.venue_bookings;
  i integer;
begin
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(tests.create_user(p_label || '-booker@futty.test'), v_venue,
                                          'each_pays_own_spot', p_players - 1, tests.cyprus_today() + 3,
                                          p_label => p_label, p_policy => p_policy);
  for i in 0 .. p_players - 1 loop
    if not (i = any (p_skip)) then
      perform tests.pay_ago((tests.player(v_booking.id, i)).id, format('pi_%s_%s', p_label, i), interval '2 hours');
    end if;
  end loop;
  return v_booking;
end;
$$;

-- Staff tick a cash player's cash.
create or replace function tests.p1d_tick(p_share uuid)
returns void
language plpgsql
as $$
begin
  perform tests.act_as((select v.owner_profile_id from public.booking_payment_shares s
                        join public.venue_bookings b on b.id = s.booking_id
                        join public.venues v on v.id = b.venue_id where s.id = p_share));
  perform public.mark_cash_received(p_share);
  perform tests.act_as_postgres();
end;
$$;

-- Past the cutoff: kickoff in 2 hours.
create or replace function tests.p1d_late(p_booking uuid)
returns void
language sql
as $$ select tests.set_kickoff(p_booking, now() + interval '2 hours') $$;

-- p_profile cancels their own spot, p_ago ago (cancellations in one test
-- share now(): moved back so the order is known).
create or replace function tests.p1d_cancel(p_booking uuid, p_profile uuid, p_ago interval)
returns jsonb
language plpgsql
as $$
declare
  v_done jsonb := tests.cancel(p_booking, 'my_spot', p_profile);
begin
  update public.booking_cancellations set cancelled_at = now() - p_ago where id = (v_done ->> 'cancellation_id')::uuid;
  return v_done;
end;
$$;

-- p_share pays now: inside the cutoff, non-refundable, taken at once
-- (Stripe's payment_intent.succeeded). A cash player pays the €0.45 card
-- fee so.
create or replace function tests.p1d_pay(p_share uuid, p_intent text, p_method text default 'card')
returns public.booking_payment_shares
language plpgsql
as $$
declare
  v_plan jsonb := tests.pay_share(p_share, p_intent, p_method, true);
  v_amount integer := (v_plan ->> 'amount_cents')::integer;
begin
  perform public.share_payment_captured(p_share, p_intent, v_amount, 'pm_' || p_intent, 45,
                                        tests.stripe_fee(v_amount), now());
  return (select s from public.booking_payment_shares s where s.id = p_share);
end;
$$;

-- A new player joins and pays now.
create or replace function tests.p1d_new_payer(p_booking uuid, p_label text, p_method text default 'card')
returns public.booking_payment_shares
language plpgsql
as $$
declare
  v_share public.booking_payment_shares := tests.join_booking(p_booking, tests.create_user(p_label || '@futty.test'));
begin
  return tests.p1d_pay(v_share.id, 'pi_' || p_label, p_method);
end;
$$;

-- 1. €6.45 by card, cancelled late, then a new player pays: €5.95 back.
do $$
declare
  v_booking public.venue_bookings := tests.p1d_full('p1d-card');
  v_late public.booking_payment_shares := tests.player(v_booking.id, 3);
  v_new public.booking_payment_shares;
  v_done jsonb;
  v_line public.booking_cancellation_lines;
  v_row public.late_share_refunds;
  v_due record;
  v_books record;
begin
  perform tests.p1d_late(v_booking.id);
  v_done := tests.p1d_cancel(v_booking.id, v_late.profile_id, interval '10 minutes');
  v_line := tests.line(v_done, v_late.id);
  assert (v_line."window", v_line.action) = ('late', 'keep'), format('a late cancel keeps it all, got %s', row_to_json(v_line));
  assert not exists (select 1 from public.late_share_refunds where share_id = v_late.id), 'nothing back yet';

  v_new := tests.p1d_new_payer(v_booking.id, 'p1d-card-new');
  assert v_new.status = 'paid', format('the new player''s payment is taken, got %s', v_new.status);

  select * into v_row from public.late_share_refunds where share_id = v_late.id;
  assert (v_row.kind, v_row.filled_by_share_id, v_row.kept_cents, v_row.card_back_cents, v_row.credit_back_cents,
          v_row.cash_back_cents, v_row.work)
       = ('filled'::text, v_new.id, 50, 595, 0, 0, 'pending'::text),
    format('595 back to the card, 50 kept; got %s', row_to_json(v_row));
  assert (tests.share_of(v_booking.id, v_late.profile_id)).status = 'credited', 'partly kept, as in window 2';

  select * into v_due from public.late_share_refunds_due() where refund_id = v_row.id;
  assert (v_due.stripe_intent_id, v_due.amount_cents) = ('pi_p1d-card_3'::text, 595), format('due: %s', row_to_json(v_due));
  perform tests.act_as_service_role();
  assert public.late_share_refund_done(v_row.id, 're_p1d_card', 595), 'recorded';
  assert not public.late_share_refund_done(v_row.id, 're_p1d_card', 595), 'once';
  perform tests.act_as_postgres();

  select * into v_books from tests.share_books(v_late.id);
  assert (v_books.venue, v_books.futty, v_books.stripe, v_books.refunded, v_books.credit) = (0, 15, 35, 595, 0),
    format('venue 0, Futty 15 (50 less Stripe''s 35), refunded 595; got %s', row_to_json(v_books));
  assert (select reason from public.money_ledger where share_id = v_late.id and kind = 'refund') = 'late_filled_refund',
    'the refund carries its reason';
  assert tests.venue_earned(v_booking.id) = 6000, format('the venue gets exactly the pitch price, got %s',
                                                         tests.venue_earned(v_booking.id));
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  assert (select sum(due_pitch_cents) from public.collection_amounts(v_booking.id)) = 6000
     and (select bool_and(due_pitch_cents = normal_pitch_cents) from public.collection_amounts(v_booking.id)),
    'nobody pays more at collection';

  -- Told once, from the values (N4c-1a).
  assert (select count(*) from public.notifications where profile_id = v_late.profile_id
          and type = 'booking_late_refund_filled') = 1, 'told once';
  assert (select (data @> jsonb_build_object('words', 'values', 'variant', 'card', 'card_cents', 595, 'credit_cents', 0,
                                             'cash_cents', 0, 'bookingId', v_booking.id),
                  title, body)
          from public.notifications where profile_id = v_late.profile_id and type = 'booking_late_refund_filled')
       = (true, 'Your spot was filled'::text,
          format('Spot filled at %s: €5.95 back to your card.', (select name from public.venues where id = v_booking.venue_id))),
    'the notice''s values and English words';
  -- The new player's later events give nothing more.
  perform tests.act_as_service_role();
  update public.booking_payment_shares set status = 'paid' where id = v_new.id;
  perform tests.act_as_postgres();
  assert (select count(*) from public.late_share_refunds where booking_id = v_booking.id) = 1, 'one refund per new payer';
end $$;

-- 2. €5.00 credit + €1.45 card: €0.95 to the card, €5.00 back to the credit.
do $$
declare
  v_booking public.venue_bookings := tests.p1d_full('p1d-mixed', p_skip => '{4}');
  v_late public.booking_payment_shares := tests.player(v_booking.id, 4);
  v_credit uuid;
  v_expires timestamptz;
  v_row public.late_share_refunds;
begin
  v_credit := tests.give_credit(v_late.profile_id, v_booking.venue_id, 500, interval '30 days');
  select expires_at into v_expires from public.venue_credits where id = v_credit;
  v_late := tests.pay_ago(v_late.id, 'pi_p1d_mixed_4', interval '2 hours', 'card', true);
  assert (v_late.status, v_late.amount_cents, v_late.credit_cents) = ('paid', 145, 500), '145 by card, 500 credit';
  perform tests.p1d_late(v_booking.id);
  perform tests.p1d_cancel(v_booking.id, v_late.profile_id, interval '10 minutes');
  perform tests.p1d_new_payer(v_booking.id, 'p1d-mixed-new');

  select * into v_row from public.late_share_refunds where share_id = v_late.id;
  assert (v_row.kept_cents, v_row.card_back_cents, v_row.credit_back_cents) = (50, 95, 500),
    format('95 to the card, 500 to the credit; got %s', row_to_json(v_row));
  assert (select (remaining_cents, expires_at) from public.venue_credits where id = v_credit) = (500, v_expires),
    'the 500 is back on its credit, its expiry kept';
  perform tests.act_as_service_role();
  perform public.late_share_refund_done(v_row.id, 're_p1d_mixed', 95);
  perform tests.act_as_postgres();
  assert (select data ->> 'variant' from public.notifications where profile_id = v_late.profile_id
          and type = 'booking_late_refund_filled') = 'card_credit', 'told of both';
  assert tests.venue_earned(v_booking.id) = 6000, format('the venue gets the pitch price, got %s', tests.venue_earned(v_booking.id));
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 3. Ticked cash cancelled late, then filled: €5.95 handed back; a cash
-- joiner counts once his cash is ticked, even after kickoff.
do $$
declare
  v_booking public.venue_bookings := tests.p1d_full('p1d-cash', p_skip => '{5}');
  v_late public.booking_payment_shares := tests.player(v_booking.id, 5);
  v_new public.booking_payment_shares;
  v_row public.late_share_refunds;
begin
  v_late := tests.pay_ago(v_late.id, 'pi_p1d_cash_5', interval '2 hours', 'cash');
  perform tests.p1d_tick(v_late.id);
  perform tests.p1d_late(v_booking.id);
  perform tests.p1d_cancel(v_booking.id, v_late.profile_id, interval '10 minutes');

  v_new := tests.p1d_new_payer(v_booking.id, 'p1d-cash-new', 'cash');
  assert v_new.status = 'paid', 'the new cash player''s card fee is taken';
  assert not exists (select 1 from public.late_share_refunds where share_id = v_late.id),
    'the card fee alone doesn''t count: nothing back until the cash is ticked';
  perform tests.set_kickoff(v_booking.id, now() - interval '10 minutes');
  perform tests.p1d_tick(v_new.id);

  select * into v_row from public.late_share_refunds where share_id = v_late.id;
  assert (v_row.kept_cents, v_row.card_back_cents, v_row.cash_back_cents, v_row.cash_kept_cents, v_row.work)
       = (45, 0, 595, 5, 'done'::text),
    format('the 45 card fee and 5 of the cash kept, 595 handed back; got %s', row_to_json(v_row));
  assert (select (amount_cents, reason) from public.venue_cash_hand_backs where share_id = v_late.id)
       = (595, 'late_filled'::text), 'staff see "Hand back €5.95 in cash"';
  assert (select amount_cents from public.venue_payables where share_id = v_late.id and reason = 'cancel_fee_from_cash') = 5,
    'the venue owes Futty the 5 it kept from the cash';
  assert (select data ->> 'variant' from public.notifications where profile_id = v_late.profile_id
          and type = 'booking_late_refund_filled') = 'cash', 'told to collect it in cash';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 4. Two late cancels, one new payer: only the earliest; a second new payer: the second.
do $$
declare
  v_booking public.venue_bookings := tests.p1d_full('p1d-two');
  v_first public.booking_payment_shares := tests.player(v_booking.id, 6);
  v_second public.booking_payment_shares := tests.player(v_booking.id, 2);
begin
  perform tests.p1d_late(v_booking.id);
  perform tests.p1d_cancel(v_booking.id, v_first.profile_id, interval '20 minutes');
  perform tests.p1d_cancel(v_booking.id, v_second.profile_id, interval '10 minutes');

  perform tests.p1d_new_payer(v_booking.id, 'p1d-two-new1');
  assert (select array_agg(share_id) from public.late_share_refunds where booking_id = v_booking.id) = array[v_first.id],
    'only the earliest late canceller';
  perform tests.p1d_new_payer(v_booking.id, 'p1d-two-new2');
  assert (select count(*) from public.late_share_refunds where booking_id = v_booking.id and share_id = v_second.id
          and card_back_cents = 595) = 1, 'the second new payer refunds the second';
  perform tests.act_as_service_role();
  perform public.late_share_refund_done(r.id, 're_' || r.id, r.card_back_cents)
  from public.late_share_refunds r where r.booking_id = v_booking.id;
  perform tests.act_as_postgres();
  assert tests.venue_earned(v_booking.id) = 6000, format('the pitch price, got %s', tests.venue_earned(v_booking.id));
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 5. No new payer: nothing; a new player who joins but hasn't paid: nothing yet.
do $$
declare
  v_booking public.venue_bookings := tests.p1d_full('p1d-wait');
  v_late public.booking_payment_shares := tests.player(v_booking.id, 1);
  v_new public.booking_payment_shares;
begin
  perform tests.p1d_late(v_booking.id);
  perform tests.p1d_cancel(v_booking.id, v_late.profile_id, interval '10 minutes');
  assert not exists (select 1 from public.late_share_refunds where booking_id = v_booking.id), 'no new payer: nothing back';
  v_new := tests.join_booking(v_booking.id, tests.create_user('p1d-wait-new@futty.test'));
  assert v_new.status = 'pending', 'joined, not paid';
  assert not exists (select 1 from public.late_share_refunds where booking_id = v_booking.id), 'not paid: nothing back yet';
  v_new := tests.p1d_pay(v_new.id, 'pi_p1d_wait_new');
  assert exists (select 1 from public.late_share_refunds where share_id = v_late.id), 'once paid, the refund';
end $$;

-- 6. Panos, 9 December: no refund that makes the others pay more. 9 of 10,
-- one cancels late (8), one joins (9): the canceller's €6.00 still counts
-- toward the pitch price, nothing back; a second new player (10): the refund.
do $$
declare
  v_booking public.venue_bookings := tests.p1d_full('p1d-short', 9);
  v_late public.booking_payment_shares := tests.player(v_booking.id, 1);
begin
  perform tests.p1d_late(v_booking.id);
  perform tests.p1d_cancel(v_booking.id, v_late.profile_id, interval '10 minutes');
  perform tests.p1d_new_payer(v_booking.id, 'p1d-short-new1');
  assert not exists (select 1 from public.late_share_refunds where booking_id = v_booking.id),
    'the others would top up: nothing back';
  assert (select sum(due_pitch_cents) from public.collection_amounts(v_booking.id)) = 5400, '9 pay 54, 6 kept';
  perform tests.p1d_new_payer(v_booking.id, 'p1d-short-new2');
  assert (select card_back_cents from public.late_share_refunds where share_id = v_late.id) = 595, 'now the refund';
  assert (select sum(due_pitch_cents) from public.collection_amounts(v_booking.id)) = 6000
     and (select bool_and(due_pitch_cents = normal_pitch_cents) from public.collection_amounts(v_booking.id)),
    'still nobody pays more';
end $$;

-- 7. An old-policy booking, and Losers pay: no refund (today's rule).
do $$
declare
  v_old public.venue_bookings := tests.p1d_full('p1d-old', p_policy => 'old');
  v_lp public.venue_bookings := tests.p1d_full('p1d-lp');
  v_old_late public.booking_payment_shares := tests.player(v_old.id, 1);
begin
  perform tests.set_kickoff(v_old.id, now() + interval '2 hours');
  perform tests.p1d_late(v_lp.id);
  perform tests.p1d_cancel(v_old.id, v_old_late.profile_id, interval '10 minutes');
  perform tests.p1d_cancel(v_lp.id, (tests.player(v_lp.id, 1)).profile_id, interval '10 minutes');
  -- Losers pay (its own cancellation path): only the flag matters here.
  update public.venue_bookings set losers_pay = true where id = v_lp.id;
  perform tests.p1d_new_payer(v_old.id, 'p1d-old-new');
  perform tests.p1d_new_payer(v_lp.id, 'p1d-lp-new');
  assert not exists (select 1 from public.late_share_refunds where booking_id in (v_old.id, v_lp.id)), 'no refund';
  assert (tests.share_of(v_old.id, v_old_late.profile_id)).status = 'forfeited', 'the old rule: kept';
end $$;

-- 8. A half pitch: per side. Side A's player cancels late; a new player on
-- side B refunds nobody, a new player on side A refunds him.
update public.booking_v2_settings set half_pitch_enabled = true;
do $$
declare
  v_owner uuid := tests.create_user('p1d-half-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_a uuid := tests.create_user('p1d-half-a@futty.test');
  v_b uuid := tests.create_user('p1d-half-b@futty.test');
  v_booking public.venue_bookings;
  v_late public.booking_payment_shares;
  v_new public.booking_payment_shares;
  v_player uuid;
  r jsonb;
  i integer;
  s text;
begin
  perform tests.set_price(v_venue, '7-a-side', 7000);
  perform tests.act_as(v_a);
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 2, '7-a-side', 5,
                                'each_pays_responsible', p_kind => 'half');
  perform tests.act_as_postgres();
  perform tests.pay_ago((tests.share_of(v_booking.id, v_a)).id, 'pi_p1d_half_a0', interval '2 hours');
  perform tests.act_as(v_a);
  perform public.invite_opposition(v_booking.id, array[v_b]);
  perform tests.act_as(v_b);
  r := public.accept_opposition((select id from public.booking_opposition_invites where booking_id = v_booking.id),
                                'each_pays_responsible', false);
  perform tests.act_as_postgres();
  perform tests.pay_ago((r ->> 'share_id')::uuid, 'pi_p1d_half_b0', interval '2 hours');
  foreach s in array array['a', 'b'] loop
    -- Side A 7 players, side B 6 (a free spot there).
    for i in 1 .. case s when 'a' then 6 else 5 end loop
      v_player := tests.create_user(format('p1d-half-%s%s@futty.test', s, i));
      perform public.add_booking_side_share_internal(v_booking.id, v_player, s);
      perform tests.pay_ago((tests.share_of(v_booking.id, v_player)).id, format('pi_p1d_half_%s%s', s, i),
                            interval '2 hours');
      if s = 'a' and i = 3 then
        v_late := tests.share_of(v_booking.id, v_player);
      end if;
    end loop;
  end loop;
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert v_booking.no_credit_refunds, 'a new-policy booking';
  perform tests.p1d_late(v_booking.id);
  perform tests.p1d_cancel(v_booking.id, v_late.profile_id, interval '10 minutes');

  -- Side B's free spot is taken.
  v_player := tests.create_user('p1d-half-newb@futty.test');
  perform public.add_booking_side_share_internal(v_booking.id, v_player, 'b');
  perform tests.p1d_pay((tests.share_of(v_booking.id, v_player)).id, 'pi_p1d_half_newb');
  assert not exists (select 1 from public.late_share_refunds where booking_id = v_booking.id),
    'a new player on the other side refunds nobody';

  v_player := tests.create_user('p1d-half-newa@futty.test');
  perform public.add_booking_side_share_internal(v_booking.id, v_player, 'a');
  v_new := tests.p1d_pay((tests.share_of(v_booking.id, v_player)).id, 'pi_p1d_half_newa');
  assert v_new.status = 'paid', format('taken, got %s', v_new.status);
  assert (select (kept_cents, card_back_cents) from public.late_share_refunds where share_id = v_late.id) = (50, v_late.amount_cents - 50),
    format('side A''s late canceller gets his share less 50; got %s',
           (select row_to_json(r) from public.late_share_refunds r where share_id = v_late.id));
  assert (select sum(due_pitch_cents) from public.collection_amounts_side(v_booking.id, 'a')) = 3500,
    'side A still pays its half';
end $$;

rollback;
