-- P2b: switching a half-pitch 7 v 7 (two teams, each paying half) to 5 v 5
-- (docs/specs/13-payments-bookings.md, "7 v 7 → 5 v 5", "Half-pitch
-- bookings", Panos 8 December). The test venue: 7-a-side €70.00 on Pitch 1 +
-- 2 (€35.00 a team), 5-a-side €60.00 (€30.00 a team). A half-pitch share is
-- the side's half ÷ 7 (€5.00), so a short side's gap is topped up after the
-- match (Panos, 8 December):
--   1. A 7 players, B 5; A's captain removes 2: A 5 at €6.00 (each tops up
--      €1.00), B tops up €1.00 each (instead of €2.00), the 2 removed get
--      everything back (€5.45, a Premium player €5.00); the venue €59.50;
--   2. A benches 1 and removes 1: A 6 at €5.00, B €1.00 top-up; €59.45;
--   3. A benches 2: A 7 at €4.28 (the captain €4.32), €0.72 back to each card
--      (the captain €0.68); B €1.00 top-up; €59.40;
--   4. both teams 5: either captain switches with nothing to mark, everyone
--      tops up €1.00;
--   5. A's captain paid for everyone: nothing moves for A's removed players,
--      €5.00 back to his card;
--   5b. B's captain paid for everyone (7 places, €35.00), A's captain
--      switches: €5.00 back to B's captain's card, nothing for B's players;
--   6. a €45.55 5-a-side price: each half €22.77, Futty absorbs the cent;
--   7. refusals, and what each player sees.
-- Every case: the booking balances, Pitch 2 can be booked at once, Pitch 1
-- can't, and both teams are told.
begin;
-- N4c-1e2: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

update public.booking_v2_settings set half_pitch_enabled = true;

-- A half-pitch 7 v 7 at the test venue: side A's captain books (p_mode_a)
-- and p_a - 1 players join side A; side B's captain accepts (p_mode_b) and
-- p_b - 1 players join side B (p_b = 0: no side B). Every share is paid two
-- hours ago, taken; a side paying for everyone has its captain pay. Side A's
-- players in p_premium_a (by join order, 1 = the first after the captain)
-- are Premium.
create or replace function tests.p2b_booking(p_label text, p_mode_a text, p_mode_b text, p_a integer, p_b integer,
                                             p_five integer default 6000, p_premium_a integer[] default '{}',
                                             p_losers_pay boolean default false)
returns public.venue_bookings
language plpgsql
as $$
declare
  v_owner uuid := tests.create_user(p_label || '-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_a uuid := tests.create_user(p_label || '-a@futty.test');
  v_b uuid := tests.create_user(p_label || '-b@futty.test');
  v_booking public.venue_bookings;
  v_player uuid;
  v_share public.booking_payment_shares;
  r jsonb;
  i integer;
begin
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '7-a-side', 7000);
  perform tests.set_price(v_venue, '5-a-side', p_five);
  perform tests.act_as(v_a);
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 2, '7-a-side', 5, p_mode_a,
                                p_kind => 'half', p_losers_pay => p_losers_pay);
  perform tests.act_as_postgres();
  perform tests.pay_ago((tests.share_of(v_booking.id, v_a)).id, 'pi_' || p_label || '_a0', interval '2 hours');
  if p_b > 0 then
    perform tests.act_as(v_a);
    perform public.invite_opposition(v_booking.id, array[v_b]);
    perform tests.act_as(v_b);
    r := public.accept_opposition((select id from public.booking_opposition_invites where booking_id = v_booking.id),
                                  p_mode_b, p_losers_pay);
    perform tests.act_as_postgres();
    update public.booking_payment_shares set created_at = created_at + interval '1 second'
    where id = (r ->> 'share_id')::uuid;
    perform tests.pay_ago((r ->> 'share_id')::uuid, 'pi_' || p_label || '_b0', interval '2 hours');
  end if;
  for i in 1 .. p_a - 1 loop
    v_player := tests.create_user(format('%s-a%s@futty.test', p_label, i));
    if i = any (p_premium_a) then
      perform tests.make_premium(v_player);
    end if;
    perform public.add_booking_side_share_internal(v_booking.id, v_player, 'a');
    update public.booking_payment_shares set created_at = created_at + make_interval(secs => 10 + i)
    where booking_id = v_booking.id and profile_id = v_player;
    if p_mode_a <> 'pay_all' then
      perform tests.pay_ago((tests.share_of(v_booking.id, v_player)).id, format('pi_%s_a%s', p_label, i), interval '2 hours');
    end if;
  end loop;
  for i in 1 .. p_b - 1 loop
    v_player := tests.create_user(format('%s-b%s@futty.test', p_label, i));
    perform public.add_booking_side_share_internal(v_booking.id, v_player, 'b');
    update public.booking_payment_shares set created_at = created_at + make_interval(secs => 10 + i)
    where booking_id = v_booking.id and profile_id = v_player;
    if p_mode_b <> 'pay_all' then
      perform tests.pay_ago((tests.share_of(v_booking.id, v_player)).id, format('pi_%s_b%s', p_label, i), interval '2 hours');
    end if;
  end loop;
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  return v_booking;
end;
$$;

-- A side's n-th share (0 = its captain, then in join order).
create or replace function tests.p2b_player(p_booking uuid, p_side text, p_n integer)
returns public.booking_payment_shares
language sql
stable
as $$
  select s.* from public.booking_payment_shares s
  join public.booking_sides sd on sd.booking_id = s.booking_id and sd.side = s.side
  where s.booking_id = p_booking and s.side = p_side
  order by (s.profile_id = sd.captain_id) desc, s.created_at, s.id
  offset p_n limit 1;
$$;

create or replace function tests.p2b_captain(p_booking uuid, p_side text)
returns uuid
language sql
stable
as $$
  select captain_id from public.booking_sides where booking_id = p_booking and side = p_side;
$$;

-- A captain's marks: his side's players (by p2b_player's order) removed and benched.
create or replace function tests.p2b_choices(p_booking uuid, p_side text, p_remove integer[], p_bench integer[] default '{}')
returns jsonb
language sql
as $$
  select coalesce((select jsonb_object_agg((tests.p2b_player(p_booking, p_side, n)).id::text, 'remove') from unnest(p_remove) n),
                  '{}'::jsonb)
         || coalesce((select jsonb_object_agg((tests.p2b_player(p_booking, p_side, n)).id::text, 'bench') from unnest(p_bench) n),
                     '{}'::jsonb);
$$;

-- p_side's captain switches to 5 v 5 with his marks, as the app does.
create or replace function tests.p2b_switch(p_booking uuid, p_side text, p_choices jsonb default '{}')
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform tests.act_as(tests.p2b_captain(p_booking, p_side));
  v_result := public.switch_players_per_side(p_booking, 5, p_choices);
  perform tests.act_as_postgres();
  return v_result;
end;
$$;

-- The error p_user gets switching with p_choices, or null.
create or replace function tests.p2b_refusal(p_booking uuid, p_user uuid, p_choices jsonb default '{}', p_to integer default 5)
returns text
language sql
as $$
  select tests.error_as(p_user, format('select public.switch_players_per_side(%L, %s, %L::jsonb)', p_booking, p_to, p_choices));
$$;

-- What run-payment-jobs does next, Stripe answering everything.
create or replace function tests.p2b_jobs()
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
        case when v.amount_cents > 0 then 're_p2b_' || replace(v.line_id::text, '-', '') end, v.amount_cents);
    else
      raise exception 'unexpected work %', v.kind;
    end if;
  end loop;
  for v in select * from public.switch_refunds_due() loop
    perform public.switch_refund_done(v.share_id, 're_p2bsw_' || replace(v.share_id::text, '-', ''), v.amount_cents);
  end loop;
end;
$$;

-- The match is over: each side paying for myself is collected (every top-up
-- taken) and the odd cent recorded. Returns each side's top-ups, by player.
create or replace function tests.p2b_collect(p_booking uuid, out side_a integer[], out side_b integer[])
language plpgsql
as $$
declare
  v_side text;
  v jsonb;
begin
  perform tests.end_match(p_booking);
  for v_side in select s.side from public.booking_sides s
                where s.booking_id = p_booking and s.left_at is null and s.payment_mode = 'each_pays_responsible'
                order by s.side loop
    v := public.start_collection(p_booking, v_side);
    perform tests.charge_top_ups((v ->> 'collection_id')::uuid);
  end loop;
  perform public.booking_odd_cent_due();
  select array_agg(coalesce(i.pitch_cents, 0) order by (sh.profile_id = sd.captain_id) desc, sh.created_at, sh.id)
         filter (where sh.side = 'a'),
         array_agg(coalesce(i.pitch_cents, 0) order by (sh.profile_id = sd.captain_id) desc, sh.created_at, sh.id)
         filter (where sh.side = 'b')
    into side_a, side_b
  from public.booking_payment_shares sh
  join public.booking_sides sd on sd.booking_id = sh.booking_id and sd.side = sh.side
  left join public.booking_collection_items i on i.share_id = sh.id and i.kind = 'top_up'
  where sh.booking_id = p_booking and sh.status in ('paid', 'covered');
end;
$$;

-- The pitches a booking holds, by name.
create or replace function tests.p2b_pitches(p_booking uuid)
returns text[]
language sql
stable
as $$
  select coalesce(array_agg(p.name order by p.name), '{}')
  from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id where bp.booking_id = p_booking;
$$;

-- Someone else books a 5-a-side game on p_pitch for the same slot: null
-- when it can, else the error.
create or replace function tests.p2b_book_pitch(p_booking uuid, p_pitch text, p_label text)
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

-- The venue's payout for a booking: what it earned less €0.05 for each player left.
create or replace function tests.p2b_payout(p_booking uuid)
returns integer
language sql
stable
as $$
  select tests.venue_earned(b.id) - public.venue_app_fee_players(b) * b.venue_fee_per_player_cents
  from public.venue_bookings b where b.id = p_booking;
$$;

-- Notifications of a switch to the players of one side.
create or replace function tests.p2b_told(p_booking uuid, p_side text, p_like text)
returns integer
language sql
stable
as $$
  select count(*)::integer from public.notifications n
  join public.booking_payment_shares s on s.profile_id = n.profile_id and s.booking_id = p_booking and s.side = p_side
  where n.type = 'booking_switched' and n.data ->> 'bookingId' = p_booking::text and n.body like p_like;
$$;

-- 1. A 7 (€5.00 each), B 5 (€5.00 each); A's captain removes 2 (one of them
--    Premium): A 5 at €6.00, each tops up €1.00; B tops up €1.00 each; the 2
--    removed get €5.45 and €5.00 back; the venue €60.00 - 10 x €0.05.
do $$
declare
  v_booking public.venue_bookings := tests.p2b_booking('p2b-one', 'each_pays_responsible', 'each_pays_responsible', 7, 5,
                                                         p_premium_a => array[6]);
  v_info jsonb;
  v_result jsonb;
  v_share public.booking_payment_shares;
  v_books record;
  v_top record;
  v_owner uuid;
  i integer;
begin
  assert (v_booking.capacity, v_booking.amount_cents, v_booking.booking_kind) = (14, 7000, 'half'), 'a half-pitch 7 v 7';
  assert (select array_agg(pitch_cents order by side) from public.booking_sides where booking_id = v_booking.id)
         = array[3500, 3500], '€35.00 a team';
  for i in 0 .. 6 loop
    assert (tests.p2b_player(v_booking.id, 'a', i)).pitch_cents = 500, format('A %s: €5.00', i);
  end loop;
  for i in 0 .. 4 loop
    assert ((tests.p2b_player(v_booking.id, 'b', i)).pitch_cents, (tests.p2b_player(v_booking.id, 'b', i)).status)
           = (500, 'paid'), format('B %s: €5.00, paid', i);
  end loop;
  assert (select paid_at is not null from public.booking_sides where booking_id = v_booking.id and side = 'b'),
    'side B has joined';
  assert tests.p2b_pitches(v_booking.id) = array['Pitch 1', 'Pitch 2'], 'on Pitch 1 + 2';

  -- What A's captain sees, from the server.
  v_info := public.booking_switch_info(v_booking.id, tests.p2b_captain(v_booking.id, 'a'));
  assert v_info @> jsonb_build_object('half', true, 'team', 'a', 'can_switch', true, 'from_players_per_side', 7,
                                      'to_players_per_side', 5, 'extras_needed', 2, 'new_price_cents', 6000,
                                      'team_price_cents', 3000,
                                      'kept_pitch', 'Pitch 1', 'freed_pitch', 'Pitch 2', 'pay_all', false),
    format('A''s captain: the switch, got %s', v_info);
  assert jsonb_array_length(v_info -> 'extra_players') = 6, 'his 6 players, never himself, never B''s';
  assert not exists (select 1 from jsonb_array_elements(v_info -> 'extra_players') p
                     join public.booking_payment_shares s on s.id = (p ->> 'share_id')::uuid
                     where s.side <> 'a' or s.profile_id = tests.p2b_captain(v_booking.id, 'a')),
    'only side A''s players';
  assert (v_info -> 'money_by_benched') = jsonb_build_array(
    jsonb_build_object('benched', 0, 'players', 5, 'money', 'extra', 'each_cents', 100, 'booker_money', 'extra', 'booker_cents', 100),
    jsonb_build_object('benched', 1, 'players', 6, 'money', 'none', 'each_cents', 0, 'booker_money', 'none', 'booker_cents', 0),
    jsonb_build_object('benched', 2, 'players', 7, 'money', 'refund', 'each_cents', 72, 'booker_money', 'refund', 'booker_cents', 68)),
    format('each number benched, got %s', v_info -> 'money_by_benched');
  assert (v_info -> 'other_money') @> jsonb_build_object('players', 5, 'money', 'extra', 'each_cents', 100, 'pay_all', false),
    format('the other team: €1.00 more each, got %s', v_info -> 'other_money');
  -- B's captain: told A's captain switches, nothing to mark.
  v_info := public.booking_switch_info(v_booking.id, tests.p2b_captain(v_booking.id, 'b'));
  assert v_info @> jsonb_build_object('half', true, 'team', 'b', 'can_switch', false, 'refusal', 'other_captain_switches',
                                      'extra_players', '[]'::jsonb),
    format('B''s captain: the other captain switches, got %s', v_info);
  -- A player who isn't a captain sees no switch.
  assert public.booking_switch_info(v_booking.id, (tests.p2b_player(v_booking.id, 'a', 1)).profile_id) is null,
    'a player sees no switch';
  assert public.booking_switch_info(v_booking.id, (tests.p2b_player(v_booking.id, 'b', 1)).profile_id) is null,
    'nor on side B';

  v_result := tests.p2b_switch(v_booking.id, 'a', tests.p2b_choices(v_booking.id, 'a', array[5, 6]));
  assert v_result @> jsonb_build_object('players_per_side', 5, 'capacity', 10, 'removed', 2, 'benched', 0,
                                        'freed_pitch', 'Pitch 2'),
    format('switched, got %s', v_result);
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert (v_booking.format, v_booking.amount_cents, v_booking.capacity, v_booking.switch_benched, v_booking.pitches,
          v_booking.booked_amount_cents, v_booking.booked_format, v_booking.switched_by)
         = ('5-a-side', 6000, 10, 0, 1, 7000, '7-a-side', tests.p2b_captain(v_booking.id, 'a')),
    format('a €60 5 v 5 for 10, got %s', row_to_json(v_booking));
  assert (select array_agg(array[pitch_cents, players] order by side) from public.booking_sides where booking_id = v_booking.id)
         = array[array[3000, 5], array[3000, 5]], '€30.00 a team, 5 a team';
  assert tests.p2b_pitches(v_booking.id) = array['Pitch 1'], 'the game keeps Pitch 1';

  -- The 2 removed: everything back, the fee included (the Premium player paid none).
  assert ((tests.p2b_player(v_booking.id, 'a', 5)).status, (tests.p2b_player(v_booking.id, 'a', 5)).switch_choice)
         = ('refund_due', 'remove'), 'removed: refund due';
  perform tests.p2b_jobs();
  v_share := tests.p2b_player(v_booking.id, 'a', 5);
  select * into v_books from tests.share_books(v_share.id);
  assert (v_share.status, v_books.venue, v_books.futty, v_books.refunded) = ('refunded', 0, -tests.stripe_fee(545), 545),
    format('€5.45 back, Futty bears Stripe''s fee; got %s', row_to_json(v_books));
  v_share := tests.p2b_player(v_booking.id, 'a', 6);
  select * into v_books from tests.share_books(v_share.id);
  assert (v_share.status, v_books.venue, v_books.refunded) = ('refunded', 0, 500),
    format('the Premium player: €5.00 back; got %s', row_to_json(v_books));
  -- Nobody who stays gets anything back now: every part went up.
  assert not exists (select 1 from public.booking_payment_shares where booking_id = v_booking.id and switch_refund_cents > 0),
    'nothing back to the cards';

  -- Pitch 2 is free at once; Pitch 1 isn't.
  assert tests.p2b_book_pitch(v_booking.id, 'Pitch 2', 'p2b-one-next') is null, 'Pitch 2 can be booked';
  assert tests.p2b_book_pitch(v_booking.id, 'Pitch 1', 'p2b-one-other') = 'pitch_not_free', 'Pitch 1 is still the game''s';

  -- Both teams are told; the venue's staff too.
  select owner_profile_id into v_owner from public.venues where id = v_booking.venue_id;
  assert exists (select 1 from public.notifications where profile_id = v_owner and type = 'venue_pitch_freed'
                 and data ->> 'bookingId' = v_booking.id::text and title = 'Pitch 2 is free'
                 and body like (public.profile_display_name(tests.p2b_captain(v_booking.id, 'a')) || ' switched %')),
    'the staff are told Pitch 2 is free, by the captain who switched';
  assert tests.p2b_told(v_booking.id, 'a', '%to 5 v 5 on Pitch 1. You''ll pay €1.00 more after the match.') = 5,
    'A''s 5 are told €1.00 more';
  assert tests.p2b_told(v_booking.id, 'b', '%to 5 v 5 on Pitch 1. You''ll pay €1.00 more after the match.') = 5,
    'B''s 5 are told €1.00 more';
  assert tests.p2b_told(v_booking.id, 'a', '%and took you off it.%') = 2, 'the 2 removed are told';

  -- After the match: each of the 10 tops up €1.00 (B instead of €2.00).
  select * into v_top from tests.p2b_collect(v_booking.id);
  assert v_top.side_a = array[100, 100, 100, 100, 100], format('A tops up €1.00 each, got %s', v_top.side_a);
  assert v_top.side_b = array[100, 100, 100, 100, 100], format('B tops up €1.00 each, got %s', v_top.side_b);
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert tests.venue_earned(v_booking.id) = 6000, 'the venue gets the 5-a-side price';
  assert public.venue_app_fee_players(v_booking) = 10, 'its €0.05 is counted on the 10 left';
  assert tests.p2b_payout(v_booking.id) = 5950, 'the venue''s payout: €60.00 - €0.05 x 10';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 2. A benches 1 and removes 1: A 6 at €5.00 (no change), B €1.00 top-up;
--    the venue €60.00 - 11 x €0.05.
do $$
declare
  v_booking public.venue_bookings := tests.p2b_booking('p2b-two', 'each_pays_responsible', 'each_pays_responsible', 7, 5);
  v_top record;
begin
  perform tests.p2b_switch(v_booking.id, 'a', tests.p2b_choices(v_booking.id, 'a', array[6], array[5]));
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert (v_booking.capacity, v_booking.switch_benched, public.booking_players_per_side(v_booking)) = (11, 1, 5),
    format('11 players, 1 benched, still 5 v 5; got %s', row_to_json(v_booking));
  assert (select array_agg(array[pitch_cents, players] order by side) from public.booking_sides where booking_id = v_booking.id)
         = array[array[3000, 6], array[3000, 5]], 'A €30.00 for 6, B €30.00 for 5';
  assert (tests.p2b_player(v_booking.id, 'a', 5)).switch_choice = 'bench', 'the bench is recorded';
  assert not exists (select 1 from public.booking_payment_shares where booking_id = v_booking.id and switch_refund_cents > 0),
    'A''s parts don''t change';
  assert tests.p2b_told(v_booking.id, 'a', '%You''re on the bench and pay an equal share.') = 1, 'the benched is told';
  perform tests.p2b_jobs();
  assert tests.p2b_book_pitch(v_booking.id, 'Pitch 2', 'p2b-two-next') is null, 'Pitch 2 can be booked';
  select * into v_top from tests.p2b_collect(v_booking.id);
  assert v_top.side_a = array[0, 0, 0, 0, 0, 0], format('A owes nothing more, got %s', v_top.side_a);
  assert v_top.side_b = array[100, 100, 100, 100, 100], format('B tops up €1.00 each, got %s', v_top.side_b);
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert tests.venue_earned(v_booking.id) = 6000, 'the venue gets €60.00';
  assert tests.p2b_payout(v_booking.id) = 5945, 'the venue''s payout: €60.00 - €0.05 x 11';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 3. A benches 2: A 7 at €4.28 (the captain €4.32), €0.72 back to each card
--    (the captain €0.68); B €1.00 top-up; the venue €60.00 - 12 x €0.05.
do $$
declare
  v_booking public.venue_bookings := tests.p2b_booking('p2b-three', 'each_pays_responsible', 'each_pays_responsible', 7, 5);
  v_top record;
  i integer;
begin
  perform tests.p2b_switch(v_booking.id, 'a', tests.p2b_choices(v_booking.id, 'a', '{}', array[5, 6]));
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert (v_booking.capacity, v_booking.switch_benched) = (12, 2), '12 players, 2 benched';
  assert (tests.p2b_player(v_booking.id, 'a', 0)).switch_refund_cents = 68, 'A''s captain: 500 -> 432, 68 back';
  for i in 1 .. 6 loop
    assert (tests.p2b_player(v_booking.id, 'a', i)).switch_refund_cents = 72, format('A %s: 500 -> 428, 72 back', i);
  end loop;
  for i in 0 .. 4 loop
    assert (tests.p2b_player(v_booking.id, 'b', i)).switch_refund_cents = 0, format('B %s: nothing back', i);
  end loop;
  assert tests.p2b_told(v_booking.id, 'a', '%You get €0.72 back to your card.') = 6, 'A''s players are told €0.72 back';
  perform tests.p2b_jobs();
  assert (select sum(m.amount_cents) from public.money_ledger m
          where m.booking_id = v_booking.id and m.kind = 'refund' and m.reason = 'format_switch_refund') = 6 * 72 + 68,
    'the differences refunded with their reason';
  assert tests.p2b_book_pitch(v_booking.id, 'Pitch 2', 'p2b-three-next') is null, 'Pitch 2 can be booked';
  select * into v_top from tests.p2b_collect(v_booking.id);
  assert v_top.side_a = array[0, 0, 0, 0, 0, 0, 0], format('A owes nothing more, got %s', v_top.side_a);
  assert v_top.side_b = array[100, 100, 100, 100, 100], format('B tops up €1.00 each, got %s', v_top.side_b);
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert tests.venue_earned(v_booking.id) = 6000, 'the venue gets €60.00';
  assert tests.p2b_payout(v_booking.id) = 5940, 'the venue''s payout: €60.00 - €0.05 x 12';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 4. Both teams 5: either captain switches with nothing to mark; everyone
--    tops up €1.00.
do $$
declare
  v_booking public.venue_bookings := tests.p2b_booking('p2b-four', 'each_pays_responsible', 'each_pays_responsible', 5, 5);
  v_other public.venue_bookings := tests.p2b_booking('p2b-four-a', 'each_pays_responsible', 'each_pays_responsible', 5, 5);
  v_info jsonb;
  v_top record;
begin
  v_info := public.booking_switch_info(v_booking.id, tests.p2b_captain(v_booking.id, 'a'));
  assert v_info @> jsonb_build_object('can_switch', true, 'extras_needed', 0, 'extra_players', '[]'::jsonb),
    format('A''s captain can switch, nothing to mark; got %s', v_info);
  v_info := public.booking_switch_info(v_booking.id, tests.p2b_captain(v_booking.id, 'b'));
  assert v_info @> jsonb_build_object('can_switch', true, 'team', 'b', 'extras_needed', 0, 'money', 'extra', 'each_cents', 100),
    format('B''s captain too; got %s', v_info);
  assert tests.p2b_refusal(v_booking.id, tests.p2b_captain(v_booking.id, 'b'),
                           jsonb_build_object((tests.p2b_player(v_booking.id, 'b', 1)).id::text, 'bench')) = 'invalid_choices',
    'nothing to mark';

  -- B's captain switches here; A's captain on the other booking.
  perform tests.p2b_switch(v_booking.id, 'b');
  perform tests.p2b_switch(v_other.id, 'a');
  assert (select switched_by from public.venue_bookings where id = v_booking.id) = tests.p2b_captain(v_booking.id, 'b'),
    'B''s captain switched';
  assert tests.p2b_told(v_booking.id, 'a', public.profile_display_name(tests.p2b_captain(v_booking.id, 'b'))
                                            || ' switched your game%You''ll pay €1.00 more after the match.') = 5,
    'A''s team is told, by B''s captain''s name';
  perform tests.p2b_jobs();
  assert tests.p2b_book_pitch(v_booking.id, 'Pitch 2', 'p2b-four-next') is null, 'Pitch 2 can be booked';
  select * into v_top from tests.p2b_collect(v_booking.id);
  assert (v_top.side_a, v_top.side_b) = (array[100, 100, 100, 100, 100], array[100, 100, 100, 100, 100]),
    format('everyone tops up €1.00, got %s', row_to_json(v_top));
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert tests.p2b_payout(v_booking.id) = 5950, 'the venue''s payout: €60.00 - €0.05 x 10';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  select * into v_top from tests.p2b_collect(v_other.id);
  assert (v_top.side_a, v_top.side_b) = (array[100, 100, 100, 100, 100], array[100, 100, 100, 100, 100]),
    'the same when A''s captain switches';
  assert (select balanced from public.money_balance(v_other.id)), 'the books balance';
end $$;

-- 5. A's captain paid for everyone: nothing moves for A's removed players;
--    his pitch-part difference (€35.00 -> €30.00) goes back to his card.
do $$
declare
  v_booking public.venue_bookings := tests.p2b_booking('p2b-five', 'pay_all', 'each_pays_responsible', 7, 5);
  v_captain public.booking_payment_shares;
  v_info jsonb;
  v_top record;
begin
  v_captain := tests.p2b_player(v_booking.id, 'a', 0);
  assert (v_captain.pitch_cents, v_captain.fee_cents, v_captain.status) = (3500, 315, 'paid'), 'A''s captain paid €35.00 + 7 fees';
  v_info := public.booking_switch_info(v_booking.id, v_captain.profile_id);
  assert v_info @> jsonb_build_object('pay_all', true, 'extras_needed', 2)
         and (v_info -> 'money_by_benched' -> 0) @> jsonb_build_object('booker_money', 'refund', 'booker_cents', 500),
    format('€5.00 back to him, got %s', v_info);
  perform tests.p2b_switch(v_booking.id, 'a', tests.p2b_choices(v_booking.id, 'a', array[5, 6]));
  assert (select array_agg(status order by created_at) from public.booking_payment_shares
          where booking_id = v_booking.id and switch_choice = 'remove') = array['cancelled', 'cancelled'],
    'the removed spots just go';
  assert not exists (select 1 from public.booking_cancellation_lines
                     where booking_id = v_booking.id and (refund_cents > 0 or work = 'pending')),
    'nothing moves for them';
  assert (tests.p2b_player(v_booking.id, 'a', 0)).switch_refund_cents = 500, 'A''s captain: €5.00 back to his card';
  perform tests.p2b_jobs();
  assert (select sum(amount_cents) from public.money_ledger
          where share_id = v_captain.id and kind = 'refund' and reason = 'format_switch_refund') = 500, 'refunded, with its reason';
  assert tests.p2b_book_pitch(v_booking.id, 'Pitch 2', 'p2b-five-next') is null, 'Pitch 2 can be booked';
  select * into v_top from tests.p2b_collect(v_booking.id);
  assert v_top.side_b = array[100, 100, 100, 100, 100], 'B tops up €1.00 each';
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert tests.venue_earned(v_booking.id) = 6000, 'the venue gets €60.00';
  assert public.venue_app_fee_players(v_booking) = 10, 'A''s 5 and B''s 5';
  assert tests.p2b_payout(v_booking.id) = 5950, 'the venue''s payout: €60.00 - €0.05 x 10';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 5b. B's captain paid for everyone (7 places, €35.00), 5 of them taken; A's
--     captain switches: €5.00 back to B's captain's card, nothing for B's
--     players.
do $$
declare
  v_booking public.venue_bookings := tests.p2b_booking('p2b-fiveb', 'each_pays_responsible', 'pay_all', 7, 5);
  v_b public.booking_payment_shares;
  i integer;
begin
  v_b := tests.p2b_player(v_booking.id, 'b', 0);
  assert (v_b.pitch_cents, v_b.status) = (3500, 'paid'), 'B''s captain paid €35.00';
  perform tests.p2b_switch(v_booking.id, 'a', tests.p2b_choices(v_booking.id, 'a', array[5, 6]));
  assert (tests.p2b_player(v_booking.id, 'b', 0)).switch_refund_cents = 500, 'B''s captain: €5.00 back to his card';
  for i in 1 .. 4 loop
    assert ((tests.p2b_player(v_booking.id, 'b', i)).status, (tests.p2b_player(v_booking.id, 'b', i)).switch_refund_cents)
           = ('covered', 0), format('B %s: nothing moves', i);
  end loop;
  assert tests.p2b_told(v_booking.id, 'b', '%You get €5.00 back to your card.') = 1, 'B''s captain is told';
  perform tests.p2b_jobs();
  assert (select sum(amount_cents) from public.money_ledger
          where share_id = v_b.id and kind = 'refund' and reason = 'format_switch_refund') = 500, '€5.00 refunded';
  assert tests.p2b_book_pitch(v_booking.id, 'Pitch 2', 'p2b-fiveb-next') is null, 'Pitch 2 can be booked';
  perform tests.p2b_collect(v_booking.id);
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert tests.venue_earned(v_booking.id) = 6000, 'the venue gets €60.00';
  assert tests.p2b_payout(v_booking.id) = 5950, 'the venue''s payout: €60.00 - €0.05 x 10';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 6. An odd 5-a-side price, €45.55: each half €22.77 (A 5 at €4.55, the
--    captain €4.57: €0.45 back each, the captain €0.43; B the same), the
--    venue €45.55 less €0.05 a player, Futty absorbs the cent.
do $$
declare
  v_booking public.venue_bookings := tests.p2b_booking('p2b-odd', 'each_pays_responsible', 'each_pays_responsible', 7, 5,
                                                         p_five => 4555);
  v_top record;
  s text;
  i integer;
begin
  assert (public.booking_switch_info(v_booking.id, tests.p2b_captain(v_booking.id, 'a')) ->> 'team_price_cents')::integer = 2277,
    'the screen shows each team''s €22.77';
  perform tests.p2b_switch(v_booking.id, 'a', tests.p2b_choices(v_booking.id, 'a', array[5, 6]));
  assert (select array_agg(pitch_cents order by side) from public.booking_sides where booking_id = v_booking.id)
         = array[2277, 2277], 'each team''s half is €22.77';
  foreach s in array array['a', 'b'] loop
    assert (tests.p2b_player(v_booking.id, s, 0)).switch_refund_cents = 43, format('%s''s captain: 500 -> 457, 43 back', s);
    for i in 1 .. 4 loop
      assert (tests.p2b_player(v_booking.id, s, i)).switch_refund_cents = 45, format('%s %s: 500 -> 455, 45 back', s, i);
    end loop;
  end loop;
  perform tests.p2b_jobs();
  assert tests.p2b_book_pitch(v_booking.id, 'Pitch 2', 'p2b-odd-next') is null, 'Pitch 2 can be booked';
  select * into v_top from tests.p2b_collect(v_booking.id);
  assert (v_top.side_a, v_top.side_b) = (array[0, 0, 0, 0, 0], array[0, 0, 0, 0, 0]), 'no top-ups';
  assert (select array_agg(amount_cents) from public.money_ledger
          where booking_id = v_booking.id and kind = 'transfer' and reason = 'odd_cent_absorbed') = array[1],
    'Futty absorbs the cent, once';
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  assert tests.venue_earned(v_booking.id) = 4555, 'the venue gets €45.55';
  assert tests.p2b_payout(v_booking.id) = 4505, 'the venue''s payout: €45.55 - €0.05 x 10';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 7. Refused.
do $$
declare
  v_lone public.venue_bookings := tests.p2b_booking('p2b-lone', 'each_pays_responsible', 'each_pays_responsible', 7, 0);
  v_late public.venue_bookings := tests.p2b_booking('p2b-late', 'each_pays_responsible', 'each_pays_responsible', 7, 5);
  v_twice public.venue_bookings := tests.p2b_booking('p2b-twice', 'each_pays_responsible', 'each_pays_responsible', 7, 5);
  v_both public.venue_bookings := tests.p2b_booking('p2b-both', 'each_pays_responsible', 'each_pays_responsible', 7, 7);
  v_marks public.venue_bookings := tests.p2b_booking('p2b-marks', 'each_pays_responsible', 'each_pays_responsible', 7, 5);
  v_losers public.venue_bookings := tests.p2b_booking('p2b-losers', 'pay_all', 'pay_all', 1, 1, p_losers_pay => true);
  v_whole public.venue_bookings := tests.p2b_booking('p2b-whole', 'each_pays_responsible', 'each_pays_responsible', 5, 0);
  v_a uuid;
  v_venue uuid;
  v_single public.venue_bookings;
  v_captain uuid := tests.create_user('p2b-single-a@futty.test');
begin
  -- Before team B joins.
  v_a := tests.p2b_captain(v_lone.id, 'a');
  assert tests.p2b_refusal(v_lone.id, v_a) = 'opponent_not_joined', 'not before team B joins';
  assert public.booking_switch_info(v_lone.id, v_a) is null, 'nothing to show before team B joins';

  -- Less than 6 hours before kickoff (exactly 6 is still allowed).
  perform tests.set_kickoff(v_late.id, now() + interval '5 hours 59 minutes');
  assert tests.p2b_refusal(v_late.id, tests.p2b_captain(v_late.id, 'a'), tests.p2b_choices(v_late.id, 'a', array[5, 6]))
         = 'switch_closed', 'not less than 6 hours before kickoff';

  -- A second time.
  perform tests.p2b_switch(v_twice.id, 'a', tests.p2b_choices(v_twice.id, 'a', array[5, 6]));
  assert tests.p2b_refusal(v_twice.id, tests.p2b_captain(v_twice.id, 'a')) = 'already_switched', 'once per booking';
  assert tests.p2b_refusal(v_twice.id, tests.p2b_captain(v_twice.id, 'b')) = 'already_switched', 'by either captain';

  -- The captain whose team has 5 or fewer while the other has more.
  assert tests.p2b_refusal(v_marks.id, tests.p2b_captain(v_marks.id, 'b')) = 'other_captain_switches',
    'only the captain with more than 5';

  -- Both teams have more than 5.
  assert tests.p2b_refusal(v_both.id, tests.p2b_captain(v_both.id, 'a'), tests.p2b_choices(v_both.id, 'a', array[5, 6]))
         = 'both_teams_over_five', 'nobody, when both teams have more than 5';
  assert tests.p2b_refusal(v_both.id, tests.p2b_captain(v_both.id, 'b'), tests.p2b_choices(v_both.id, 'b', array[5, 6]))
         = 'both_teams_over_five', 'nor B''s captain';
  assert public.booking_switch_info(v_both.id, tests.p2b_captain(v_both.id, 'a'))
         @> jsonb_build_object('can_switch', false, 'refusal', 'both_teams_over_five'), 'the screen says why';

  -- Marking the other team's player, himself, too few or too many.
  v_a := tests.p2b_captain(v_marks.id, 'a');
  assert tests.p2b_refusal(v_marks.id, v_a, tests.p2b_choices(v_marks.id, 'a', array[5])
                                             || tests.p2b_choices(v_marks.id, 'b', array[1])) = 'invalid_choices',
    'not the other team''s player';
  assert tests.p2b_refusal(v_marks.id, v_a, tests.p2b_choices(v_marks.id, 'a', array[0, 6])) = 'invalid_choices',
    'never himself';
  assert tests.p2b_refusal(v_marks.id, v_a, tests.p2b_choices(v_marks.id, 'a', array[6])) = 'invalid_choices', 'exactly 2';
  assert tests.p2b_refusal(v_marks.id, v_a, tests.p2b_choices(v_marks.id, 'a', array[4, 5, 6])) = 'invalid_choices', 'not 3';
  assert tests.p2b_refusal(v_marks.id, v_a) = 'choices_needed', 'his 2 must be marked';

  -- A player who isn't a captain; 6 v 6 on a half pitch.
  assert tests.p2b_refusal(v_marks.id, (tests.p2b_player(v_marks.id, 'a', 1)).profile_id) = 'not_captain', 'captains only';
  assert tests.p2b_refusal(v_marks.id, v_a, '{}', 6) = 'not_switchable', 'only 7 v 7 -> 5 v 5 on a half pitch';

  -- Losers pay.
  assert tests.p2b_refusal(v_losers.id, tests.p2b_captain(v_losers.id, 'a')) = 'not_switchable', 'not Losers pay';
  assert public.booking_switch_info(v_losers.id, tests.p2b_captain(v_losers.id, 'a')) is null, 'nothing to show';

  -- After "Pay the whole pitch and play": one team, one captain on both halves.
  insert into public.booking_sides (booking_id, side, captain_id, payment_mode, pitch_cents, players, accepted_at, paid_at)
  values (v_whole.id, 'b', tests.p2b_captain(v_whole.id, 'a'), 'pay_all', 3500, 7, now(), now());
  update public.venue_bookings set no_opponent_choice = 'play_whole' where id = v_whole.id;
  assert tests.p2b_refusal(v_whole.id, tests.p2b_captain(v_whole.id, 'a')) = 'not_switchable',
    'not after "Pay the whole pitch and play"';

  -- A 7 v 7 on a single 7-a-side pitch.
  v_venue := tests.create_venue(p_pitches => 0);
  perform tests.create_pitch(v_venue, 'Big pitch', '7-a-side', null, 1);
  perform tests.set_price(v_venue, '7-a-side', 7000);
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.act_as(v_captain);
  v_single := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '7-a-side', 5, 'each_pays_responsible',
                               p_kind => 'half');
  perform tests.act_as_postgres();
  perform tests.pay_ago((tests.share_of(v_single.id, v_captain)).id, 'pi_p2b_single', interval '2 hours');
  assert tests.p2b_refusal(v_single.id, v_captain) = 'not_switchable',
    format('not on a single 7-a-side pitch, got %s', tests.p2b_refusal(v_single.id, v_captain));

  -- The switch is the app's to ask for, the server's to decide.
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.switch_players_per_side(%L, 5, ''{}''::jsonb)', v_marks.id))
         like '%permission denied%', 'not for anon';
  perform tests.act_as_postgres();
end $$;

-- 8. The helpers are the server's.
do $$
declare
  v_user uuid := tests.create_user('p2b-who@futty.test');
begin
  perform tests.act_as(v_user);
  assert tests.error_of('select public.switch_side_counts(null::public.venue_bookings)') like '%permission denied%',
    'switch_side_counts is the server''s';
  perform tests.act_as_postgres();
end $$;

rollback;
