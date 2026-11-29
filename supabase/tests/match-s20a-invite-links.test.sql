-- S20A (c): futty.app/i invite links (spec 13 "Player invites", the
-- futty.app/i line; migration match_s20a_invite_links).
--   - my_invite_link: one plain link per player, one game link per booking he
--     can invite players to; made once and reused.
--   - reset_invite_links: old links stop working; the next share makes a new one.
--   - redeem_invite_link: a friend request to the owner; the game it carries
--     waits until the owner accepts; refusals name nobody.
--   - accept_friend_request: the carried game is sent once accepted, when the
--     invite checks still pass.
-- Amounts don't matter here: spec 13's €40.00 5-a-side pitch, as in #249.
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

create function tests.il_user(p_label text, p_age integer default 30)
returns uuid
language sql
as $$
  select tests.create_user(format('il-%s-%s@futty.test', p_label, left(gen_random_uuid()::text, 8)),
    jsonb_build_object(
      'date_of_birth', (tests.cyprus_today() - make_interval(years => p_age) - interval '1 day')::date,
      'full_name', 'Il ' || p_label,
      'username', 'il' || replace(left(gen_random_uuid()::text, 12), '-', '')));
$$;

-- A booking 3 days away on a €40.00 5-a-side pitch, the booker's share held.
create function tests.il_book(p_kind text default 'whole', out booking uuid, out booker uuid)
language plpgsql
as $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 0);
  v public.venue_bookings;
begin
  booker := tests.il_user('booker');
  perform tests.create_pitch(v_venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.act_as(booker);
  v := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5,
                        'each_pays_responsible', p_kind => p_kind);
  perform tests.act_as_postgres();
  booking := v.id;
  perform tests.hold_share((tests.share_of(booking, booker)).id, 'pi_il_a_' || gen_random_uuid());
end;
$$;

create function tests.il_link(p_as uuid, p_booking uuid default null)
returns text
language plpgsql
as $$
declare
  v text;
begin
  perform tests.act_as(p_as);
  v := public.my_invite_link(p_booking);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.il_redeem(p_as uuid, p_code text)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_as);
  v := public.redeem_invite_link(p_code);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.il_request(p_from uuid, p_to uuid)
returns uuid
language sql
as $$
  select id from public.friendships where requester_id = p_from and addressee_id = p_to and status = 'pending';
$$;

create function tests.il_accept(p_as uuid, p_request uuid)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  perform tests.act_as(p_as);
  v := public.accept_friend_request(p_request);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.il_befriend(p_a uuid, p_b uuid)
returns void
language sql
as $$
  insert into public.friendships (requester_id, addressee_id, status, accepted_at) values (p_a, p_b, 'accepted', now());
$$;

-- The pending game invite p_profile has to p_booking, or null.
create function tests.il_game_invite(p_booking uuid, p_profile uuid)
returns uuid
language sql
as $$
  select id from public.invites
  where kind = 'booking' and booking_id = p_booking and invited_profile_id = p_profile and status = 'pending';
$$;

create function tests.il_notified(p_profile uuid, p_type text)
returns integer
language sql
as $$ select count(*)::integer from public.notifications where profile_id = p_profile and type = p_type $$;

-- Fills a whole-pitch booking up to p_active active shares (the booker is one).
create function tests.il_fill(p_booking uuid, p_active integer)
returns void
language plpgsql
as $$
begin
  while (select count(*) from public.booking_payment_shares
         where booking_id = p_booking and status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due'))
        < p_active loop
    perform tests.join_booking(p_booking, tests.il_user('filler'));
  end loop;
end;
$$;

-- ---- 1. my_invite_link ----------------------------------------------------------------------
do $$
declare
  b record := tests.il_book();
  other uuid := tests.il_user('not-captain');
  v_plain text;
  v_game text;
begin
  v_plain := tests.il_link(b.booker);
  assert v_plain ~ '^[0-9A-Za-z]{10}$', 'a 10-character base62 code, got ' || v_plain;
  assert tests.il_link(b.booker) = v_plain, 'the same plain code twice';
  v_game := tests.il_link(b.booker, b.booking);
  assert v_game <> v_plain and v_game ~ '^[0-9A-Za-z]{10}$', 'the captain gets a game code';
  assert tests.il_link(b.booker, b.booking) = v_game, 'the same game code twice';
  assert (select booking_id from public.invite_links where code = v_game) = b.booking, 'it carries the booking';
  assert (select count(*) from public.invite_links where owner_id = b.booker) = 2, 'two links, no more';

  -- Not the captain: his plain link.
  assert tests.il_link(other, b.booking) = tests.il_link(other), 'not the captain: the plain code';
  assert (select count(*) from public.invite_links where owner_id = other) = 1, 'and no game link for him';
end $$;

-- A cancelled booking or one past kickoff: the plain code.
do $$
declare
  b record := tests.il_book();
  c record := tests.il_book();
begin
  update public.venue_bookings set status = 'cancelled' where id = b.booking;
  assert tests.il_link(b.booker, b.booking) = tests.il_link(b.booker), 'cancelled: the plain code';
  perform tests.set_kickoff(c.booking, now() - interval '1 minute');
  assert tests.il_link(c.booker, c.booking) = tests.il_link(c.booker), 'past kickoff: the plain code';
end $$;

-- Side B's captain: the plain code until his side is paid, then a game code.
do $$
declare
  b record := tests.il_book('half');
  cap uuid := tests.il_user('side-b-captain');
begin
  insert into public.booking_sides (booking_id, side, captain_id, payment_mode, pitch_cents, players, accepted_at)
  values (b.booking, 'b', cap, 'pay_all', 2000, 5, now());
  assert tests.il_link(cap, b.booking) = tests.il_link(cap), 'side B not paid: the plain code';
  update public.booking_sides set paid_at = now() where booking_id = b.booking and side = 'b';
  assert tests.il_link(cap, b.booking) <> tests.il_link(cap), 'side B paid: his own game code';
end $$;

-- ---- 2. reset_invite_links -------------------------------------------------------------------
do $$
declare
  b record := tests.il_book();
  p uuid := tests.il_user('resetter-friend');
  v_plain text := tests.il_link(b.booker);
  v_game text := tests.il_link(b.booker, b.booking);
  v integer;
begin
  perform tests.act_as(b.booker);
  v := public.reset_invite_links();
  perform tests.act_as_postgres();
  assert v = 2, 'both links revoked, got ' || v;
  assert tests.il_redeem(p, v_plain) = '{"error": "link_not_found"}'::jsonb, 'the old plain code is refused';
  assert tests.il_redeem(p, v_game) = '{"error": "link_not_found"}'::jsonb, 'the old game code is refused';
  assert tests.il_link(b.booker) not in (v_plain, v_game), 'the next call makes a new plain code';
  assert tests.il_link(b.booker, b.booking) not in (v_plain, v_game), 'and a new game code';
end $$;

-- ---- 3. redeem_invite_link: a friend request -----------------------------------------------
do $$
declare
  owner uuid := tests.il_user('owner');
  p uuid := tests.il_user('opener');
  q uuid := tests.il_user('second-opener');
  v_code text := tests.il_link(owner);
  v jsonb;
begin
  v := tests.il_redeem(p, v_code);
  assert v ->> 'result' = 'request_sent', 'request_sent, got ' || v::text;
  assert (v ->> 'ownerId')::uuid = owner, 'the owner';
  assert v ->> 'ownerUsername' = (select username from public.profiles where id = owner), 'and his username';
  assert tests.il_request(p, owner) is not null, 'a pending request from the opener to the owner';
  assert tests.il_notified(owner, 'friend_request') = 1, 'the owner''s push';
  assert not public.are_friends(p, owner), 'nobody is a friend until the owner accepts';

  -- A link works many times.
  assert tests.il_redeem(q, v_code) ->> 'result' = 'request_sent', 'a second player, the same link';
  assert tests.il_notified(owner, 'friend_request') = 2, 'a second push';

  -- Again: already_requested; the owner asked first: request_incoming.
  assert tests.il_redeem(p, v_code) ->> 'result' = 'already_requested', 'already_requested';
  assert tests.il_notified(owner, 'friend_request') = 2, 'no second push for the same request';
end $$;

do $$
declare
  owner uuid := tests.il_user('asker');
  p uuid := tests.il_user('asked');
  v jsonb;
begin
  perform tests.act_as(owner);
  perform public.send_friend_request(p);
  perform tests.act_as_postgres();
  v := tests.il_redeem(p, tests.il_link(owner));
  assert v ->> 'result' = 'request_incoming' and (v ->> 'ownerId')::uuid = owner, 'request_incoming, got ' || v::text;
  assert (select count(*) from public.friendships where least(requester_id, addressee_id) = least(owner, p)
            and greatest(requester_id, addressee_id) = greatest(owner, p)) = 1, 'no second request';
end $$;

-- ---- 4. Refusals name nobody ------------------------------------------------------------------
do $$
declare
  owner uuid := tests.il_user('ref-owner');
  me uuid := tests.il_user('ref-me');
  minor uuid := tests.il_user('ref-minor', 15);
  adult uuid := tests.il_user('ref-adult');
  gone uuid := tests.il_user('ref-gone');
  v_code text := tests.il_link(owner);
  v_gone text := tests.il_link(gone);
  v_revoked text;
  v jsonb;
begin
  assert tests.il_redeem(owner, v_code) = '{"error": "own_link"}'::jsonb, 'own_link';
  assert tests.il_redeem(me, 'ZZZZZZZZZZ') = '{"error": "link_not_found"}'::jsonb, 'an unknown code';
  assert tests.il_redeem(me, 'not a code') = '{"error": "link_not_found"}'::jsonb, 'a malformed code';

  update public.invite_links set revoked_at = now() where code = v_code;
  assert tests.il_redeem(me, v_code) = '{"error": "link_not_found"}'::jsonb, 'a revoked code';
  v_code := tests.il_link(owner);

  update auth.users set deleted_at = now() where id = gone;
  assert tests.il_redeem(me, v_gone) = '{"error": "link_not_found"}'::jsonb, 'a deleted owner';

  insert into public.blocked_users (blocker_id, blocked_id) values (owner, me);
  v := tests.il_redeem(me, v_code);
  assert v = '{"error": "blocked"}'::jsonb, 'blocked by the owner: the error alone, got ' || v::text;
  delete from public.blocked_users where blocker_id = owner and blocked_id = me;
  insert into public.blocked_users (blocker_id, blocked_id) values (me, owner);
  assert tests.il_redeem(me, v_code) = '{"error": "blocked"}'::jsonb, 'blocked by me';
  delete from public.blocked_users where blocker_id = me and blocked_id = owner;

  -- Adult and minor, both ways: never the other's name.
  v := tests.il_redeem(adult, tests.il_link(minor));
  assert v ? 'error' and not v ? 'ownerId' and not v ? 'ownerUsername',
    'an adult opening a minor''s link learns nothing, got ' || v::text;
  assert v ->> 'error' in ('player_not_found', 'age_pair_refused'), 'refused: ' || v::text;
  v := tests.il_redeem(minor, tests.il_link(adult));
  assert v = '{"error": "age_pair_refused"}'::jsonb, 'a minor opening an adult''s link, got ' || v::text;
  assert not exists (select 1 from public.friendships where minor in (requester_id, addressee_id)), 'and no request';
end $$;

-- ---- 4b. No date of birth yet: needs_dob, nothing written ------------------------------------
-- A player without one would otherwise count as an adult (is_minor(null) = false).
do $$
declare
  b record := tests.il_book();
  p uuid := tests.create_user(format('il-nodob-%s@futty.test', left(gen_random_uuid()::text, 8)),
    jsonb_build_object('full_name', 'Il nodob', 'date_of_birth', null,
                       'username', 'il' || replace(left(gen_random_uuid()::text, 12), '-', '')));
  v_plain text := tests.il_link(b.booker);
  v_game text := tests.il_link(b.booker, b.booking);
  v jsonb;
begin
  assert (select date_of_birth from public.profiles where id = p) is null, 'no date of birth';
  assert public.age_status(p) = 'needs_dob', 'needs_dob';

  v := tests.il_redeem(p, v_plain);
  assert v = '{"error": "needs_dob"}'::jsonb, 'a plain link: needs_dob alone, got ' || v::text;
  v := tests.il_redeem(p, v_game);
  assert v = '{"error": "needs_dob"}'::jsonb, 'a game link: needs_dob alone, got ' || v::text;
  v := tests.il_redeem(p, 'ZZZZZZZZZZ');
  assert v = '{"error": "needs_dob"}'::jsonb, 'before the link is looked at, got ' || v::text;
  assert not exists (select 1 from public.friendships where p in (requester_id, addressee_id)), 'no friend request';
  assert not exists (select 1 from public.friend_request_games where booking_id = b.booking), 'no waiting game';
  assert not exists (select 1 from public.invites where invited_profile_id = p), 'no game invite';
  assert tests.il_notified(b.booker, 'friend_request') = 0, 'no push to the owner';

  -- An adult date of birth, then the same link: as for anyone.
  perform tests.act_as(p);
  assert public.set_date_of_birth((tests.cyprus_today() - interval '30 years')::date) = 'ok', 'adult now';
  perform tests.act_as_postgres();
  v := tests.il_redeem(p, v_game);
  assert v ->> 'result' = 'request_sent' and (v ->> 'ownerId')::uuid = b.booker, 'redeems normally, got ' || v::text;
  assert tests.il_request(p, b.booker) is not null, 'the friend request';
  assert (select booking_id from public.friend_request_games where friendship_id = tests.il_request(p, b.booker)) = b.booking,
    'the game waits with it';
end $$;

-- ---- 5. A game link -------------------------------------------------------------------------
-- Not friends yet: the game waits until the owner accepts, then is sent.
do $$
declare
  b record := tests.il_book();
  p uuid := tests.il_user('game-opener');
  v_conv uuid;
begin
  assert tests.il_redeem(p, tests.il_link(b.booker, b.booking)) ->> 'result' = 'request_sent', 'request_sent';
  assert tests.il_game_invite(b.booking, p) is null, 'no game invite before the owner accepts';
  assert tests.il_notified(p, 'booking_invite') = 0, 'and no push for it';
  assert (select booking_id from public.friend_request_games where friendship_id = tests.il_request(p, b.booker)) = b.booking,
    'the game waits with the request';
  assert not exists (select 1 from public.friend_request_games g
                     join public.friendships f on f.id = g.friendship_id where f.status = 'accepted'),
    'nothing waits for an accepted friendship';

  v_conv := tests.il_accept(b.booker, tests.il_request(p, b.booker));
  assert v_conv is not null, 'the friend chat opens, as before';
  assert tests.il_notified(p, 'friend_accepted') = 1, 'the friend_accepted push, as before';
  assert tests.il_game_invite(b.booking, p) is not null, 'the game invite appears once the owner accepts';
  assert (select invited_by from public.invites where id = tests.il_game_invite(b.booking, p)) = b.booker, 'from the owner';
  assert tests.il_notified(p, 'booking_invite') = 1, 'with its push';
  assert not exists (select 1 from public.friend_request_games where booking_id = b.booking), 'the waiting row goes';
end $$;

-- A plain accept is unchanged: no game invite, nothing waiting.
do $$
declare
  owner uuid := tests.il_user('plain-owner');
  p uuid := tests.il_user('plain-opener');
begin
  perform tests.il_redeem(p, tests.il_link(owner));
  assert not exists (select 1 from public.friend_request_games where friendship_id = tests.il_request(p, owner)), 'nothing waits';
  assert tests.il_accept(owner, tests.il_request(p, owner)) is not null, 'accepted, the chat opens';
  assert public.are_friends(p, owner), 'friends';
  assert tests.il_notified(p, 'booking_invite') = 0, 'no game invite';
  assert tests.il_notified(p, 'friend_accepted') = 1, 'the friend_accepted push';
end $$;

-- Invites closed in between, or the player left after paying: no game invite,
-- the friendship is still accepted and the waiting row goes.
do $$
declare
  b record := tests.il_book();
  c record := tests.il_book();
  p uuid := tests.il_user('closed-opener');
  q uuid := tests.il_user('left-opener');
begin
  perform tests.il_redeem(p, tests.il_link(b.booker, b.booking));
  perform tests.set_kickoff(b.booking, now() - interval '1 minute');
  assert tests.il_accept(b.booker, tests.il_request(p, b.booker)) is not null, 'invites closed: accept still works';
  assert public.are_friends(p, b.booker) and tests.il_game_invite(b.booking, p) is null, 'friends, no game invite';
  assert not exists (select 1 from public.friend_request_games where booking_id = b.booking), 'the row goes';

  perform tests.il_redeem(q, tests.il_link(c.booker, c.booking));
  perform tests.join_booking(c.booking, q);
  update public.booking_payment_shares set status = 'refunded' where booking_id = c.booking and profile_id = q;
  assert tests.il_accept(c.booker, tests.il_request(q, c.booker)) is not null, 'left after paying: accept still works';
  assert tests.il_game_invite(c.booking, q) is null, 'no game invite for a player who left';
  assert not exists (select 1 from public.friend_request_games where booking_id = c.booking), 'the row goes';
end $$;

-- The owner blocked the requester meanwhile: accept is refused, no game invite.
do $$
declare
  b record := tests.il_book();
  p uuid := tests.il_user('blocked-opener');
begin
  perform tests.il_redeem(p, tests.il_link(b.booker, b.booking));
  insert into public.blocked_users (blocker_id, blocked_id) values (b.booker, p);
  assert tests.error_as(b.booker, format('select public.accept_friend_request(%L)', tests.il_request(p, b.booker))) = 'blocked',
    'accept is refused';
  assert tests.il_game_invite(b.booking, p) is null, 'no game invite';
end $$;

-- A full side still gets the invite after accept; accepting the game says booking_full.
do $$
declare
  b record := tests.il_book();
  p uuid := tests.il_user('full-opener');
begin
  perform tests.il_redeem(p, tests.il_link(b.booker, b.booking));
  perform tests.il_fill(b.booking, 10);
  perform tests.il_accept(b.booker, tests.il_request(p, b.booker));
  assert tests.il_game_invite(b.booking, p) is not null, 'a full side still gets the invite';
  assert tests.error_as(p, format('select public.accept_invite(%L)', tests.il_game_invite(b.booking, p))) = 'booking_full',
    'This game is full';
end $$;

-- Already requested: opening a game link updates the game that waits.
do $$
declare
  b record := tests.il_book();
  c record;
  p uuid := tests.il_user('re-opener');
  v_request uuid;
begin
  perform tests.il_redeem(p, tests.il_link(b.booker));
  v_request := tests.il_request(p, b.booker);
  assert not exists (select 1 from public.friend_request_games where friendship_id = v_request), 'a plain link: nothing waits';
  assert tests.il_redeem(p, tests.il_link(b.booker, b.booking)) ->> 'result' = 'already_requested', 'already_requested';
  assert (select booking_id from public.friend_request_games where friendship_id = v_request) = b.booking, 'the game is saved';

  -- The same owner's other game: the waiting game is updated.
  c := tests.il_book();
  update public.venue_bookings set created_by = b.booker where id = c.booking;
  perform tests.il_redeem(p, tests.il_link(b.booker, c.booking));
  assert (select booking_id from public.friend_request_games where friendship_id = v_request) = c.booking, 'and updated';
end $$;

-- ---- 6. Already friends ----------------------------------------------------------------------
do $$
declare
  b record := tests.il_book();
  f uuid := tests.il_user('friend');
  v jsonb;
begin
  perform tests.il_befriend(b.booker, f);
  v := tests.il_redeem(f, tests.il_link(b.booker));
  assert v ->> 'result' = 'already_friends' and (v ->> 'ownerId')::uuid = b.booker, 'a plain link: already_friends';

  v := tests.il_redeem(f, tests.il_link(b.booker, b.booking));
  assert v ->> 'result' = 'game_invite_sent', 'a game link: the invite goes straight out, got ' || v::text;
  assert tests.il_game_invite(b.booking, f) is not null and tests.il_notified(f, 'booking_invite') = 1, 'with its push';

  assert tests.il_redeem(f, tests.il_link(b.booker, b.booking)) ->> 'result' = 'already_invited', 'already_invited';
  assert (select count(*) from public.invites where booking_id = b.booking and invited_profile_id = f) = 1, 'no second invite';
end $$;

do $$
declare
  b record := tests.il_book();
  f uuid := tests.il_user('friend-in');
  g uuid := tests.il_user('friend-left');
  v_code text;
begin
  v_code := tests.il_link(b.booker, b.booking);
  perform tests.il_befriend(b.booker, f);
  perform tests.il_befriend(b.booker, g);
  perform tests.join_booking(b.booking, f);
  assert tests.il_redeem(f, v_code) ->> 'result' = 'already_in_booking', 'already_in_booking';
  perform tests.join_booking(b.booking, g);
  update public.booking_payment_shares set status = 'credited' where booking_id = b.booking and profile_id = g;
  assert tests.il_redeem(g, v_code) ->> 'result' = 'player_left_game', 'player_left_game';
  assert tests.il_game_invite(b.booking, f) is null and tests.il_game_invite(b.booking, g) is null, 'no invites';
  -- The owner's own game link isn't his to open.
  assert tests.il_redeem(b.booker, v_code) = '{"error": "own_link"}'::jsonb, 'own_link';
end $$;

-- A full side: the invite is sent and waits; accepting says booking_full.
-- A debtor gets the invite; accepting refuses player_in_debt.
do $$
declare
  b record := tests.il_book();
  c record := tests.il_book();
  f uuid := tests.il_user('friend-full');
  d uuid := tests.il_user('friend-debtor');
begin
  perform tests.il_befriend(b.booker, f);
  perform tests.il_fill(b.booking, 10);
  assert tests.il_redeem(f, tests.il_link(b.booker, b.booking)) ->> 'result' = 'game_invite_sent', 'full: still sent';
  assert tests.error_as(f, format('select public.accept_invite(%L)', tests.il_game_invite(b.booking, f))) = 'booking_full',
    'full: This game is full';

  perform tests.il_befriend(c.booker, d);
  insert into public.venue_debts (profile_id, owed_to, venue_id, booking_id, amount_cents, venue_cents, futty_cents, reason)
  values (d, 'venue', (select venue_id from public.venue_bookings where id = c.booking), gen_random_uuid(), 680, 600, 80,
          'unpaid_share');
  assert tests.il_redeem(d, tests.il_link(c.booker, c.booking)) ->> 'result' = 'game_invite_sent', 'a debtor gets the invite';
  assert tests.error_as(d, format('select public.accept_invite(%L)', tests.il_game_invite(c.booking, d))) = 'player_in_debt',
    'and accepting refuses player_in_debt';
end $$;

-- A game link past kickoff, or at a venue switched off, is a plain link.
do $$
declare
  b record := tests.il_book();
  c record := tests.il_book();
  f uuid := tests.il_user('friend-late');
  v_code text := tests.il_link(b.booker, b.booking);
  v_off text := tests.il_link(c.booker, c.booking);
begin
  perform tests.il_befriend(b.booker, f);
  perform tests.il_befriend(c.booker, f);
  perform tests.set_kickoff(b.booking, now() - interval '1 minute');
  assert tests.il_redeem(f, v_code) ->> 'result' = 'already_friends', 'past kickoff: a plain already_friends';
  update public.venues set is_live = false where id = (select venue_id from public.venue_bookings where id = c.booking);
  assert tests.il_redeem(f, v_off) ->> 'result' = 'already_friends', 'venue not live: a plain already_friends';
  assert tests.il_game_invite(b.booking, f) is null and tests.il_game_invite(c.booking, f) is null, 'no invites';
end $$;

-- ---- 7. Security ---------------------------------------------------------------------------
do $$
declare
  owner uuid := tests.il_user('sec-owner');
  other uuid := tests.il_user('sec-other');
  v_code text := tests.il_link(owner);
  v_fn text;
begin
  perform tests.il_redeem(other, v_code);

  -- anon runs none of the RPCs.
  perform tests.act_as_anon();
  assert tests.error_of('select public.my_invite_link()') like '%permission denied%', 'anon: my_invite_link';
  assert tests.error_of('select public.reset_invite_links()') like '%permission denied%', 'anon: reset_invite_links';
  assert tests.error_of(format('select public.redeem_invite_link(%L)', v_code)) like '%permission denied%',
    'anon: redeem_invite_link';
  assert tests.error_of(format('select public.accept_friend_request(%L)', gen_random_uuid())) like '%permission denied%',
    'anon: accept_friend_request';
  assert tests.error_of('select count(*) from public.invite_links') like '%permission denied%', 'anon reads no links';
  perform tests.act_as_postgres();

  -- The owner reads his own link; nobody else does; nobody writes.
  perform tests.act_as(owner);
  assert (select count(*) from public.invite_links) = 1, 'the owner reads his own link';
  perform tests.act_as(other);
  assert (select count(*) from public.invite_links where owner_id = owner) = 0, 'another player reads none of them';
  assert tests.error_of(format('insert into public.invite_links (code, owner_id) values (%L, %L)', 'AAAAAAAAAA', other))
    like '%permission denied%', 'no direct insert';
  assert tests.error_of('update public.invite_links set revoked_at = null') like '%permission denied%', 'no direct update';
  assert tests.error_of('delete from public.invite_links') like '%permission denied%', 'no direct delete';
  assert tests.error_of('select count(*) from public.friend_request_games') like '%permission denied%',
    'friend_request_games is the server''s';
  perform tests.act_as_postgres();

  -- RLS on both tables; every function security definer with search_path = ''.
  assert (select bool_and(relrowsecurity) from pg_class
          where oid in ('public.invite_links'::regclass, 'public.friend_request_games'::regclass)), 'RLS on';
  foreach v_fn in array array['my_invite_link', 'reset_invite_links', 'redeem_invite_link', 'accept_friend_request'] loop
    assert (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
            from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v_fn),
      v_fn || ': security definer, search_path = ''''';
    assert (select bool_and(has_function_privilege('authenticated', p.oid, 'execute')
                            and not has_function_privilege('anon', p.oid, 'execute'))
            from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v_fn),
      v_fn || ': authenticated only';
  end loop;
end $$;

rollback;
