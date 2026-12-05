-- F1 (docs/specs/13-payments-bookings.md "Answered on 4 December (Panos):
-- fees"): who counts for the venue's €0.05, in the ways to pay
-- pay-f1-fees-1 doesn't walk through:
--   * a half pitch: a side paying for everyone counts its 5 spots; a side
--     paying for myself counts its card players;
--   * Losers pay counts the booking's capacity (the holds pay every spot);
--   * a late drop-out whose share was kept (forfeited) counts;
--   * a no-show who paid counts (nobody checked in: the share is still paid).
-- Amounts on spec 13's €40.00 5-a-side; each side pays €22.25 for everyone,
-- each player €4.45.
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

-- The players counted for a booking, as the payout run would count them.
create function pg_temp.counted(p_booking uuid)
returns integer
language sql
as $$
  select public.venue_app_fee_players(b) from public.venue_bookings b where b.id = p_booking;
$$;

-- A half pitch at a €40.00 venue, side A paying p_mode, its share held; side
-- B's captain accepts the public opposition post paying p_b_mode (Losers
-- pay when p_losers_pay) and holds his share.
create function pg_temp.half(p_label text, p_mode text, p_b_mode text, p_losers_pay boolean default false,
                             out booking uuid, out booker uuid, out side_b uuid)
language plpgsql
as $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 0);
  v public.venue_bookings;
  v_post public.squad_posts;
  r jsonb;
begin
  perform tests.create_pitch(v_venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(v_venue, '5-a-side', 4000);
  booker := tests.create_user(p_label || '-a@futty.test');
  side_b := tests.create_user(p_label || '-b@futty.test');
  perform tests.act_as(booker);
  v := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, p_mode,
                        p_kind => 'half', p_losers_pay => p_losers_pay);
  perform tests.act_as_postgres();
  booking := v.id;
  perform tests.hold_share((tests.share_of(booking, booker)).id, 'pi_' || p_label || '_a');
  perform tests.act_as(booker);
  v_post := public.publish_booking(booking, 'opposition');
  perform tests.act_as(side_b);
  r := public.accept_opposition_post(v_post.id, p_b_mode, p_losers_pay => p_losers_pay);
  perform tests.act_as_postgres();
  perform tests.hold_share((r ->> 'share_id')::uuid, 'pi_' || p_label || '_b');
end;
$$;

-- p_n players join side p_side through its published post; the first p_paid hold their share.
create function pg_temp.join_side(p_booking uuid, p_captain uuid, p_label text, p_n integer, p_paid integer)
returns void
language plpgsql
as $$
declare
  v_post public.squad_posts;
  v_p uuid;
begin
  perform tests.act_as(p_captain);
  v_post := public.publish_booking(p_booking, 'players');
  for i in 1 .. p_n loop
    v_p := tests.create_user(format('%s-%s@futty.test', p_label, i));
    perform tests.act_as(v_p);
    perform public.join_squad_post(v_post.id);
    perform tests.act_as_postgres();
    if i <= p_paid then
      perform tests.hold_share((tests.share_of(p_booking, v_p)).id, format('pi_%s_%s', p_label, i));
    end if;
  end loop;
  perform tests.act_as_postgres();
end;
$$;

-- Half pitch, both sides pay for everyone: 5 + 5 = 10, €0.50.
do $$
declare
  h record := pg_temp.half('f1h-all', 'pay_all', 'pay_all');
begin
  assert (tests.share_of(h.booking, h.booker)).amount_cents = 2225, 'side A €22.25';
  assert (tests.share_of(h.booking, h.side_b)).amount_cents = 2225, 'side B €22.25';
  perform tests.end_match(h.booking);
  assert pg_temp.counted(h.booking) = 10, format('5 spots a side, got %s', pg_temp.counted(h.booking));
end $$;

-- Half pitch, side A pays for everyone, side B for myself, 3 of side B's 4
-- others pay: side A's 5 and side B's 5 card spots = 10. The one who joined
-- and never paid still counts: side B's captain's guarantee covers his spot
-- (as in pay-payouts-3; to confirm with Panos).
do $$
declare
  h record := pg_temp.half('f1h-mix', 'pay_all', 'each_pays_responsible');
begin
  assert (tests.share_of(h.booking, h.side_b)).amount_cents = 445, 'side B pays €4.45 each';
  perform pg_temp.join_side(h.booking, h.side_b, 'f1h-mix-p', 4, 3);
  assert pg_temp.counted(h.booking) = 10, format('5 + side B''s 5 card spots, got %s', pg_temp.counted(h.booking));
end $$;

-- Losers pay: the booking's capacity, 10, whoever holds.
do $$
declare
  h record := pg_temp.half('f1h-lp', 'pay_all', 'each_pays_responsible', true);
begin
  assert (tests.share_of(h.booking, h.booker)).amount_cents = 4450, 'side A''s captain held €44.50';
  assert (tests.share_of(h.booking, h.side_b)).amount_cents = 890, 'side B''s captain held €8.90';
  assert pg_temp.counted(h.booking) = 10, format('capacity, got %s', pg_temp.counted(h.booking));
end $$;

-- A late drop-out: his €4.45 is kept (forfeited) and the pitch part reaches
-- the venue, so he counts; nobody checked in (every paid player a no-show by
-- attendance), and the paid shares still count.
do $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_late public.booking_payment_shares;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.connect_venue(v_venue);
  v_booking := tests.booking_with_players(tests.create_user('f1-late-booker@futty.test'), v_venue,
                                          'each_pays_own_spot', 9, tests.cyprus_today() + 3, p_label => 'f1-late');
  for i in 0 .. 8 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_f1late_' || i, interval '2 hours');
  end loop;
  v_late := tests.pay_ago((tests.player(v_booking.id, 9)).id, 'pi_f1late_9', interval '2 hours');
  perform tests.set_kickoff(v_booking.id, now() + interval '5 hours 59 minutes');
  perform tests.cancel(v_booking.id, 'my_spot', v_late.profile_id);
  assert (tests.share_of(v_booking.id, v_late.profile_id)).status = 'forfeited', 'kept';
  assert pg_temp.counted(v_booking.id) = 10, format('9 in the game and the forfeited spot, got %s', pg_temp.counted(v_booking.id));
end $$;

rollback;
