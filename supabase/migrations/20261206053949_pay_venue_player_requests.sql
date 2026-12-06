-- N2: a team that is short asks the venue for a player (docs/specs/13-payments-bookings.md
-- "Booking modes": "ask the venue for a player"; "Venue-offered players").
-- Decisions answered 5 December 2026 (Anghelo), narrowed 6 December (Anghelo):
--   * Only the booker asks, and only on a whole pitch (half-pitch requests
--     by either side's captain need per-side counting: a later step).
--   * The same bookings a venue can offer a player to: a confirmed app
--     booking in an each-pays mode with an empty spot, until kickoff, at a
--     venue that offers players (venues.offers_venue_players, off until its
--     staff turn it on), never the demo venue.
--   * One request names how many players (1 up to the empty spots); one open
--     request per booking. It stays open until that many players have been
--     added; a later withdrawal or removal doesn't reopen it.
--   * An offer made while a request is open is accepted at once (the team
--     asked). Offers made without a request still need the booker's answer.
--   * A request lapses at kickoff (or when the booking is cancelled), worked
--     out when read: no job. The booker can cancel it until kickoff.
--   * No money moves: the venue player plays free and counts as an empty
--     spot ("Short games"). Nothing here touches shares, the ledger, credit
--     or Stripe.
--   * Notices: to staff "[team or booker] needs [n] player(s) for [day] at
--     [time]"; to everyone in the booking "[venue] added [name] for [day] at
--     [time]". Titles "Player requested" and "Player added" (my call). Each
--     kind can be turned off.
--
-- Re-created from their latest definitions (the diff is in the PR):
--   answer_venue_player (20261117164214_pay_venue_player_lock_order): adding
--     the accepted player moves into venue_player_accept_internal.
--   offer_venue_player  (20261201170000_pay_demo_venue): an open request
--     makes the offer accepted at once, through the same helper.

insert into public.notification_types (type, always_sent) values
  ('venue_player_requested', false),
  ('venue_player_added', false)
on conflict (type) do nothing;

-- "We offer players": off until the venue's staff turn it on.
alter table public.venues add column offers_venue_players boolean not null default false;

create table public.venue_player_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.venue_bookings (id) on delete cascade,
  requested_by uuid not null references public.profiles (id) on delete cascade,
  players integer not null check (players >= 1),
  players_added integer not null default 0 check (players_added >= 0 and players_added <= players),
  status text not null default 'open' check (status in ('open', 'answered', 'cancelled', 'lapsed')),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  check (status = 'open' or ended_at is not null)
);
create index venue_player_requests_booking_idx on public.venue_player_requests (booking_id);
-- One open request per booking.
create unique index venue_player_requests_one_open on public.venue_player_requests (booking_id)
  where status = 'open';

alter table public.venue_player_requests enable row level security;
revoke all on public.venue_player_requests from public, anon, authenticated;
grant all on public.venue_player_requests to service_role;

-- The venue's staff turn "We offer players" on or off. Open requests stay
-- open when it is turned off (my call).
create function public.set_venue_offers_players(p_venue_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;
  if p_on is null then
    raise exception 'invalid_setting';
  end if;
  update public.venues set offers_venue_players = p_on where id = p_venue_id;
end;
$$;

-- Empty spots a venue player could fill: spots not taken by players still
-- in, accepted venue players or offers not yet answered (as
-- offer_venue_player counts them).
create function public.booking_venue_player_room(p_booking_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(public.booking_total_shares_needed(p_booking_id)
                  - public.booking_spots_taken(p_booking_id)
                  - (select count(*) from public.booking_venue_players vp
                     where vp.booking_id = p_booking_id and vp.status = 'offered')::integer, 0);
$$;

-- Why a booking can't take a request now, or null when it can. The caller
-- has already checked who is asking.
create function public.venue_player_request_refusal(p_booking public.venue_bookings)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.venue_is_demo(p_booking.venue_id) then 'demo_not_available'
    when p_booking.booking_type is distinct from 'user_booking' then 'not_an_app_booking'
    when p_booking.status = 'cancelled' then 'booking_cancelled'
    when p_booking.status <> 'confirmed' then 'booking_not_confirmed'
    when p_booking.booking_kind = 'half' then 'half_pitch'
    when p_booking.payment_mode is null
         or p_booking.payment_mode not in ('each_pays_responsible', 'each_pays_own_spot') then 'not_each_pays'
    when now() >= public.booking_kickoff_at(p_booking.booking_day, p_booking.start_time) then 'booking_started'
    when not coalesce((select v.offers_venue_players from public.venues v where v.id = p_booking.venue_id), false)
      then 'venue_not_offering_players'
    when exists (select 1 from public.venue_player_requests r
                 where r.booking_id = p_booking.id and r.status = 'open') then 'request_already_open'
    when public.booking_venue_player_room(p_booking.id) < 1 then 'no_empty_spot'
  end;
$$;

-- A request as the app reads it: an open one reads as lapsed after kickoff
-- or on a booking that is no longer confirmed.
create function public.venue_player_request_json(p_request public.venue_player_requests)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_request.id,
    'players', p_request.players,
    'players_added', p_request.players_added,
    'status', case
      when p_request.status = 'open'
           and (vb.status <> 'confirmed' or now() >= public.booking_kickoff_at(vb.booking_day, vb.start_time))
        then 'lapsed'
      else p_request.status end,
    'created_at', p_request.created_at)
  from public.venue_bookings vb where vb.id = p_request.booking_id;
$$;

-- Adds an accepted venue player: a guest in the match, on the booker's side
-- in a named game; in a pickup game, like every player but the booker, with
-- no side yet. A booking with no match keeps him here only. The one place
-- both the booker's accept and an offer against a request do this. The
-- caller holds the venue_bookings row lock and has checked the spot.
create function public.venue_player_accept_internal(p_offer_id uuid)
returns public.booking_venue_players
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.booking_venue_players;
  v_match public.matches;
  v_match_player uuid;
begin
  select * into v_offer from public.booking_venue_players where id = p_offer_id for update;
  if v_offer.id is null or v_offer.status <> 'offered' then
    raise exception 'offer_not_open';
  end if;
  select * into v_match from public.matches where booking_id = v_offer.booking_id and status <> 'void';
  if v_match.id is not null then
    insert into public.match_players (match_id, guest_name, side)
    values (v_match.id, v_offer.name, case when v_match.kind = 'named' then 'a' end)
    returning id into v_match_player;
  end if;
  update public.booking_venue_players
  set status = 'accepted', answered_at = now(), match_player_id = v_match_player
  where id = p_offer_id
  returning * into v_offer;
  return v_offer;
end;
$$;

-- The booker asks the venue for p_players players. Returns the request.
create function public.request_venue_player(p_booking_id uuid, p_players integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_refusal text;
  v_request public.venue_player_requests;
  v_who text;
  v_staff uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  -- Lock order: check the booker with a plain select first, so a stranger
  -- never takes the booking lock. Someone else's booking is not found.
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null or v_booking.created_by is distinct from v_uid then
    raise exception 'booking_not_found';
  end if;
  -- The same lock every app join and offer takes, before counting spots.
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  v_refusal := public.venue_player_request_refusal(v_booking);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;
  if p_players is null or p_players < 1 or p_players > public.booking_venue_player_room(p_booking_id) then
    raise exception 'invalid_players';
  end if;

  insert into public.venue_player_requests (booking_id, requested_by, players)
  values (p_booking_id, v_uid, p_players)
  returning * into v_request;

  -- "[team or booker]": the booking's team when it has one, else the booker.
  v_who := coalesce((select t.name from public.teams t where t.id = v_booking.team_id and t.deleted_at is null),
                    public.profile_display_name(v_uid));
  for v_staff in select public.venue_staff_profiles(v_booking.venue_id) loop
    perform public.venue_staff_notify_once(v_booking.venue_id, v_staff, 'venue_player_requested', v_request.id::text,
      jsonb_build_object(
        'title', 'Player requested',
        'body', format(case when p_players = 1 then '%s needs %s player for %s' else '%s needs %s players for %s' end,
                       v_who, p_players, public.venue_player_when(v_booking)),
        'bookingId', v_booking.id,
        'requestId', v_request.id,
        'players', p_players));
  end loop;

  return public.venue_player_request_json(v_request);
end;
$$;

-- The booker cancels his open request, until kickoff.
create function public.cancel_venue_player_request(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_request public.venue_player_requests;
  v_booking public.venue_bookings;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_request from public.venue_player_requests where id = p_request_id;
  if v_request.id is null or v_request.requested_by is distinct from v_uid then
    raise exception 'request_not_found';
  end if;
  select * into v_booking from public.venue_bookings where id = v_request.booking_id for update;
  select * into v_request from public.venue_player_requests where id = p_request_id for update;
  if v_request.status <> 'open' then
    raise exception 'request_not_open';
  end if;
  if v_booking.status <> 'confirmed' then
    raise exception 'booking_cancelled';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    raise exception 'booking_started';
  end if;
  update public.venue_player_requests set status = 'cancelled', ended_at = now()
  where id = p_request_id
  returning * into v_request;
  return public.venue_player_request_json(v_request);
end;
$$;

-- What the booking screen shows the booker: whether he can ask now, how many
-- he can ask for, and his latest request (open, or how it ended).
create function public.booking_venue_player_request(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_request public.venue_player_requests;
  v_refusal text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null or v_booking.created_by is distinct from v_uid then
    raise exception 'booking_not_found';
  end if;
  select * into v_request from public.venue_player_requests
  where booking_id = p_booking_id
  order by (status = 'open') desc, created_at desc, id
  limit 1;
  v_refusal := public.venue_player_request_refusal(v_booking);
  return jsonb_build_object(
    'can_request', v_refusal is null,
    'max_players', case when v_refusal is null then public.booking_venue_player_room(p_booking_id) else 0 end,
    'request', case when v_request.id is null then null else public.venue_player_request_json(v_request) end);
end;
$$;

-- The venue's open requests for games not yet started, for its dashboard.
create function public.venue_open_player_requests(p_venue_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id,
             'booking_id', vb.id,
             'booking_day', vb.booking_day,
             'start_time', to_char(vb.start_time, 'HH24:MI'),
             'end_time', to_char(vb.end_time, 'HH24:MI'),
             'requested_by', coalesce((select t.name from public.teams t
                                       where t.id = vb.team_id and t.deleted_at is null),
                                      public.profile_display_name(vb.created_by)),
             'players', r.players,
             'players_added', r.players_added)
           order by vb.booking_day, vb.start_time, r.created_at)
    from public.venue_player_requests r
    join public.venue_bookings vb on vb.id = r.booking_id
    where vb.venue_id = p_venue_id
      and r.status = 'open'
      and vb.status = 'confirmed'
      and now() < public.booking_kickoff_at(vb.booking_day, vb.start_time)), '[]'::jsonb);
end;
$$;

-- The booker accepts (p_accept) or declines an open offer.
-- N2: re-created from 20261117164214_pay_venue_player_lock_order.sql; the
-- only change is that accepting goes through venue_player_accept_internal.
create or replace function public.answer_venue_player(p_offer_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_offer public.booking_venue_players;
  v_booking public.venue_bookings;
  v_staff uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_offer from public.booking_venue_players where id = p_offer_id;
  if v_offer.id is null then
    raise exception 'offer_not_found';
  end if;
  -- Lock order: check the booker with a plain select first, so a stranger
  -- never takes the booking lock.
  select * into v_booking from public.venue_bookings where id = v_offer.booking_id;
  if v_booking.created_by is distinct from v_uid then
    raise exception 'offer_not_found';
  end if;
  -- The same lock every app join takes (add_booking_share_internal), before
  -- counting spots.
  select * into v_booking from public.venue_bookings where id = v_offer.booking_id for update;
  select * into v_offer from public.booking_venue_players where id = p_offer_id for update;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if v_offer.status <> 'offered' then
    raise exception 'offer_not_open';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    raise exception 'offer_closed';
  end if;

  if p_accept then
    if public.booking_spots_taken(v_booking.id) >= public.booking_total_shares_needed(v_booking.id) then
      raise exception 'no_empty_spot';
    end if;
    -- N2: the guest in the match and the accepted row, in one place.
    v_offer := public.venue_player_accept_internal(p_offer_id);
  else
    update public.booking_venue_players set status = 'declined', answered_at = now()
    where id = p_offer_id
    returning * into v_offer;
  end if;

  for v_staff in select public.venue_staff_profiles(v_booking.venue_id) loop
    perform public.venue_staff_notify_once(v_booking.venue_id, v_staff,
      case when p_accept then 'venue_player_accepted' else 'venue_player_declined' end, p_offer_id::text,
      jsonb_build_object(
        'title', case when p_accept then 'Player accepted' else 'Player declined' end,
        'body', case when p_accept
                     then format('%s accepted %s for %s. %s plays free; the team''s amounts don''t change.',
                                 public.profile_display_name(v_uid), v_offer.name, public.venue_player_when(v_booking),
                                 v_offer.name)
                     else format('%s declined %s for %s.',
                                 public.profile_display_name(v_uid), v_offer.name, public.venue_player_when(v_booking))
                end,
        'bookingId', v_booking.id,
        'offerId', p_offer_id,
        'name', v_offer.name));
  end loop;

  return jsonb_build_object('id', v_offer.id, 'name', v_offer.name, 'state', v_offer.status);
end;
$$;

-- offer_venue_player: N2: an offer while the team's request is open is
-- accepted at once and counts toward it. Re-created from
-- 20261201170000_pay_demo_venue.sql; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.offer_venue_player(p_booking_id uuid, p_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_name text := btrim(coalesce(p_name, ''));
  v_offer public.booking_venue_players;
  v_open integer;
  v_request public.venue_player_requests;
  v_venue text;
  v_profile uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  -- Lock order: check staff with a plain select first, so a non-staff caller
  -- never takes the booking lock.
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'booking_not_found';
  end if;
  perform public.assert_not_demo_venue(v_booking.venue_id);
  if not public.is_venue_staff(v_booking.venue_id) then
    raise exception 'not_venue_staff';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.booking_type = 'counter' then
    raise exception 'counter_booking';
  end if;
  if v_booking.booking_type <> 'user_booking' then
    raise exception 'not_an_app_booking';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if v_booking.status <> 'confirmed' then
    raise exception 'booking_not_confirmed';
  end if;
  if v_booking.payment_mode is null or v_booking.payment_mode not in ('each_pays_responsible', 'each_pays_own_spot') then
    raise exception 'not_each_pays';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    raise exception 'booking_started';
  end if;
  if v_name = '' then
    raise exception 'name_required';
  end if;
  if char_length(v_name) > 40 then
    raise exception 'name_too_long';
  end if;
  select count(*) into v_open from public.booking_venue_players
  where booking_id = p_booking_id and status = 'offered';
  if public.booking_spots_taken(p_booking_id) + v_open >= public.booking_total_shares_needed(p_booking_id) then
    raise exception 'no_empty_spot';
  end if;

  insert into public.booking_venue_players (booking_id, venue_id, name, offered_by)
  values (p_booking_id, v_booking.venue_id, v_name, v_uid)
  returning * into v_offer;

  -- N2: the team asked, so he is accepted at once and counts toward the
  -- request; everyone in the booking is told he was added.
  select * into v_request from public.venue_player_requests
  where booking_id = p_booking_id and status = 'open'
  for update;
  if v_request.id is not null then
    v_offer := public.venue_player_accept_internal(v_offer.id);
    update public.venue_player_requests
    set players_added = players_added + 1,
        status = case when players_added + 1 >= players then 'answered' else status end,
        ended_at = case when players_added + 1 >= players then now() else ended_at end
    where id = v_request.id;
    v_venue := coalesce((select v.name from public.venues v where v.id = v_booking.venue_id), 'The venue');
    for v_profile in
      select v_booking.created_by
      union
      select s.profile_id from public.booking_payment_shares s
      where s.booking_id = p_booking_id and s.profile_id is not null
        and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')
    loop
      perform public.send_notification(v_profile, 'venue_player_added', jsonb_build_object(
        'title', 'Player added',
        'body', format('%s added %s for %s', v_venue, v_name, public.venue_player_when(v_booking)),
        'bookingId', p_booking_id,
        'offerId', v_offer.id,
        'requestId', v_request.id,
        'name', v_name,
        'venueId', v_booking.venue_id));
    end loop;
    return jsonb_build_object('id', v_offer.id, 'name', v_offer.name, 'state', v_offer.status);
  end if;

  perform public.send_notification(v_booking.created_by, 'venue_player_offered', jsonb_build_object(
    'title', coalesce((select v.name from public.venues v where v.id = v_booking.venue_id), 'The venue')
             || ' offered a player',
    'body', format('%s for %s. %s plays free; the team''s amounts don''t change.',
                   v_name, public.venue_player_when(v_booking), v_name),
    'bookingId', p_booking_id,
    'offerId', v_offer.id,
    'name', v_name,
    'venueId', v_booking.venue_id,
    'actions', jsonb_build_array('accept', 'decline')));

  return jsonb_build_object('id', v_offer.id, 'name', v_offer.name, 'state', v_offer.status);
end;
$function$;

-- Internal helpers: service_role only.
revoke all on function public.booking_venue_player_room(uuid) from public, anon, authenticated;
grant execute on function public.booking_venue_player_room(uuid) to service_role;
revoke all on function public.venue_player_request_refusal(public.venue_bookings) from public, anon, authenticated;
grant execute on function public.venue_player_request_refusal(public.venue_bookings) to service_role;
revoke all on function public.venue_player_request_json(public.venue_player_requests) from public, anon, authenticated;
grant execute on function public.venue_player_request_json(public.venue_player_requests) to service_role;
revoke all on function public.venue_player_accept_internal(uuid) from public, anon, authenticated;
grant execute on function public.venue_player_accept_internal(uuid) to service_role;

-- App-facing: signed-in users; each checks who is asking.
revoke all on function public.set_venue_offers_players(uuid, boolean) from public, anon;
grant execute on function public.set_venue_offers_players(uuid, boolean) to authenticated, service_role;
revoke all on function public.request_venue_player(uuid, integer) from public, anon;
grant execute on function public.request_venue_player(uuid, integer) to authenticated, service_role;
revoke all on function public.cancel_venue_player_request(uuid) from public, anon;
grant execute on function public.cancel_venue_player_request(uuid) to authenticated, service_role;
revoke all on function public.booking_venue_player_request(uuid) from public, anon;
grant execute on function public.booking_venue_player_request(uuid) to authenticated, service_role;
revoke all on function public.venue_open_player_requests(uuid) from public, anon;
grant execute on function public.venue_open_player_requests(uuid) to authenticated, service_role;
-- Re-created functions keep their grants; restated as their migrations had them.
revoke all on function public.offer_venue_player(uuid, text) from public, anon;
grant execute on function public.offer_venue_player(uuid, text) to authenticated, service_role;
revoke all on function public.answer_venue_player(uuid, boolean) from public, anon;
grant execute on function public.answer_venue_player(uuid, boolean) to authenticated, service_role;
