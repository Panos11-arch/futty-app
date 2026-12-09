-- P4a: booking a La Rouleta quick tournament (docs/specs/13-payments-bookings.md,
-- "La Rouleta quick tournaments", Panos 7, 8 and 9 December). The test venue:
-- two 5-a-side pitches at €60.00 an hour, so a La Rouleta is €240.00, €60.00 a
-- team, and every player is Premium (no service fee on his own spot):
--   1. a Basic player is refused (premium_required), as booker or joining;
--   2. a team that isn't a Futty team, or a caller who isn't its captain, is refused;
--   3. both pitches or nothing;
--   4. 5 players a team: €12.00 each; the venue €240.00 less €0.05 per player
--      (€239.00), the books balance;
--   5. a team of 6: €10.00 each; a team of 7: €8.57, the captain €8.58;
--   6. a full La Rouleta refuses a fifth team; a team counts once its
--      captain's card is saved, and lapses after 15 minutes without it;
--   7. what P4b reads (la_rouleta_detail), and who may call what.
begin;

-- 1. A Basic player is refused.
do $$
declare
  v_venue uuid := tests.rl_venue('rlb1');
  v_basic uuid[] := tests.rl_team('rlb1-basic', 5, '{1}');
  v_team uuid[] := tests.rl_team('rlb1-ok', 5, '{3}');
  v_booking uuid;
  v_pitches uuid[] := (select f.pitch_ids from public.la_rouleta_free_pairs(v_venue, tests.cyprus_today() + 3, '18:00', '20:00', '5-a-side') f limit 1);
begin
  assert tests.error_as(v_basic[2], format('select public.book_la_rouleta(%L, %L, ''18:00'', ''5-a-side'', %L, %L)',
                                           v_venue, tests.cyprus_today() + 3, v_basic[1], v_pitches)) = 'premium_required',
    'a Basic captain can''t book';
  perform tests.act_as(v_basic[2]);
  assert (public.la_rouleta_quote(v_venue, tests.cyprus_today() + 3, '18:00', '5-a-side') ->> 'error') = 'premium_required',
    'the quote tells a Basic player to go Premium';
  perform tests.act_as_postgres();

  v_booking := tests.rl_book(v_team, v_venue);
  assert tests.error_as(v_team[3], format('select public.join_la_rouleta_player(%L, %L)', v_booking, v_team[1])) is null,
    'a Premium team-mate joins';
  assert tests.error_as(v_team[4], format('select public.join_la_rouleta_player(%L, %L)', v_booking, v_team[1]))
         = 'premium_required', 'a Basic team-mate is refused';
  assert tests.error_as(v_basic[3], format('select public.join_la_rouleta_team(%L, %L)', v_booking, v_basic[1]))
         = 'not_team_captain', 'only a captain joins with a team';
  assert tests.error_as(v_basic[2], format('select public.join_la_rouleta_team(%L, %L)', v_booking, v_basic[1]))
         = 'premium_required', 'a Basic captain can''t join either';
end $$;

-- 2. A team that isn't a Futty team, or a caller who isn't its captain.
do $$
declare
  v_venue uuid := tests.rl_venue('rlb2');
  v_team uuid[] := tests.rl_team('rlb2', 5);
  v_other uuid[] := tests.rl_team('rlb2-other', 5);
  v_pitches uuid[] := (select f.pitch_ids from public.la_rouleta_free_pairs(v_venue, tests.cyprus_today() + 3, '18:00', '20:00', '5-a-side') f limit 1);
  v_booking uuid;
  v_sql text := 'select public.book_la_rouleta(%L, %L, ''18:00'', ''5-a-side'', %L, %L)';
begin
  assert tests.error_as(v_team[2], format(v_sql, v_venue, tests.cyprus_today() + 3, gen_random_uuid(), v_pitches))
         = 'team_not_found', 'no such team';
  assert tests.error_as(v_team[2], format(v_sql, v_venue, tests.cyprus_today() + 3, null, v_pitches))
         = 'team_not_found', 'a team is required';
  assert tests.error_as(v_team[3], format(v_sql, v_venue, tests.cyprus_today() + 3, v_team[1], v_pitches))
         = 'not_team_captain', 'a player who isn''t the captain';
  update public.teams set deleted_at = now() where id = v_other[1];
  v_booking := tests.rl_book(v_team, v_venue);
  assert tests.error_as(v_other[2], format('select public.join_la_rouleta_team(%L, %L)', v_booking, v_other[1]))
         = 'team_not_found', 'a deleted team isn''t a Futty team';
  assert tests.error_as(v_other[3], format('select public.join_la_rouleta_player(%L, %L)', v_booking, v_team[1]))
         = 'not_team_member', 'only the team''s own members join its slot';
end $$;

-- 3. Both pitches or nothing.
do $$
declare
  v_venue uuid := tests.rl_venue('rlb3', p_pitches => 3);
  v_team uuid[] := tests.rl_team('rlb3', 5);
  v_other uuid := tests.create_user('rlb3-other@futty.test');
  v_day date := tests.cyprus_today() + 3;
  v_p uuid[] := array(select id from public.pitches where venue_id = v_venue order by sort_order, name);
  v_sql text := 'select public.book_la_rouleta(%L, %L, ''18:00'', ''5-a-side'', %L, %L)';
  v_whole public.venue_bookings;
begin
  -- Pitch 2 is taken for an hour of the two.
  perform tests.act_as(v_other);
  v_whole := public.book_slot(v_venue, v_day, '19:00', '20:00', 1, '5-a-side', 5, 'each_pays_responsible',
                              p_pitch_ids => array[v_p[2]], p_kind => 'whole');
  perform tests.act_as_postgres();

  assert tests.error_as(v_team[2], format(v_sql, v_venue, v_day, v_team[1], array[v_p[1], v_p[2]])) = 'pitch_not_free',
    'pitch 2 is taken: refused';
  assert not exists (select 1 from public.booking_pitches bp where bp.pitch_id = v_p[1]),
    'and pitch 1 was not booked on its own';
  assert not exists (select 1 from public.venue_bookings where booking_kind = 'la_rouleta' and venue_id = v_venue),
    'no booking left behind';
  assert tests.error_as(v_team[2], format(v_sql, v_venue, v_day, v_team[1], array[v_p[1]])) = 'two_pitches_required',
    'one pitch is refused';
  assert tests.error_as(v_team[2], format(v_sql, v_venue, v_day, v_team[1], array[v_p[1], v_p[1]])) = 'two_pitches_required',
    'the same pitch twice is refused';
  assert (select count(*) from public.la_rouleta_free_pairs(v_venue, v_day, '18:00', '20:00', '5-a-side')) = 1,
    'only pitches 1 and 3 are free together';

  assert tests.error_as(v_team[2], format(v_sql, v_venue, v_day, v_team[1], array[v_p[1], v_p[3]])) is null,
    'pitches 1 and 3: booked';
  assert (select count(*) from public.booking_pitches bp
          join public.venue_bookings b on b.id = bp.booking_id
          where b.booking_kind = 'la_rouleta' and b.venue_id = v_venue
            and bp.slot = public.booking_slot_range(v_day, '18:00', '20:00')) = 2,
    'both pitches held for the same 2 hours';
end $$;

-- 4. The €12.00 example: 5 players a team, €60.00 a team, the venue €240.00
-- less €0.05 per player.
do $$
declare
  v_booking uuid := tests.rl_full('rlb4');
  v_quote jsonb;
  v_team uuid[];
  v_share public.booking_payment_shares;
  v_collection jsonb;
  v_slot integer;
begin
  perform tests.act_as((tests.rl_team_of(v_booking, 1))[2]);
  v_quote := public.la_rouleta_quote((select venue_id from public.venue_bookings where id = v_booking),
                                     tests.cyprus_today() + 4, '18:00', '5-a-side');
  perform tests.act_as_postgres();
  assert v_quote @> '{"available": true, "team_cents": 6000, "total_cents": 24000, "format_players": 5, "player_cents": 1200, "signup_close_hours": 24}',
    format('the quote: €60.00 a team, €12.00 a player, got %s', v_quote);
  assert v_quote -> 'my_teams' = jsonb_build_array(jsonb_build_object('team_id', (tests.rl_team_of(v_booking, 1))[1],
                                                                      'name', 'Team rlb4-t1')),
    format('the teams he captains, got %s', v_quote -> 'my_teams');

  assert (select amount_cents from public.venue_bookings where id = v_booking) = 24000, 'the booking is €240.00';
  assert (select count(*) from public.booking_payment_shares where booking_id = v_booking and status = 'authorized'
          and amount_cents = 1200 and fee_cents = 0) = 20, 'every card held for €12.00, no service fee';

  -- Confirmed at 24 hours; every hold taken for €12.00.
  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  assert public.la_rouleta_deadline_tick() = 1, 'the deadline';
  assert (select confirmed_at is not null from public.la_rouleta_bookings where booking_id = v_booking), 'confirmed';
  perform tests.rl_capture_all(v_booking);
  assert (select count(*) from public.booking_payment_shares where booking_id = v_booking and status = 'paid'
          and rouleta_split_cents = 1200) = 20, 'every player paid €12.00';
  assert (select sum(amount_cents) from public.money_ledger where booking_id = v_booking and kind = 'capture') = 24000,
    '€240.00 taken';

  -- After the match: nothing to collect; the venue's fee for 20 players.
  perform tests.end_match(v_booking);
  for v_slot in 1 .. 4 loop
    v_collection := public.start_collection(v_booking, v_slot::text);
    perform public.settle_collection((v_collection ->> 'collection_id')::uuid);
  end loop;
  assert public.venue_app_fee_players((select b from public.venue_bookings b where b.id = v_booking)) = 20, '20 players';
  assert public.record_venue_app_fee(v_booking) = 100, '20 × €0.05';
  assert tests.venue_earned(v_booking) = 23900, format('the venue gets €239.00, got %s', tests.venue_earned(v_booking));
  assert (select balanced from public.money_balance(v_booking)), 'the books balance';
  assert not exists (select 1 from public.matches where booking_id = v_booking), 'P4b makes the games, not one match';
end $$;

-- 5. A team of 6: €10.00 each. A team of 7: €8.57, the captain €8.58.
do $$
declare
  v_booking uuid := tests.rl_full('rlb5', '{6,7,5,5}');
  v_six uuid[] := tests.rl_team_of(v_booking, 1);
  v_seven uuid[] := tests.rl_team_of(v_booking, 2);
  i integer;
begin
  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  perform public.la_rouleta_deadline_tick();
  perform tests.rl_capture_all(v_booking);
  for i in 2 .. 7 loop
    assert (tests.share_of(v_booking, v_six[i])).rouleta_split_cents = 1000, 'a team of 6: €10.00 each';
  end loop;
  assert (tests.share_of(v_booking, v_seven[2])).rouleta_split_cents = 858, 'the captain of 7 carries the cents: €8.58';
  for i in 3 .. 8 loop
    assert (tests.share_of(v_booking, v_seven[i])).rouleta_split_cents = 857, 'a team of 7: €8.57 each';
  end loop;
  assert (select sum(l.amount_cents) from public.money_ledger l join public.booking_payment_shares s on s.id = l.share_id
          where l.kind = 'capture' and s.rouleta_team_id = (tests.share_of(v_booking, v_seven[2])).rouleta_team_id) = 6000,
    'the team of 7 pays exactly €60.00';
  assert (select sum(amount_cents) from public.money_ledger where booking_id = v_booking and kind = 'capture') = 24000,
    '€240.00 in all';
  -- The rest of each €12.00 hold was released by the partial capture.
  assert (select count(*) from public.booking_payment_shares where booking_id = v_booking and status = 'paid'
          and amount_cents = rouleta_split_cents) = 23, 'each took exactly its share';
  assert (select balanced from public.money_balance(v_booking)), 'the books balance';
end $$;

-- 6. A full La Rouleta refuses a fifth team; a team counts once its
-- captain's card is saved, and a captain who never saves it lapses.
do $$
declare
  v_venue uuid := tests.rl_venue('rlb6');
  v_booking uuid := tests.rl_full('rlb6', '{5,5,5,5}', v_venue, 3);
  v_fourth uuid[] := tests.rl_team('rlb6-4', 5);
  v_fifth uuid[] := tests.rl_team('rlb6-5', 5);
  r jsonb;
begin
  assert public.la_rouleta_team_count(v_booking) = 3, '3 teams';
  perform tests.act_as(v_fourth[2]);
  r := public.join_la_rouleta_team(v_booking, v_fourth[1]);
  perform tests.act_as_postgres();
  assert r @> '{"slot": 4, "team_cents": 6000, "format_players": 5}', format('team 4: slot 4, the amounts, got %s', r);
  assert public.la_rouleta_team_count(v_booking) = 3, 'not counted before its captain''s card is saved';
  assert tests.error_as(v_fifth[2], format('select public.join_la_rouleta_team(%L, %L)', v_booking, v_fifth[1]))
         = 'la_rouleta_full', 'the slot is held for 15 minutes';

  -- 16 minutes later, still no card: team 4 lapses and the slot is free.
  update public.la_rouleta_teams set joined_at = now() - interval '16 minutes' where booking_id = v_booking and slot = 4;
  assert tests.error_as(v_fifth[2], format('select public.join_la_rouleta_team(%L, %L)', v_booking, v_fifth[1])) is null,
    'the lapsed slot goes to the next team';
  assert (select left_at is not null from public.la_rouleta_teams where booking_id = v_booking and team_id = v_fourth[1]),
    'team 4 left';
  perform tests.rl_save_card((tests.share_of(v_booking, v_fifth[2])).id);
  assert public.la_rouleta_team_count(v_booking) = 4, 'counted once its captain''s card is saved';

  assert tests.error_as(v_fourth[2], format('select public.join_la_rouleta_team(%L, %L)', v_booking, v_fourth[1]))
         = 'already_in_la_rouleta', 'a captain who lapsed doesn''t come back';
  v_fourth := tests.rl_team('rlb6-6', 5);
  assert tests.error_as(v_fourth[2], format('select public.join_la_rouleta_team(%L, %L)', v_booking, v_fourth[1]))
         = 'la_rouleta_full', 'a fifth team is refused';

  -- Private: only invited teams.
  update public.la_rouleta_bookings set is_public = false where booking_id = v_booking;
  update public.la_rouleta_teams set left_at = now() where booking_id = v_booking and slot = 4;
  assert tests.error_as(v_fourth[2], format('select public.join_la_rouleta_team(%L, %L)', v_booking, v_fourth[1]))
         = 'not_invited', 'a private La Rouleta: invited teams only';
  perform tests.act_as((tests.rl_team_of(v_booking, 1))[2]);
  assert public.invite_la_rouleta_teams(v_booking, array[v_fourth[1]]) = 1, 'the booker invites';
  perform tests.act_as_postgres();
  assert tests.notified(v_fourth[2], 'la_rouleta_invite') = 1, 'its captain is told';
  assert (tests.last_notification(v_fourth[2], 'la_rouleta_invite')).data @> '{"words": "values"}', 'with the values';
  assert tests.error_as(v_fourth[2], format('select public.join_la_rouleta_team(%L, %L)', v_booking, v_fourth[1])) is null,
    'an invited team joins';

  -- Sign-ups close 24 hours before kickoff.
  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  assert tests.error_as(v_fourth[3], format('select public.join_la_rouleta_player(%L, %L)', v_booking, v_fourth[1]))
         = 'signups_closed', 'closed at 24 hours';
end $$;

-- 7. What P4b reads, and who may call what.
do $$
declare
  v_booking uuid := tests.rl_full('rlb7');
  v_team uuid[] := tests.rl_team_of(v_booking, 2);
  v_stranger uuid := tests.create_user('rlb7-stranger@futty.test');
  d jsonb;
begin
  perform tests.act_as(v_team[3]);
  d := public.la_rouleta_detail(v_booking);
  perform tests.act_as_postgres();
  assert d ->> 'status' = 'open' and not (d ->> 'confirmed')::boolean, 'open before the deadline';
  assert jsonb_array_length(d -> 'pitches') = 2 and (d -> 'pitches' -> 0 ->> 'number')::integer = 1, 'two pitches, numbered';
  assert jsonb_array_length(d -> 'teams') = 4, '4 teams';
  assert (d -> 'teams' -> 1 ->> 'captain_id')::uuid = v_team[2], 'with captains';
  assert jsonb_array_length(d -> 'teams' -> 1 -> 'players') = 5, 'and players';

  update public.la_rouleta_bookings set is_public = false where booking_id = v_booking;
  assert tests.error_as(v_stranger, format('select public.la_rouleta_detail(%L)', v_booking)) = 'not_found',
    'a stranger can''t read a private La Rouleta';

  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  perform public.la_rouleta_deadline_tick();
  perform tests.act_as(v_team[2]);
  assert public.la_rouleta_detail(v_booking) @> '{"status": "confirmed", "confirmed": true}', 'confirmed';
  perform tests.act_as_postgres();

  assert tests.error_as(v_team[2], 'select public.la_rouleta_deadline_tick()') like '%permission denied%', 'jobs: server only';
  assert tests.error_as(v_team[2], 'select * from public.la_rouleta_holds_due()') like '%permission denied%', 'server only';
  assert tests.error_as(v_team[2], format('select public.la_rouleta_hold_placed(%L, ''pi_x'', 1200)',
                                          (tests.share_of(v_booking, v_team[2])).id)) like '%permission denied%', 'server only';
  perform tests.act_as(v_team[2]);
  assert (select count(*) from public.la_rouleta_teams where booking_id = v_booking) = 4, 'its players read the teams';
  perform tests.act_as(v_stranger);
  assert (select count(*) from public.la_rouleta_teams where booking_id = v_booking) = 0, 'a stranger doesn''t';
  perform tests.act_as_postgres();
end $$;

rollback;
