-- N2: a team that is short asks the venue for a player (spec 13 "Booking
-- modes": "ask the venue for a player"; decisions answered 5 December 2026,
-- narrowed 6 December, Anghelo):
--   Only the booker asks, on a whole-pitch booking a venue could offer a
--   player to (confirmed, app, each pays, an empty spot, until kickoff), at a
--   venue that offers players, never the demo venue. One request names 1 up
--   to the empty spots; one open request per booking. Staff are told once:
--   "[team or booker] needs [n] player(s) for [day] at [time]". The booker
--   can cancel until kickoff; an open request lapses at kickoff.
begin;

-- A confirmed €60 5 v 5 at a venue owned by p_owner that offers players:
-- the booker and p_others players, the booker's share paid.
create or replace function tests.rq_game(p_owner uuid, p_label text, p_others integer,
                                         p_mode text default 'each_pays_own_spot')
returns public.venue_bookings
language plpgsql
as $$
declare
  v_venue uuid := tests.create_venue(p_owner => p_owner, p_pitches => 1);
  v_booking public.venue_bookings;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  update public.venues set offers_venue_players = true where id = v_venue;
  v_booking := tests.booking_with_players(tests.create_user(p_label || '-booker@futty.test'), v_venue, p_mode,
                                          p_others, tests.cyprus_today() + 3, '19:00', '20:00', p_label);
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_' || p_label || '_0');
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  return v_booking;
end;
$$;

-- p_user asks for p_players players.
create or replace function tests.rq_request(p_user uuid, p_booking uuid, p_players integer)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.request_venue_player(p_booking, p_players);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- What the booking screen reads for p_user.
create or replace function tests.rq_state(p_user uuid, p_booking uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.booking_venue_player_request(p_booking);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- 1. The booker asks for 2; the request is stored and staff are told once.
do $$
declare
  v_owner uuid := tests.create_user('rq-ask-owner@futty.test');
  v_b public.venue_bookings;
  v_req jsonb;
  v_row public.venue_player_requests;
  v_n public.notifications;
begin
  v_b := tests.rq_game(v_owner, 'rq-ask', 6);   -- 7 of 10

  assert tests.rq_state(v_b.created_by, v_b.id) = jsonb_build_object('can_request', true, 'max_players', 3, 'request', null),
    format('before: can ask for up to 3, got %s', tests.rq_state(v_b.created_by, v_b.id));

  v_req := tests.rq_request(v_b.created_by, v_b.id, 2);
  assert v_req ->> 'status' = 'open' and (v_req ->> 'players')::integer = 2
         and (v_req ->> 'players_added')::integer = 0 and v_req ? 'id',
    format('the request, got %s', v_req);
  select * into v_row from public.venue_player_requests where id = (v_req ->> 'id')::uuid;
  assert v_row.booking_id = v_b.id and v_row.requested_by = v_b.created_by and v_row.ended_at is null,
    format('stored, got %s', row_to_json(v_row));

  assert tests.rq_state(v_b.created_by, v_b.id) -> 'request' = v_req, 'the booker reads it back';
  assert (tests.rq_state(v_b.created_by, v_b.id) ->> 'can_request')::boolean = false, 'no second request while open';

  assert tests.notified(v_owner, 'venue_player_requested') = 1, 'the owner is told once';
  v_n := tests.last_notification(v_owner, 'venue_player_requested');
  assert v_n.title = 'Player requested', format('title, got %s', v_n.title);
  assert v_n.body = format('%s needs 2 players for %s at 19:00',
                           public.profile_display_name(v_b.created_by), to_char(v_b.booking_day, 'FMDay FMDD FMMonth')),
    format('body, got %s', v_n.body);
  assert v_n.data @> jsonb_build_object('bookingId', v_b.id, 'requestId', v_req ->> 'id', 'players', 2,
                                        'venueId', v_b.venue_id),
    format('data, got %s', v_n.data);
  assert (select count(*) from public.notifications where type = 'venue_player_requested') = 1, 'nobody else is told';

  -- One player reads "1 player" (another venue's owner, so it's the only notice).
  v_owner := tests.create_user('rq-one-owner@futty.test');
  v_b := tests.rq_game(v_owner, 'rq-one', 8);
  perform tests.rq_request(v_b.created_by, v_b.id, 1);
  v_n := tests.last_notification(v_owner, 'venue_player_requested');
  assert v_n.body = format('%s needs 1 player for %s at 19:00',
                           public.profile_display_name(v_b.created_by), to_char(v_b.booking_day, 'FMDay FMDD FMMonth')),
    format('one player, got %s', v_n.body);

  -- No money: no share for anyone new.
  assert (select count(*) from public.booking_payment_shares where booking_id = v_b.id) = 9, 'still 9 shares';
end $$;

-- 2. Only the booker: a player in the booking, staff, a stranger and anyone
--    signed out are refused; someone else's booking is not found.
do $$
declare
  v_owner uuid := tests.create_user('rq-who-owner@futty.test');
  v_b public.venue_bookings;
begin
  v_b := tests.rq_game(v_owner, 'rq-who', 6);
  assert tests.error_as((tests.player(v_b.id, 1)).profile_id,
                        format('select public.request_venue_player(%L, 1)', v_b.id)) = 'booking_not_found',
    'a player who isn''t the booker';
  assert tests.error_as(v_owner, format('select public.request_venue_player(%L, 1)', v_b.id)) = 'booking_not_found',
    'the venue''s staff';
  assert tests.error_as(tests.create_user('rq-stranger@futty.test'),
                        format('select public.request_venue_player(%L, 1)', v_b.id)) = 'booking_not_found',
    'a stranger';
  assert tests.error_as(v_b.created_by, format('select public.request_venue_player(%L, 1)', gen_random_uuid()))
         = 'booking_not_found', 'no such booking';
  assert tests.error_as((tests.player(v_b.id, 1)).profile_id,
                        format('select public.booking_venue_player_request(%L)', v_b.id)) = 'booking_not_found',
    'another player can''t read it';
  perform tests.act_as_postgres();
  assert tests.error_of(format('select public.request_venue_player(%L, 1)', v_b.id)) = 'not_authenticated',
    'signed out';
  assert not exists (select 1 from public.venue_player_requests where booking_id = v_b.id), 'nothing stored';
end $$;

-- 3. Only a booking the venue could offer a player to, at a venue that
--    offers players.
do $$
declare
  v_owner uuid := tests.create_user('rq-which-owner@futty.test');
  v_all public.venue_bookings;
  v_responsible public.venue_bookings;
  v_cancelled public.venue_bookings;
  v_started public.venue_bookings;
  v_at public.venue_bookings;
  v_half public.venue_bookings;
  v_off public.venue_bookings;
  v_unpaid public.venue_bookings;
begin
  v_all := tests.rq_game(v_owner, 'rq-all', 5, 'pay_all');
  v_responsible := tests.rq_game(v_owner, 'rq-resp', 5, 'each_pays_responsible');
  v_cancelled := tests.rq_game(v_owner, 'rq-cancelled', 5);
  v_started := tests.rq_game(v_owner, 'rq-started', 5);
  v_at := tests.rq_game(v_owner, 'rq-at', 5);
  v_half := tests.rq_game(v_owner, 'rq-half', 5);
  v_off := tests.rq_game(v_owner, 'rq-off', 5);

  update public.venue_bookings set status = 'cancelled' where id = v_cancelled.id;
  update public.venue_bookings set booking_kind = 'half' where id = v_half.id;
  update public.venues set offers_venue_players = false where id = v_off.venue_id;
  perform tests.set_kickoff(v_started.id, now() - interval '1 minute');
  perform tests.set_kickoff(v_at.id, now());

  -- A booking still waiting for the booker's payment.
  perform tests.act_as(tests.create_user('rq-unpaid-booker@futty.test'));
  v_unpaid := public.book_slot(v_all.venue_id, tests.cyprus_today() + 5, '12:00', '13:00', 1, '5-a-side', 5,
                               'each_pays_own_spot');
  perform tests.act_as_postgres();

  assert tests.error_as(v_responsible.created_by, format('select public.request_venue_player(%L, 1)', v_responsible.id))
         is null, 'responsible mode is an each-pays mode';
  assert tests.error_as(v_all.created_by, format('select public.request_venue_player(%L, 1)', v_all.id))
         = 'not_each_pays', 'not when the booker paid for everyone';
  assert tests.error_as(v_cancelled.created_by, format('select public.request_venue_player(%L, 1)', v_cancelled.id))
         = 'booking_cancelled', 'not a cancelled booking';
  assert tests.error_as(v_unpaid.created_by, format('select public.request_venue_player(%L, 1)', v_unpaid.id))
         = 'booking_not_confirmed', 'not before the booker has paid';
  assert tests.error_as(v_started.created_by, format('select public.request_venue_player(%L, 1)', v_started.id))
         = 'booking_started', 'not after kickoff';
  assert tests.error_as(v_at.created_by, format('select public.request_venue_player(%L, 1)', v_at.id))
         = 'booking_started', 'not at kickoff';
  assert tests.error_as(v_half.created_by, format('select public.request_venue_player(%L, 1)', v_half.id))
         = 'half_pitch', 'not on a half pitch (for now)';
  assert tests.error_as(v_off.created_by, format('select public.request_venue_player(%L, 1)', v_off.id))
         = 'venue_not_offering_players', 'not at a venue that doesn''t offer players';

  -- The booking screen hides the pill for each of them.
  assert tests.rq_state(v_all.created_by, v_all.id) = jsonb_build_object('can_request', false, 'max_players', 0, 'request', null),
    'pay for everyone: hidden';
  assert (tests.rq_state(v_half.created_by, v_half.id) ->> 'can_request')::boolean = false, 'half pitch: hidden';
  assert (tests.rq_state(v_off.created_by, v_off.id) ->> 'can_request')::boolean = false, 'venue off: hidden';
  assert (tests.rq_state(v_started.created_by, v_started.id) ->> 'can_request')::boolean = false, 'started: hidden';
end $$;

-- 4. How many: 1 up to the empty spots, open offers taking one; full is refused.
do $$
declare
  v_owner uuid := tests.create_user('rq-many-owner@futty.test');
  v_b public.venue_bookings;
  v_full public.venue_bookings;
begin
  v_b := tests.rq_game(v_owner, 'rq-many', 6);   -- 7 of 10: 3 empty
  perform tests.act_as(v_owner);
  perform public.offer_venue_player(v_b.id, 'Andreas');   -- an open offer takes one
  perform tests.act_as_postgres();
  assert (tests.rq_state(v_b.created_by, v_b.id) ->> 'max_players')::integer = 2, 'an open offer takes a spot';

  assert tests.error_as(v_b.created_by, format('select public.request_venue_player(%L, 0)', v_b.id)) = 'invalid_players',
    'not 0';
  assert tests.error_as(v_b.created_by, format('select public.request_venue_player(%L, null)', v_b.id)) = 'invalid_players',
    'not null';
  assert tests.error_as(v_b.created_by, format('select public.request_venue_player(%L, 3)', v_b.id)) = 'invalid_players',
    'not more than the empty spots';
  assert tests.error_as(v_b.created_by, format('select public.request_venue_player(%L, 2)', v_b.id)) is null,
    'up to the empty spots';
  assert tests.error_as(v_b.created_by, format('select public.request_venue_player(%L, 1)', v_b.id))
         = 'request_already_open', 'one open request per booking';

  v_full := tests.rq_game(v_owner, 'rq-full', 9);
  assert tests.error_as(v_full.created_by, format('select public.request_venue_player(%L, 1)', v_full.id))
         = 'no_empty_spot', 'not a full game';
end $$;

-- 5. Cancel: the booker, until kickoff; then he can ask again.
do $$
declare
  v_owner uuid := tests.create_user('rq-cancel-owner@futty.test');
  v_b public.venue_bookings;
  v_req uuid;
  v_out jsonb;
begin
  v_b := tests.rq_game(v_owner, 'rq-cancel', 6);
  v_req := (tests.rq_request(v_b.created_by, v_b.id, 1) ->> 'id')::uuid;

  assert tests.error_as((tests.player(v_b.id, 1)).profile_id,
                        format('select public.cancel_venue_player_request(%L)', v_req)) = 'request_not_found',
    'another player can''t cancel it';
  assert tests.error_as(v_owner, format('select public.cancel_venue_player_request(%L)', v_req)) = 'request_not_found',
    'staff can''t cancel it';
  perform tests.act_as_postgres();
  assert tests.error_of(format('select public.cancel_venue_player_request(%L)', v_req)) = 'not_authenticated',
    'signed out';

  perform tests.act_as(v_b.created_by);
  v_out := public.cancel_venue_player_request(v_req);
  perform tests.act_as_postgres();
  assert v_out ->> 'status' = 'cancelled', format('cancelled, got %s', v_out);
  assert (select ended_at is not null from public.venue_player_requests where id = v_req), 'ended';
  assert tests.error_as(v_b.created_by, format('select public.cancel_venue_player_request(%L)', v_req))
         = 'request_not_open', 'not twice';

  -- He can ask again, and the screen shows the open one first.
  assert tests.error_as(v_b.created_by, format('select public.request_venue_player(%L, 1)', v_b.id)) is null,
    'he can ask again';
  assert tests.rq_state(v_b.created_by, v_b.id) -> 'request' ->> 'status' = 'open', 'the open request is the one shown';

  -- An offer made after cancelling needs the booker's answer, as today.
  v_req := (tests.rq_state(v_b.created_by, v_b.id) -> 'request' ->> 'id')::uuid;
  perform tests.act_as(v_b.created_by);
  perform public.cancel_venue_player_request(v_req);
  perform tests.act_as(v_owner);
  assert public.offer_venue_player(v_b.id, 'Andreas') ->> 'state' = 'offered', 'no request: an ordinary offer';
  perform tests.act_as_postgres();
end $$;

-- 6. Lapse at kickoff: the open request reads as lapsed and can't be cancelled.
do $$
declare
  v_owner uuid := tests.create_user('rq-lapse-owner@futty.test');
  v_b public.venue_bookings;
  v_c public.venue_bookings;
  v_req uuid;
begin
  v_b := tests.rq_game(v_owner, 'rq-lapse', 6);
  v_req := (tests.rq_request(v_b.created_by, v_b.id, 2) ->> 'id')::uuid;
  perform tests.set_kickoff(v_b.id, now() - interval '1 minute');

  assert tests.rq_state(v_b.created_by, v_b.id) -> 'request' ->> 'status' = 'lapsed', 'lapsed after kickoff';
  assert (tests.rq_state(v_b.created_by, v_b.id) ->> 'can_request')::boolean = false, 'and no new one';
  assert tests.error_as(v_b.created_by, format('select public.cancel_venue_player_request(%L)', v_req))
         = 'booking_started', 'not cancelled after kickoff';
  assert tests.error_as(v_owner, format('select public.offer_venue_player(%L, %L)', v_b.id, 'Andreas'))
         = 'booking_started', 'no offer after kickoff';

  -- A cancelled booking's open request reads as lapsed too.
  v_c := tests.rq_game(v_owner, 'rq-lapse-cancelled', 6);
  perform tests.rq_request(v_c.created_by, v_c.id, 1);
  update public.venue_bookings set status = 'cancelled' where id = v_c.id;
  assert tests.rq_state(v_c.created_by, v_c.id) -> 'request' ->> 'status' = 'lapsed', 'lapsed when cancelled';
  assert tests.error_as(v_c.created_by,
                        format('select public.cancel_venue_player_request(%L)',
                               tests.rq_state(v_c.created_by, v_c.id) -> 'request' ->> 'id')) = 'booking_cancelled',
    'not cancelled on a cancelled booking';
end $$;

-- 7. The demo venue refuses, as offers do.
do $$
declare
  v_owner uuid := tests.create_user('rq-demo-owner@futty.test');
  v_b public.venue_bookings;
begin
  v_b := tests.rq_game(v_owner, 'rq-demo', 6);
  -- At most one demo venue: this one, for this block (rolled back).
  update public.venues set is_demo = false where is_demo;
  delete from public.venue_stripe_accounts where venue_id = v_b.venue_id;
  update public.venues set is_demo = true, is_live = true, owner_profile_id = null, payouts_from = null
  where id = v_b.venue_id;
  assert tests.error_as(v_b.created_by, format('select public.request_venue_player(%L, 1)', v_b.id))
         = 'demo_not_available', 'not at the demo venue';
end $$;

rollback;
