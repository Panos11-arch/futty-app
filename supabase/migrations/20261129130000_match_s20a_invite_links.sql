-- S20A (c): futty.app/i invite links (docs/specs/13-payments-bookings.md,
-- "Player invites (S20A, decided 27 November)", the futty.app/i line).
--
--   - Opening a link sends a friend request to its owner; nobody becomes a
--     friend until the owner accepts. Blocks and the adult-minor rules apply
--     as for any friend request (friend_refusal, send_friend_request).
--   - A game invite carried in the link appears only after the owner accepts,
--     and only while the game's invites are open (booking_invite_refusal).
--     Until then the game waits in friend_request_games.
--   - A link can be used many times; the owner can revoke all of his links
--     (Panos). Each player has one plain link, and one game link per booking
--     he can invite players to (Anghelo, 28 November).
--   - Already friends with the owner and the link carries a game: the game
--     invite goes straight out after the same checks as any invite (Anghelo,
--     28 November). A full side still gets it: accepting says booking_full.
--
--   invite_links          the links. The owner reads his own; every write is
--                         a function.
--   friend_request_games  the game a link carried, until the request is
--                         accepted (or goes). Only the server reads it.
--
-- Re-created (diff in the PR):
--   accept_friend_request (latest: 20261126200000_match_friends.sql:202-256):
--   after the friendship is accepted and the chat opened, the game waiting in
--   friend_request_games is sent as a game invite when the invite checks
--   pass, and the row goes either way. Nothing added raises, so accepting a
--   friend never fails because of the game.

-- ---- Tables -----------------------------------------------------------------

create table public.invite_links (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[0-9A-Za-z]{10}$'),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  -- null: the plain friend link.
  booking_id uuid references public.venue_bookings (id) on delete cascade,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

-- One live plain link per owner, and one live game link per owner and booking.
create unique index invite_links_one_plain
  on public.invite_links (owner_id) where booking_id is null and revoked_at is null;
create unique index invite_links_one_per_game
  on public.invite_links (owner_id, booking_id) where booking_id is not null and revoked_at is null;

alter table public.invite_links enable row level security;

create policy "The owner reads his invite links"
  on public.invite_links for select to authenticated
  using (owner_id = auth.uid());

revoke all on public.invite_links from public, anon;
revoke insert, update, delete, truncate on public.invite_links from authenticated;

create table public.friend_request_games (
  friendship_id uuid primary key references public.friendships (id) on delete cascade,
  booking_id uuid not null references public.venue_bookings (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- RLS on and no policies: only the server reads it.
alter table public.friend_request_games enable row level security;
revoke all on public.friend_request_games from public, anon, authenticated;

-- ---- Functions --------------------------------------------------------------

-- The caller's link: the game link for p_booking_id when he can invite
-- players to it now (booking_invite_refusal: the booker, or side B's captain
-- once his side is paid; not cancelled; before kickoff), otherwise his plain
-- link. Made on first use and reused after.
create function public.my_invite_link(p_booking_id uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_booking public.venue_bookings;
  v_game uuid;
  v_code text;
  v_bytes bytea;
  c_alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
begin
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  if p_booking_id is not null then
    select * into v_booking from public.venue_bookings where id = p_booking_id;
    if public.booking_invite_refusal(v_booking, v_me) is null then
      v_game := v_booking.id;
    end if;
  end if;

  -- Two shares at once make one link.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('invite_link:' || v_me::text, 0));

  select l.code into v_code from public.invite_links l
  where l.owner_id = v_me and l.booking_id is not distinct from v_game and l.revoked_at is null;
  if v_code is not null then
    return v_code;
  end if;

  loop
    -- 10 base62 characters from 10 random bytes.
    v_bytes := extensions.gen_random_bytes(10);
    select string_agg(substr(c_alphabet, get_byte(v_bytes, i) % 62 + 1, 1), '' order by i) into v_code
    from generate_series(0, 9) i;
    begin
      insert into public.invite_links (code, owner_id, booking_id) values (v_code, v_me, v_game);
      return v_code;
    exception when unique_violation then
      -- The code is taken (the lock above rules out a second live link): draw again.
    end;
  end loop;
end;
$$;

-- Revokes all of the caller's live links, plain and game. Returns how many.
create function public.reset_invite_links()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_count integer;
begin
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('invite_link:' || v_me::text, 0));
  update public.invite_links set revoked_at = now() where owner_id = v_me and revoked_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The caller opens a link. Returns { result, ownerId, ownerUsername }, or
-- { error } alone for a refusal: an adult never learns a minor's username from
-- a link, and a blocked player never learns who blocked him.
--   errors:  link_not_found (unknown or revoked code, deleted owner), own_link,
--            then friend_refusal's player_not_found, blocked, age_pair_refused
--   results: request_sent, already_requested, request_incoming,
--            already_friends, game_invite_sent, and for a friend whose game
--            invite is refused: already_in_booking, already_invited,
--            player_left_game
create function public.redeem_invite_link(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_link public.invite_links;
  v_owner uuid;
  v_refusal text;
  v_booking public.venue_bookings;
  v_game public.venue_bookings;
  v_row public.friendships;
  v_request uuid;
  v_result text;
begin
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  -- No date of birth yet (A1): nothing happens and nobody is named; the app
  -- keeps the code and asks for it first. Without this he'd count as an adult.
  if public.age_status(v_me) = 'needs_dob' then
    return jsonb_build_object('error', 'needs_dob');
  end if;

  select * into v_link from public.invite_links where code = p_code and revoked_at is null;
  if v_link.id is null or public.profile_is_deleted(v_link.owner_id) then
    return jsonb_build_object('error', 'link_not_found');
  end if;
  v_owner := v_link.owner_id;
  if v_owner = v_me then
    return jsonb_build_object('error', 'own_link');
  end if;
  v_refusal := public.friend_refusal(v_me, v_owner);
  if v_refusal is not null then
    return jsonb_build_object('error', v_refusal);
  end if;

  -- The game it carries: only while the owner can still invite players to it
  -- and the venue is live (assert_venue_live's check, without raising).
  if v_link.booking_id is not null then
    select * into v_booking from public.venue_bookings where id = v_link.booking_id;
    if public.booking_invite_refusal(v_booking, v_owner) is null
       and not exists (select 1 from public.venues v where v.id = v_booking.venue_id and not v.is_live) then
      v_game := v_booking;
    end if;
  end if;

  -- The same lock as send_friend_request, so the pair is read and written once.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'friendship:' || least(v_me, v_owner)::text || greatest(v_me, v_owner)::text, 0));

  select * into v_row from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(v_me, v_owner)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_me, v_owner);

  if v_row.id is null then
    -- The same checks and push as Add friend.
    v_request := public.send_friend_request(v_owner);
    if v_game.id is not null then
      insert into public.friend_request_games (friendship_id, booking_id) values (v_request, v_game.id);
    end if;
    v_result := 'request_sent';
  elsif v_row.status = 'accepted' then
    if v_game.id is null then
      v_result := 'already_friends';
    else
      v_result := public.booking_invitee_refusal(v_game.id, v_owner, v_me);
      if v_result is null then
        begin
          perform public.booking_invite_send(v_game, v_owner, v_me);
          v_result := 'game_invite_sent';
        exception when unique_violation then
          -- Invited at the same moment by another path (invites_one_pending_booking).
          v_result := 'already_invited';
        end;
      end if;
    end if;
  elsif v_row.requester_id = v_me then
    if v_game.id is not null then
      insert into public.friend_request_games (friendship_id, booking_id) values (v_row.id, v_game.id)
      on conflict (friendship_id) do update set booking_id = excluded.booking_id, created_at = now();
    end if;
    v_result := 'already_requested';
  else
    v_result := 'request_incoming';
  end if;

  return jsonb_build_object(
    'result', v_result,
    'ownerId', v_owner,
    'ownerUsername', (select p.username from public.profiles p where p.id = v_owner));
end;
$$;

-- As in 20261126200000_match_friends.sql:202-256, plus S20A (c): the game a
-- link carried is sent once the friendship is accepted.
create or replace function public.accept_friend_request(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_row public.friendships;
  v_refusal text;
  v_conv uuid;
  v_game_id uuid;
  v_booking public.venue_bookings;
begin
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_row from public.friendships
  where id = p_request_id and addressee_id = v_me and status = 'pending'
  for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  -- Blocks and A4 again: either may have changed since the request.
  v_refusal := case
    when public.profile_is_deleted(v_row.requester_id) then 'player_not_found'
    when public.blocked_between(v_me, v_row.requester_id) then 'blocked'
    when not public.age_pair_allowed(v_me, v_row.requester_id) then 'age_pair_refused'
  end;
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  update public.friendships set status = 'accepted', accepted_at = now() where id = v_row.id;

  insert into public.conversations (kind, profile_a_id, profile_b_id)
  values ('friends', least(v_me, v_row.requester_id), greatest(v_me, v_row.requester_id))
  on conflict do nothing;
  select c.id into v_conv from public.conversations c
  where c.kind = 'friends'
    and c.profile_a_id = least(v_me, v_row.requester_id)
    and c.profile_b_id = greatest(v_me, v_row.requester_id);

  update public.notifications n set read_at = now()
  where n.profile_id = v_me and n.type = 'friend_request' and n.read_at is null
    and n.data ->> 'requestId' = v_row.id::text;

  perform public.send_notification(v_row.requester_id, 'friend_accepted', jsonb_build_object(
    'title', 'New friend',
    'body', public.friend_display_name(v_me) || ' accepted your request',
    'profileId', v_me,
    'conversationId', v_conv));

  -- S20A (c): the game the link carried. The accepter (the link's owner)
  -- invites the requester when the invite checks pass: invites still open,
  -- he isn't in, invited or gone from the game, and the venue is live
  -- (assert_venue_live's check, without raising). The row goes either way.
  select g.booking_id into v_game_id from public.friend_request_games g where g.friendship_id = v_row.id;
  if v_game_id is not null then
    select * into v_booking from public.venue_bookings where id = v_game_id;
    if public.booking_invite_refusal(v_booking, v_me) is null
       and public.booking_invitee_refusal(v_booking.id, v_me, v_row.requester_id) is null
       and not exists (select 1 from public.venues v where v.id = v_booking.venue_id and not v.is_live) then
      begin
        perform public.booking_invite_send(v_booking, v_me, v_row.requester_id);
      exception when unique_violation then
        null;  -- invited at the same moment by another path
      end;
    end if;
    delete from public.friend_request_games where friendship_id = v_row.id;
  end if;

  return v_conv;
end;
$$;

-- ---- Grants -----------------------------------------------------------------

revoke all on function public.my_invite_link(uuid) from public, anon;
revoke all on function public.reset_invite_links() from public, anon;
revoke all on function public.redeem_invite_link(text) from public, anon;
revoke all on function public.accept_friend_request(uuid) from public, anon;

grant execute on function public.my_invite_link(uuid) to authenticated, service_role;
grant execute on function public.reset_invite_links() to authenticated, service_role;
grant execute on function public.redeem_invite_link(text) to authenticated, service_role;
grant execute on function public.accept_friend_request(uuid) to authenticated, service_role;
