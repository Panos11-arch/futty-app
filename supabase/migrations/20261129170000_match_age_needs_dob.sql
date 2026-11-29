-- A1 and A4 on the server for a player with no date of birth yet (needs_dob).
--
-- A1 (docs/specs/05-product.md): until a player enters his date of birth "they
-- can't use the app". The app shows only the date of birth screen, but the
-- server treated him as an adult: assert_age_ok refused only too_young, and
-- is_minor() is false with no date, so age_pair_allowed() let him pair with
-- adults through the API (found by Anghelo in S20A (c), 29 November).
--
--   assert_age_ok      refuses needs_dob as well as too_young (the error is
--                      the status). Every function that calls it now refuses
--                      a player with no date of birth. None of the onboarding
--                      calls uses it: my_age_status, is_username_available,
--                      date_of_birth_allowed, set_date_of_birth, and the
--                      service_role delete-account path (no caller).
--   age_pair_allowed   false when either player has no date of birth (or isn't
--                      a player), so nobody pairs with him until it's set:
--                      friend requests, team and booking invites, private
--                      chats (friends already chatting keep their chat, as
--                      message_refusal already allows).
--   redeem_invite_link (latest: 20261129130000_match_s20a_invite_links.sql)
--                      checks needs_dob before assert_age_ok, so the app still
--                      gets { "error": "needs_dob" } and keeps the code. Only
--                      those lines moved.
--
-- Re-created with create or replace and unchanged signatures, so the grants
-- stay as they are.

-- Latest: 20261124224929_match_age_safety.sql.
create or replace function public.assert_age_ok()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status text := public.age_status(auth.uid());
begin
  -- No caller (the server's own jobs): age_status is null, nothing to check.
  if v_status in ('too_young', 'needs_dob') then
    raise exception '%', v_status;
  end if;
end;
$$;

-- Latest: 20261124224929_match_age_safety.sql. A4: false for an adult and a
-- minor together, and now for anyone with no date of birth yet.
create or replace function public.age_pair_allowed(p_a uuid, p_b uuid, p_at timestamptz default now())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select a.date_of_birth is not null
       and b.date_of_birth is not null
       and public.is_minor_dob(a.date_of_birth, p_at) = public.is_minor_dob(b.date_of_birth, p_at)
    from public.profiles a, public.profiles b
    where a.id = p_a and b.id = p_b
  ), false);
$$;

create or replace function public.redeem_invite_link(p_code text)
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
  -- No date of birth yet (A1): nothing happens and nobody is named; the app
  -- keeps the code and asks for it first. Checked before assert_age_ok, which
  -- now raises needs_dob, so the app still gets this as a result.
  if public.age_status(v_me) = 'needs_dob' then
    return jsonb_build_object('error', 'needs_dob');
  end if;
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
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
