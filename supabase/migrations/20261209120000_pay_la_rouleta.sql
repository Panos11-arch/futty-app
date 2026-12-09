-- P4a (La Rouleta): booking a La Rouleta quick tournament. Spec:
-- docs/specs/13-payments-bookings.md, "La Rouleta quick tournaments"
-- (decided by Panos, 7, 8 and 9 December).
--
-- A La Rouleta is one booking (booking_kind 'la_rouleta') holding two
-- pitches of the same format at one venue for the same 2 hours, booked
-- together or not at all (one booking_pitches insert: the exclusion
-- constraint fails the whole call). 4 Futty teams join, each with its
-- captain; every player is a member of his team and Premium.
--
-- Money (Panos, 9 December):
--   * Each team pays a quarter of both pitches for 2 hours (half a pitch for
--     each of its 4 games): €60.00 on a €60-an-hour 5-a-side, €240.00 in all.
--     Every player is Premium, so nobody pays a service fee on his own spot.
--   * Joining saves and checks the card (a SetupIntent); nothing is held.
--     A team counts once its captain's card is saved. The hold (the team's
--     amount ÷ the format size, €12.00) is placed 7 days before kickoff
--     (app_rules.rouleta_hold_lead_days), or at once when that has passed,
--     retried every 6 hours (guarantee_retry_hours), the player told once.
--   * 24 hours before kickoff (rouleta_signup_close_hours) sign-ups close.
--     Fewer than 4 teams: cancelled, everything released (and every €0.50
--     charge still due cancelled). 4 teams: the split is fixed: the team's
--     amount ÷ its signed-up players, leftover cents on the captain (or the
--     first player who joined). Each hold is taken for its fixed share (or
--     all of it, when the share is more: the rest is a top-up after the
--     match). A player whose hold never worked loses his spot (nothing
--     taken; his captain is told); the team still counts and can fill it.
--   * A spot left empty after that is covered by the captain's guarantee
--     (the team's amount, held 72 hours before kickoff as on any booking)
--     after the match, as an unpaid spot on "pay for myself".
--   * 30 minutes before the deadline (rouleta_warning_minutes), with teams
--     missing, every signed-up player is told once; a captain who cancels
--     his team after that gets everything back for the whole team.
--   * A single player cancels under the venue's cancellation policy: the
--     free hour runs from saving his card; in window 2 €0.50 is kept: taken
--     from his hold (the rest released), or charged to his saved card when
--     nothing is held yet (as the booker's whole-team charge).
--
-- P4b (Anghelo) reads la_rouleta_detail: the two pitches, the 4 teams with
-- captains and players, and whether it is confirmed.
--
-- Re-created from their latest definitions (diffs in the PR, lines marked
-- "La Rouleta"): share_payment_plan, share_card_saved,
-- cancel_booking_internal_modes (20261208120005), cancellation_plan,
-- collections_due (20261124110000), start_collection, payout_ready_at
-- (20261123210000), sync_booking_match (20261111155806),
-- collection_booker_debt (20261110190001), cancellation_fees_due
-- (20261109180842), cancellation_fees_to_debts (20261110190002).

-- ---- Rules ---------------------------------------------------------------------------

alter table public.app_rules
  add column rouleta_signup_close_hours integer not null default 24
    check (rouleta_signup_close_hours between 1 and 72),
  add column rouleta_warning_minutes integer not null default 30
    check (rouleta_warning_minutes between 1 and 720),
  add column rouleta_hold_lead_days integer not null default 7
    check (rouleta_hold_lead_days between 1 and 7);

create or replace function public.rule_rouleta_signup_close()
returns interval language sql stable security definer set search_path = ''
as $$ select make_interval(hours => rouleta_signup_close_hours) from public.app_rules where id $$;

create or replace function public.rule_rouleta_warning()
returns interval language sql stable security definer set search_path = ''
as $$ select make_interval(mins => rouleta_warning_minutes) from public.app_rules where id $$;

create or replace function public.rule_rouleta_hold_lead()
returns interval language sql stable security definer set search_path = ''
as $$ select make_interval(days => rouleta_hold_lead_days) from public.app_rules where id $$;

-- ---- Tables --------------------------------------------------------------------------

alter table public.venue_bookings drop constraint venue_bookings_booking_kind_check;
alter table public.venue_bookings add constraint venue_bookings_booking_kind_check
  check (booking_kind in ('whole', 'half', 'la_rouleta'));

-- A La Rouleta's collection runs team by team: side '1' to '4' is the team's slot.
alter table public.booking_collections drop constraint booking_collections_side_check;
alter table public.booking_collections add constraint booking_collections_side_check
  check (side in ('a', 'b', '1', '2', '3', '4'));

-- A €0.50 charge still due when a La Rouleta is cancelled for missing teams.
alter table public.booking_cancellation_fees drop constraint booking_cancellation_fees_status_check;
alter table public.booking_cancellation_fees add constraint booking_cancellation_fees_status_check
  check (status in ('pending', 'requires_action', 'failed', 'paid', 'cancelled'));

-- One row per La Rouleta booking.
create table public.la_rouleta_bookings (
  booking_id uuid primary key references public.venue_bookings (id) on delete cascade,
  team_cents integer not null check (team_cents > 0),
  format_players integer not null check (format_players > 0),
  is_public boolean not null default false,
  warned_at timestamptz,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason in ('not_enough_teams')),
  created_at timestamptz not null default now()
);

-- Its teams: slot 1 is the booker's.
create table public.la_rouleta_teams (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.la_rouleta_bookings (booking_id) on delete cascade,
  slot smallint not null check (slot between 1 and 4),
  team_id uuid not null references public.teams (id),
  captain_id uuid not null references public.profiles (id),
  joined_at timestamptz not null default now(),
  -- The captain's card is saved and checked: the team counts.
  counted_at timestamptz,
  left_at timestamptz,
  -- Left after the warning, before confirmation: everything back.
  left_free boolean not null default false
);
create unique index la_rouleta_teams_slot_key on public.la_rouleta_teams (booking_id, slot) where left_at is null;
create unique index la_rouleta_teams_team_key on public.la_rouleta_teams (booking_id, team_id) where left_at is null;
create index la_rouleta_teams_booking_idx on public.la_rouleta_teams (booking_id);

-- A private La Rouleta: the teams its booker invited.
create table public.la_rouleta_invites (
  booking_id uuid not null references public.la_rouleta_bookings (booking_id) on delete cascade,
  team_id uuid not null references public.teams (id),
  invited_by uuid not null references public.profiles (id),
  invited_at timestamptz not null default now(),
  primary key (booking_id, team_id)
);

alter table public.booking_payment_shares
  add column rouleta_team_id uuid references public.la_rouleta_teams (id),
  add column card_saved_at timestamptz,
  add column rouleta_hold_attempts integer not null default 0,
  add column rouleta_api_errors integer not null default 0,
  add column rouleta_next_attempt_at timestamptz,
  add column rouleta_last_error text,
  add column rouleta_failure_notified_at timestamptz,
  -- Fixed at confirmation: the team's amount ÷ its players (the captain or
  -- first joiner with the leftover cents).
  add column rouleta_split_cents integer check (rouleta_split_cents >= 0),
  add column rouleta_capture_due_at timestamptz,
  add column rouleta_spot_released_at timestamptz,
  -- After confirmation: the spot this share fills.
  add column replaces_share_id uuid references public.booking_payment_shares (id);
create unique index booking_payment_shares_replaces_key on public.booking_payment_shares (replaces_share_id)
  where replaces_share_id is not null and status in ('pending', 'authorized', 'paid');
create index booking_payment_shares_rouleta_team_idx on public.booking_payment_shares (rouleta_team_id)
  where rouleta_team_id is not null;

alter table public.la_rouleta_bookings enable row level security;
alter table public.la_rouleta_teams enable row level security;
alter table public.la_rouleta_invites enable row level security;
revoke all on public.la_rouleta_bookings, public.la_rouleta_teams, public.la_rouleta_invites from public, anon, authenticated;
grant select on public.la_rouleta_bookings, public.la_rouleta_teams, public.la_rouleta_invites to authenticated;
grant all on public.la_rouleta_bookings, public.la_rouleta_teams, public.la_rouleta_invites to service_role;
create policy "La Rouleta: who can see the booking" on public.la_rouleta_bookings
  for select to authenticated using (public.can_view_booking(booking_id));
create policy "La Rouleta teams: who can see the booking" on public.la_rouleta_teams
  for select to authenticated using (public.can_view_booking(booking_id));
create policy "La Rouleta invites: who can see the booking" on public.la_rouleta_invites
  for select to authenticated using (public.can_view_booking(booking_id));

-- ---- Notifications (N4c-1a from the start: English stored, plus values) --------------------

insert into public.notification_types (type, always_sent) values
  ('la_rouleta_invite', false),
  ('la_rouleta_needs_teams', true),
  ('la_rouleta_cancelled', true),
  ('la_rouleta_spot_released', true),
  ('la_rouleta_hold_failed', true)
on conflict (type) do nothing;

-- ---- Helpers ---------------------------------------------------------------------------

create or replace function public.la_rouleta_kickoff(p_booking public.venue_bookings)
returns timestamptz language sql stable security definer set search_path = ''
as $$ select public.booking_kickoff_at(p_booking.booking_day, p_booking.start_time) $$;

-- Sign-ups close here: 24 hours before kickoff.
create or replace function public.la_rouleta_deadline(p_booking public.venue_bookings)
returns timestamptz language sql stable security definer set search_path = ''
as $$ select public.la_rouleta_kickoff(p_booking) - public.rule_rouleta_signup_close() $$;

-- A team whose captain hasn't saved his card within the payment window
-- (15 minutes) never counted: it leaves, and its slot is free again.
create or replace function public.la_rouleta_drop_lapsed_teams(p_booking_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team public.la_rouleta_teams;
  v_count integer := 0;
begin
  for v_team in
    select * from public.la_rouleta_teams t
    where t.booking_id = p_booking_id and t.left_at is null and t.counted_at is null
      and t.slot <> 1 and now() > public.money_payment_window_ends_at(t.joined_at)
    for update
  loop
    update public.la_rouleta_teams set left_at = now() where id = v_team.id;
    update public.booking_payment_shares set status = 'cancelled'
    where rouleta_team_id = v_team.id and status = 'pending';
    update public.booking_guarantees set status = 'cancelled', next_attempt_at = null
    where booking_id = p_booking_id and profile_id = v_team.captain_id and status <> 'cancelled'
      and stripe_payment_intent_id is null;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Teams that count (captain's card saved, not left).
create or replace function public.la_rouleta_team_count(p_booking_id uuid)
returns integer language sql stable security definer set search_path = ''
as $$
  select count(*)::integer from public.la_rouleta_teams t
  where t.booking_id = p_booking_id and t.left_at is null and t.counted_at is not null;
$$;

-- Teams holding a slot: counted, or still inside their captain's 15 minutes.
create or replace function public.la_rouleta_slots_taken(p_booking_id uuid)
returns integer language sql stable security definer set search_path = ''
as $$
  select count(*)::integer from public.la_rouleta_teams t
  where t.booking_id = p_booking_id and t.left_at is null
    and (t.counted_at is not null or t.slot = 1 or now() <= public.money_payment_window_ends_at(t.joined_at));
$$;

-- A player in a La Rouleta: a share still in play (joined, or paying).
create or replace function public.la_rouleta_share_active(p_share public.booking_payment_shares)
returns boolean language sql immutable set search_path = ''
as $$ select p_share.status in ('pending', 'authorized', 'paid') $$;

-- The free pairs of pitches for a La Rouleta: two open pitches of the
-- venue that each host the format alone, both free and not blocked for
-- the 2 hours. Ordered by the pitches' own order.
create or replace function public.la_rouleta_free_pairs(p_venue_id uuid, p_day date, p_start time, p_end time, p_format text)
returns table (pitch_ids uuid[], names text[])
language sql
stable
security definer
set search_path = ''
as $$
  with free as (
    select p.id, p.name, p.sort_order
    from public.pitches p
    where p.venue_id = p_venue_id and p.is_open and p_format = any (p.formats)
      and not public.slot_is_blocked(p_venue_id, array[p.id], p_day, p_start, p_end)
      and not exists (select 1 from public.booking_pitches bp
                      where bp.pitch_id = p.id and bp.slot && public.booking_slot_range(p_day, p_start, p_end))
  )
  select array[a.id, b.id], array[a.name, b.name]
  from free a join free b on (a.sort_order, a.name, a.id) < (b.sort_order, b.name, b.id)
  order by a.sort_order, a.name, b.sort_order, b.name;
$$;

-- Refusals shared by the quote and booking (null when bookable).
create or replace function public.la_rouleta_slot_error(p_venue public.venues, p_day date, p_start time, p_format text,
                                                       p_premium boolean)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'Asia/Nicosia';
  v_end time;
  v_hours record;
begin
  if p_venue.id is null then
    return 'venue_not_found';
  end if;
  if not public.venue_open(p_venue) or p_venue.is_demo then
    return 'venue_not_live';
  end if;
  if not p_premium then
    return 'premium_required';
  end if;
  if p_start is null or extract(minute from p_start) not in (0, 30) or extract(second from p_start) <> 0 then
    return 'slot_not_on_grid';
  end if;
  if p_day < v_now::date or (p_day = v_now::date and p_start <= v_now::time) then
    return 'slot_in_past';
  end if;
  if p_day - v_now::date > public.rule_window_days(true) then
    return 'beyond_booking_window';
  end if;
  if now() >= public.booking_kickoff_at(p_day, p_start) - public.rule_rouleta_signup_close() then
    return 'signups_closed';
  end if;
  if p_format is null or p_format not in ('5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side')
     or (select count(*) from public.pitches where venue_id = p_venue.id and p_format = any (formats)) < 2 then
    return 'invalid_format';
  end if;
  v_end := p_start + interval '2 hours';
  select * into v_hours from public.venue_hours_on(p_venue.id, p_day);
  if v_hours.closed then
    return 'venue_closed';
  end if;
  if v_end <= p_start or v_hours.opens is null or p_start < v_hours.opens or v_end > v_hours.closes then
    return 'outside_opening_hours';
  end if;
  if public.slot_price_cents(p_venue.id, p_day, p_start, v_end, p_format) is null then
    return 'price_not_set';
  end if;
  return null;
end;
$$;

-- What a team pays: a quarter of both pitches for the 2 hours (half a
-- pitch for each of its 4 games of 30 minutes).
create or replace function public.la_rouleta_team_cents(p_venue_id uuid, p_day date, p_start time, p_format text)
returns integer language sql stable security definer set search_path = ''
as $$ select 2 * public.slot_price_cents(p_venue_id, p_day, p_start, p_start + interval '2 hours', p_format) / 4 $$;

-- ---- The booking screen ---------------------------------------------------------------------

-- What the booking screen shows (the app builds every sentence from the
-- amounts, in English and Greek): the free pairs of pitches, the team's
-- amount, the format size and each player's part at that size, or why the
-- slot can't be booked.
create or replace function public.la_rouleta_quote(p_venue_id uuid, p_day date, p_start time, p_format text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_venue public.venues;
  v_error text;
  v_team integer;
  v_players integer;
  v_pairs jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_venue from public.venues where id = p_venue_id;
  v_error := public.la_rouleta_slot_error(v_venue, p_day, p_start, p_format,
    exists (select 1 from public.profiles where id = auth.uid() and is_premium));
  if v_error is not null and v_error <> 'premium_required' then
    return jsonb_build_object('available', false, 'error', v_error);
  end if;
  v_team := public.la_rouleta_team_cents(p_venue_id, p_day, p_start, p_format);
  v_players := public.format_player_count(p_format);
  select coalesce(jsonb_agg(jsonb_build_object('pitch_ids', f.pitch_ids, 'names', f.names)), '[]'::jsonb) into v_pairs
  from public.la_rouleta_free_pairs(p_venue_id, p_day, p_start, p_start + interval '2 hours', p_format) f;
  return jsonb_build_object(
    'available', v_error is null and jsonb_array_length(v_pairs) > 0,
    'error', coalesce(v_error, case when jsonb_array_length(v_pairs) = 0 then 'slot_full' end),
    'venue_id', p_venue_id, 'day', p_day, 'start_time', p_start, 'end_time', p_start + interval '2 hours',
    'format', p_format,
    'pairs', v_pairs,
    'team_cents', v_team,
    'total_cents', 4 * v_team,
    'format_players', v_players,
    'player_cents', v_team / v_players,
    'teams', 4,
    'signups_close_at', public.booking_kickoff_at(p_day, p_start) - public.rule_rouleta_signup_close(),
    'signup_close_hours', extract(epoch from public.rule_rouleta_signup_close())::integer / 3600,
    -- The Futty teams the caller captains, to book with.
    'my_teams', (select coalesce(jsonb_agg(jsonb_build_object('team_id', t.id, 'name', t.name) order by t.name), '[]'::jsonb)
                 from public.teams t join public.team_members tm on tm.team_id = t.id
                 where tm.profile_id = auth.uid() and tm.role = 'captain' and t.deleted_at is null));
end;
$$;

-- A team's captain books a La Rouleta for his team (team 1). Both pitches
-- or nothing.
create or replace function public.book_la_rouleta(p_venue_id uuid, p_day date, p_start time, p_format text,
                                                   p_team_id uuid, p_pitch_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_venue public.venues;
  v_error text;
  v_end time := p_start + interval '2 hours';
  v_team integer;
  v_players integer;
  v_booking public.venue_bookings;
  v_team_row public.la_rouleta_teams;
  v_share record;
  v_share_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_venue from public.venues where id = p_venue_id for update;
  v_error := public.la_rouleta_slot_error(v_venue, p_day, p_start, p_format,
    exists (select 1 from public.profiles where id = auth.uid() and is_premium));
  if v_error is not null then
    raise exception '%', v_error;
  end if;
  if public.profile_has_debt(auth.uid()) then
    raise exception 'player_in_debt';
  end if;
  if p_team_id is null or not exists (select 1 from public.teams where id = p_team_id and deleted_at is null) then
    raise exception 'team_not_found';
  end if;
  if not public.is_team_captain(p_team_id, auth.uid()) then
    raise exception 'not_team_captain';
  end if;

  if p_pitch_ids is null or cardinality(p_pitch_ids) <> 2 or p_pitch_ids[1] is null or p_pitch_ids[2] is null
     or p_pitch_ids[1] = p_pitch_ids[2] then
    raise exception 'two_pitches_required';
  end if;
  if (select count(*) from public.pitches p
      where p.id = any (p_pitch_ids) and p.venue_id = p_venue_id and p.is_open and p_format = any (p.formats)) <> 2 then
    raise exception 'invalid_pitch_choice';
  end if;
  if public.slot_is_blocked(p_venue_id, p_pitch_ids, p_day, p_start, v_end) then
    raise exception 'slot_blocked';
  end if;

  v_team := public.la_rouleta_team_cents(p_venue_id, p_day, p_start, p_format);
  v_players := public.format_player_count(p_format);

  begin
    insert into public.venue_bookings
      (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status, created_by,
       amount_cents, service_fee_cents_per_player, payment_mode, booking_kind)
    values
      (p_venue_id, p_day, p_start, v_end, 2, 4 * v_players, p_format, 'pending_payment', auth.uid(),
       4 * v_team, public.money_fee_per_player_cents('each_pays_responsible'), 'each_pays_responsible', 'la_rouleta')
    returning * into v_booking;
  exception when unique_violation then
    raise exception 'duplicate_booking';
  end;

  -- Both pitches in one insert: either both rows land or the call fails.
  begin
    insert into public.booking_pitches (booking_id, pitch_id, slot)
    select v_booking.id, unnest(p_pitch_ids), public.booking_slot_range(p_day, p_start, v_end);
  exception when exclusion_violation then
    raise exception 'pitch_not_free';
  end;

  insert into public.la_rouleta_bookings (booking_id, team_cents, format_players)
  values (v_booking.id, v_team, v_players);
  insert into public.la_rouleta_teams (booking_id, slot, team_id, captain_id)
  values (v_booking.id, 1, p_team_id, auth.uid())
  returning * into v_team_row;

  v_share_id := public.la_rouleta_add_share(v_booking.id, v_team_row.id, auth.uid(), true);
  insert into public.booking_guarantees (booking_id, profile_id, amount_cents, hold_due_at)
  values (v_booking.id, auth.uid(), v_team,
          public.money_guarantee_hold_due_at(v_booking.created_at, public.la_rouleta_kickoff(v_booking)));

  return jsonb_build_object('booking_id', v_booking.id, 'share_id', v_share_id, 'slot', 1,
                            'team_cents', v_team, 'format_players', v_players);
end;
$$;

-- A player's share before confirmation: what his card is held for later,
-- the team's amount ÷ the format size (the captain with the leftover
-- cents), no service fee on a Premium player's own spot.
create or replace function public.la_rouleta_add_share(p_booking_id uuid, p_team_row_id uuid, p_profile_id uuid,
                                                       p_is_captain boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rouleta public.la_rouleta_bookings;
  v_share record;
  v_id uuid;
begin
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_booking_id;
  select * into v_share from public.money_share(v_rouleta.team_cents, v_rouleta.format_players, 'each_pays_responsible',
    p_is_captain, true, 'card');
  begin
    insert into public.booking_payment_shares
      (booking_id, profile_id, amount_cents, pitch_cents, fee_cents, cash_cents, is_booker, status, rouleta_team_id,
       payment_method)
    values
      (p_booking_id, p_profile_id, v_share.card_cents, v_share.pitch_cents, v_share.fee_cents, 0,
       p_is_captain and exists (select 1 from public.venue_bookings b where b.id = p_booking_id and b.created_by = p_profile_id),
       'pending', p_team_row_id, 'card')
    returning id into v_id;
  exception when unique_violation then
    raise exception 'already_in_la_rouleta';
  end;
  return v_id;
end;
$$;

-- The booker invites teams to his private La Rouleta: their captains are told.
create or replace function public.invite_la_rouleta_teams(p_booking_id uuid, p_team_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_team public.teams;
  v_captain uuid;
  v_name text;
  v_venue text;
  v_count integer := 0;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null or v_booking.booking_kind is distinct from 'la_rouleta' then
    raise exception 'not_found';
  end if;
  if v_booking.created_by is distinct from auth.uid() then
    raise exception 'not_your_booking';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if now() >= public.la_rouleta_deadline(v_booking) then
    raise exception 'signups_closed';
  end if;
  select nullif(trim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '') into v_name
  from public.profiles where id = auth.uid();
  select name into v_venue from public.venues where id = v_booking.venue_id;
  for v_team in select * from public.teams where id = any (coalesce(p_team_ids, '{}')) and deleted_at is null loop
    insert into public.la_rouleta_invites (booking_id, team_id, invited_by)
    values (p_booking_id, v_team.id, auth.uid())
    on conflict do nothing;
    if not found then
      continue;
    end if;
    v_count := v_count + 1;
    for v_captain in
      select tm.profile_id from public.team_members tm where tm.team_id = v_team.id and tm.role = 'captain'
    loop
      perform public.send_notification(v_captain, 'la_rouleta_invite', jsonb_build_object(
        'title', 'La Rouleta invite',
        'body', format('%s invited %s to a La Rouleta at %s on %s at %s.', coalesce(v_name, 'A captain'), v_team.name,
                       v_venue, to_char(v_booking.booking_day, 'Dy FMDD Mon'), to_char(v_booking.start_time, 'HH24:MI')),
        'bookingId', p_booking_id, 'teamId', v_team.id,
        -- N4c-1a: the values the words are built from.
        'words', 'values', 'name', coalesce(v_name, 'A captain'), 'team', v_team.name, 'venue', v_venue,
        'day', to_char(v_booking.booking_day, 'YYYY-MM-DD'), 'time', to_char(v_booking.start_time, 'HH24:MI')));
    end loop;
  end loop;
  return v_count;
end;
$$;

-- The booker makes his La Rouleta public: any team's captain can join it.
create or replace function public.make_la_rouleta_public(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null or v_booking.booking_kind is distinct from 'la_rouleta' then
    raise exception 'not_found';
  end if;
  if v_booking.created_by is distinct from auth.uid() then
    raise exception 'not_your_booking';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  update public.la_rouleta_bookings set is_public = true where booking_id = p_booking_id;
end;
$$;

-- A captain joins a La Rouleta with his team. A team counts once his card
-- is saved (the payment that follows); the fifth is refused.
create or replace function public.join_la_rouleta_team(p_booking_id uuid, p_team_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_rouleta public.la_rouleta_bookings;
  v_slot integer;
  v_team_row public.la_rouleta_teams;
  v_share_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_booking_id for update;
  if v_booking.id is null or v_rouleta.booking_id is null then
    raise exception 'not_found';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if v_rouleta.confirmed_at is not null or now() >= public.la_rouleta_deadline(v_booking) then
    raise exception 'signups_closed';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_premium) then
    raise exception 'premium_required';
  end if;
  if public.profile_has_debt(auth.uid()) then
    raise exception 'player_in_debt';
  end if;
  if p_team_id is null or not exists (select 1 from public.teams where id = p_team_id and deleted_at is null) then
    raise exception 'team_not_found';
  end if;
  if not public.is_team_captain(p_team_id, auth.uid()) then
    raise exception 'not_team_captain';
  end if;
  if not v_rouleta.is_public
     and not exists (select 1 from public.la_rouleta_invites i where i.booking_id = p_booking_id and i.team_id = p_team_id) then
    raise exception 'not_invited';
  end if;

  perform public.la_rouleta_drop_lapsed_teams(p_booking_id);
  if exists (select 1 from public.la_rouleta_teams t
             where t.booking_id = p_booking_id and t.left_at is null and t.team_id = p_team_id)
     or exists (select 1 from public.booking_payment_shares s
                where s.booking_id = p_booking_id and s.profile_id = auth.uid()) then
    raise exception 'already_in_la_rouleta';
  end if;
  if public.la_rouleta_slots_taken(p_booking_id) >= 4 then
    raise exception 'la_rouleta_full';
  end if;
  select min(n) into v_slot from generate_series(1, 4) n
  where not exists (select 1 from public.la_rouleta_teams t where t.booking_id = p_booking_id and t.left_at is null and t.slot = n);

  insert into public.la_rouleta_teams (booking_id, slot, team_id, captain_id)
  values (p_booking_id, v_slot, p_team_id, auth.uid())
  returning * into v_team_row;
  v_share_id := public.la_rouleta_add_share(p_booking_id, v_team_row.id, auth.uid(), true);
  insert into public.booking_guarantees (booking_id, profile_id, amount_cents, hold_due_at)
  values (p_booking_id, auth.uid(), v_rouleta.team_cents,
          public.money_guarantee_hold_due_at(now(), public.la_rouleta_kickoff(v_booking)))
  on conflict (booking_id, profile_id) do update
    set status = 'awaiting_card', amount_cents = excluded.amount_cents, hold_due_at = excluded.hold_due_at,
        stripe_payment_method_id = null, stripe_payment_intent_id = null, next_attempt_at = null, attempts = 0
    where public.booking_guarantees.status = 'cancelled';

  return jsonb_build_object('booking_id', p_booking_id, 'share_id', v_share_id, 'slot', v_slot,
                            'team_cents', v_rouleta.team_cents, 'format_players', v_rouleta.format_players);
end;
$$;

-- A member of a team in the La Rouleta joins it. Before confirmation, up
-- to the team's roster_size; after it, only into a spot left empty since,
-- at that spot's fixed share.
create or replace function public.join_la_rouleta_player(p_booking_id uuid, p_team_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_rouleta public.la_rouleta_bookings;
  v_team_row public.la_rouleta_teams;
  v_open public.booking_payment_shares;
  v_share_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_booking_id;
  if v_booking.id is null or v_rouleta.booking_id is null then
    raise exception 'not_found';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if now() >= public.la_rouleta_kickoff(v_booking) then
    raise exception 'booking_started';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_premium) then
    raise exception 'premium_required';
  end if;
  if public.profile_has_debt(auth.uid()) then
    raise exception 'player_in_debt';
  end if;
  select * into v_team_row from public.la_rouleta_teams
  where booking_id = p_booking_id and team_id = p_team_id and left_at is null;
  if v_team_row.id is null then
    raise exception 'team_not_in_la_rouleta';
  end if;
  if not exists (select 1 from public.team_members tm where tm.team_id = p_team_id and tm.profile_id = auth.uid()) then
    raise exception 'not_team_member';
  end if;
  if exists (select 1 from public.booking_payment_shares s where s.booking_id = p_booking_id and s.profile_id = auth.uid()) then
    raise exception 'already_in_la_rouleta';
  end if;

  if v_rouleta.confirmed_at is null then
    if now() >= public.la_rouleta_deadline(v_booking) then
      raise exception 'signups_closed';
    end if;
    if (select count(*) from public.booking_payment_shares s
        where s.rouleta_team_id = v_team_row.id and s.status in ('pending', 'authorized', 'paid'))
       >= (select t.roster_size from public.teams t where t.id = p_team_id) then
      raise exception 'team_full';
    end if;
    v_share_id := public.la_rouleta_add_share(p_booking_id, v_team_row.id, auth.uid(), false);
    return jsonb_build_object('booking_id', p_booking_id, 'share_id', v_share_id, 'slot', v_team_row.slot);
  end if;

  -- After confirmation: the earliest spot of his team left empty.
  select s.* into v_open from public.booking_payment_shares s
  where s.rouleta_team_id = v_team_row.id and s.rouleta_split_cents is not null
    and s.status not in ('pending', 'authorized', 'paid')
    and not exists (select 1 from public.booking_payment_shares r
                    where r.replaces_share_id = s.id and r.status in ('pending', 'authorized', 'paid'))
  order by s.created_at, s.id
  limit 1;
  if v_open.id is null then
    raise exception 'no_free_spot';
  end if;
  insert into public.booking_payment_shares
    (booking_id, profile_id, amount_cents, pitch_cents, fee_cents, cash_cents, is_booker, status, rouleta_team_id,
     payment_method, rouleta_split_cents, replaces_share_id)
  values
    (p_booking_id, auth.uid(), v_open.rouleta_split_cents, v_open.rouleta_split_cents, 0, 0, false, 'pending',
     v_team_row.id, 'card', v_open.rouleta_split_cents, v_open.id)
  returning id into v_share_id;
  return jsonb_build_object('booking_id', p_booking_id, 'share_id', v_share_id, 'slot', v_team_row.slot,
                            'share_cents', v_open.rouleta_split_cents);
end;
$$;

-- ---- What P4b reads ------------------------------------------------------------------------

-- The La Rouleta's kickoff, deadline and status, its two pitches (pitch 1
-- holds the final, pitch 2 the third-place game) and its teams with their
-- captains and players. For anyone who can see the booking, a captain of
-- an invited team, or anyone when it is public.
create or replace function public.la_rouleta_detail(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_rouleta public.la_rouleta_bookings;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_booking_id;
  if v_booking.id is null or v_rouleta.booking_id is null then
    raise exception 'not_found';
  end if;
  if not (public.can_view_booking(p_booking_id)
          or v_rouleta.is_public
          or exists (select 1 from public.la_rouleta_invites i
                     join public.team_members tm on tm.team_id = i.team_id
                     where i.booking_id = p_booking_id and tm.profile_id = auth.uid())
          or exists (select 1 from public.la_rouleta_teams t
                     join public.team_members tm on tm.team_id = t.team_id
                     where t.booking_id = p_booking_id and t.left_at is null and tm.profile_id = auth.uid())) then
    raise exception 'not_found';
  end if;

  return jsonb_build_object(
    'booking_id', v_booking.id,
    'venue_id', v_booking.venue_id,
    'venue_name', (select name from public.venues where id = v_booking.venue_id),
    'day', v_booking.booking_day,
    'start_time', v_booking.start_time,
    'end_time', v_booking.end_time,
    'format', v_booking.format,
    'kickoff_at', public.la_rouleta_kickoff(v_booking),
    'signups_close_at', public.la_rouleta_deadline(v_booking),
    'status', case when v_booking.status = 'cancelled' then 'cancelled'
                   when v_rouleta.confirmed_at is not null then 'confirmed' else 'open' end,
    'confirmed', v_rouleta.confirmed_at is not null,
    'confirmed_at', v_rouleta.confirmed_at,
    'is_public', v_rouleta.is_public,
    'is_booker', v_booking.created_by = auth.uid(),
    'team_cents', v_rouleta.team_cents,
    'format_players', v_rouleta.format_players,
    'pitches', coalesce((
      select jsonb_agg(jsonb_build_object('number', n, 'pitch_id', p.id, 'name', p.name) order by n)
      from (select p.*, row_number() over (order by p.sort_order, p.name, p.id) as n
            from public.pitches p
            join public.booking_pitches bp on bp.pitch_id = p.id and bp.booking_id = v_booking.id) p), '[]'::jsonb),
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slot', t.slot, 'team_id', t.team_id, 'name', tm.name, 'captain_id', t.captain_id,
        'counted', t.counted_at is not null,
        'players', coalesce((
          select jsonb_agg(jsonb_build_object(
            'profile_id', s.profile_id,
            'name', nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
            'is_captain', s.profile_id = t.captain_id,
            'card_saved', s.card_saved_at is not null or s.status in ('authorized', 'paid'),
            'status', s.status,
            'share_cents', coalesce(s.rouleta_split_cents, s.pitch_cents + coalesce(s.fee_cents, 0)))
            order by s.profile_id = t.captain_id desc, s.created_at, s.id)
          from public.booking_payment_shares s
          join public.profiles pr on pr.id = s.profile_id
          where s.rouleta_team_id = t.id and s.status in ('pending', 'authorized', 'paid')), '[]'::jsonb))
        order by t.slot)
      from public.la_rouleta_teams t
      join public.teams tm on tm.id = t.team_id
      where t.booking_id = v_booking.id and t.left_at is null), '[]'::jsonb));
end;
$$;

-- Public La Rouleta with a free slot, for a captain looking for one (the
-- screen that lists them is a follow-up; P4a only builds this read).
create or replace function public.la_rouleta_open_list()
returns table (booking_id uuid, venue_id uuid, venue_name text, day date, start_time time, format text,
               team_cents integer, teams integer, signups_close_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.venue_id, v.name, b.booking_day, b.start_time, b.format, r.team_cents,
         public.la_rouleta_slots_taken(b.id), public.la_rouleta_deadline(b)
  from public.la_rouleta_bookings r
  join public.venue_bookings b on b.id = r.booking_id
  join public.venues v on v.id = b.venue_id
  where r.is_public and r.confirmed_at is null and b.status = 'confirmed'
    and now() < public.la_rouleta_deadline(b)
    and public.la_rouleta_slots_taken(b.id) < 4
  order by b.booking_day, b.start_time;
$$;

-- ---- The card is saved -------------------------------------------------------------------------

-- Stripe's webhook: a La Rouleta player's card is saved and checked
-- (share_card_saved, below, sends a La Rouleta share here). Nothing is
-- held: the hold job holds it 7 days before kickoff. A captain's card
-- makes his team count; the booker's confirms the booking (his 15 minutes).
create or replace function public.la_rouleta_card_saved(p_share_id uuid, p_setup_intent_id text, p_payment_method_id text,
                                                        p_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_team_row public.la_rouleta_teams;
  v_guarantee jsonb;
begin
  select * into v_booking from public.venue_bookings
  where id = (select booking_id from public.booking_payment_shares where id = p_share_id) for update;
  select * into v_share from public.booking_payment_shares
  where id = p_share_id and status = 'pending' and stripe_setup_intent_id = p_setup_intent_id
  for update;
  if v_share.id is null or v_share.card_saved_at is not null or v_booking.status = 'cancelled' then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if v_share.is_booker and v_booking.status = 'pending_payment'
     and p_at > public.booking_payment_window_ends_at(v_booking) then
    perform public.expire_unpaid_booking(v_booking.id);
    return jsonb_build_object('result', 'expired', 'booking_id', v_booking.id, 'share_id', v_share.id);
  end if;
  select * into v_team_row from public.la_rouleta_teams where id = v_share.rouleta_team_id;
  if v_team_row.left_at is not null then
    return jsonb_build_object('result', 'duplicate');
  end if;

  -- attach_share_setup set the card amount to 0 (nothing is charged now):
  -- the hold is the pitch part.
  update public.booking_payment_shares
  set card_saved_at = p_at, stripe_payment_method_id = p_payment_method_id,
      amount_cents = coalesce(pitch_cents, 0) + coalesce(fee_cents, 0)
  where id = v_share.id;
  if v_share.profile_id = v_team_row.captain_id then
    update public.la_rouleta_teams set counted_at = coalesce(counted_at, p_at) where id = v_team_row.id;
    -- His card is also his team's guarantee, held 72 hours before kickoff.
    v_guarantee := public.guarantee_card_saved(v_booking.id, v_share.profile_id, p_payment_method_id);
  end if;
  if v_share.is_booker and v_booking.status = 'pending_payment' then
    update public.venue_bookings set status = 'confirmed' where id = v_booking.id;
  end if;
  -- The webhook places the captain's guarantee hold at once when it's due.
  return jsonb_build_object('result', 'saved', 'share_id', v_share.id, 'setup_intent_id', p_setup_intent_id,
                            'guarantee_id', v_guarantee ->> 'guarantee_id',
                            'guarantee_due', coalesce((v_guarantee ->> 'guarantee_due')::boolean, false));
end;
$$;

-- ---- Holds, 7 days before kickoff --------------------------------------------------------------

-- Saved cards to hold now: from 7 days before kickoff until the deadline,
-- each due attempt (every 6 hours after a failure; Stripe errors back off).
create or replace function public.la_rouleta_holds_due(p_share_id uuid default null)
returns table (share_id uuid, booking_id uuid, profile_id uuid, amount_cents integer, stripe_customer_id text,
               stripe_payment_method_id text, attempts integer, api_errors integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.booking_id, s.profile_id, s.amount_cents, p.stripe_customer_id, s.stripe_payment_method_id,
         s.rouleta_hold_attempts, s.rouleta_api_errors
  from public.booking_payment_shares s
  join public.venue_bookings b on b.id = s.booking_id
  join public.la_rouleta_bookings r on r.booking_id = b.id
  join public.profiles p on p.id = s.profile_id
  where s.status = 'pending' and s.card_saved_at is not null and s.stripe_payment_method_id is not null
    and s.stripe_payment_intent_id is null
    and r.confirmed_at is null and b.status <> 'cancelled'
    and now() >= public.la_rouleta_kickoff(b) - public.rule_rouleta_hold_lead()
    and now() < public.la_rouleta_deadline(b)
    and coalesce(s.rouleta_next_attempt_at, '-infinity'::timestamptz) <= now()
    and (p_share_id is null or s.id = p_share_id)
  order by s.card_saved_at, s.id;
$$;

-- The hold is placed (run-payment-jobs, off-session, manual capture). Taken
-- at confirmation, never by the free-hour capture (no capture_due_at).
create or replace function public.la_rouleta_hold_placed(p_share_id uuid, p_intent_id text, p_amount_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
  v_rouleta public.la_rouleta_bookings;
begin
  select * into v_booking from public.venue_bookings
  where id = (select booking_id from public.booking_payment_shares where id = p_share_id) for update;
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  if v_share.id is null then
    raise exception 'share_not_found';
  end if;
  if v_share.status = 'authorized' and v_share.stripe_payment_intent_id = p_intent_id then
    return jsonb_build_object('result', 'duplicate');
  end if;
  perform public.record_money_movement(v_share.booking_id, v_share.id, null, 'hold', p_amount_cents, p_intent_id,
                                       p_intent_id, 'la_rouleta_hold');
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = v_booking.id;
  if v_booking.status = 'cancelled' or v_share.status <> 'pending' or v_rouleta.confirmed_at is not null
     or v_share.stripe_payment_intent_id is not null or p_amount_cents is distinct from v_share.amount_cents then
    return jsonb_build_object('result', 'release', 'booking_id', v_share.booking_id, 'share_id', v_share.id,
                              'reason', 'la_rouleta_hold_not_needed');
  end if;
  update public.booking_payment_shares
  set status = 'authorized', stripe_payment_intent_id = p_intent_id, held_at = now(), capture_method = 'manual',
      capture_due_at = null, rouleta_hold_attempts = rouleta_hold_attempts + 1, rouleta_api_errors = 0,
      rouleta_next_attempt_at = null, rouleta_last_error = null
  where id = p_share_id;
  return jsonb_build_object('result', 'held', 'share_id', p_share_id);
end;
$$;

-- The card refused the hold: tried again in 6 hours, the player told once.
create or replace function public.la_rouleta_hold_failed(p_share_id uuid, p_intent_id text, p_error text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
  v_venue text;
  v_notify boolean;
begin
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  if v_share.id is null or v_share.status <> 'pending' then
    return jsonb_build_object('result', 'ignored');
  end if;
  v_notify := v_share.rouleta_failure_notified_at is null;
  update public.booking_payment_shares
  set rouleta_hold_attempts = rouleta_hold_attempts + 1, rouleta_api_errors = 0,
      rouleta_next_attempt_at = now() + public.rule_guarantee_retry(), rouleta_last_error = p_error,
      rouleta_failure_notified_at = coalesce(rouleta_failure_notified_at, now())
  where id = p_share_id;
  if v_notify then
    select * into v_booking from public.venue_bookings where id = v_share.booking_id;
    select name into v_venue from public.venues where id = v_booking.venue_id;
    perform public.send_notification(v_share.profile_id, 'la_rouleta_hold_failed', jsonb_build_object(
      'title', 'Your card couldn''t be held',
      'body', format('We couldn''t hold %s for your La Rouleta at %s on %s at %s. Update your card, or your spot is released %s before kickoff.',
                     public.money_format_euros(v_share.amount_cents), v_venue, to_char(v_booking.booking_day, 'Dy FMDD Mon'),
                     to_char(v_booking.start_time, 'HH24:MI'), public.rule_duration_words(public.rule_rouleta_signup_close())),
      'bookingId', v_share.booking_id,
      -- N4c-1a: the values the words are built from.
      'words', 'values', 'amount_cents', v_share.amount_cents, 'venue', v_venue,
      'day', to_char(v_booking.booking_day, 'YYYY-MM-DD'), 'time', to_char(v_booking.start_time, 'HH24:MI'),
      'hours', extract(epoch from public.rule_rouleta_signup_close())::integer / 3600));
  end if;
  return jsonb_build_object('result', 'failed', 'notified', v_notify);
end;
$$;

-- Stripe didn't answer: the same attempt again after a back-off.
create or replace function public.la_rouleta_hold_errored(p_share_id uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.booking_payment_shares
  set rouleta_api_errors = rouleta_api_errors + 1, rouleta_last_error = p_error,
      rouleta_next_attempt_at = public.money_backoff_at(rouleta_api_errors + 1)
  where id = p_share_id and status = 'pending';
$$;

-- ---- 24 hours 30 minutes before kickoff: the warning --------------------------------------------

create or replace function public.la_rouleta_send_warnings()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_needed integer;
  v_profile uuid;
  v_venue text;
  v_count integer := 0;
begin
  for v_booking in
    select b.* from public.venue_bookings b
    join public.la_rouleta_bookings r on r.booking_id = b.id
    where b.status = 'confirmed' and r.warned_at is null and r.confirmed_at is null
      and now() >= public.la_rouleta_deadline(b) - public.rule_rouleta_warning()
      and now() < public.la_rouleta_deadline(b)
    for update of r skip locked
  loop
    perform public.la_rouleta_drop_lapsed_teams(v_booking.id);
    v_needed := 4 - public.la_rouleta_team_count(v_booking.id);
    if v_needed <= 0 then
      continue;
    end if;
    update public.la_rouleta_bookings set warned_at = now() where booking_id = v_booking.id;
    select name into v_venue from public.venues where id = v_booking.venue_id;
    for v_profile in
      select distinct s.profile_id from public.booking_payment_shares s
      join public.la_rouleta_teams t on t.id = s.rouleta_team_id and t.left_at is null
      where s.booking_id = v_booking.id and s.status in ('pending', 'authorized') and s.card_saved_at is not null
    loop
      perform public.send_notification(v_profile, 'la_rouleta_needs_teams', jsonb_build_object(
        'title', 'La Rouleta needs teams',
        'body', format('Your La Rouleta at %s on %s at %s still needs %s %s. Unless %s, it''s cancelled %s before kickoff and everyone gets everything back. A captain can cancel their team now and get everything back.',
                       v_venue, to_char(v_booking.booking_day, 'Dy FMDD Mon'), to_char(v_booking.start_time, 'HH24:MI'),
                       v_needed, case when v_needed = 1 then 'team' else 'teams' end,
                       case when v_needed = 1 then 'it joins' else 'they join' end,
                       public.rule_duration_words(public.rule_rouleta_signup_close())),
        'bookingId', v_booking.id,
        -- N4c-1a: the values the words are built from.
        'words', 'values', 'teams_needed', v_needed, 'venue', v_venue,
        'day', to_char(v_booking.booking_day, 'YYYY-MM-DD'), 'time', to_char(v_booking.start_time, 'HH24:MI'),
        'hours', extract(epoch from public.rule_rouleta_signup_close())::integer / 3600));
    end loop;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---- 24 hours before kickoff: confirmed or cancelled ---------------------------------------------

create or replace function public.la_rouleta_deadline_tick()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_count integer := 0;
begin
  for v_booking in
    select b.* from public.venue_bookings b
    join public.la_rouleta_bookings r on r.booking_id = b.id
    where b.status in ('confirmed', 'pending_payment') and r.confirmed_at is null and r.cancelled_at is null
      and now() >= public.la_rouleta_deadline(b)
    order by b.booking_day, b.start_time
    for update of b skip locked
  loop
    perform public.la_rouleta_drop_lapsed_teams(v_booking.id);
    if v_booking.status = 'pending_payment' or public.la_rouleta_team_count(v_booking.id) < 4 then
      perform public.la_rouleta_cancel_for_teams(v_booking);
    else
      perform public.la_rouleta_confirm(v_booking);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Fewer than 4 teams: cancelled, everything back. Holds are released by
-- run-payment-jobs (bookings_with_money_to_release, as any cancelled
-- booking); nothing was taken, and a €0.50 charge still due is cancelled.
create or replace function public.la_rouleta_cancel_for_teams(p_booking public.venue_bookings)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile uuid;
  v_venue text;
begin
  select name into v_venue from public.venues where id = p_booking.venue_id;
  -- Told before the shares close: everyone signed up.
  for v_profile in
    select distinct s.profile_id from public.booking_payment_shares s
    where s.booking_id = p_booking.id and s.status in ('pending', 'authorized') and s.card_saved_at is not null
  loop
    perform public.send_notification(v_profile, 'la_rouleta_cancelled', jsonb_build_object(
      'title', 'La Rouleta cancelled',
      'body', format('Your La Rouleta at %s on %s at %s didn''t get 4 teams, so it''s cancelled. You get everything back.',
                     v_venue, to_char(p_booking.booking_day, 'Dy FMDD Mon'), to_char(p_booking.start_time, 'HH24:MI')),
      'bookingId', p_booking.id,
      -- N4c-1a: the values the words are built from.
      'words', 'values', 'venue', v_venue,
      'day', to_char(p_booking.booking_day, 'YYYY-MM-DD'), 'time', to_char(p_booking.start_time, 'HH24:MI')));
  end loop;
  update public.la_rouleta_bookings set cancelled_at = now(), cancel_reason = 'not_enough_teams'
  where booking_id = p_booking.id;
  update public.booking_cancellation_fees set status = 'cancelled', next_attempt_at = null
  where booking_id = p_booking.id and status in ('pending', 'requires_action', 'failed');
  update public.booking_payment_shares set status = 'cancelled'
  where booking_id = p_booking.id and status = 'pending' and stripe_payment_intent_id is null;
  update public.booking_guarantees set status = 'cancelled', next_attempt_at = null
  where booking_id = p_booking.id and status <> 'cancelled' and stripe_payment_intent_id is null;
  update public.venue_bookings set status = 'cancelled' where id = p_booking.id;
end;
$$;

-- 4 teams: the split is fixed, each hold is taken for its share
-- (run-payment-jobs, la_rouleta_captures_due), and a player whose hold
-- never worked loses his spot (his captain is told).
create or replace function public.la_rouleta_confirm(p_booking public.venue_bookings)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rouleta public.la_rouleta_bookings;
  v_team_row public.la_rouleta_teams;
  v_share public.booking_payment_shares;
  v_players integer;
  v_per integer;
  v_left integer;
  v_carrier uuid;
  v_split integer;
  v_venue text;
  v_name text;
begin
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_booking.id for update;
  select name into v_venue from public.venues where id = p_booking.venue_id;
  -- Never signed up (no card saved): gone.
  update public.booking_payment_shares set status = 'cancelled'
  where booking_id = p_booking.id and status = 'pending' and card_saved_at is null;

  for v_team_row in
    select * from public.la_rouleta_teams where booking_id = p_booking.id and left_at is null order by slot
  loop
    select count(*) into v_players from public.booking_payment_shares s
    where s.rouleta_team_id = v_team_row.id and s.status in ('pending', 'authorized');
    if v_players = 0 then
      continue;
    end if;
    v_per := v_rouleta.team_cents / v_players;
    v_left := v_rouleta.team_cents % v_players;
    -- The leftover cents: the captain, or the first player who joined.
    select s.id into v_carrier from public.booking_payment_shares s
    where s.rouleta_team_id = v_team_row.id and s.status in ('pending', 'authorized')
    order by s.profile_id = v_team_row.captain_id desc, s.created_at, s.id
    limit 1;

    for v_share in
      select * from public.booking_payment_shares s
      where s.rouleta_team_id = v_team_row.id and s.status in ('pending', 'authorized')
      order by s.created_at, s.id
      for update
    loop
      v_split := v_per + case when v_share.id = v_carrier then v_left else 0 end;
      if v_share.status = 'authorized' then
        update public.booking_payment_shares
        set rouleta_split_cents = v_split, pitch_cents = v_split - coalesce(fee_cents, 0),
            amount_cents = least(v_split, amount_cents), rouleta_capture_due_at = now()
        where id = v_share.id;
      else
        -- No hold: the spot is released, nothing is taken; it can be filled
        -- at this share.
        update public.booking_payment_shares
        set rouleta_split_cents = v_split, pitch_cents = v_split - coalesce(fee_cents, 0), status = 'cancelled',
            rouleta_spot_released_at = now()
        where id = v_share.id;
        select nullif(trim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '') into v_name
        from public.profiles where id = v_share.profile_id;
        perform public.send_notification(v_team_row.captain_id, 'la_rouleta_spot_released', jsonb_build_object(
          'title', 'A La Rouleta spot is free',
          'body', format('%s''s card couldn''t be held, so their spot in your La Rouleta at %s on %s at %s is free. Invite a teammate to fill it.',
                         coalesce(v_name, 'A player'), v_venue, to_char(p_booking.booking_day, 'Dy FMDD Mon'),
                         to_char(p_booking.start_time, 'HH24:MI')),
          'bookingId', p_booking.id,
          -- N4c-1a: the values the words are built from.
          'words', 'values', 'name', coalesce(v_name, 'A player'), 'venue', v_venue,
          'day', to_char(p_booking.booking_day, 'YYYY-MM-DD'), 'time', to_char(p_booking.start_time, 'HH24:MI')));
      end if;
    end loop;
  end loop;
  update public.la_rouleta_bookings set confirmed_at = now() where booking_id = p_booking.id;
end;
$$;

-- Holds to take at confirmation, each for its fixed share (at most the hold).
create or replace function public.la_rouleta_captures_due()
returns table (share_id uuid, booking_id uuid, stripe_payment_intent_id text, amount_cents integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.booking_id, s.stripe_payment_intent_id, s.amount_cents
  from public.booking_payment_shares s
  join public.venue_bookings b on b.id = s.booking_id
  where s.status = 'authorized' and s.rouleta_capture_due_at <= now()
    and (s.capture_next_attempt_at is null or s.capture_next_attempt_at <= now())
    and s.stripe_payment_intent_id is not null
    and b.status <> 'cancelled'
  order by s.rouleta_capture_due_at, s.id;
$$;

-- ---- Cancelling ------------------------------------------------------------------------------

-- The window of a La Rouleta player's own cancel: the free hour runs from
-- saving his card (a player who fills a spot after confirmation: from
-- paying), the venue's cutoff as on any booking.
create or replace function public.la_rouleta_cancel_window(p_share public.booking_payment_shares, p_kickoff timestamptz,
                                                          p_at timestamptz)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cutoff interval := public.booking_refund_cutoff(p_share.booking_id);
  v_from timestamptz := coalesce(p_share.card_saved_at, p_share.held_at, p_share.paid_at);
begin
  if p_share.replaces_share_id is not null then
    return public.cancellation_window(p_share, p_kickoff, p_at);
  end if;
  if p_at > p_kickoff - v_cutoff then
    return 'late';
  end if;
  if v_from is not null and p_at < least(v_from + public.rule_capture_delay(), p_kickoff - v_cutoff) then
    return 'free';
  end if;
  return 'middle';
end;
$$;

-- One share's line in a La Rouleta cancel (the shape cancellation_plan_modes
-- gives). p_window: free / middle / late for the player's own share; other
-- (his captain cancels the team, others get everything); free_team (the
-- warning made the team's cancel free).
create or replace function public.la_rouleta_cancel_line(p_share public.booking_payment_shares, p_window text,
                                                        p_is_booker boolean, p_fee_cents integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_action text;
  v_paid integer := 0;
  v_kept integer := 0;
  v_refund integer := 0;
  v_capture boolean := false;
  v_held boolean := p_share.status = 'authorized';
  v_taken boolean := p_share.status = 'paid';
  v_value integer := case when p_share.status in ('authorized', 'paid') then p_share.amount_cents else 0 end;
begin
  if p_share.status = 'pending' then
    -- Nothing held or taken: nothing to move (a €0.50 is charged to the
    -- card, as the plan's fee, when this is window 2).
    v_action := 'none';
    v_value := 0;
  elsif p_window in ('free', 'free_team', 'other') then
    v_action := case when v_held then 'release' else 'refund' end;
    v_paid := case when v_taken then v_value else 0 end;
    v_refund := v_value;
  elsif p_window = 'middle' then
    if v_held then
      -- €0.50 from the hold, the rest released (a partial capture).
      v_action := 'keep';
      v_paid := least(p_fee_cents, v_value);
      v_kept := v_paid;
      v_value := v_paid;
      v_capture := true;
    else
      v_action := 'keep_and_refund';
      v_paid := v_value;
      v_kept := least(p_fee_cents, v_value);
      v_refund := v_value - v_kept;
    end if;
  else
    v_action := 'keep';
    v_paid := v_value;
    v_kept := v_value;
    v_capture := v_held;
  end if;
  return jsonb_build_object(
    'share_id', p_share.id, 'guarantee_id', null, 'profile_id', p_share.profile_id, 'is_booker', p_is_booker,
    'window', case when p_window = 'free_team' then 'free' else p_window end,
    'action', v_action, 'paid_cents', v_paid, 'fee_cents', 0, 'credit_used_cents', 0,
    'value_cents', v_value, 'kept_cents', v_kept, 'credit_cents', 0, 'refund_cents', v_refund,
    'needs_capture', v_capture, 'stripe_intent_id', p_share.stripe_payment_intent_id,
    'cash_cents', 0, 'cash_back_cents', 0, 'cash_credit_cents', 0, 'cash_kept_cents', 0);
end;
$$;

-- A La Rouleta cancel: a player's own spot, or a captain's whole team.
-- The same shape as cancellation_plan_modes (cancel_booking_internal_modes
-- carries it out). The booking itself stays: the other teams play on.
create or replace function public.la_rouleta_cancellation_plan(p_booking_id uuid, p_scope text, p_profile_id uuid,
                                                              p_at timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_rouleta public.la_rouleta_bookings;
  v_kickoff timestamptz;
  v_cutoff interval;
  v_own public.booking_payment_shares;
  v_share public.booking_payment_shares;
  v_team_row public.la_rouleta_teams;
  v_guarantee public.booking_guarantees;
  v_lines jsonb := '[]'::jsonb;
  v_window text;
  v_fee jsonb := null;
  v_unit integer;
  v_free_team boolean;
  v_late boolean;
  v_taken integer;
begin
  if p_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_booking_id;
  if v_booking.status = 'cancelled' then
    raise exception 'already_cancelled';
  end if;
  v_kickoff := public.la_rouleta_kickoff(v_booking);
  if p_at >= v_kickoff then
    raise exception 'booking_started';
  end if;
  v_cutoff := public.booking_refund_cutoff(p_booking_id);
  v_unit := v_booking.cancel_fee_cents;
  v_late := p_at > v_kickoff - v_cutoff;

  select * into v_own from public.booking_payment_shares
  where booking_id = p_booking_id and profile_id = p_profile_id and status in ('pending', 'authorized', 'paid');

  if p_scope = 'my_spot' then
    if v_own.id is null then
      raise exception 'not_in_booking';
    end if;
    v_window := public.la_rouleta_cancel_window(v_own, v_kickoff, p_at);
    v_lines := jsonb_build_array(public.la_rouleta_cancel_line(v_own, v_window, v_own.is_booker, v_unit));
    -- Window 2 with nothing held yet: €0.50 charged to his saved card.
    if v_window = 'middle' and v_own.status = 'pending' and v_own.card_saved_at is not null then
      v_fee := jsonb_build_object('profile_id', p_profile_id, 'players', 1, 'amount_cents', v_unit);
    end if;
  else
    select * into v_team_row from public.la_rouleta_teams
    where booking_id = p_booking_id and captain_id = p_profile_id and left_at is null;
    if v_team_row.id is null then
      raise exception 'not_your_booking';
    end if;
    -- Panos, 9 December: once confirmed, a captain can't cancel his whole
    -- team; each player can still cancel his own spot, and the captain's
    -- guarantee covers a spot nobody fills. The games go ahead with 4 teams.
    if v_rouleta.confirmed_at is not null then
      raise exception 'team_cancel_closed';
    end if;
    -- After the warning, before confirmation: free for the whole team.
    v_free_team := v_rouleta.warned_at is not null and v_rouleta.confirmed_at is null;
    v_taken := 0;
    for v_share in
      select * from public.booking_payment_shares s
      where s.rouleta_team_id = v_team_row.id and s.status in ('pending', 'authorized', 'paid')
      order by s.profile_id = p_profile_id desc, s.created_at, s.id
    loop
      if v_free_team then
        v_window := 'free_team';
      elsif v_share.profile_id = p_profile_id then
        v_window := public.la_rouleta_cancel_window(v_share, v_kickoff, p_at);
      elsif v_late then
        v_window := 'late';
      else
        v_window := 'other';
        if v_share.status = 'paid' then
          v_taken := v_taken + 1;
        end if;
      end if;
      v_lines := v_lines || jsonb_build_array(public.la_rouleta_cancel_line(v_share, v_window,
                                                                           v_share.profile_id = p_profile_id, v_unit));
      if v_share.profile_id = p_profile_id and v_window = 'middle' and v_share.status = 'pending'
         and v_share.card_saved_at is not null then
        v_taken := v_taken + 1;  -- his own €0.50, charged with the team's
      end if;
    end loop;
    -- As the booker's whole-team cancel: €0.50 for each other player whose
    -- payment was taken (and his own window-2 €0.50 when nothing was held).
    if v_taken > 0 then
      v_fee := jsonb_build_object('profile_id', p_profile_id, 'players', v_taken, 'amount_cents', v_unit * v_taken);
    end if;
    for v_guarantee in
      select * from public.booking_guarantees
      where booking_id = p_booking_id and profile_id = p_profile_id and status <> 'cancelled'
    loop
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'share_id', null, 'guarantee_id', v_guarantee.id, 'profile_id', v_guarantee.profile_id, 'is_booker', true,
        'window', null, 'action', 'release', 'paid_cents', 0, 'fee_cents', 0, 'credit_used_cents', 0,
        'value_cents', 0, 'kept_cents', 0, 'credit_cents', 0, 'refund_cents', 0, 'needs_capture', false,
        'stripe_intent_id', v_guarantee.stripe_payment_intent_id,
        'cash_cents', 0, 'cash_back_cents', 0, 'cash_credit_cents', 0));
    end loop;
  end if;

  return jsonb_build_object(
    'booking_id', p_booking_id,
    'scope', p_scope,
    'payment_mode', v_booking.payment_mode,
    'kickoff_at', v_kickoff,
    'refunds_stop_at', v_kickoff - v_cutoff,
    'cancels_booking', false,
    'side', null,
    'la_rouleta', true,
    'team_free', coalesce(v_free_team, false),
    'lines', v_lines,
    'booker_fee', v_fee,
    'quote', md5(jsonb_build_object('booking_id', p_booking_id, 'scope', p_scope, 'lines', v_lines,
                                    'booker_fee', v_fee)::text));
end;
$$;

-- A captain's team leaves (cancel_booking_internal_modes, whole team).
create or replace function public.la_rouleta_team_left(p_booking_id uuid, p_captain_id uuid, p_free boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.la_rouleta_teams set left_at = now(), left_free = p_free
  where booking_id = p_booking_id and captain_id = p_captain_id and left_at is null;
$$;

-- ---- Collection after the match: team by team -------------------------------------------------

-- What a team still owes after the match: each player's top-up when his
-- fixed share was more than his hold (a short team), and every spot left
-- empty after confirmation, less what the venue kept from it (a late
-- cancel keeps it all; window 2 and a released spot nothing). Covered by
-- its captain's guarantee as unpaid spots on "pay for myself".
create or replace function public.la_rouleta_start_collection(p_booking_id uuid, p_slot text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_team_row public.la_rouleta_teams;
  v_collection public.booking_collections;
  v_share public.booking_payment_shares;
  v_kept integer;
  v_gap integer;
  v_joined integer := 0;
  v_due integer := 0;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  select * into v_team_row from public.la_rouleta_teams
  where booking_id = p_booking_id and slot = p_slot::smallint and left_at is null;
  if v_team_row.id is null then
    raise exception 'side_not_found';
  end if;
  select * into v_collection from public.booking_collections where booking_id = p_booking_id and side = p_slot;
  if v_collection.id is not null then
    return public.collection_summary(v_collection);
  end if;
  if v_booking.status <> 'confirmed'
     or not exists (select 1 from public.la_rouleta_bookings r where r.booking_id = p_booking_id and r.confirmed_at is not null) then
    raise exception 'booking_not_confirmed';
  end if;
  if not public.collection_is_due(v_booking) then
    raise exception 'collection_not_due';
  end if;
  perform 1 from public.booking_payment_shares where booking_id = p_booking_id for update;

  insert into public.booking_collections (booking_id, venue_id, payment_mode, joined_players, pitch_due_cents, guarantee_id, side)
  values (p_booking_id, v_booking.venue_id, 'each_pays_responsible', 0, 0,
          (select g.id from public.booking_guarantees g
           where g.booking_id = p_booking_id and g.profile_id = v_team_row.captain_id and g.status <> 'cancelled'),
          p_slot)
  returning * into v_collection;

  for v_share in
    select * from public.booking_payment_shares s
    where s.rouleta_team_id = v_team_row.id and s.rouleta_split_cents is not null
    order by s.created_at, s.id
  loop
    if v_share.status = 'paid' then
      v_joined := v_joined + 1;
      v_due := v_due + v_share.rouleta_split_cents;
      if v_share.rouleta_split_cents > v_share.amount_cents then
        insert into public.booking_collection_items
          (collection_id, booking_id, share_id, profile_id, kind, amount_cents, pitch_cents, fee_cents, status, next_attempt_at)
        values (v_collection.id, p_booking_id, v_share.id, v_share.profile_id, 'top_up',
                v_share.rouleta_split_cents - v_share.amount_cents, v_share.rouleta_split_cents - v_share.amount_cents, 0,
                'pending', now());
      end if;
    elsif v_share.status in ('pending', 'authorized') then
      -- A filler who never paid: his spot is unpaid.
      v_joined := v_joined + 1;
      v_due := v_due + v_share.rouleta_split_cents;
      insert into public.booking_collection_items
        (collection_id, booking_id, share_id, profile_id, kind, amount_cents, pitch_cents, fee_cents, status)
      values (v_collection.id, p_booking_id, v_share.id, v_share.profile_id, 'unpaid_share',
              v_share.rouleta_split_cents, v_share.rouleta_split_cents, 0, 'unpaid');
    elsif not exists (select 1 from public.booking_payment_shares r
                      where r.replaces_share_id = v_share.id and r.status in ('pending', 'authorized', 'paid')) then
      -- A spot left empty: what the venue didn't keep from it.
      select coalesce(sum(l.venue_cents), 0)::integer into v_kept
      from public.money_ledger l where l.share_id = v_share.id;
      v_gap := v_share.rouleta_split_cents - greatest(v_kept, 0);
      v_due := v_due + v_share.rouleta_split_cents;
      if v_gap > 0 then
        insert into public.booking_collection_items
          (collection_id, booking_id, share_id, profile_id, kind, amount_cents, pitch_cents, fee_cents, status)
        values (v_collection.id, p_booking_id, v_share.id, v_share.profile_id, 'unpaid_share', v_gap, v_gap, 0, 'unpaid');
      end if;
    end if;
  end loop;

  update public.booking_collections set joined_players = v_joined, pitch_due_cents = v_due
  where id = v_collection.id
  returning * into v_collection;
  return public.collection_summary(v_collection);
end;
$$;

-- ---- Re-created from their latest definitions (La Rouleta lines marked) ----------------------

-- share_payment_plan
CREATE OR REPLACE FUNCTION public.share_payment_plan(p_share booking_payment_shares, p_profile_id uuid, p_method text, p_accept_non_refundable boolean, p_use_credit boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_amounts record;
  v_paid record;
  v_available integer;
  v_credit integer := 0;
  v_fee integer;
  v_credit_fee integer := 0;  -- R7a: the part of the fee paid from credit
  v_card integer;
  v_non_refundable boolean := false;
  v_needs_card boolean := false;
  v_customer text;
  v_hold boolean := p_share.gipedo_side is not null;
  v_side public.booking_sides;  -- B1b
  v_mode text;                  -- B1b: the share's way to pay (its side's, on a half pitch)
begin
  if p_share.id is null then
    raise exception 'share_not_found';
  end if;
  if p_share.profile_id is distinct from p_profile_id then
    raise exception 'not_your_share';
  end if;
  if p_share.status <> 'pending' then
    raise exception 'share_not_pending';
  end if;
  select * into v_booking from public.venue_bookings where id = p_share.booking_id;
  if public.venue_is_demo(v_booking.venue_id) then
    raise exception 'demo_not_available';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  select stripe_customer_id into v_customer from public.profiles where id = p_profile_id;

  if v_booking.payment_mode is null then
    if coalesce(p_use_credit, false) then
      raise exception 'credit_not_allowed_legacy';
    end if;
    return jsonb_build_object(
      'share_id', p_share.id, 'booking_id', p_share.booking_id, 'is_booker', p_share.is_booker,
      'payment_mode', null, 'status', p_share.status, 'payment_method', p_share.payment_method,
      'amount_cents', p_share.amount_cents, 'stripe_payment_intent_id', p_share.stripe_payment_intent_id,
      'stripe_customer_id', v_customer, 'needs_saved_card', false, 'credit_cents', 0, 'credit_fee_cents', 0);
  end if;

  if public.collection_is_due(v_booking)
     or exists (select 1 from public.booking_collections c where c.booking_id = v_booking.id) then
    raise exception 'collection_started';
  end if;
  if p_method = 'cash' and public.profile_has_debt(p_profile_id) then
    raise exception 'player_in_debt';
  end if;

  if p_share.is_booker and v_booking.status = 'pending_payment'
     and now() > public.booking_payment_window_ends_at(v_booking) then
    raise exception 'payment_window_closed';
  end if;

  -- La Rouleta (P4a): before confirmation, joining saves and checks the
  -- card and nothing is charged (the hold comes 7 days before kickoff,
  -- la_rouleta_holds_due); after it, a player filling a spot pays that
  -- spot's fixed share by card (below).
  if v_booking.booking_kind = 'la_rouleta' then
    if p_method is distinct from 'card' then
      raise exception 'card_only';
    end if;
    if (select r.confirmed_at from public.la_rouleta_bookings r where r.booking_id = v_booking.id) is null then
      if coalesce(p_use_credit, false) then
        raise exception 'credit_not_allowed';
      end if;
      if p_share.card_saved_at is not null then
        raise exception 'already_paid';
      end if;
      return jsonb_build_object(
        'share_id', p_share.id, 'booking_id', p_share.booking_id, 'is_booker', p_share.is_booker,
        'payment_mode', v_booking.payment_mode, 'status', p_share.status, 'payment_method', 'card',
        'amount_cents', 0, 'pitch_cents', p_share.pitch_cents, 'fee_cents', coalesce(p_share.fee_cents, 0),
        'cash_cents', 0, 'credit_cents', 0, 'credit_fee_cents', 0, 'capture_method', null, 'non_refundable', false,
        'stripe_payment_intent_id', p_share.stripe_payment_intent_id,
        'stripe_setup_intent_id', p_share.stripe_setup_intent_id,
        'stripe_customer_id', v_customer, 'needs_saved_card', true);
    end if;
  end if;

  if v_hold then
    if coalesce(p_use_credit, false) then
      raise exception 'credit_not_allowed';
    end if;
    -- Side B's captain's payment window (a Losers pay side B's other players have none).
    if p_share.gipedo_side = 'b' and now() > public.money_payment_window_ends_at(p_share.created_at)
       and (not v_booking.losers_pay
            or p_share.profile_id = (select s.captain_id from public.booking_sides s
                                     where s.booking_id = v_booking.id and s.side = 'b')) then
      raise exception 'payment_window_closed';
    end if;
  end if;

  -- B1b: on a half pitch a share comes from its side: the side's half, its
  -- players, its way to pay and its captain. Cash is whole pitch only.
  v_mode := v_booking.payment_mode;
  if v_booking.booking_kind = 'half' then
    if p_method = 'cash' then
      raise exception 'cash_whole_pitch_only';
    end if;
    select * into v_side from public.booking_sides where booking_id = v_booking.id and side = p_share.side;
    if v_side.booking_id is null then
      raise exception 'side_not_found';
    end if;
    v_mode := v_side.payment_mode;
    if v_booking.losers_pay and v_hold then
      -- B1d: a Losers pay hold.
      select x.pitch_cents, x.fee_cents, x.card_cents, 0 as cash_cents into v_amounts
      from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, v_side.payment_mode,
        p_share.profile_id = v_side.captain_id, exists (select 1 from public.profiles where id = p_profile_id and is_premium)) x;
    else
      select * into v_amounts from public.money_share(
        v_side.pitch_cents, v_side.players, v_side.payment_mode, p_share.profile_id = v_side.captain_id,
        exists (select 1 from public.profiles where id = p_profile_id and is_premium), p_method);
    end if;
  elsif v_booking.booking_kind = 'la_rouleta' then
    -- La Rouleta (P4a): the spot's fixed share (no fee on a Premium
    -- player's own spot).
    select p_share.pitch_cents as pitch_cents, coalesce(p_share.fee_cents, 0) as fee_cents,
           p_share.pitch_cents + coalesce(p_share.fee_cents, 0) as card_cents, 0 as cash_cents into v_amounts;
  else
    select * into v_amounts from public.money_share(
      v_booking.amount_cents, v_booking.capacity,
      case when v_hold then 'gipedo_pano' else v_booking.payment_mode end,
      p_share.is_booker or v_hold,
      exists (select 1 from public.profiles where id = p_profile_id and is_premium), p_method);
  end if;
  v_fee := v_amounts.fee_cents;
  v_card := v_amounts.card_cents;

  if coalesce(p_use_credit, false) then
    if p_method <> 'card' then
      raise exception 'credit_needs_card';
    end if;
    v_available := public.venue_credit_available_cents(p_profile_id, v_booking.venue_id)
      + coalesce((select sum(sp.amount_cents) from public.venue_credit_spends sp
                  join public.venue_credits c on c.id = sp.credit_id
                  where sp.share_id = p_share.id and sp.status = 'reserved' and c.expires_at > now()
                    and c.frozen_at is null), 0);  -- C1
    if v_available <= 0 then
      raise exception 'no_credit_at_venue';
    end if;
    select * into v_paid from public.money_credit_payment(v_amounts.pitch_cents, v_amounts.fee_cents, v_available);
    v_credit := v_paid.credit_cents;
    -- R7a: credit pays the pitch part first, the card pays the fee first.
    v_credit_fee := v_paid.credit_fee_cents;
    v_fee := v_paid.fee_cents - v_paid.credit_fee_cents;
    v_card := v_paid.card_cents;
  end if;

  v_non_refundable := public.money_is_non_refundable(now(), public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time), make_interval(hours => v_booking.refund_cutoff_hours));
  if v_non_refundable and not coalesce(p_accept_non_refundable, false) then
    raise exception 'non_refundable_not_accepted';
  end if;

  if v_card = 0 then
    if not (v_mode in ('each_pays_responsible', 'each_pays_own_spot') or v_credit > 0) then
      raise exception 'saved_card_required';
    end if;
    v_needs_card := true;
  end if;

  return jsonb_build_object(
    'share_id', p_share.id,
    'booking_id', p_share.booking_id,
    'is_booker', p_share.is_booker,
    'payment_mode', v_mode,
    'status', p_share.status,
    'payment_method', p_method,
    'amount_cents', v_card,
    'pitch_cents', v_amounts.pitch_cents,
    'fee_cents', v_fee,
    'cash_cents', v_amounts.cash_cents,
    'credit_cents', v_credit,
    'credit_fee_cents', v_credit_fee,
    'capture_method', case when v_non_refundable and not v_hold then 'immediate' else 'manual' end,
    'non_refundable', v_non_refundable,
    'stripe_payment_intent_id', p_share.stripe_payment_intent_id,
    'stripe_customer_id', v_customer,
    'needs_saved_card', v_needs_card
  );
end;
$function$;

-- share_card_saved
CREATE OR REPLACE FUNCTION public.share_card_saved(p_share_id uuid, p_setup_intent_id text, p_payment_method_id text, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
begin
  -- La Rouleta (P4a): before confirmation the card is only saved and
  -- checked; nothing is paid yet.
  if exists (select 1 from public.booking_payment_shares s
             join public.la_rouleta_bookings r on r.booking_id = s.booking_id
             where s.id = p_share_id and r.confirmed_at is null) then
    return public.la_rouleta_card_saved(p_share_id, p_setup_intent_id, p_payment_method_id, p_at);
  end if;
  select * into v_booking from public.venue_bookings
  where id = (select booking_id from public.booking_payment_shares where id = p_share_id) for update;
  select * into v_share from public.booking_payment_shares
  where id = p_share_id and status = 'pending' and amount_cents = 0 and stripe_setup_intent_id = p_setup_intent_id
  for update;
  if v_share.id is null then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if v_booking.status = 'cancelled' then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if v_share.is_booker and v_booking.status = 'pending_payment'
     and p_at > public.booking_payment_window_ends_at(v_booking) then
    perform public.expire_unpaid_booking(v_booking.id);
    return jsonb_build_object('result', 'expired', 'booking_id', v_booking.id, 'share_id', v_share.id);
  end if;

  if v_share.credit_cents > 0 and v_share.non_refundable_accepted_at is null
     and public.money_is_non_refundable(p_at, public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time), make_interval(hours => v_booking.refund_cutoff_hours)) then
    perform public.share_drop_credit(v_share.id, 'non_refundable_not_accepted');
    perform public.send_notification(v_share.profile_id, 'match_payment_due', jsonb_build_object(
      'title', 'Pay again to keep your spot',
      'body', 'Your game starts in less than ' || public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours)) || ', so it''s non-refundable. Your credit wasn''t used: '
              || 'accept the notice and pay again.',
      'bookingId', v_share.booking_id
    ));
    return jsonb_build_object('result', 'refused', 'reason', 'non_refundable_not_accepted', 'share_id', v_share.id);
  end if;

  update public.booking_payment_shares
  set status = 'paid', paid_at = p_at, stripe_payment_method_id = p_payment_method_id
  where id = v_share.id
  returning * into v_share;
  return jsonb_build_object('result', 'saved', 'share_id', v_share.id, 'setup_intent_id', p_setup_intent_id)
         || public.booker_share_settled(v_share, p_payment_method_id);
end;
$function$;

-- cancel_booking_internal_modes
CREATE OR REPLACE FUNCTION public.cancel_booking_internal_modes(p_booking_id uuid, p_scope text, p_profile_id uuid, p_expected_quote text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_venue_name text;
  v_plan jsonb;
  v_line jsonb;
  v_row public.booking_cancellation_lines;
  v_cancellation_id uuid;
  v_fee_id uuid;
  v_status text;
  v_work boolean;
  v_pm text;
  v_who text;
  v_body text;
  v_profile uuid;
  v_side_id uuid;                              -- B1c fix: the side this cancel ends
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  -- A walk-in or phone booking is never an app booking.
  if v_booking.booking_type = 'counter' then
    raise exception 'counter_booking';
  end if;
  if v_booking.id is not null and v_booking.payment_mode is null then
    return jsonb_build_object('legacy', true);
  end if;
  perform 1 from public.booking_payment_shares where booking_id = p_booking_id for update;
  perform 1 from public.booking_guarantees where booking_id = p_booking_id for update;
  perform 1 from public.booking_cancellation_lines where booking_id = p_booking_id and work = 'pending' for update;

  v_plan := public.cancellation_plan(p_booking_id, p_scope, p_profile_id, now());
  if p_expected_quote is null then
    raise exception 'quote_required';
  end if;
  if v_plan ->> 'quote' is distinct from p_expected_quote then
    raise exception 'quote_changed';
  end if;

  -- B1c fix: on a half pitch a captain's cancel is his side's (the plan's
  -- side, still in the game: the booking row is locked above, so it can't be
  -- relabelled in between). Each side cancels once; the booking once.
  if p_scope = 'whole_team' and v_plan ->> 'side' is not null then
    select id into v_side_id from public.booking_sides
    where booking_id = p_booking_id and side = v_plan ->> 'side' and left_at is null;
  end if;

  insert into public.booking_cancellations (booking_id, scope, cancelled_by, quote, plan, side_id)
  values (p_booking_id, p_scope, p_profile_id, v_plan ->> 'quote', v_plan, v_side_id)
  returning id into v_cancellation_id;

  for v_line in select * from jsonb_array_elements(v_plan -> 'lines') loop
    v_work := case v_line ->> 'action'
      when 'release' then v_line ->> 'stripe_intent_id' is not null
      when 'keep' then (v_line ->> 'needs_capture')::boolean
      when 'keep_and_credit' then (v_line ->> 'needs_capture')::boolean
      when 'refund_choice' then true
      -- P1a: a card refund (or a capture first), or credit going back.
      when 'keep_and_refund' then (v_line ->> 'needs_capture')::boolean or (v_line ->> 'refund_cents')::integer > 0
      when 'refund' then true
      else false end;

    if p_scope = 'venue' and v_line ->> 'share_id' is not null then
      update public.booking_cancellation_lines
      set work = 'done', outcome = 'superseded', done_at = now()
      where share_id = (v_line ->> 'share_id')::uuid and work = 'pending' and action in ('keep', 'keep_and_credit');
    end if;

    insert into public.booking_cancellation_lines (
      cancellation_id, booking_id, share_id, guarantee_id, profile_id, venue_id, is_booker, "window", action,
      paid_cents, fee_cents, credit_used_cents, value_cents, kept_cents, credit_cents, refund_cents, needs_capture,
      stripe_intent_id, reason, work, next_attempt_at, choose_by, cash_cents, cash_back_cents, cash_credit_cents, other_half_id,
      cash_kept_cents)
    values (
      v_cancellation_id, p_booking_id, (v_line ->> 'share_id')::uuid, (v_line ->> 'guarantee_id')::uuid,
      (v_line ->> 'profile_id')::uuid, v_booking.venue_id, (v_line ->> 'is_booker')::boolean, v_line ->> 'window',
      v_line ->> 'action', (v_line ->> 'paid_cents')::integer, (v_line ->> 'fee_cents')::integer,
      (v_line ->> 'credit_used_cents')::integer, (v_line ->> 'value_cents')::integer, (v_line ->> 'kept_cents')::integer,
      (v_line ->> 'credit_cents')::integer, (v_line ->> 'refund_cents')::integer, (v_line ->> 'needs_capture')::boolean,
      v_line ->> 'stripe_intent_id', p_scope || '_' || (v_line ->> 'action'),
      case when v_work then 'pending' else 'none' end,
      case when v_line ->> 'action' = 'refund_choice' then now() + public.rule_refund_choice()
           -- P1a: nothing waits for a choice; refunds are due at once.
           when v_line ->> 'action' in ('refund', 'keep_and_refund') then now()
           when v_work then now() + interval '2 minutes' end,
      case when v_line ->> 'action' = 'refund_choice' then now() + public.rule_refund_choice() end,
      coalesce((v_line ->> 'cash_cents')::integer, 0), coalesce((v_line ->> 'cash_back_cents')::integer, 0),
      coalesce((v_line ->> 'cash_credit_cents')::integer, 0), (v_line ->> 'other_half_id')::uuid,
      coalesce((v_line ->> 'cash_kept_cents')::integer, 0))
    returning * into v_row;

    if v_row.guarantee_id is not null then
      update public.booking_guarantees set status = 'cancelled', next_attempt_at = null where id = v_row.guarantee_id;
      continue;
    end if;

    -- P1a: keep_and_refund is a middle-window cancel, as keep_and_credit
    -- (partly kept, the rest given back); refund waits for its refund.
    v_status := case v_row.action
      when 'none' then 'cancelled' when 'release' then 'cancelled' when 'keep' then 'forfeited'
      when 'keep_and_credit' then 'credited' when 'refund_choice' then 'refund_due'
      when 'keep_and_refund' then 'credited' when 'refund' then 'refund_due' end;
    -- La Rouleta (P4a): €0.50 taken from a hold in window 2 is a middle-window
    -- cancel (the rest released), not a forfeited share.
    if v_booking.booking_kind = 'la_rouleta' and v_row.action = 'keep' and v_row."window" = 'middle' then
      v_status := 'credited';
    end if;
    update public.booking_payment_shares set status = v_status where id = v_row.share_id;
    if not v_row.needs_capture then
      -- P1a: under the new policy nothing becomes credit.
      if v_booking.no_credit_refunds then
        perform public.cancellation_settle_refund_line(v_row);
      else
        perform public.cancellation_issue_credit(v_row, p_scope);
      end if;
    end if;
    -- Ticked cash a card player would get back: the venue hands it back
    -- (once; a reversing cash_received row). P1a: only what isn't kept, and
    -- listed for its staff until they tick it as handed back.
    if v_row.cash_back_cents > 0 then
      if v_booking.no_credit_refunds then
        perform public.reverse_cash_received_part(v_row.share_id, v_row.cash_back_cents);
      else
        perform public.reverse_cash_received(v_row.share_id);
      end if;
      insert into public.venue_cash_hand_backs (venue_id, booking_id, share_id, profile_id, cancellation_line_id, reason,
                                               amount_cents)
      values (v_row.venue_id, v_row.booking_id, v_row.share_id, v_row.profile_id, v_row.id, 'cancelled', v_row.cash_back_cents)
      on conflict (share_id, reason) do nothing;
    end if;
  end loop;

  -- B1c: on a half pitch a captain's cancel ends his side; the booking goes
  -- only with its last side.
  if (v_plan ->> 'cancels_booking')::boolean then
    update public.venue_bookings set status = 'cancelled' where id = p_booking_id;
  elsif p_scope = 'whole_team' and v_booking.booking_kind = 'la_rouleta' then
    -- La Rouleta (P4a): the captain's team leaves; the other teams play on.
    perform public.la_rouleta_team_left(p_booking_id, p_profile_id, coalesce((v_plan ->> 'team_free')::boolean, false));
  elsif p_scope = 'whole_team' then
    perform public.booking_side_left(p_booking_id, p_profile_id);
  end if;

  if v_plan -> 'booker_fee' <> 'null'::jsonb then
    select coalesce(s.stripe_payment_method_id, g.stripe_payment_method_id) into v_pm
    from public.booking_payment_shares s
    left join public.booking_guarantees g on g.booking_id = s.booking_id and g.profile_id = s.profile_id
    where s.booking_id = p_booking_id and s.profile_id = (v_plan -> 'booker_fee' ->> 'profile_id')::uuid;
    insert into public.booking_cancellation_fees (cancellation_id, booking_id, profile_id, players, amount_cents,
      stripe_customer_id, stripe_payment_method_id, next_attempt_at, stop_at)
    values (v_cancellation_id, p_booking_id, (v_plan -> 'booker_fee' ->> 'profile_id')::uuid,
      (v_plan -> 'booker_fee' ->> 'players')::integer,
      (v_plan -> 'booker_fee' ->> 'amount_cents')::integer,
      (select stripe_customer_id from public.profiles where id = (v_plan -> 'booker_fee' ->> 'profile_id')::uuid), v_pm,
      now() + interval '2 minutes', (v_plan ->> 'kickoff_at')::timestamptz)
    returning id into v_fee_id;
  end if;

  select name into v_venue_name from public.venues where id = v_booking.venue_id;
  if p_scope = 'my_spot' then
    for v_profile in
      select distinct profile_id from public.booking_payment_shares
      where booking_id = p_booking_id and profile_id <> p_profile_id
        and status in ('pending', 'authorized', 'paid', 'covered')
        -- La Rouleta (P4a): his own team, whose captain can fill the spot.
        and (v_booking.booking_kind is distinct from 'la_rouleta'
             or rouleta_team_id = (select s.rouleta_team_id from public.booking_payment_shares s
                                   where s.booking_id = p_booking_id and s.profile_id = p_profile_id))
    loop
      perform public.send_notification(v_profile, 'booking_spot_released', jsonb_build_object(
        'title', 'A spot opened up',
        'body', format('A player dropped out of your game at %s on %s at %s. Invite someone to fill the spot.',
                       v_venue_name, to_char(v_booking.booking_day, 'FMDay DD Mon'), to_char(v_booking.start_time, 'HH24:MI')),
        'bookingId', p_booking_id
      ));
    end loop;
  else
    v_who := case when p_scope = 'venue' then v_venue_name
                  when v_booking.booking_kind in ('half', 'la_rouleta') then 'Your captain' else 'The booker' end;  -- La Rouleta (P4a)
    for v_row in
      select * from public.booking_cancellation_lines
      where cancellation_id = v_cancellation_id and share_id is not null and profile_id <> p_profile_id
    loop
      v_body := format('%s cancelled your game at %s on %s at %s. ', v_who, v_venue_name,
                       to_char(v_booking.booking_day, 'FMDay DD Mon'), to_char(v_booking.start_time, 'HH24:MI'))
        || case v_row.action
             when 'refund_choice' then format('You get %s back. Choose venue credit within ' || public.rule_duration_words(public.rule_refund_choice()) || ', or it goes back to your card.',
                                              public.money_format_euros(v_row.refund_cents))
             when 'release' then case when v_row.refund_cents > 0 then 'Your payment hold was released, so you won''t be charged.'
                                      else 'You weren''t charged.' end
             -- P1a: back at once, to the card (and the credit that paid), no choice.
             when 'refund' then public.cancellation_refund_words(v_row.paid_cents, v_row.credit_used_cents,
                                                                 v_row.cash_back_cents, v_venue_name)
             -- P1a: the booking's own cutoff.
             when 'keep' then 'It was cancelled less than '
                              || public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours))
                              || ' before kickoff, so no money goes back.'
             else 'You weren''t charged.'
           end;
      perform public.send_notification(v_row.profile_id, 'booking_cancelled', jsonb_build_object(
        'title', 'Game cancelled',
        'body', v_body,
        'bookingId', p_booking_id,
        'cancellationLineId', v_row.id,
        'action', v_row.action,
        'refundCents', v_row.refund_cents
      ));
    end loop;
  end if;

  return v_plan || jsonb_build_object('cancellation_id', v_cancellation_id, 'fee_id', v_fee_id);
end;
$function$;

-- cancellation_plan
create or replace function public.cancellation_plan(
  p_booking_id uuid,
  p_scope text,
  p_profile_id uuid,
  p_at timestamptz
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- B1d: Losers pay has its own ways out (losers_pay_leave, losers_pay_pull_out).
  if p_scope in ('my_spot', 'whole_team') and exists (
       select 1 from public.venue_bookings b where b.id = p_booking_id and b.losers_pay and b.status <> 'cancelled') then
    raise exception 'use_losers_pay_leave';
  end if;
  if p_scope in ('my_spot', 'whole_team') and exists (
       select 1 from public.venue_bookings b
       where b.id = p_booking_id and b.payment_mode = 'gipedo_pano' and b.status <> 'cancelled'
         and (b.created_by = p_profile_id
              or exists (select 1 from public.booking_payment_shares s
                         where s.booking_id = b.id and s.profile_id = p_profile_id and s.gipedo_side is not null
                           and s.status in ('pending', 'authorized'))))
  then
    raise exception 'use_gipedo_pull_out';
  end if;
  -- La Rouleta (P4a): a player's own spot or a captain's team, never the
  -- whole booking (the venue's cancel stays as it is).
  if p_scope in ('my_spot', 'whole_team') and exists (
       select 1 from public.venue_bookings b where b.id = p_booking_id and b.booking_kind = 'la_rouleta') then
    return public.la_rouleta_cancellation_plan(p_booking_id, p_scope, p_profile_id, p_at);
  end if;
  return public.cancellation_plan_modes(p_booking_id, p_scope, p_profile_id, p_at);
end;
$$;

-- collections_due
create or replace function public.collections_due()
returns table (booking_id uuid, collection_id uuid, side text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, null::uuid, null::text
  from public.venue_bookings b
  where b.payment_mode in ('each_pays_responsible', 'each_pays_own_spot')
    and b.booking_kind is distinct from 'half'
    and b.booking_kind is distinct from 'la_rouleta'  -- La Rouleta (P4a): team by team, below
    and b.status = 'confirmed'
    and b.booking_day <= (now() at time zone 'Asia/Nicosia')::date
    and public.collection_is_due(b)
    and not exists (select 1 from public.booking_collections c where c.booking_id = b.id)
  union all
  -- B1c: a half pitch, side by side.
  select b.id, null::uuid, s.side
  from public.venue_bookings b
  join public.booking_sides s on s.booking_id = b.id and s.left_at is null
  where b.booking_kind = 'half' and b.status = 'confirmed'
    and not b.losers_pay  -- B1d: Losers pay is settled from the result
    and s.payment_mode in ('each_pays_responsible', 'each_pays_own_spot')
    and public.collection_side_is_due(b, s.side)
    and not exists (select 1 from public.booking_collections c where c.booking_id = b.id and c.side = s.side)
  union all
  -- La Rouleta (P4a): each team still in it, once confirmed.
  select b.id, null::uuid, t.slot::text
  from public.venue_bookings b
  join public.la_rouleta_bookings r on r.booking_id = b.id and r.confirmed_at is not null
  join public.la_rouleta_teams t on t.booking_id = b.id and t.left_at is null
  where b.booking_kind = 'la_rouleta' and b.status = 'confirmed'
    and public.collection_is_due(b)
    and not exists (select 1 from public.booking_collections c where c.booking_id = b.id and c.side = t.slot::text)
  union all
  select c.booking_id, c.id, c.side
  from public.booking_collections c
  where c.status <> 'done' and coalesce(c.next_attempt_at, c.started_at) <= now();
$$;

-- start_collection
create or replace function public.start_collection(p_booking_id uuid, p_side text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_collection public.booking_collections;
  v_row record;
  v_pitch integer;
  v_joined integer := 0;
  v_due integer := 0;
  v_side public.booking_sides;  -- B1c: on a half pitch, the side being collected
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null then
    raise exception 'booking_not_found';
  end if;
  -- La Rouleta (P4a): collected team by team (p_side is the team's slot),
  -- each against its own captain's guarantee.
  if v_booking.booking_kind = 'la_rouleta' then
    if p_side is null then
      raise exception 'side_required';
    end if;
    return public.la_rouleta_start_collection(p_booking_id, p_side);
  end if;
  -- B1c: a half pitch is collected side by side, each side on its own way
  -- to pay and against its own captain's guarantee.
  if v_booking.booking_kind = 'half' then
    if p_side is null then
      raise exception 'side_required';
    end if;
    select * into v_side from public.booking_sides where booking_id = p_booking_id and side = p_side and left_at is null;
    if v_side.booking_id is null then
      raise exception 'side_not_found';
    end if;
  elsif p_side is not null then
    raise exception 'not_half_pitch';
  end if;
  select * into v_collection from public.booking_collections
  where booking_id = p_booking_id and side is not distinct from p_side;
  if v_collection.id is not null then
    return public.collection_summary(v_collection);
  end if;
  if coalesce(v_side.payment_mode, v_booking.payment_mode) is null
     or coalesce(v_side.payment_mode, v_booking.payment_mode) not in ('each_pays_responsible', 'each_pays_own_spot') then
    raise exception 'nothing_to_collect';
  end if;
  if v_booking.status <> 'confirmed' then
    raise exception 'booking_not_confirmed';
  end if;
  if not public.collection_side_is_due(v_booking, p_side) then
    raise exception 'collection_not_due';
  end if;
  perform 1 from public.booking_payment_shares where booking_id = p_booking_id for update;

  insert into public.booking_collections (booking_id, venue_id, payment_mode, joined_players, pitch_due_cents, guarantee_id, side)
  values (p_booking_id, v_booking.venue_id, coalesce(v_side.payment_mode, v_booking.payment_mode), 0, 0,
          (select g.id from public.booking_guarantees g
           where g.booking_id = p_booking_id and g.profile_id = coalesce(v_side.captain_id, v_booking.created_by)),
          p_side)
  returning * into v_collection;

  for v_row in select * from public.collection_amounts(p_booking_id) a
               where p_side is null
                  or exists (select 1 from public.booking_payment_shares sh where sh.id = a.share_id and sh.side = p_side) loop
    v_joined := v_joined + 1;
    v_due := v_due + v_row.due_pitch_cents;
    if v_row.share_status = 'pending' then
      -- Never paid: the pitch part (unless the venue ticked it as paid in
      -- cash) and the service fee.
      v_pitch := case when v_row.payment_method = 'cash' and v_row.cash_received then 0 else v_row.due_pitch_cents end;
      if v_pitch + v_row.fee_cents > 0 then
        insert into public.booking_collection_items
          (collection_id, booking_id, share_id, profile_id, kind, amount_cents, pitch_cents, fee_cents, status)
        values (v_collection.id, p_booking_id, v_row.share_id, v_row.profile_id, 'unpaid_share',
                v_pitch + v_row.fee_cents, v_pitch, v_row.fee_cents, 'unpaid');
      end if;
    elsif v_row.payment_method = 'cash' and not v_row.cash_received then
      -- The fee was paid by card; the pitch part is paid at the venue.
      if v_row.due_pitch_cents > 0 then
        insert into public.booking_collection_items
          (collection_id, booking_id, share_id, profile_id, kind, amount_cents, pitch_cents, fee_cents, status)
        values (v_collection.id, p_booking_id, v_row.share_id, v_row.profile_id, 'unpaid_cash',
                v_row.due_pitch_cents, v_row.due_pitch_cents, 0, 'unpaid');
      end if;
    elsif v_row.due_pitch_cents > v_row.paid_pitch_cents then
      -- A short game, or a switch to fewer players: the difference, charged
      -- to their saved card, no fee. Decided 16 November: a ticked cash
      -- player too, against the cash they paid.
      insert into public.booking_collection_items
        (collection_id, booking_id, share_id, profile_id, kind, amount_cents, pitch_cents, fee_cents, status, next_attempt_at)
      values (v_collection.id, p_booking_id, v_row.share_id, v_row.profile_id, 'top_up',
              v_row.due_pitch_cents - v_row.paid_pitch_cents, v_row.due_pitch_cents - v_row.paid_pitch_cents, 0,
              'pending', now());
    end if;
  end loop;

  -- Late cancellations whose card part never arrived: counted as kept
  -- toward the pitch price (collection_amounts), so collected here. Any
  -- credit that paid for the share was kept already; only the card part
  -- (its pitch money and fee) is owed.
  insert into public.booking_collection_items
    (collection_id, booking_id, share_id, profile_id, kind, amount_cents, pitch_cents, fee_cents, status)
  select v_collection.id, p_booking_id, s.id, s.profile_id, 'unpaid_share',
         s.amount_cents, s.amount_cents - least(coalesce(s.fee_cents, 0), s.amount_cents),
         least(coalesce(s.fee_cents, 0), s.amount_cents), 'unpaid'
  from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.status = 'forfeited' and s.amount_cents > 0
    and (p_side is null or s.side = p_side)
    and exists (select 1 from public.booking_cancellation_lines l
                where l.share_id = s.id and l.action = 'keep' and l.outcome = 'not_taken');

  update public.booking_collections set joined_players = v_joined, pitch_due_cents = v_due
  where id = v_collection.id
  returning * into v_collection;
  return public.collection_summary(v_collection);
end;
$$;

-- payout_ready_at
create or replace function public.payout_ready_at(p_booking public.venue_bookings)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_at timestamptz;
begin
  if p_booking.id is null or p_booking.booking_type <> 'user_booking' then
    return null;
  end if;
  if exists (select 1 from public.booking_payment_shares s
             where s.booking_id = p_booking.id and s.status in ('authorized', 'refund_due'))
     or exists (select 1 from public.booking_cancellation_lines l
                where l.booking_id = p_booking.id and l.work = 'pending') then
    return null;
  end if;

  if p_booking.status = 'cancelled' then
    select max(c.cancelled_at) into v_at from public.booking_cancellations c where c.booking_id = p_booking.id;
    return coalesce(v_at, p_booking.created_at);
  end if;
  if p_booking.status <> 'confirmed' then
    return null;
  end if;

  -- B1c: a half pitch is ready once the match's collection time has passed,
  -- every side paying for myself is collected, and any odd cent is recorded.
  if p_booking.booking_kind = 'half' then
    v_at := public.booking_ends_at(p_booking.booking_day, p_booking.end_time) + public.rule_collection_delay();
    if now() < v_at
       or exists (select 1 from public.booking_sides s
                  where s.booking_id = p_booking.id and s.left_at is null
                    and s.payment_mode in ('each_pays_responsible', 'each_pays_own_spot')
                    and not exists (select 1 from public.booking_collections c
                                    where c.booking_id = p_booking.id and c.side = s.side and c.status = 'done'))
       or (p_booking.amount_cents % 2 = 1
           and not exists (select 1 from public.money_ledger l
                           where l.booking_id = p_booking.id and l.kind = 'transfer' and l.reason = 'odd_cent_absorbed')) then
      return null;
    end if;
    return greatest(v_at, (select max(c.done_at) from public.booking_collections c where c.booking_id = p_booking.id));
  end if;

  -- La Rouleta (P4a): ready once every team still in it is collected.
  if p_booking.booking_kind = 'la_rouleta' then
    v_at := public.booking_ends_at(p_booking.booking_day, p_booking.end_time) + public.rule_collection_delay();
    if now() < v_at
       or exists (select 1 from public.la_rouleta_teams t
                  where t.booking_id = p_booking.id and t.left_at is null
                    and not exists (select 1 from public.booking_collections c
                                    where c.booking_id = p_booking.id and c.side = t.slot::text and c.status = 'done')) then
      return null;
    end if;
    return greatest(v_at, (select max(c.done_at) from public.booking_collections c where c.booking_id = p_booking.id));
  end if;

  if p_booking.payment_mode in ('each_pays_responsible', 'each_pays_own_spot') then
    select c.done_at into v_at from public.booking_collections c
    where c.booking_id = p_booking.id and c.status = 'done';
    return v_at;
  end if;

  if p_booking.payment_mode = 'gipedo_pano' then
    if not exists (select 1 from public.gipedo_settlements g where g.booking_id = p_booking.id)
       or exists (select 1 from public.gipedo_settlements g where g.booking_id = p_booking.id and g.status = 'due') then
      return null;
    end if;
    select max(g.done_at) into v_at from public.gipedo_settlements g where g.booking_id = p_booking.id;
    return greatest(v_at, public.booking_ends_at(p_booking.booking_day, p_booking.end_time));
  end if;

  v_at := public.booking_ends_at(p_booking.booking_day, p_booking.end_time) + public.rule_collection_delay();
  return case when now() >= v_at then v_at end;
end;
$$;

-- sync_booking_match
create or replace function public.sync_booking_match(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_attempts integer;
  v_error text;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  -- Nothing to do: gone, not a game, from before P4a, waiting for payment,
  -- or cancelled before it ever had a match.
  if v_booking.id is null
     or v_booking.booking_type <> 'user_booking'
     or v_booking.payment_mode is null
     -- La Rouleta (P4a): its games are made by P4b, not one match per booking.
     or v_booking.booking_kind = 'la_rouleta'
     or v_booking.status not in ('confirmed', 'cancelled')
     or (v_booking.status = 'cancelled'
         and not exists (select 1 from public.matches m where m.booking_id = p_booking_id))
     -- A void match never changes again: nothing left to sync or retry.
     or exists (select 1 from public.matches m where m.booking_id = p_booking_id and m.status = 'void') then
    delete from public.booking_match_syncs where booking_id = p_booking_id;
    return true;
  end if;

  begin
    perform public.create_match_for_booking(p_booking_id);
  exception when others then
    v_error := sqlerrm;
    insert into public.booking_match_syncs (booking_id, attempts, next_attempt_at, last_error)
    values (p_booking_id, 1, public.money_backoff_at(1), v_error)
    on conflict (booking_id) do update
      set attempts = public.booking_match_syncs.attempts + 1,
          next_attempt_at = public.money_backoff_at(public.booking_match_syncs.attempts + 1),
          last_error = excluded.last_error,
          updated_at = now()
    returning attempts into v_attempts;
    if v_attempts = 3 then
      insert into public.admin_alerts (kind, booking_id, details)
      values ('match_sync_failed', p_booking_id, jsonb_build_object('attempts', v_attempts, 'last_error', v_error));
    end if;
    return false;
  end;

  delete from public.booking_match_syncs where booking_id = p_booking_id;
  return true;
end;
$$;

-- collection_booker_debt
create or replace function public.collection_booker_debt(
  p_collection public.booking_collections,
  p_booking public.venue_bookings,
  p_amount_cents integer,
  p_venue_cents integer,
  p_from_status text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_debt_id uuid;
begin
  if p_amount_cents <= 0 then
    return null;
  end if;
  -- La Rouleta (P4a): the team's own captain, whose guarantee it was.
  v_debt_id := public.create_venue_debt(
    case when p_booking.booking_kind = 'la_rouleta'
         then coalesce((select l.captain_id from public.la_rouleta_teams l
                        where l.booking_id = p_booking.id and l.slot::text = p_collection.side and l.left_at is null),
                       p_booking.created_by)
         else p_booking.created_by end, 'venue', p_booking.venue_id, p_booking.id, p_amount_cents,
    p_venue_cents, p_amount_cents - p_venue_cents, 'guarantee_not_held', p_collection.id, null);
  update public.booking_collection_items set status = 'debt', debt_id = v_debt_id, done_at = now()
  where collection_id = p_collection.id and status = p_from_status;
  return v_debt_id;
end;
$$;

-- cancellation_fees_due
create or replace function public.cancellation_fees_due()
returns table (fee_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select f.id from public.booking_cancellation_fees f
  where f.status not in ('paid', 'cancelled')  -- La Rouleta (P4a): cancelled with it
    and f.next_attempt_at <= now() and now() < f.stop_at
  order by f.next_attempt_at;
$$;

-- cancellation_fees_to_debts
create or replace function public.cancellation_fees_to_debts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee public.booking_cancellation_fees;
  v_count integer := 0;
begin
  for v_fee in
    select f.* from public.booking_cancellation_fees f
    where f.status not in ('paid', 'cancelled') and now() >= f.stop_at  -- La Rouleta (P4a)
      and not exists (select 1 from public.venue_debts d where d.cancellation_fee_id = f.id)
    for update skip locked
  loop
    perform public.create_venue_debt(v_fee.profile_id, 'futty', null, v_fee.booking_id, v_fee.amount_cents, 0,
                                     v_fee.amount_cents, 'cancellation_fee', null, v_fee.id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---- Who may call what ----------------------------------------------------------------------

do $$
declare
  v_fn text;
begin
  -- The app's calls.
  foreach v_fn in array array[
    'public.la_rouleta_quote(uuid, date, time, text)',
    'public.book_la_rouleta(uuid, date, time, text, uuid, uuid[])',
    'public.join_la_rouleta_team(uuid, uuid)',
    'public.join_la_rouleta_player(uuid, uuid)',
    'public.invite_la_rouleta_teams(uuid, uuid[])',
    'public.make_la_rouleta_public(uuid)',
    'public.la_rouleta_detail(uuid)',
    'public.la_rouleta_open_list()'
  ] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
  -- Internal: the jobs, the webhook and the functions above.
  foreach v_fn in array array[
    'public.rule_rouleta_signup_close()',
    'public.rule_rouleta_warning()',
    'public.rule_rouleta_hold_lead()',
    'public.la_rouleta_kickoff(public.venue_bookings)',
    'public.la_rouleta_deadline(public.venue_bookings)',
    'public.la_rouleta_drop_lapsed_teams(uuid)',
    'public.la_rouleta_team_count(uuid)',
    'public.la_rouleta_slots_taken(uuid)',
    'public.la_rouleta_share_active(public.booking_payment_shares)',
    'public.la_rouleta_free_pairs(uuid, date, time, time, text)',
    'public.la_rouleta_slot_error(public.venues, date, time, text, boolean)',
    'public.la_rouleta_team_cents(uuid, date, time, text)',
    'public.la_rouleta_add_share(uuid, uuid, uuid, boolean)',
    'public.la_rouleta_card_saved(uuid, text, text, timestamptz)',
    'public.la_rouleta_holds_due(uuid)',
    'public.la_rouleta_hold_placed(uuid, text, integer)',
    'public.la_rouleta_hold_failed(uuid, text, text)',
    'public.la_rouleta_hold_errored(uuid, text)',
    'public.la_rouleta_send_warnings()',
    'public.la_rouleta_deadline_tick()',
    'public.la_rouleta_cancel_for_teams(public.venue_bookings)',
    'public.la_rouleta_confirm(public.venue_bookings)',
    'public.la_rouleta_captures_due()',
    'public.la_rouleta_cancel_window(public.booking_payment_shares, timestamptz, timestamptz)',
    'public.la_rouleta_cancel_line(public.booking_payment_shares, text, boolean, integer)',
    'public.la_rouleta_cancellation_plan(uuid, text, uuid, timestamptz)',
    'public.la_rouleta_team_left(uuid, uuid, boolean)',
    'public.la_rouleta_start_collection(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;
end;
$$;
