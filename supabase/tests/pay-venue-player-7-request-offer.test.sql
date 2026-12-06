-- N2: an offer while the team's request is open is accepted at once
-- (decision 4, 5 December 2026) and counts toward the request; it closes as
-- answered when that many players were added, and a later withdrawal
-- doesn't reopen it (Anghelo, 6 December). Everyone in the booking is told
-- "[venue] added [name] for [day] at [time]". Accepting by the booker and
-- an offer against a request add the guest the same way
-- (venue_player_accept_internal). No money moves ("Short games").
begin;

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

create or replace function tests.rq_request(p_user uuid, p_booking uuid, p_players integer)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  perform tests.act_as(p_user);
  v := (public.request_venue_player(p_booking, p_players) ->> 'id')::uuid;
  perform tests.act_as_postgres();
  return v;
end;
$$;

create or replace function tests.rq_offer(p_owner uuid, p_booking uuid, p_name text)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_owner);
  v := public.offer_venue_player(p_booking, p_name);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- The venue player's row in the booking's match, without its ids.
create or replace function tests.rq_guest(p_booking uuid, p_name text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('guest_name', mp.guest_name, 'side', mp.side, 'profile_id', mp.profile_id,
                            'share_id', mp.share_id, 'left_at', mp.left_at)
  from public.match_players mp join public.matches m on m.id = mp.match_id
  where m.booking_id = p_booking and mp.guest_name = p_name;
$$;

-- 1. A request for 2: both offers are accepted at once; then it's answered.
do $$
declare
  v_owner uuid := tests.create_user('rqo-two-owner@futty.test');
  v_b public.venue_bookings;
  v_req uuid;
  v_first jsonb;
  v_second jsonb;
  v_row public.venue_player_requests;
  v_n public.notifications;
  v_player uuid;
  v_ledger integer;
begin
  v_b := tests.rq_game(v_owner, 'rqo-two', 6);   -- 7 of 10
  v_ledger := (select count(*) from public.money_ledger where booking_id = v_b.id);
  v_req := tests.rq_request(v_b.created_by, v_b.id, 2);

  v_first := tests.rq_offer(v_owner, v_b.id, 'Andreas');
  assert v_first ->> 'state' = 'accepted', format('accepted at once, got %s', v_first);
  select * into v_row from public.venue_player_requests where id = v_req;
  assert v_row.status = 'open' and v_row.players_added = 1 and v_row.ended_at is null,
    format('still open, 1 of 2, got %s', row_to_json(v_row));
  assert (select answered_at is not null and match_player_id is not null from public.booking_venue_players
          where id = (v_first ->> 'id')::uuid), 'answered and in the match';

  -- Everyone in the booking is told, by name; nobody gets the Accept/Decline offer.
  assert tests.notified(v_b.created_by, 'venue_player_added') = 1, 'the booker is told';
  for v_player in select s.profile_id from public.booking_payment_shares s where s.booking_id = v_b.id loop
    assert tests.notified(v_player, 'venue_player_added') = 1, format('player %s is told once', v_player);
  end loop;
  assert (select count(*) from public.notifications where type = 'venue_player_added') = 7, 'the 7 in the booking';
  assert tests.notified(v_b.created_by, 'venue_player_offered') = 0, 'no offer to answer';
  assert tests.notified(v_owner, 'venue_player_accepted') = 0, 'staff aren''t told what they did';
  v_n := tests.last_notification((tests.player(v_b.id, 3)).profile_id, 'venue_player_added');
  assert v_n.title = 'Player added', format('title, got %s', v_n.title);
  assert v_n.body = format('%s added Andreas for %s at 19:00',
                           (select name from public.venues where id = v_b.venue_id),
                           to_char(v_b.booking_day, 'FMDay FMDD FMMonth')),
    format('body, got %s', v_n.body);
  assert v_n.data @> jsonb_build_object('bookingId', v_b.id, 'offerId', v_first ->> 'id', 'requestId', v_req,
                                        'name', 'Andreas', 'venueId', v_b.venue_id),
    format('data, got %s', v_n.data);

  v_second := tests.rq_offer(v_owner, v_b.id, 'Loizos');
  assert v_second ->> 'state' = 'accepted', 'the second is accepted too';
  select * into v_row from public.venue_player_requests where id = v_req;
  assert v_row.status = 'answered' and v_row.players_added = 2 and v_row.ended_at is not null,
    format('answered at 2, got %s', row_to_json(v_row));

  -- A third offer: no request open, so the booker answers, as today.
  assert tests.rq_offer(v_owner, v_b.id, 'Marios') ->> 'state' = 'offered', 'no request: an ordinary offer';
  assert tests.notified(v_b.created_by, 'venue_player_offered') = 1, 'the booker is asked';

  -- The lineup: players see both by name.
  perform tests.act_as((tests.player(v_b.id, 2)).profile_id);
  assert (public.booking_detail(v_b.id) -> 'venue_players') @> jsonb_build_array(
           jsonb_build_object('name', 'Andreas', 'state', 'accepted'),
           jsonb_build_object('name', 'Loizos', 'state', 'accepted')), 'players see them by name';
  perform tests.act_as_postgres();

  -- No money moves.
  assert (select count(*) from public.booking_payment_shares where booking_id = v_b.id) = 7, 'no share for them';
  assert (select count(*) from public.money_ledger where booking_id = v_b.id) = v_ledger, 'no ledger row';
end $$;

-- 2. The booker's accept and an offer against a request add the guest the
--    same way.
do $$
declare
  v_owner uuid := tests.create_user('rqo-same-owner@futty.test');
  v_asked public.venue_bookings;
  v_offered public.venue_bookings;
  v_offer jsonb;
begin
  v_asked := tests.rq_game(v_owner, 'rqo-asked', 6);
  v_offered := tests.rq_game(v_owner, 'rqo-offered', 6);
  assert (tests.match_of(v_asked.id)).id is not null and (tests.match_of(v_offered.id)).id is not null, 'both have a match';
  assert (tests.match_of(v_asked.id)).kind = (tests.match_of(v_offered.id)).kind, 'the same kind of match';

  perform tests.rq_request(v_asked.created_by, v_asked.id, 1);
  perform tests.rq_offer(v_owner, v_asked.id, 'Andreas');

  v_offer := tests.rq_offer(v_owner, v_offered.id, 'Andreas');
  perform tests.act_as(v_offered.created_by);
  perform public.answer_venue_player((v_offer ->> 'id')::uuid, true);
  perform tests.act_as_postgres();

  assert tests.rq_guest(v_asked.id, 'Andreas') is not null, 'the asked-for player is in the match';
  assert tests.rq_guest(v_asked.id, 'Andreas') = tests.rq_guest(v_offered.id, 'Andreas'),
    format('the same guest row: %s vs %s', tests.rq_guest(v_asked.id, 'Andreas'), tests.rq_guest(v_offered.id, 'Andreas'));

  -- In a named game both go on the booker's side.
  update public.matches set kind = 'named' where booking_id in (v_asked.id, v_offered.id);
  perform tests.rq_request(v_asked.created_by, v_asked.id, 1);
  perform tests.rq_offer(v_owner, v_asked.id, 'Loizos');
  v_offer := tests.rq_offer(v_owner, v_offered.id, 'Loizos');
  perform tests.act_as(v_offered.created_by);
  perform public.answer_venue_player((v_offer ->> 'id')::uuid, true);
  perform tests.act_as_postgres();
  assert tests.rq_guest(v_asked.id, 'Loizos') ->> 'side' = 'a', 'side a in a named game';
  assert tests.rq_guest(v_asked.id, 'Loizos') = tests.rq_guest(v_offered.id, 'Loizos'), 'the same in a named game';

  -- With no match, neither adds a row.
  delete from public.matches where booking_id in (v_asked.id, v_offered.id);
  perform tests.rq_request(v_asked.created_by, v_asked.id, 1);
  v_offer := tests.rq_offer(v_owner, v_asked.id, 'Marios');
  assert (select match_player_id is null and status = 'accepted' from public.booking_venue_players
          where id = (v_offer ->> 'id')::uuid), 'accepted with no match row';
end $$;

-- 3. A withdrawal or removal doesn't reopen the request.
do $$
declare
  v_owner uuid := tests.create_user('rqo-withdraw-owner@futty.test');
  v_b public.venue_bookings;
  v_req uuid;
  v_offer jsonb;
begin
  v_b := tests.rq_game(v_owner, 'rqo-withdraw', 6);
  v_req := tests.rq_request(v_b.created_by, v_b.id, 1);
  v_offer := tests.rq_offer(v_owner, v_b.id, 'Andreas');
  perform tests.act_as(v_owner);
  perform public.withdraw_venue_player((v_offer ->> 'id')::uuid);
  perform tests.act_as_postgres();
  assert (select status from public.venue_player_requests where id = v_req) = 'answered', 'still answered';
  assert tests.rq_offer(v_owner, v_b.id, 'Loizos') ->> 'state' = 'offered', 'the next offer needs an answer';
end $$;

-- 4. Auto-accept still respects the empty spots: a full game is refused.
do $$
declare
  v_owner uuid := tests.create_user('rqo-full-owner@futty.test');
  v_b public.venue_bookings;
  v_req uuid;
begin
  v_b := tests.rq_game(v_owner, 'rqo-full', 8);   -- 9 of 10
  v_req := tests.rq_request(v_b.created_by, v_b.id, 1);
  -- Someone joins after the request: the game is full.
  perform public.add_booking_share_internal(v_b.id, tests.create_user('rqo-full-late@futty.test'));
  assert tests.error_as(v_owner, format('select public.offer_venue_player(%L, %L)', v_b.id, 'Andreas'))
         = 'no_empty_spot', 'no spot left';
  assert (select status from public.venue_player_requests where id = v_req) = 'open', 'the request is untouched';
end $$;

-- 5. Spec 13 "Venue-offered players": a €60 5 v 5 with 8 app players and 1
--    venue player (here asked for): a €1.50 top-up each, as without him.
do $$
declare
  v_owner uuid := tests.create_user('rqo-money-owner@futty.test');
  v_b public.venue_bookings;
  v_note public.notifications;
  i integer;
begin
  v_b := tests.rq_game(v_owner, 'rqo-money', 7);   -- 8 app players
  for i in 1 .. 7 loop
    perform tests.pay_ago((tests.player(v_b.id, i)).id, 'pi_rqo_money_' || i, interval '2 hours');
  end loop;
  perform tests.rq_request(v_b.created_by, v_b.id, 1);
  assert tests.rq_offer(v_owner, v_b.id, 'Andreas') ->> 'state' = 'accepted', 'accepted at once';

  assert (select count(*) from public.collection_amounts(v_b.id)) = 8, '8 joined: he counts as an empty spot';
  assert (select bool_and(a.due_pitch_cents = 750 and a.normal_pitch_cents = 600)
          from public.collection_amounts(v_b.id) a), '€7.50 due each: a €1.50 top-up';

  perform tests.set_kickoff(v_b.id, now() + interval '5 hours 59 minutes');
  assert public.send_short_game_warnings() = 1, 'the short game is warned';
  select * into v_note from public.notifications
  where type = 'short_game_warning' and profile_id = (tests.player(v_b.id, 3)).profile_id;
  assert v_note.title = 'You''re 8 of 10'
         and v_note.body = 'If nobody else joins, each player pays €1.50 extra after the match.'
         and (v_note.data ->> 'extraCents')::integer = 150,
    format('8 of 10, €1.50; got %s / %s', v_note.title, v_note.body);
end $$;

rollback;
