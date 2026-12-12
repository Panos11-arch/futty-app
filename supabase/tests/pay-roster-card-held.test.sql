-- Bug hunt 1a, bug 4 (Panos, 12 December): after "pay for everyone" the
-- booker's 64,50 € is only held until the free hour ends (spec 13, "When
-- money is held and taken"). booking_detail's roster says so ('card_held')
-- and says 'in_app' once the share is taken. The state follows the share's
-- status on the server (held by the webhook, taken by the job), and a held
-- share still takes its place on the roster.
begin;

do $$
declare
  v_booker uuid := tests.create_user('card-held-booker@futty.test');
  v_player uuid := tests.create_user('card-held-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  d jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.act_as(v_booker);
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, 'pay_all');
  perform tests.act_as_postgres();
  v_share := tests.share_of(v_booking.id, v_booker);
  assert v_share.amount_cents = 6450, format('pay for everyone: 64,50 €, got %s', v_share.amount_cents);
  perform tests.hold_share(v_share.id, 'pi_card_held');
  assert (tests.share_of(v_booking.id, v_booker)).status = 'authorized', 'Stripe holds it';

  -- Held: card_held, with the amount, and still one place taken.
  perform tests.act_as(v_booker);
  d := public.booking_detail(v_booking.id);
  perform tests.act_as_postgres();
  assert jsonb_array_length(d -> 'roster') = 1, format('one place taken, got %s', d -> 'roster');
  assert d -> 'roster' -> 0 ->> 'state' = 'card_held', format('held, not paid, got %s', d -> 'roster');
  assert (d -> 'roster' -> 0 ->> 'amount_cents')::int = 6450, 'the booker sees 64,50 €';
  assert d -> 'me' ->> 'status' = 'authorized', 'me agrees';

  -- A player who joins sees the same state (covered by the booker).
  perform tests.join_booking(v_booking.id, v_player);
  perform tests.act_as(v_player);
  d := public.booking_detail(v_booking.id);
  perform tests.act_as_postgres();
  assert jsonb_array_length(d -> 'roster') = 2, format('two places taken, got %s', d -> 'roster');
  assert (select e ->> 'state' from jsonb_array_elements(d -> 'roster') e where (e ->> 'is_booker')::boolean) = 'card_held',
    format('the other player sees it held too, got %s', d -> 'roster');
  assert (select e ->> 'state' from jsonb_array_elements(d -> 'roster') e where (e ->> 'is_me')::boolean) = 'covered',
    format('their own spot is covered, got %s', d -> 'roster');

  -- Taken (the job's capture): in_app again.
  perform public.share_captured(v_share.id, 6450, tests.stripe_fee(6450));
  assert (tests.share_of(v_booking.id, v_booker)).status = 'paid', 'taken';
  perform tests.act_as(v_booker);
  d := public.booking_detail(v_booking.id);
  perform tests.act_as_postgres();
  assert (select e ->> 'state' from jsonb_array_elements(d -> 'roster') e where (e ->> 'is_booker')::boolean) = 'in_app',
    format('paid once taken, got %s', d -> 'roster');
  assert jsonb_array_length(d -> 'roster') = 2, 'still two places';
end $$;

rollback;
