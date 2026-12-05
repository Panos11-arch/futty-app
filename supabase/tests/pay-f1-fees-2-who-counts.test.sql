-- F1 (docs/specs/13-payments-bookings.md "Answered on 4 December (Panos):
-- fees"): who counts for the venue's €0.05, in the ways to pay
-- pay-f1-fees-1 doesn't walk through:
--   * a half pitch: a side paying for everyone counts its 5 spots; a side
--     paying for myself counts its card players;
--   * Losers pay counts the booking's capacity (the holds pay every spot);
--   * a late drop-out whose share was kept (forfeited) counts;
--   * a spot that became the player's own debt never counts, even once he
--     pays it; a spot the booker's guarantee covered does (Panos,
--     5 December);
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
-- others pay: side A's 5, side B's captain and its 3 = 9. The one who joined
-- and never paid counts only once side B's guarantee has covered his spot.
do $$
declare
  h record := pg_temp.half('f1h-mix', 'pay_all', 'each_pays_responsible');
begin
  assert (tests.share_of(h.booking, h.side_b)).amount_cents = 445, 'side B pays €4.45 each';
  perform pg_temp.join_side(h.booking, h.side_b, 'f1h-mix-p', 4, 3);
  assert pg_temp.counted(h.booking) = 9, format('5 + side B''s 4 who paid, got %s', pg_temp.counted(h.booking));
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

-- Pay for myself, just my spot (each_pays_own_spot): 9 pay by card, one
-- never does, and his €4.45 becomes his own debt to the venue. The venue's
-- fee is 9 × 5 = 45: the debt spot's pitch money never comes through Futty.
-- Paying the debt later records nothing more.
do $$
declare
  v_owner uuid := tests.create_user('f1-debt-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booking public.venue_bookings;
  v_unpaid public.booking_payment_shares;
  v_debt public.venue_debts;
  v_start jsonb;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.connect_venue(v_venue);
  v_booking := tests.booking_with_players(tests.create_user('f1-debt-booker@futty.test'), v_venue,
                                          'each_pays_own_spot', 9, tests.cyprus_today() + 3, p_label => 'f1-debt');
  for i in 0 .. 8 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_f1debt_' || i, interval '2 hours');
  end loop;
  v_unpaid := tests.player(v_booking.id, 9);
  perform tests.end_match(v_booking.id);
  v_start := public.start_collection(v_booking.id);
  perform public.settle_collection((v_start ->> 'collection_id')::uuid);
  select * into v_debt from public.venue_debts where booking_id = v_booking.id and profile_id = v_unpaid.profile_id;
  assert v_debt.amount_cents = 445 and v_debt.reason = 'unpaid_share', format('his own €4.45 debt, got %s', row_to_json(v_debt));
  assert pg_temp.counted(v_booking.id) = 9, format('the 9 who paid, got %s', pg_temp.counted(v_booking.id));

  assert tests.run_payouts() = 1, 'one transfer';
  assert tests.payout_amounts(v_venue) = array[3555], format('9 × 400 less 9 × 5: 3555, got %s', tests.payout_amounts(v_venue));
  assert (select amount_cents = 45 and players = 9 from public.venue_payables
          where booking_id = v_booking.id and reason = 'venue_app_fee'), 'the fee: 9 players, 45';

  -- He pays the debt at the venue: still 9, nothing more recorded.
  perform tests.act_as(v_owner);
  perform public.settle_debt(v_debt.id);
  perform tests.act_as_postgres();
  assert pg_temp.counted(v_booking.id) = 9, 'a paid debt still never counts';
  assert public.record_venue_app_fee(v_booking.id) = 0, 'nothing more to record';
  assert (select count(*) from public.venue_payables where booking_id = v_booking.id and reason = 'venue_app_fee') = 1, 'one fee row';
end $$;

-- Pay for myself, responsible (each_pays_responsible): one spot never paid
-- and the booker's guarantee covers it. That spot counts: 10 × 5 = 50.
do $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_start jsonb;
  v_settle jsonb;
  v_cents integer;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.connect_venue(v_venue);
  v_booking := tests.booking_with_players(tests.create_user('f1-cov-booker@futty.test'), v_venue,
                                          'each_pays_responsible', 9, tests.cyprus_today() + 3, p_label => 'f1-cov');
  for i in 0 .. 8 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_f1cov_' || i, interval '2 hours');
  end loop;
  perform tests.hold_guarantee(v_booking.id, 'pi_f1cov_guarantee');
  perform tests.end_match(v_booking.id);
  assert pg_temp.counted(v_booking.id) = 9, 'before the guarantee is taken: the 9 who paid';
  v_start := public.start_collection(v_booking.id);
  v_settle := public.settle_collection((v_start ->> 'collection_id')::uuid);
  assert v_settle ->> 'result' = 'guarantee', format('taken from the guarantee, got %s', v_settle);
  v_cents := (v_settle ->> 'capture_cents')::integer;
  assert v_cents = 445, format('€4.45 for the unpaid spot, got %s', v_cents);
  perform public.collection_guarantee_done((v_start ->> 'collection_id')::uuid, 'captured', v_cents, tests.stripe_fee(v_cents));
  assert pg_temp.counted(v_booking.id) = 10, format('the covered spot counts: 10, got %s', pg_temp.counted(v_booking.id));
  assert not exists (select 1 from public.venue_debts where booking_id = v_booking.id), 'no debt';

  assert tests.run_payouts() = 1, 'one transfer';
  assert tests.payout_amounts(v_venue) = array[3950], format('4000 less 10 × 5: 3950, got %s', tests.payout_amounts(v_venue));
  assert (select players from public.venue_payables where booking_id = v_booking.id and reason = 'venue_app_fee') = 10, '10';
end $$;

-- The guarantee check is the server's own: nobody else can call it.
do $$
begin
  assert not has_function_privilege('authenticated', 'public.venue_app_fee_covered(uuid)', 'execute'), 'not authenticated';
  assert not has_function_privilege('anon', 'public.venue_app_fee_covered(uuid)', 'execute'), 'not anon';
  assert has_function_privilege('service_role', 'public.venue_app_fee_covered(uuid)', 'execute'), 'service_role';
end $$;

rollback;
