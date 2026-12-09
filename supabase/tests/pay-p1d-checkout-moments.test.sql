-- P1d: checkout's "If you pay now" (docs/specs/13-payments-bookings.md,
-- "Venue cancellation policy", "What players see"; Panos, 8 December). On a
-- €60 5 v 5 at a venue on the default 12-hour cutoff, the quote's moments
-- also carry window 2's amounts:
--   1. for a half-pitch share (€30.00 a side, 5 players: €6.45): €0.50 kept,
--      €5.95 back to the card;
--   2. for the caller's own whole-pitch share paid with €5.00 credit + €1.45
--      card: €0.95 back to the card + €5.00 back to the credit;
--   3. none with_credit for a player with no credit there.
-- (Losers pay keeps the times and the fee per player only: the app shows no
-- "back" line for it, lib/booking-v2.test.ts.)
begin;

do $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_player uuid := tests.create_user('p1d-quote-player@futty.test');
  v_none uuid := tests.create_user('p1d-quote-none@futty.test');
  q jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.give_credit(v_player, v_venue, 500);

  perform tests.act_as(v_player);
  q := public.booking_quote_v2(v_venue, tests.cyprus_today() + 5, '12:00', '13:00', '5-a-side', 5);
  perform tests.act_as_postgres();
  assert q -> 'half' -> 'pay_for_myself' ->> 'card_cents' = '645', format('a half-pitch share is 645, got %s', q -> 'half');
  assert q -> 'cancellation_moments' @> '{"fee_cents": 50, "card_back_cents": 595}', 'the whole-pitch share, as before';
  assert q -> 'cancellation_moments' -> 'half' = '{"fee_cents": 50, "card_back_cents": 595, "credit_back_cents": 0}',
    format('a half-pitch share: 50 kept, 595 to the card; got %s', q -> 'cancellation_moments' -> 'half');
  assert q -> 'cancellation_moments' -> 'with_credit' = '{"fee_cents": 50, "card_back_cents": 95, "credit_back_cents": 500}',
    format('paid with 500 credit + 145 card: 95 to the card, 500 to the credit; got %s',
           q -> 'cancellation_moments' -> 'with_credit');

  perform tests.act_as(v_none);
  q := public.booking_quote_v2(v_venue, tests.cyprus_today() + 5, '12:00', '13:00', '5-a-side', 5);
  perform tests.act_as_postgres();
  assert q -> 'cancellation_moments' -> 'with_credit' = 'null'::jsonb, 'no credit there: none';
end $$;

rollback;
