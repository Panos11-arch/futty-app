-- P4a: a single La Rouleta player cancelling his own spot, under the venue's
-- cancellation policy like any booking (docs/specs/13-payments-bookings.md,
-- "La Rouleta quick tournaments", Panos 8 and 9 December). Cutoff 12 hours,
-- €0.50 fee, €12.00 a player:
--   1. the free hour (from saving his card): nothing kept, before or after
--      his hold;
--   2. window 2 before any hold: €0.50 charged to his saved card;
--   3. window 2 while held: €0.50 taken from the hold, the rest released;
--   4. after the cutoff: nothing back;
--   5. (Panos, 9 December) after confirmation, 18 hours before kickoff: €0.50
--      kept, €11.50 back to his card; nobody fills the spot, so the empty
--      €12.00 is taken from his captain's guarantee after the match; the
--      venue still gets €239.00;
--   6. his team stays in and a team-mate can take the spot;
--   7. (Panos, 9 December) after confirmation the captain can't cancel his
--      whole team (team_cancel_closed), and a player in that team can still
--      cancel his own spot. (The free whole-team cancel after the warning,
--      before confirmation, is in pay-la-rouleta-2-deadline section 2.)
-- Every case: the books balance.
begin;

-- 1. The free hour.
do $$
declare
  v_booking uuid := tests.rl_full('rlc1');
  v_team uuid[] := tests.rl_team_of(v_booking, 2);
  v_plan jsonb;
  r jsonb;
begin
  v_plan := tests.plan(v_booking, 'my_spot', v_team[3]);
  assert tests.quote_line(v_plan, (tests.share_of(v_booking, v_team[3])).id) @> '{"window": "free", "action": "release"}',
    format('within the hour of saving his card: the hold released, got %s', v_plan);
  assert v_plan -> 'booker_fee' = 'null'::jsonb, 'no charge';
  r := tests.cancel(v_booking, 'my_spot', v_team[3]);
  assert (tests.share_of(v_booking, v_team[3])).status = 'cancelled', 'his spot is free';
  assert tests.notified(v_team[2], 'booking_spot_released') = 1, 'his captain is told';
  assert tests.notified((tests.rl_team_of(v_booking, 3))[2], 'booking_spot_released') = 0, 'not the other teams';
  assert public.la_rouleta_team_count(v_booking) = 4, 'his team stays in';
  assert (select balanced from public.money_balance(v_booking)), 'the books balance';
end $$;

-- 2. Window 2 before any hold: €0.50 to his saved card.
do $$
declare
  v_venue uuid := tests.rl_venue('rlc2');
  v_team uuid[] := tests.rl_team('rlc2', 5);
  v_booking uuid := tests.rl_book(v_team, v_venue, 10);
  v_plan jsonb;
  r jsonb;
  v_fee public.booking_cancellation_fees;
begin
  perform tests.rl_join(v_booking, v_team);
  update public.booking_payment_shares set card_saved_at = now() - interval '61 minutes' where booking_id = v_booking;
  v_plan := tests.plan(v_booking, 'my_spot', v_team[4]);
  assert tests.quote_line(v_plan, (tests.share_of(v_booking, v_team[4])).id) @> '{"window": "middle", "action": "none"}',
    format('nothing held, got %s', v_plan);
  assert v_plan -> 'booker_fee' @> '{"amount_cents": 50, "players": 1}', 'the €0.50, charged to his card';
  r := tests.cancel(v_booking, 'my_spot', v_team[4]);
  select * into v_fee from public.booking_cancellation_fees where id = (r ->> 'fee_id')::uuid;
  assert v_fee.profile_id = v_team[4] and v_fee.amount_cents = 50 and v_fee.stripe_payment_method_id is not null,
    'charged to his saved card';
  assert (tests.share_of(v_booking, v_team[4])).status = 'cancelled', 'his spot is free';
  assert not exists (select 1 from public.la_rouleta_holds_due() where share_id = (tests.share_of(v_booking, v_team[4])).id),
    'never held later';
end $$;

-- 3. Window 2 while held: €0.50 from the hold, the rest released.
do $$
declare
  v_booking uuid := tests.rl_full('rlc3');
  v_team uuid[] := tests.rl_team_of(v_booking, 1);
  v_share public.booking_payment_shares;
  v_line public.booking_cancellation_lines;
  v_new uuid;
  r jsonb;
begin
  update public.booking_payment_shares set card_saved_at = now() - interval '2 hours' where booking_id = v_booking;
  v_share := tests.share_of(v_booking, v_team[3]);
  r := tests.cancel(v_booking, 'my_spot', v_team[3]);
  v_line := tests.line(r, v_share.id);
  assert v_line.action = 'keep' and v_line.needs_capture and v_line.paid_cents = 50 and v_line.kept_cents = 50
         and v_line."window" = 'middle', format('€0.50 taken from the hold, got %s', row_to_json(v_line));
  assert (select w.kind = 'capture' and w.amount_cents = 50 from public.cancellation_line_work(v_line.id) w),
    'a partial capture of €0.50 (Stripe releases the rest)';
  perform public.cancellation_line_captured(v_line.id, 50, tests.stripe_fee(50));
  assert (tests.share_books(v_share.id)).venue = 0, 'the venue gets nothing';
  assert (tests.share_books(v_share.id)).futty = 50 - tests.stripe_fee(50), 'Futty keeps €0.50 less Stripe''s fee';
  assert (tests.share_of(v_booking, v_team[3])).status = 'credited', 'a window-2 cancel, not a forfeit';
  assert (select balanced from public.money_balance(v_booking)), 'the books balance';

  -- His team stays in; a team-mate takes the spot before the deadline.
  v_new := tests.create_user('rlc3-new@futty.test');
  perform tests.join_team(v_team[1], v_new);
  perform tests.make_premium(v_new);
  perform tests.act_as(v_new);
  perform public.join_la_rouleta_player(v_booking, v_team[1]);
  perform tests.act_as_postgres();
  assert (select count(*) from public.booking_payment_shares s
          where s.rouleta_team_id = v_share.rouleta_team_id and s.status in ('pending', 'authorized')) = 5, 'five again';
end $$;

-- 4. After the cutoff: nothing back.
do $$
declare
  v_booking uuid := tests.rl_full('rlc4');
  v_team uuid[] := tests.rl_team_of(v_booking, 4);
  v_line public.booking_cancellation_lines;
  r jsonb;
begin
  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  perform public.la_rouleta_deadline_tick();
  perform tests.rl_capture_all(v_booking);
  perform tests.rl_kickoff_in(v_booking, interval '11 hours 59 minutes');
  r := tests.cancel(v_booking, 'my_spot', v_team[4]);
  v_line := tests.line(r, (tests.share_of(v_booking, v_team[4])).id);
  assert v_line.action = 'keep' and v_line."window" = 'late' and v_line.kept_cents = 1200 and not v_line.needs_capture,
    format('after the cutoff: all kept, got %s', row_to_json(v_line));
  assert r -> 'booker_fee' = 'null'::jsonb, 'no charge';
  assert (tests.share_books(v_line.share_id)).venue = 1200, 'the venue keeps his €12.00';
  assert (select balanced from public.money_balance(v_booking)), 'the books balance';

  -- Exactly at the cutoff is still window 2.
  perform tests.rl_kickoff_in(v_booking, interval '12 hours');
  assert tests.quote_line(tests.plan(v_booking, 'my_spot', v_team[3]), (tests.share_of(v_booking, v_team[3])).id)
         @> '{"window": "middle", "action": "keep_and_refund", "kept_cents": 50, "refund_cents": 1150}',
    'exactly 12 hours: €0.50 kept, €11.50 back';
end $$;

-- 5. Panos, 9 December: cutoff 12 hours; a player cancels 18 hours before
-- kickoff, after his €12.00 was taken. Nobody fills the spot.
do $$
declare
  v_booking uuid := tests.rl_full('rlc5');
  v_team uuid[] := tests.rl_team_of(v_booking, 2);
  v_share public.booking_payment_shares;
  v_line public.booking_cancellation_lines;
  v_guarantee public.booking_guarantees;
  v_collection jsonb;
  v_settle jsonb;
  r jsonb;
  i integer;
begin
  assert (select refund_cutoff_hours from public.venue_bookings where id = v_booking) = 12, 'the venue''s 12 hours';
  update public.booking_payment_shares set card_saved_at = now() - interval '2 days' where booking_id = v_booking;
  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  perform public.la_rouleta_deadline_tick();
  perform tests.rl_capture_all(v_booking);

  perform tests.rl_kickoff_in(v_booking, interval '18 hours');
  v_share := tests.share_of(v_booking, v_team[5]);
  r := tests.cancel(v_booking, 'my_spot', v_team[5]);
  v_line := tests.line(r, v_share.id);
  assert v_line.action = 'keep_and_refund' and v_line.kept_cents = 50 and v_line.refund_cents = 1150,
    format('€0.50 kept, €11.50 back, got %s', row_to_json(v_line));
  perform public.cancellation_line_card_refunded(v_line.id, 're_rlc5', 1150);
  assert (select amount_cents from public.money_ledger where kind = 'refund' and stripe_id = 're_rlc5') = 1150,
    '€11.50 back to his card';

  -- After the match: his captain's guarantee (held 72 hours before) covers the empty €12.00.
  select * into v_guarantee from public.booking_guarantees where booking_id = v_booking and profile_id = v_team[2];
  assert v_guarantee.amount_cents = 6000, 'the captain''s guarantee is the team''s €60.00';
  perform public.guarantee_hold_placed(v_guarantee.id, 'pi_rlc5_guarantee', 6000);
  perform tests.end_match(v_booking);
  v_collection := public.start_collection(v_booking, '2');
  assert (select amount_cents from public.booking_collection_items
          where collection_id = (v_collection ->> 'collection_id')::uuid and share_id = v_share.id and kind = 'unpaid_share') = 1200,
    'the empty spot: €12.00';
  v_settle := public.settle_collection((v_collection ->> 'collection_id')::uuid);
  assert v_settle @> '{"action": "capture", "capture_cents": 1200}', format('€12.00 from the guarantee, got %s', v_settle);
  perform public.collection_guarantee_done((v_collection ->> 'collection_id')::uuid, 'captured', 1200, tests.stripe_fee(1200));
  for i in 1 .. 4 loop
    if i <> 2 then
      perform public.settle_collection((public.start_collection(v_booking, i::text) ->> 'collection_id')::uuid);
    end if;
  end loop;

  assert public.venue_app_fee_players((select b from public.venue_bookings b where b.id = v_booking)) = 20,
    '20 players: 19 paid and the spot the guarantee covered';
  perform public.record_venue_app_fee(v_booking);
  assert tests.venue_earned(v_booking) = 23900, format('the venue still gets €239.00, got %s', tests.venue_earned(v_booking));
  assert (select balanced from public.money_balance(v_booking)), 'the books balance';
end $$;

-- 6. After confirmation a team-mate fills a cancelled spot at its share;
-- nobody else's changes.
do $$
declare
  v_booking uuid := tests.rl_full('rlc6', '{6,5,5,5}');
  v_team uuid[] := tests.rl_team_of(v_booking, 1);
  v_new uuid := tests.create_user('rlc6-new@futty.test');
  r jsonb;
begin
  update public.booking_payment_shares set card_saved_at = now() - interval '2 days' where booking_id = v_booking;
  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  perform public.la_rouleta_deadline_tick();
  perform tests.rl_capture_all(v_booking);
  perform tests.rl_kickoff_in(v_booking, interval '18 hours');
  perform tests.cancel(v_booking, 'my_spot', v_team[6]);
  perform tests.join_team(v_team[1], v_new);
  perform tests.make_premium(v_new);
  perform tests.act_as(v_new);
  r := public.join_la_rouleta_player(v_booking, v_team[1]);
  perform tests.act_as_postgres();
  assert (r ->> 'share_cents')::integer = 1000, 'he pays the €10.00 of the player he replaces';
  assert (select count(*) from public.booking_payment_shares s
          where s.rouleta_team_id = (tests.share_of(v_booking, v_team[2])).rouleta_team_id and s.status = 'paid'
            and s.rouleta_split_cents = 1000) = 5, 'the others still pay €10.00';
  assert tests.error_as(tests.create_user('rlc6-x@futty.test'), format('select public.join_la_rouleta_player(%L, %L)',
                                                                       v_booking, v_team[1])) = 'premium_required',
    'Premium still checked';
end $$;

-- 7. Panos, 9 December: no whole-team cancel once confirmed; a single
-- player in that team still cancels his own spot.
do $$
declare
  v_booking uuid := tests.rl_full('rlc7');
  v_team uuid[] := tests.rl_team_of(v_booking, 3);
  v_share public.booking_payment_shares;
  r jsonb;
begin
  update public.booking_payment_shares set card_saved_at = now() - interval '2 days' where booking_id = v_booking;
  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  perform public.la_rouleta_deadline_tick();
  perform tests.rl_capture_all(v_booking);
  assert (select confirmed_at is not null from public.la_rouleta_bookings where booking_id = v_booking), 'confirmed';

  perform tests.rl_kickoff_in(v_booking, interval '18 hours');
  assert tests.error_of(format('select tests.plan(%L, %L, %L)', v_booking, 'whole_team', v_team[2]))
         = 'team_cancel_closed', 'the captain can''t see a whole-team plan';
  assert tests.error_of(format('select tests.cancel(%L, %L, %L)', v_booking, 'whole_team', v_team[2]))
         = 'team_cancel_closed', 'nor cancel his whole team';
  assert (select left_at is null from public.la_rouleta_teams where booking_id = v_booking and slot = 3),
    'the team is still in';
  assert (select count(*) from public.booking_payment_shares s
          where s.rouleta_team_id = (tests.share_of(v_booking, v_team[2])).rouleta_team_id and s.status = 'paid') = 5,
    'nobody''s money moved';

  v_share := tests.share_of(v_booking, v_team[4]);
  r := tests.cancel(v_booking, 'my_spot', v_team[4]);
  assert (tests.line(r, v_share.id)).action = 'keep_and_refund' and (tests.line(r, v_share.id)).kept_cents = 50,
    'a player in that team still cancels his own spot: €0.50 kept, the rest back';
  assert (select count(*) from public.la_rouleta_teams where booking_id = v_booking and left_at is null) = 4,
    'the games go ahead with 4 teams';
  assert (select balanced from public.money_balance(v_booking)), 'the books balance';
end $$;

rollback;
