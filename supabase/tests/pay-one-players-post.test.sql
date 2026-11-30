-- One open "Looking for players" post per booking (side). Two paths made
-- them: publish_booking (after paying, Find a game's Publish) and
-- create_squad_post with a booking (the booking page's Need players). Each
-- now returns the open post the other made; a unique index backs it; and
-- close_duplicate_players_posts() tidies the duplicates made before
-- (newest kept, the rest closed and left out of Your posts).
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

create function tests.opp_book(p_kind text default 'whole', out booking uuid, out booker uuid, out venue uuid)
language plpgsql
as $$
declare
  v public.venue_bookings;
begin
  venue := tests.create_venue(p_pitches => 0);
  booker := tests.create_user('opp-booker-' || gen_random_uuid() || '@futty.test');
  perform tests.create_pitch(venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(venue, '5-a-side', 4000);
  perform tests.act_as(booker);
  v := public.book_slot(venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, 'pay_all', p_kind => p_kind);
  perform tests.act_as_postgres();
  booking := v.id;
  perform tests.hold_share((select id from public.booking_payment_shares where booking_id = booking and profile_id = booker),
                           'pi_opp_' || gen_random_uuid());
end;
$$;

-- The booking page's Need players, as the app calls it.
create function tests.opp_need(p_booking uuid, p_as uuid, p_needed integer default 3)
returns public.squad_posts
language plpgsql
as $$
declare
  b public.venue_bookings;
  v_kickoff timestamptz;
  v public.squad_posts;
begin
  select * into b from public.venue_bookings where id = p_booking;
  v_kickoff := public.booking_kickoff_at(b.booking_day, b.start_time);
  perform tests.act_as(p_as);
  v := public.create_squad_post(b.venue_id, v_kickoff, b.format, 'players',
                                p_players_needed => p_needed, p_venue_booking_id => p_booking);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.opp_publish(p_booking uuid, p_as uuid)
returns public.squad_posts
language plpgsql
as $$
declare
  v public.squad_posts;
begin
  perform tests.act_as(p_as);
  v := public.publish_booking(p_booking, 'players');
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.opp_open(p_booking uuid)
returns bigint
language sql
as $$ select count(*) from public.squad_posts where venue_booking_id = p_booking and type = 'players' and status = 'open' $$;

-- 1. Need players, then Publish: the second gives the first post.
do $$
declare
  s record := tests.opp_book();
  a public.squad_posts := tests.opp_need(s.booking, s.booker);
  b public.squad_posts := tests.opp_publish(s.booking, s.booker);
begin
  assert b.id = a.id, 'publish returns the Need players post';
  assert tests.opp_open(s.booking) = 1, 'one open players post';
end $$;

-- 2. Publish, then Need players: the second gives the first post.
do $$
declare
  s record := tests.opp_book();
  a public.squad_posts := tests.opp_publish(s.booking, s.booker);
  b public.squad_posts := tests.opp_need(s.booking, s.booker);
begin
  assert b.id = a.id, 'Need players returns the published post';
  assert tests.opp_open(s.booking) = 1, 'one open players post';
end $$;

-- 3. Need players twice: one post.
do $$
declare
  s record := tests.opp_book();
  a public.squad_posts := tests.opp_need(s.booking, s.booker, 3);
  b public.squad_posts := tests.opp_need(s.booking, s.booker, 2);
begin
  assert b.id = a.id, 'the same post';
  assert tests.opp_open(s.booking) = 1, 'one open players post';
end $$;

-- 4. Two bookings get two posts.
do $$
declare
  s1 record := tests.opp_book();
  s2 record := tests.opp_book();
  a public.squad_posts := tests.opp_need(s1.booking, s1.booker);
  b public.squad_posts := tests.opp_need(s2.booking, s2.booker);
begin
  assert a.id <> b.id, 'two posts';
  assert tests.opp_open(s1.booking) = 1 and tests.opp_open(s2.booking) = 1, 'one each';
end $$;

-- 5. A half pitch: side A's Need players (no side) and Publish (side a) are one post.
do $$
declare
  s record := tests.opp_book('half');
  a public.squad_posts := tests.opp_need(s.booking, s.booker);
  b public.squad_posts := tests.opp_publish(s.booking, s.booker);
begin
  assert b.id = a.id, 'side A has one post';
  assert tests.opp_open(s.booking) = 1, 'one open players post';
end $$;

-- 6. A closed post doesn't count: posting again after closing makes a new one.
do $$
declare
  s record := tests.opp_book();
  a public.squad_posts := tests.opp_need(s.booking, s.booker);
  b public.squad_posts;
begin
  perform tests.act_as(s.booker);
  perform public.cancel_squad_post(a.id);
  perform tests.act_as_postgres();
  b := tests.opp_need(s.booking, s.booker);
  assert b.id <> a.id and b.status = 'open', 'a new post';
end $$;

-- 7. Refused: someone else's booking, still.
do $$
declare
  s record := tests.opp_book();
  v_other uuid := tests.create_user('opp-other-' || gen_random_uuid() || '@futty.test');
begin
  perform tests.opp_need(s.booking, s.booker);
  assert tests.error_of(format('select tests.opp_need(%L, %L)', s.booking, v_other)) = 'not_your_booking',
    'a stranger can''t post for the booking, even to get the open post back';
end $$;

-- 8. The index: a second open players post for the same booking side can't be written;
--    side B, an opposition post and posts with no booking are fine.
do $$
declare
  s record := tests.opp_book('half');
  a public.squad_posts := tests.opp_need(s.booking, s.booker);
begin
  begin
    insert into public.squad_posts (type, venue_id, format, status, posted_by, venue_booking_id, players_needed, side)
    values ('players', s.venue, '5-a-side', 'open', s.booker, s.booking, 2, 'a');
    assert false, 'a second side A post was written';
  exception when unique_violation then
    null;
  end;
  insert into public.squad_posts (type, venue_id, format, status, posted_by, venue_booking_id, players_needed, side)
  values ('players', s.venue, '5-a-side', 'open', s.booker, s.booking, 2, 'b');
  insert into public.squad_posts (type, venue_id, format, status, posted_by, players_needed)
  values ('players', s.venue, '5-a-side', 'open', s.booker, 2), ('players', s.venue, '5-a-side', 'open', s.booker, 2);
end $$;

-- 9. Tidying duplicates made before: the newest stays open, the rest close,
--    pointing at it; Your posts shows the one; whole and half sides apart.
drop index public.squad_posts_one_open_players_post;
do $$
declare
  s record := tests.opp_book();
  t record := tests.opp_book();
  v_old uuid;
  v_new uuid;
  v_other uuid;
  v_closed integer;
  v_mine integer;
begin
  insert into public.squad_posts (type, venue_id, format, status, posted_by, venue_booking_id, players_needed, created_at)
  values ('players', s.venue, '5-a-side', 'open', s.booker, s.booking, 9, now() - interval '7 minutes')
  returning id into v_old;
  insert into public.squad_posts (type, venue_id, format, status, posted_by, venue_booking_id, players_needed, created_at)
  values ('players', s.venue, '5-a-side', 'open', s.booker, s.booking, 9, now() - interval '6 minutes')
  returning id into v_new;
  insert into public.squad_posts (type, venue_id, format, status, posted_by, venue_booking_id, players_needed)
  values ('players', t.venue, '5-a-side', 'open', t.booker, t.booking, 9)
  returning id into v_other;

  perform tests.act_as(s.booker);
  assert tests.error_of('select public.close_duplicate_players_posts()') = 'permission denied for function close_duplicate_players_posts',
    'not for players';
  perform tests.act_as_service_role();
  v_closed := public.close_duplicate_players_posts();
  perform tests.act_as_postgres();

  assert v_closed = 1, format('one closed, not %s', v_closed);
  assert (select (status, duplicate_of) from public.squad_posts where id = v_old) = ('closed'::text, v_new), 'the older closes';
  assert (select (status, duplicate_of) from public.squad_posts where id = v_new) = ('open'::text, null::uuid), 'the newest stays';
  assert (select status from public.squad_posts where id = v_other) = 'open', 'another booking''s post stays';
  assert public.close_duplicate_players_posts() = 0, 'nothing left to tidy';

  perform tests.act_as(s.booker);
  select count(*) into v_mine from public.community_feed('mine') f where f.kind = 'squad_post';
  perform tests.act_as_postgres();
  assert v_mine = 1, format('Your posts shows one, not %s', v_mine);
end $$;

-- 10. The feed gives a squad post its venue's town, for the place chip.
do $$
declare
  s record := tests.opp_book();
  p public.squad_posts := tests.opp_need(s.booking, s.booker);
  v_city text;
begin
  update public.venues set city = 'Nicosia' where id = s.venue;
  perform tests.act_as(s.booker);
  select f.venue_city into v_city from public.community_feed('mine') f where f.item_id = p.id;
  perform tests.act_as_postgres();
  assert v_city = 'Nicosia', format('the town, not %s', v_city);
end $$;

rollback;
