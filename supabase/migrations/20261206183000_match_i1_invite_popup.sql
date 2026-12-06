-- I1: one pop-up for every invite (Futty Redesign 2, image 21; decisions 1-10,
-- Panos 5 and 6 December).
--
--   preview_invite_link(p_code)      what opening a link would do, changing nothing
--   accept_invite_link(p_code, p_method)
--                                    a plain link: friends at once (decision 1);
--                                    a game link: joins the game as accepting its
--                                    invite does (decision 2). All or nothing.
--   my_waiting_invites()             the caller's pending game and team invites,
--                                    in decision 4's order
--   decline_invite                   re-created (latest: 20261108235704_pay_guards_invites.sql):
--                                    the inviter is told (decision 8)
--   invite_share_cents (internal)    the share accepting would make, at the card price
--
-- redeem_invite_link stays exactly as it is, for older app builds (decision 10).
--
-- The share line (Panos, 6 December): priced as accept_invite will price it
-- (add_booking_share_internal / add_booking_side_share_internal: money_share,
-- or the Losers pay hold), at the card price, as booking_post_quotes prices a
-- joiner. Nothing to pay (Pay for everyone, covered): 0, and the app hides the line.

-- ---- 1. Notice types (decision 8) ------------------------------------------------------------

insert into public.notification_types (type, always_sent, default_enabled) values
  ('booking_invite_declined', false, true),
  ('team_invite_declined', false, true)
on conflict (type) do nothing;

-- ---- 2. The share a game invite would make --------------------------------------------------

-- What p_profile would pay by card on accepting an invite from p_inviter to
-- p_booking, priced as accept_invite prices it (a lapsed player's share comes
-- back priced as a new one, booking_invite_revive_share). 0: nothing to pay.
create function public.invite_share_cents(p_booking public.venue_bookings, p_inviter uuid, p_profile uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_premium boolean := coalesce((select pr.is_premium from public.profiles pr where pr.id = p_profile), false);
  v_side public.booking_sides;
  v_total integer;
begin
  if p_booking.id is null or p_booking.amount_cents = 0 then
    return 0;
  end if;

  if p_booking.booking_kind = 'half' then
    select * into v_side from public.booking_sides
    where booking_id = p_booking.id and side = public.booking_invite_side_of(p_booking, p_inviter);
    if v_side.booking_id is null or v_side.payment_mode = 'pay_all' or p_booking.losers_pay_pulled_out_at is not null then
      return 0;
    end if;
    if p_booking.losers_pay and v_side.payment_mode = 'each_pays_responsible' then
      return (select x.card_cents from public.money_losers_pay_hold(p_booking.amount_cents, p_booking.capacity,
                'each_pays_responsible', false, v_premium) x);
    end if;
    return (select x.card_cents from public.money_share(v_side.pitch_cents, v_side.players, v_side.payment_mode,
              false, v_premium, 'card') x);
  end if;

  if p_booking.payment_mode is not null then
    if p_booking.payment_mode in ('pay_all', 'gipedo_pano') then
      return 0;
    end if;
    return (select x.card_cents from public.money_share(p_booking.amount_cents, p_booking.capacity, p_booking.payment_mode,
              false, v_premium, 'card') x);
  end if;

  v_total := public.booking_total_shares_needed(p_booking.id);
  if v_total is null or v_total < 1 then
    return 0;
  end if;
  return p_booking.amount_cents / v_total + coalesce(p_booking.service_fee_cents_per_player, 0);
end;
$$;

-- A game's card for the pop-up: what it shows, for p_profile invited by p_inviter.
create function public.invite_game_card(p_booking public.venue_bookings, p_inviter uuid, p_profile uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'bookingId', p_booking.id,
    'day', p_booking.booking_day,
    'startTime', to_char(p_booking.start_time, 'HH24:MI'),
    'venueName', (select v.name from public.venues v where v.id = p_booking.venue_id),
    'format', p_booking.format,
    'shareCents', public.invite_share_cents(p_booking, p_inviter, p_profile),
    -- As booking_invite_send: cash is hidden for a player in debt.
    'cashOk', public.booking_cash_allowed(p_booking) and not public.profile_has_debt(p_profile));
$$;

-- Who p_profile is, for p_viewer: first name and username as get_public_profile
-- gives them (a hidden minor: first name only; blocked or not visible: nobody).
create function public.invite_person(p_viewer uuid, p_profile uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'id', p.id,
      'firstName', public.minor_first_name(p.first_name, p.full_name),
      'username', case when public.is_minor_dob(p.date_of_birth) then null else p.username end)
    from public.profiles p
    where p.id = public.visible_profile_id(p_viewer, p_profile) and not public.profile_is_deleted(p.id)
  ), jsonb_build_object('id', null, 'firstName', null, 'username', null));
$$;

-- ---- 3. A link: what it would do, and doing it ----------------------------------------------

-- The checks redeem_invite_link makes, in its order, for the signed-in caller.
-- Returns the link and its live game (null: a plain link, or a game link that
-- fell back to one because the owner can't invite to it now), or a refusal.
create function public.invite_link_checked(p_code text, out link public.invite_links, out game public.venue_bookings,
  out refusal text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_booking public.venue_bookings;
begin
  -- As redeem_invite_link: no date of birth yet comes back as a refusal.
  if public.age_status(v_me) = 'needs_dob' then
    refusal := 'needs_dob';
    return;
  end if;
  perform public.assert_age_ok();

  select * into link from public.invite_links l where l.code = p_code and l.revoked_at is null;
  if link.id is null or public.profile_is_deleted(link.owner_id) then
    refusal := 'link_not_found';
    return;
  end if;
  if link.owner_id = v_me then
    refusal := 'own_link';
    return;
  end if;
  refusal := public.friend_refusal(v_me, link.owner_id);
  if refusal is not null then
    return;
  end if;

  -- As redeem_invite_link: the game only while the owner can still invite to
  -- it and the venue is open to him.
  if link.booking_id is not null then
    select * into v_booking from public.venue_bookings where id = link.booking_id;
    if public.booking_invite_refusal(v_booking, link.owner_id) is null
       and not exists (select 1 from public.venues v where v.id = v_booking.venue_id and not public.venue_open(v)) then
      game := v_booking;
    end if;
  end if;

  if game.id is not null then
    -- Already in, or left after paying: he can't join again. Already invited
    -- is fine: accepting answers that invite.
    refusal := public.booking_invitee_refusal(game.id, link.owner_id, v_me);
    if refusal = 'already_invited' then
      refusal := null;
    end if;
  elsif exists (select 1 from public.friendships f
                where least(f.requester_id, f.addressee_id) = least(v_me, link.owner_id)
                  and greatest(f.requester_id, f.addressee_id) = greatest(v_me, link.owner_id)
                  and f.status = 'accepted') then
    refusal := 'already_friends';
  end if;
end;
$$;

-- What opening p_code would do, changing nothing. { kind: 'friend' | 'game',
-- owner: { id, firstName, username }, game: {...} } or { error } alone: a
-- refusal names nobody.
create function public.preview_invite_link(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v record;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  select * into v from public.invite_link_checked(p_code);
  if v.refusal is not null then
    return jsonb_build_object('error', v.refusal);
  end if;
  return jsonb_build_object(
    'kind', case when (v.game).id is null then 'friend' else 'game' end,
    'owner', public.invite_person(v_me, (v.link).owner_id),
    'game', case when (v.game).id is null then null
                 else public.invite_game_card(v.game, (v.link).owner_id, v_me) end);
end;
$$;

-- Decision 1: the two players become friends at once. A request already open
-- either way is closed as accepted. Runs under redeem's pair lock.
create function public.befriend_by_link_internal(p_me uuid, p_owner uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.friendships;
  v_game public.venue_bookings;
  v_game_id uuid;
begin
  select * into v_row from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(p_me, p_owner)
    and greatest(f.requester_id, f.addressee_id) = greatest(p_me, p_owner)
  for update;

  if v_row.id is not null and v_row.status = 'accepted' then
    raise exception 'already_friends';
  end if;

  if v_row.id is not null and v_row.addressee_id = p_me then
    -- The owner had asked him: exactly accepting that request.
    perform public.accept_friend_request(v_row.id);
    return;
  end if;

  if v_row.id is null then
    insert into public.friendships (requester_id, addressee_id, status, accepted_at)
    values (p_me, p_owner, 'accepted', now());
  else
    -- He had asked the owner (an older link opened before): sharing the link
    -- was the owner's yes. Its notice to the owner is read.
    update public.friendships set status = 'accepted', accepted_at = now() where id = v_row.id;
    update public.notifications n set read_at = now()
    where n.profile_id = p_owner and n.type = 'friend_request' and n.read_at is null
      and n.data ->> 'requestId' = v_row.id::text;
    -- The game that request carried goes out as accept_friend_request sends it.
    select g.booking_id into v_game_id from public.friend_request_games g where g.friendship_id = v_row.id;
    if v_game_id is not null then
      select * into v_game from public.venue_bookings where id = v_game_id;
      if public.booking_invite_refusal(v_game, p_owner) is null
         and public.booking_invitee_refusal(v_game.id, p_owner, p_me) is null
         and not exists (select 1 from public.venues v where v.id = v_game.venue_id and not public.venue_open(v)) then
        begin
          perform public.booking_invite_send(v_game, p_owner, p_me);
        exception when unique_violation then
          null;  -- invited at the same moment by another path
        end;
      end if;
      delete from public.friend_request_games where friendship_id = v_row.id;
    end if;
  end if;

  -- The friends' chat, as accept_friend_request opens it.
  insert into public.conversations (kind, profile_a_id, profile_b_id)
  values ('friends', least(p_me, p_owner), greatest(p_me, p_owner))
  on conflict do nothing;
end;
$$;

-- Accept on a link (decisions 1 and 2). Returns { kind: 'friend', ownerId } or
-- { kind: 'game', bookingId }. Refusals raise with redeem_invite_link's and
-- accept_invite's names.
create function public.accept_invite_link(p_code text, p_method text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v record;
  v_invite public.invites;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  -- The same lock as send_friend_request and redeem_invite_link, so the pair
  -- is read and written once. Taken once the owner is known.
  select * into v from public.invite_link_checked(p_code);
  if v.refusal is not null then
    raise exception '%', v.refusal;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'friendship:' || least(v_me, (v.link).owner_id)::text || greatest(v_me, (v.link).owner_id)::text, 0));

  if (v.game).id is null then
    perform public.befriend_by_link_internal(v_me, (v.link).owner_id);
    return jsonb_build_object('kind', 'friend', 'ownerId', (v.link).owner_id);
  end if;

  -- Decision 2: joining is accepting an invite from the owner. No invite was
  -- sent (no notice); one already waiting for him is the one answered.
  select * into v_invite from public.invites i
  where i.kind = 'booking' and i.booking_id = (v.game).id and i.invited_profile_id = v_me and i.status = 'pending';
  if v_invite.id is null then
    begin
      insert into public.invites (kind, booking_id, invited_profile_id, invited_by)
      values ('booking', (v.game).id, v_me, (v.link).owner_id)
      returning * into v_invite;
    exception when unique_violation then
      select * into v_invite from public.invites i
      where i.kind = 'booking' and i.booking_id = (v.game).id and i.invited_profile_id = v_me and i.status = 'pending';
    end;
  end if;
  perform public.accept_invite(v_invite.id, p_method);
  return jsonb_build_object('kind', 'game', 'bookingId', (v.game).id);
end;
$$;

-- ---- 4. The invites waiting for the caller ---------------------------------------------------

-- Decision 4: game invites by kickoff (soonest first), then team invites by
-- when they were sent (oldest first). Names as get_public_profile.
create function public.my_waiting_invites()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  return coalesce((
    select jsonb_agg(x.item order by x.rank, x.at, x.id)
    from (
      select 1 as rank, public.booking_kickoff_at(b.booking_day, b.start_time) as at, i.id,
             jsonb_build_object('inviteId', i.id, 'kind', 'booking',
               'from', public.invite_person(v_me, i.invited_by),
               'game', public.invite_game_card(b, i.invited_by, v_me)) as item
      from public.invites i
      join public.venue_bookings b on b.id = i.booking_id
      where i.invited_profile_id = v_me and i.kind = 'booking' and i.status = 'pending'
      union all
      select 2, i.created_at, i.id,
             jsonb_build_object('inviteId', i.id, 'kind', 'team',
               'from', public.invite_person(v_me, i.invited_by),
               'team', jsonb_build_object('id', t.id, 'name', t.name))
      from public.invites i
      join public.teams t on t.id = i.team_id
      where i.invited_profile_id = v_me and i.kind = 'team' and i.status = 'pending'
    ) x
  ), '[]'::jsonb);
end;
$$;

-- ---- 5. decline_invite: the inviter is told (decision 8) -----------------------------------

-- From its latest definition (20261108235704_pay_guards_invites.sql); the
-- notice after the update is new. Nobody is told across a block.
create or replace function public.decline_invite(p_invite_id uuid)
returns public.invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invite public.invites;
  v_name text;
  v_booking public.venue_bookings;
  v_team public.teams;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_invite from public.invites where id = p_invite_id for update;
  if v_invite.id is null or v_invite.invited_profile_id <> auth.uid() then
    raise exception 'not_your_invite';
  end if;
  if v_invite.status <> 'pending' then
    raise exception 'invite_not_pending';
  end if;

  update public.invites set status = 'declined', responded_at = now()
  where id = p_invite_id
  returning * into v_invite;

  if not public.blocked_between(auth.uid(), v_invite.invited_by) then
    select public.minor_first_name(p.first_name, p.full_name) into v_name from public.profiles p where p.id = auth.uid();
    if v_invite.kind = 'booking' then
      select * into v_booking from public.venue_bookings where id = v_invite.booking_id;
      perform public.send_notification(v_invite.invited_by, 'booking_invite_declined', jsonb_build_object(
        'title', 'Game invite',
        'body', format('%s declined your game invite for %s at %s.', v_name,
                       to_char(v_booking.booking_day, 'Dy FMDD Mon'), to_char(v_booking.start_time, 'HH24:MI')),
        'inviteId', v_invite.id, 'bookingId', v_invite.booking_id, 'profileId', auth.uid()));
    else
      select * into v_team from public.teams where id = v_invite.team_id;
      perform public.send_notification(v_invite.invited_by, 'team_invite_declined', jsonb_build_object(
        'title', 'Team invite',
        'body', format('%s declined to join %s.', v_name, v_team.name),
        'inviteId', v_invite.id, 'teamId', v_invite.team_id, 'profileId', auth.uid()));
    end if;
  end if;
  return v_invite;
end;
$$;

-- ---- 6. Grants -------------------------------------------------------------------------------

revoke all on function public.invite_share_cents(public.venue_bookings, uuid, uuid) from public, anon, authenticated;
revoke all on function public.invite_game_card(public.venue_bookings, uuid, uuid) from public, anon, authenticated;
revoke all on function public.invite_person(uuid, uuid) from public, anon, authenticated;
revoke all on function public.invite_link_checked(text) from public, anon, authenticated;
revoke all on function public.befriend_by_link_internal(uuid, uuid) from public, anon, authenticated;
grant execute on function public.invite_share_cents(public.venue_bookings, uuid, uuid) to service_role;
grant execute on function public.invite_game_card(public.venue_bookings, uuid, uuid) to service_role;
grant execute on function public.invite_person(uuid, uuid) to service_role;
grant execute on function public.invite_link_checked(text) to service_role;
grant execute on function public.befriend_by_link_internal(uuid, uuid) to service_role;

revoke all on function public.preview_invite_link(text) from public, anon;
revoke all on function public.accept_invite_link(text, text) from public, anon;
revoke all on function public.my_waiting_invites() from public, anon;
revoke all on function public.decline_invite(uuid) from public, anon;
grant execute on function public.preview_invite_link(text) to authenticated, service_role;
grant execute on function public.accept_invite_link(text, text) to authenticated, service_role;
grant execute on function public.my_waiting_invites() to authenticated, service_role;
grant execute on function public.decline_invite(uuid) to authenticated, service_role;
