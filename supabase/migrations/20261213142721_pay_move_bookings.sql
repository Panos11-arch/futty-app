-- Refunds until kickoff, and moving a booking within its format
-- (docs/specs/13-payments-bookings.md, "Moving bookings, refunds until
-- kickoff and phone numbers (decided by Panos, 13 December)", sections 2, 3
-- and 5). Format changes (section 4) and phone numbers (section 1) are not
-- here.
--
-- 2. Refunds until kickoff:
--   * venues choose 0 (until kickoff), 6, 12 or 24 hours
--     (app_rules.refund_cutoff_choices); the default stays 12. A booking
--     keeps the cutoff it was made with (venue_bookings.refund_cutoff_hours,
--     stamped at booking, already 0..72).
--   * With 0 the existing windows do the rest: the free hour ends 60 minutes
--     after paying or at kickoff (money_capture_due_at), €0.50 per player is
--     kept until kickoff (cancellation_window), nothing back once the game
--     has started (cancellation_plan's booking_started), and no payment is
--     ever "inside the cutoff", so no non-refundable notice and no immediate
--     capture (money_is_non_refundable). What stays on app_rules' 6 hours
--     reads app_rules.refund_cutoff_hours, unchanged.
--
-- 3. Moving a booking (same format):
--   * booking_move_check (the dashboard asks first: ok, or a reason) and
--     booking_move, for staff of the booking's venue only. Reasons, in the
--     order they are checked (booking_move_refusal_at):
--       already_cancelled, not_movable (an owner block), la_rouleta,
--       losers_pay, league_game, tournament_game, booking_started,
--       invalid_time_range, slot_not_on_grid, outside_opening_hours,
--       slot_in_past, invalid_pitches, same_slot, same_format_only (worked
--       example H), venue_closed, slot_blocked, slot_taken,
--       duplicate_booking (the booker or team already has a booking starting
--       then at the venue), too_far_ahead.
--     booking_move raises the same reasons, plus not_authenticated,
--     not_found and not_venue_staff (which the check raises too).
--   * The target: the same venue, the same length, a pitch or combination
--     that takes the booking's format (6 v 6 on a 5-a-side pitch stays on
--     a 5-a-side pitch), open, inside opening hours, not blocked, free and
--     not in the past. The venue row is locked as book_slot locks it, and
--     booking_pitches' exclusion constraint stays the final guard.
--   * Everything follows the new time. Read live from the booking: the
--     refund windows (the booking's own cutoff from the new kickoff),
--     collection (2 hours after the new end), the match and its reminders
--     (booking_match_on_booking), the Live Activity. Stored, so moved here:
--     a held payment's capture time (the end of its free hour), pay_by, and
--     the booker's guarantee: re-planned for 3 days before the new kickoff;
--     a guarantee hold already placed is released (money_releases, worked
--     by run-payment-jobs) and placed again by the normal job when the new
--     kickoff is more than 3 days away or the hold would run out first
--     (Panos, 13 December: the guarantee never refuses a move).
--   * too_far_ahead: any other hold placed and not yet taken that would run
--     out before the money is taken at the new time: held_at + 6 days
--     (app_rules.card_hold_days) before the new end + 2 hours (Panos, 13
--     December).
--   * No money moves. The move is recorded in booking_moves (who, when,
--     from, to); the booking keeps its id, payments, players, invites and
--     chat. Every player on the booking and every invited player who hasn't
--     answered gets a booking_moved notification (the words and the push are
--     Anghelo's). A walk-in or phone booking moves freely, with no
--     notification.
--   * After a move any player except the booker can cancel for a full
--     refund, service fee included, until the new kickoff, as if the venue
--     cancelled their share (window 'venue': Stripe's fee comes from the
--     venue's next payout, cancellation_venue_payable). Only a player whose
--     share existed before the latest move (Panos, 13 December). On a half
--     pitch the other side's captain cancelling his side gets the whole side
--     back the same way, if the side joined before the latest move. The
--     booker keeps the normal rules.
--   * booking_move_notice: the player's screen, «Μετακινήθηκε από το γήπεδο
--     (ήταν 18:00)» until kickoff, and whether the caller may cancel for a
--     full refund.

-- ---- 2. Refunds until kickoff ------------------------------------------------

alter table public.app_rules drop constraint app_rules_refund_cutoff_choices_check;
alter table public.app_rules
  add constraint app_rules_refund_cutoff_choices_check
    check (cardinality(refund_cutoff_choices) between 1 and 10
           and 0 <= all (refund_cutoff_choices) and 72 >= all (refund_cutoff_choices));
alter table public.app_rules alter column refund_cutoff_choices set default '{0,6,12,24}';
update public.app_rules set refund_cutoff_choices = '{0,6,12,24}' where id;

comment on column public.app_rules.refund_cutoff_choices is
  'P1a; 13 December: the cutoffs a venue may choose, in hours before kickoff. 0 is "until kickoff".';

alter table public.venues drop constraint venues_refund_cutoff_hours_check;
alter table public.venues
  add constraint venues_refund_cutoff_hours_check check (refund_cutoff_hours between 0 and 72);
comment on column public.venues.refund_cutoff_hours is
  'P1a: when refunds stop for bookings made from now on, hours before kickoff (one of app_rules.refund_cutoff_choices; '
  '0 = until kickoff). Changed only through set_venue_refund_cutoff.';

-- How long a card hold is counted as lasting, for moves (Panos, 13 December).
alter table public.app_rules
  add column card_hold_days integer not null default 6 check (card_hold_days between 1 and 7);
comment on column public.app_rules.card_hold_days is
  '13 December: a placed card hold is counted as lasting this many days. A booking can''t be moved so far that a hold '
  'would run out before its money is taken (too_far_ahead).';

create or replace function public.rule_card_hold()
returns interval
language sql
stable
security definer
set search_path = ''
as $$ select make_interval(days => card_hold_days) from public.app_rules where id $$;

revoke all on function public.rule_card_hold() from public, anon, authenticated;
grant execute on function public.rule_card_hold() to service_role;

-- ---- 3. The history ---------------------------------------------------------------

create table public.booking_moves (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.venue_bookings (id) on delete cascade,
  moved_by uuid not null references auth.users (id),
  moved_at timestamptz not null default now(),
  -- The order of moves, also within one transaction (moved_at is its start).
  seq bigint generated always as identity,
  from_day date not null,
  from_start_time time not null,
  from_end_time time not null,
  from_pitch_ids uuid[] not null,
  to_day date not null,
  to_start_time time not null,
  to_end_time time not null,
  to_pitch_ids uuid[] not null
);

create index booking_moves_booking_idx on public.booking_moves (booking_id, seq desc);

comment on table public.booking_moves is
  '13 December: each time venue staff moved a booking (booking_move): who, when, from and to. Written only by booking_move.';

alter table public.booking_moves enable row level security;
revoke all on table public.booking_moves from public, anon, authenticated;
grant select on table public.booking_moves to authenticated;
grant all on table public.booking_moves to service_role;

-- The venue's staff and the people in the booking (can_view_booking covers both).
create policy "People in a booking and its venue read its moves" on public.booking_moves
  for select to authenticated
  using (public.can_view_booking(booking_id));

insert into public.notification_types (type, always_sent) values ('booking_moved', true)
on conflict (type) do nothing;

-- ---- 3. Checks ------------------------------------------------------------------

-- The end of a booking moved to p_start, the same length; null when it
-- would run past midnight.
create or replace function public.booking_move_end(p_booking public.venue_bookings, p_day date, p_start time)
returns time
language sql
immutable
set search_path = ''
as $$
  select case
           when p_day + p_start + (p_booking.end_time - p_booking.start_time) > p_day + interval '1 day' then null
           when p_day + p_start + (p_booking.end_time - p_booking.start_time) = p_day + interval '1 day' then time '24:00'
           else (p_day + p_start + (p_booking.end_time - p_booking.start_time))::time
         end;
$$;

revoke all on function public.booking_move_end(public.venue_bookings, date, time) from public, anon, authenticated;
grant execute on function public.booking_move_end(public.venue_bookings, date, time) to service_role;

-- Why p_booking can't move to p_day p_start on p_pitch_ids at p_now, or null.
create or replace function public.booking_move_refusal_at(p_booking public.venue_bookings, p_day date, p_start time,
                                                          p_pitch_ids uuid[], p_now timestamptz)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_end time;
  v_hours record;
  v_current uuid[];
  v_six boolean := p_booking.capacity = 12 and p_booking.format = '5-a-side';
  v_collect timestamptz;
begin
  if p_booking.status = 'cancelled' then
    return 'already_cancelled';
  end if;
  if p_booking.booking_type = 'owner_block' then
    return 'not_movable';
  end if;
  if p_booking.booking_kind = 'la_rouleta'
     or exists (select 1 from public.la_rouleta_bookings r where r.booking_id = p_booking.id) then
    return 'la_rouleta';
  end if;
  if p_booking.losers_pay or p_booking.payment_mode = 'gipedo_pano' then
    return 'losers_pay';
  end if;
  if exists (select 1 from public.matches m where m.booking_id = p_booking.id and m.league_fixture_id is not null) then
    return 'league_game';
  end if;
  if exists (select 1 from public.matches m where m.booking_id = p_booking.id and m.tournament_fixture_id is not null) then
    return 'tournament_game';
  end if;
  if p_now >= public.booking_kickoff_at(p_booking.booking_day, p_booking.start_time) then
    return 'booking_started';
  end if;

  if p_day is null or p_start is null then
    return 'invalid_time_range';
  end if;
  if extract(minute from p_start) not in (0, 30) or extract(second from p_start) <> 0 then
    return 'slot_not_on_grid';
  end if;
  v_end := public.booking_move_end(p_booking, p_day, p_start);
  if v_end is null then
    return 'outside_opening_hours';
  end if;
  if public.booking_kickoff_at(p_day, p_start) <= p_now then
    return 'slot_in_past';
  end if;

  -- The venue's own open pitches, each once.
  if p_pitch_ids is null or cardinality(p_pitch_ids) = 0 or array_position(p_pitch_ids, null) is not null
     or (select count(distinct x) from unnest(p_pitch_ids) x) <> cardinality(p_pitch_ids)
     or (select count(*) from public.pitches p
         where p.id = any (p_pitch_ids) and p.venue_id = p_booking.venue_id and p.is_open) <> cardinality(p_pitch_ids) then
    return 'invalid_pitches';
  end if;
  select coalesce(array_agg(bp.pitch_id), '{}') into v_current from public.booking_pitches bp where bp.booking_id = p_booking.id;
  if p_day = p_booking.booking_day and p_start = p_booking.start_time
     and p_pitch_ids @> v_current and p_pitch_ids <@ v_current then
    return 'same_slot';
  end if;

  -- The same format: a pitch that takes it (6 v 6 on a 5-a-side pitch stays
  -- on one), or the venue's combination for it.
  if not (
    (cardinality(p_pitch_ids) = 1 and exists (
       select 1 from public.pitches p
       where p.id = p_pitch_ids[1] and p_booking.format = any (p.formats) and (not v_six or p.size = '5-a-side')))
    or (not v_six and exists (
       select 1 from public.pitch_combinations c
       where c.venue_id = p_booking.venue_id and c.format = p_booking.format
         and c.pitch_ids @> p_pitch_ids and c.pitch_ids <@ p_pitch_ids))
  ) then
    return 'same_format_only';
  end if;

  select * into v_hours from public.venue_hours_on(p_booking.venue_id, p_day);
  if v_hours.closed then
    return 'venue_closed';
  end if;
  if v_hours.opens is null or p_start < v_hours.opens or v_end > v_hours.closes then
    return 'outside_opening_hours';
  end if;
  if public.slot_is_blocked(p_booking.venue_id, p_pitch_ids, p_day, p_start, v_end) then
    return 'slot_blocked';
  end if;
  if exists (
    select 1 from public.booking_pitches bp
    join public.venue_bookings o on o.id = bp.booking_id
    where bp.pitch_id = any (p_pitch_ids) and bp.booking_id <> p_booking.id and o.status <> 'cancelled'
      and bp.slot && public.booking_slot_range(p_day, p_start, v_end)
  ) then
    return 'slot_taken';
  end if;
  -- venue_bookings' unique keys: one booking per booker (and per team)
  -- starting at a time at a venue.
  if p_booking.booking_type <> 'counter' and exists (
    select 1 from public.venue_bookings o
    where o.venue_id = p_booking.venue_id and o.booking_day = p_day and o.start_time = p_start
      and o.id <> p_booking.id and o.status <> 'cancelled' and o.booking_type <> 'counter'
      and o.created_by = p_booking.created_by
  ) or (p_booking.team_id is not null and exists (
    select 1 from public.venue_bookings o
    where o.venue_id = p_booking.venue_id and o.booking_day = p_day and o.start_time = p_start
      and o.id <> p_booking.id and o.team_id = p_booking.team_id
  )) then
    return 'duplicate_booking';
  end if;

  -- A hold already placed and not yet taken that can't be placed again (the
  -- booker's guarantee can: booking_move re-plans it) must still be there
  -- when its money is taken at the new time.
  v_collect := public.booking_ends_at(p_day, v_end) + public.rule_collection_delay();
  if exists (
    select 1 from public.booking_payment_shares s
    where s.booking_id = p_booking.id and s.status = 'authorized' and s.stripe_payment_intent_id is not null
      and s.held_at is not null and s.held_at + public.rule_card_hold() < v_collect
  ) then
    return 'too_far_ahead';
  end if;
  return null;
end;
$$;

revoke all on function public.booking_move_refusal_at(public.venue_bookings, date, time, uuid[], timestamptz)
  from public, anon, authenticated;
grant execute on function public.booking_move_refusal_at(public.venue_bookings, date, time, uuid[], timestamptz) to service_role;

-- A booking's time and pitches, for the dashboard's sheet.
create or replace function public.booking_move_slot_json(p_day date, p_start time, p_end time, p_pitch_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('day', p_day, 'start_time', p_start, 'end_time', p_end,
                            'pitch_ids', to_jsonb(coalesce(p_pitch_ids, '{}')),
                            'pitches', public.pitch_choice_label(p_pitch_ids));
$$;

revoke all on function public.booking_move_slot_json(date, time, time, uuid[]) from public, anon, authenticated;
grant execute on function public.booking_move_slot_json(date, time, time, uuid[]) to service_role;

-- The dashboard asks before moving: ok, or the reason it can't.
create or replace function public.booking_move_check(p_booking_id uuid, p_day date, p_start time, p_pitch_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_reason text;
  v_current uuid[];
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  if not public.is_venue_staff(v_booking.venue_id) then
    raise exception 'not_venue_staff';
  end if;
  v_reason := public.booking_move_refusal_at(v_booking, p_day, p_start, p_pitch_ids, now());
  select array_agg(bp.pitch_id order by p.sort_order, p.name, p.id) into v_current
  from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id
  where bp.booking_id = p_booking_id;
  return jsonb_build_object(
    'ok', v_reason is null,
    'reason', v_reason,
    'booking_id', v_booking.id,
    'from', public.booking_move_slot_json(v_booking.booking_day, v_booking.start_time, v_booking.end_time, v_current),
    'to', public.booking_move_slot_json(p_day, p_start, public.booking_move_end(v_booking, p_day, p_start),
                                        array(select x from unnest(p_pitch_ids) x
                                              join public.pitches p on p.id = x and p.venue_id = v_booking.venue_id
                                              order by p.sort_order, p.name, p.id)));
end;
$$;

revoke all on function public.booking_move_check(uuid, date, time, uuid[]) from public, anon;
grant execute on function public.booking_move_check(uuid, date, time, uuid[]) to authenticated, service_role;

-- ---- 3. The move --------------------------------------------------------------------

create or replace function public.booking_move(p_booking_id uuid, p_day date, p_start time, p_pitch_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_reason text;
  v_end time;
  v_from uuid[];
  v_to uuid[];
  v_move public.booking_moves;
  v_kickoff timestamptz;
  v_collect timestamptz;
  v_guarantee public.booking_guarantees;
  v_due timestamptz;
  v_profile uuid;
  v_pitches text;
  v_was public.venue_bookings;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  -- Lock order: check the caller with a plain read first, then lock the
  -- venue (as book_slot does, so no booking can take the target meanwhile)
  -- and the booking with its money.
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  if not public.is_venue_staff(v_booking.venue_id) then
    raise exception 'not_venue_staff';
  end if;
  perform 1 from public.venues where id = v_booking.venue_id for update;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  perform 1 from public.booking_payment_shares where booking_id = p_booking_id for update;
  perform 1 from public.booking_guarantees where booking_id = p_booking_id for update;

  v_reason := public.booking_move_refusal_at(v_booking, p_day, p_start, p_pitch_ids, now());
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;
  v_was := v_booking;
  v_end := public.booking_move_end(v_booking, p_day, p_start);
  select coalesce(array_agg(bp.pitch_id order by p.sort_order, p.name, p.id), '{}') into v_from
  from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id where bp.booking_id = p_booking_id;
  v_to := array(select p.id from public.pitches p where p.id = any (p_pitch_ids) order by p.sort_order, p.name, p.id);

  insert into public.booking_moves (booking_id, moved_by, from_day, from_start_time, from_end_time, from_pitch_ids,
                                    to_day, to_start_time, to_end_time, to_pitch_ids)
  values (p_booking_id, auth.uid(), v_booking.booking_day, v_booking.start_time, v_booking.end_time, v_from,
          p_day, p_start, v_end, v_to)
  returning * into v_move;

  -- The pitches first, at the new time, then the booking (its trigger then
  -- finds them already there).
  delete from public.booking_pitches where booking_id = p_booking_id;
  begin
    insert into public.booking_pitches (booking_id, pitch_id, slot)
    select p_booking_id, unnest(v_to), public.booking_slot_range(p_day, p_start, v_end);
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;
  begin
    update public.venue_bookings
    set booking_day = p_day, start_time = p_start, end_time = v_end, pitches = cardinality(v_to)
    where id = p_booking_id
    returning * into v_booking;
  exception when unique_violation then
    raise exception 'duplicate_booking';
  end;

  v_kickoff := public.booking_kickoff_at(p_day, p_start);
  v_collect := public.booking_ends_at(p_day, v_end) + public.rule_collection_delay();

  -- A payment only held is taken at the end of its free hour, counted from
  -- the new kickoff's cutoff.
  update public.booking_payment_shares s
  set capture_due_at = public.money_capture_due_at(s.held_at, v_kickoff, make_interval(hours => v_booking.refund_cutoff_hours))
  where s.booking_id = p_booking_id and s.status = 'authorized' and s.held_at is not null
    and s.capture_method is distinct from 'immediate';
  -- An invited player pays before kickoff.
  update public.booking_payment_shares s
  set pay_by = least(s.pay_by, public.booking_invite_closes_at(v_booking))
  where s.booking_id = p_booking_id and s.status = 'pending' and s.pay_by is not null;

  -- The booker's guarantee: held 3 days before the new kickoff. A hold
  -- already placed stays when the new kickoff is within 3 days and the hold
  -- lasts until collection; otherwise it is released and placed again.
  for v_guarantee in
    select * from public.booking_guarantees
    where booking_id = p_booking_id and status in ('awaiting_card', 'scheduled', 'failed', 'held')
  loop
    v_due := public.money_guarantee_hold_due_at(v_booking.created_at, v_kickoff);
    if v_guarantee.status = 'held' then
      if v_kickoff > now() + public.rule_guarantee_hold_lead()
         or v_guarantee.held_at + public.rule_card_hold() < v_collect then
        if v_guarantee.stripe_payment_intent_id is not null
           and not exists (select 1 from public.money_releases r
                           where r.stripe_intent_id = v_guarantee.stripe_payment_intent_id and r.status = 'pending') then
          insert into public.money_releases (booking_id, guarantee_id, stripe_intent_id, reason)
          values (p_booking_id, v_guarantee.id, v_guarantee.stripe_payment_intent_id, 'booking_moved');
        end if;
        update public.booking_guarantees
        set status = 'scheduled', stripe_payment_intent_id = null, held_at = null,
            hold_due_at = v_due, next_attempt_at = v_due, last_error = null
        where id = v_guarantee.id;
      end if;
    elsif v_guarantee.status = 'failed' then
      update public.booking_guarantees
      set hold_due_at = v_due, next_attempt_at = greatest(coalesce(next_attempt_at, v_due), v_due)
      where id = v_guarantee.id;
    else
      update public.booking_guarantees
      set hold_due_at = v_due, next_attempt_at = case when status = 'scheduled' then v_due else next_attempt_at end
      where id = v_guarantee.id;
    end if;
  end loop;

  -- Everyone on an app booking, and everyone invited who hasn't answered.
  -- Anghelo writes the words and the push from the values.
  if v_booking.booking_type = 'user_booking' then
    v_pitches := public.pitch_choice_label(v_to);
    for v_profile in
      select v_booking.created_by
      union
      select s.profile_id from public.booking_payment_shares s
      where s.booking_id = p_booking_id and s.status in ('pending', 'authorized', 'paid', 'covered')
      union
      select sd.captain_id from public.booking_sides sd where sd.booking_id = p_booking_id and sd.left_at is null
      union
      select i.invited_profile_id from public.invites i
      where i.booking_id = p_booking_id and i.kind = 'booking' and i.status = 'pending'
    loop
      continue when v_profile is null;
      perform public.send_notification(v_profile, 'booking_moved', jsonb_build_object(
        'title', 'Your booking was moved',
        'body', format('Your booking was moved: %s, %s, %s', to_char(p_day, 'Dy FMDD Mon'), to_char(p_start, 'HH24:MI'),
                       v_pitches),
        'bookingId', p_booking_id,
        'venueId', v_booking.venue_id,
        'moveId', v_move.id,
        'words', 'values',
        'pitches', v_pitches,
        'was_fullday', to_char(v_was.booking_day, 'YYYY-MM-DD'),
        'was_time', to_char(v_was.start_time, 'HH24:MI'),
        'was_pitches', public.pitch_choice_label(v_from))
        || public.booking_label_values(v_booking));
    end loop;
  end if;

  return jsonb_build_object(
    'booking_id', p_booking_id,
    'move_id', v_move.id,
    'from', public.booking_move_slot_json(v_move.from_day, v_move.from_start_time, v_move.from_end_time, v_from),
    'to', public.booking_move_slot_json(p_day, p_start, v_end, v_to));
end;
$$;

revoke all on function public.booking_move(uuid, date, time, uuid[]) from public, anon;
grant execute on function public.booking_move(uuid, date, time, uuid[]) to authenticated, service_role;

-- ---- 3. A player who can't make the new time ------------------------------------

-- Whether this share (or, on a half pitch, this side its captain cancels)
-- gets everything back as if the venue cancelled it: the booking was moved
-- after it joined, and it isn't the booker's. Until kickoff:
-- cancellation_plan refuses after that anyway.
create or replace function public.booking_move_full_refund(p_booking public.venue_bookings,
                                                           p_share public.booking_payment_shares,
                                                           p_side public.booking_sides)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moved_at timestamptz;
begin
  select max(m.moved_at) into v_moved_at from public.booking_moves m where m.booking_id = p_booking.id;
  if v_moved_at is null then
    return false;
  end if;
  if p_side.id is not null then
    return p_side.captain_id is distinct from p_booking.created_by and p_side.created_at < v_moved_at;
  end if;
  if p_share.id is not null then
    return p_share.profile_id is distinct from p_booking.created_by and p_share.created_at < v_moved_at;
  end if;
  return false;
end;
$$;

revoke all on function public.booking_move_full_refund(public.venue_bookings, public.booking_payment_shares, public.booking_sides)
  from public, anon, authenticated;
grant execute on function public.booking_move_full_refund(public.venue_bookings, public.booking_payment_shares, public.booking_sides)
  to service_role;

-- The player's booking screen: moved by the venue (was 18:00), until
-- kickoff, and whether the caller may cancel for a full refund (and with
-- which scope: their spot, or on a half pitch their side).
create or replace function public.booking_move_notice(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_move public.booking_moves;
  v_share public.booking_payment_shares;
  v_side public.booking_sides;
  v_scope text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.can_view_booking(p_booking_id) then
    raise exception 'not_in_booking';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  select * into v_move from public.booking_moves where booking_id = p_booking_id order by seq desc limit 1;
  if v_move.id is null or v_booking.status = 'cancelled'
     or now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    return null;
  end if;
  select * into v_side from public.booking_sides
  where booking_id = p_booking_id and captain_id = auth.uid() and left_at is null order by side limit 1;
  select * into v_share from public.booking_payment_shares
  where booking_id = p_booking_id and profile_id = auth.uid() and status in ('pending', 'authorized', 'paid', 'covered');
  v_scope := case
    when v_booking.booking_kind = 'half' and v_side.id is not null and public.booking_move_full_refund(v_booking, null, v_side)
      then 'whole_team'
    when v_share.id is not null and (v_side.id is null or v_side.payment_mode <> 'pay_all')
         and public.booking_move_full_refund(v_booking, v_share, null)
      then 'my_spot'
  end;
  return jsonb_build_object(
    'moved_at', v_move.moved_at,
    'from_day', v_move.from_day,
    'from_start_time', v_move.from_start_time,
    'from_end_time', v_move.from_end_time,
    'from_pitches', public.pitch_choice_label(v_move.from_pitch_ids),
    'to_day', v_move.to_day,
    'to_start_time', v_move.to_start_time,
    'to_pitches', public.pitch_choice_label(v_move.to_pitch_ids),
    'full_refund', v_scope is not null,
    'full_refund_scope', v_scope);
end;
$$;

revoke all on function public.booking_move_notice(uuid) from public, anon;
grant execute on function public.booking_move_notice(uuid) to authenticated, service_role;

-- ---- 3. The full refund in the cancellation plan -------------------------------

-- cancellation_plan_modes: the latest definition (20261209160005_pay_late_
-- refunds_functions.sql) with the 13 December full refund after a move
-- (v_side_moved, v_full): such a share is planned exactly as the venue's
-- cancel plans it (window 'venue': released if only held, otherwise all of
-- it back, ticked cash handed back; cancellation_venue_payable then charges
-- Stripe's fee to the venue), and a side cancelled so pays no booker's fee.

create or replace function public.cancellation_plan_modes(p_booking_id uuid, p_scope text, p_profile_id uuid, p_at timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_kickoff timestamptz;
  v_own public.booking_payment_shares;
  v_share public.booking_payment_shares;
  v_guarantee public.booking_guarantees;
  v_late_team boolean;
  v_lines jsonb := '[]'::jsonb;
  v_has_money boolean;
  v_value integer;
  v_paid integer;
  v_card_taken boolean;
  v_window text;
  v_action text;
  v_kept integer;
  v_credit integer;
  v_refund integer;
  v_capture boolean;
  v_keep_unit integer;
  v_taken integer;
  v_fee jsonb := null;
  v_cash integer;
  v_cash_back integer;
  v_cash_credit integer;
  v_cash_share public.booking_payment_shares;
  v_cash_window text;
  v_switch_back integer;
  v_switch_new integer;
  v_card_left integer;
  v_credit_left integer;
  v_side public.booking_sides;                 -- B1c: on a half pitch, the side its captain cancels
  v_both boolean := false;                     -- B1c: he captains both sides (he paid the whole pitch)
  v_lone boolean := true;                      -- B1c: no other side left, so the booking goes
  v_team_players integer;                      -- B1c: the players a "pay for everyone" payment covered
  v_other public.booking_other_half_payments;  -- B1c: "Pay the whole pitch and play"
  v_captain_window text;
  v_new boolean;                               -- P1a: the booking is under the 7 December policy
  v_cutoff interval;                           -- P1a: the booking's own cutoff
  v_kept_card integer;                         -- P1a: the fee kept from the card part
  v_cash_kept integer;                         -- P1a: the fee kept from ticked cash
  v_side_moved boolean := false;               -- 13 December: his side joined before the venue moved the booking
  v_full boolean;                              -- 13 December: this share comes back as if the venue cancelled it
begin
  if p_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  if p_scope is null or p_scope not in ('my_spot', 'whole_team', 'venue') then
    raise exception 'invalid_scope';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  if v_booking.payment_mode is null then
    raise exception 'legacy_booking';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'already_cancelled';
  end if;
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  if p_at >= v_kickoff then
    raise exception 'booking_started';
  end if;

  -- B1c: on a half pitch each captain is the booker of his own half: his
  -- "whole team" is his side (both sides, once he paid the whole pitch).
  if v_booking.booking_kind = 'half' and p_scope = 'whole_team' then
    select * into v_side from public.booking_sides
    where booking_id = p_booking_id and captain_id = p_profile_id and left_at is null
    order by side limit 1;
    if v_side.booking_id is null then
      raise exception 'not_your_booking';
    end if;
    v_both := (select count(*) from public.booking_sides
               where booking_id = p_booking_id and captain_id = p_profile_id and left_at is null) = 2;
    v_lone := v_both or (select count(*) from public.booking_sides
                         where booking_id = p_booking_id and left_at is null) = 1;
  end if;
  if p_scope = 'whole_team' and v_booking.created_by is distinct from p_profile_id and v_side.booking_id is null then
    raise exception 'not_your_booking';
  end if;
  if p_scope = 'venue' and not exists (
    select 1 from public.venues where id = v_booking.venue_id and owner_profile_id = p_profile_id
  ) then
    raise exception 'not_your_venue';
  end if;
  if p_scope = 'my_spot' then
    select * into v_own from public.booking_payment_shares
    where booking_id = p_booking_id and profile_id = p_profile_id
      and status in ('pending', 'authorized', 'paid', 'covered');
    if v_own.id is null then
      raise exception 'not_in_booking';
    end if;
    if v_own.is_booker and v_booking.payment_mode = 'pay_all' then
      raise exception 'use_whole_team';
    end if;
    -- B1c: a captain whose side paid for everyone cancels his side.
    if v_booking.booking_kind = 'half' and exists (
         select 1 from public.booking_sides s
         where s.booking_id = p_booking_id and s.captain_id = p_profile_id and s.payment_mode = 'pay_all' and s.left_at is null) then
      raise exception 'use_whole_team';
    end if;
  end if;

  -- 13 December (spec 13, "Moving bookings ...", section 3): after the
  -- venue moved the booking, a player who can't make the new time (not the
  -- booker, and on the booking before the move: Panos, 13 December) gets
  -- his whole share back as if the venue cancelled it. On a half pitch the
  -- other side's captain cancelling his side gets the whole side back so.
  v_side_moved := p_scope = 'whole_team' and v_side.booking_id is not null
                  and public.booking_move_full_refund(v_booking, null, v_side);

  -- P1a: the booking's own cutoff and fee, and its policy.
  v_new := v_booking.no_credit_refunds;
  v_cutoff := make_interval(hours => v_booking.refund_cutoff_hours);
  v_late_team := p_at > v_kickoff - v_cutoff;
  v_keep_unit := v_booking.cancel_fee_cents;
  -- €1 for each player a "pay for everyone" payment covered: the booking's,
  -- or on a half pitch the captain's side's (B1c). One for a player's spot.
  v_team_players := case
    when v_side.booking_id is not null then case when v_side.payment_mode = 'pay_all' then v_side.players else 1 end
    when v_booking.booking_kind = 'half' then 1
    when v_booking.payment_mode = 'pay_all' then coalesce(v_booking.booked_capacity, v_booking.capacity)
    else 1 end;

  for v_share in
    select s.* from public.booking_payment_shares s
    where s.booking_id = p_booking_id
      and (s.status in ('pending', 'authorized', 'paid', 'covered')
           -- Q1: forfeited by a late cancellation of the player's own spot
           -- (not the €1 of a middle-window one).
           or (p_scope = 'venue' and s.status = 'forfeited'
               and exists (select 1 from public.booking_cancellation_lines l
                           where l.share_id = s.id and l."window" = 'late')))
      and (p_scope <> 'my_spot' or s.id = v_own.id)
      and (v_side.booking_id is null or v_both or s.side = v_side.side)
    order by s.is_booker desc, s.created_at, s.id
  loop
    v_full := p_scope = 'venue' or v_side_moved
              or (p_scope = 'my_spot' and public.booking_move_full_refund(v_booking, v_share, null));
    v_kept := 0;
    v_credit := 0;
    v_refund := 0;
    v_capture := false;
    v_window := null;
    -- P12: what a switch to more players already gave back is not the
    -- player's any more. Its credit came back to the credit that paid for
    -- the share first; the rest came out of the card part (or the cash).
    v_switch_back := case when v_share.switch_credit_issued_at is not null then v_share.switch_credit_back_cents else 0 end;
    v_switch_new := case when v_share.switch_credit_issued_at is not null
                         then v_share.switch_credit_cents - v_share.switch_credit_back_cents else 0 end;
    v_card_left := v_share.amount_cents - case when v_share.payment_method = 'card' then v_switch_new else 0 end;
    v_credit_left := v_share.credit_cents - v_switch_back;
    -- P1d: what a goodwill refund gave back (its cash went back as a
    -- reversing cash_received row, already out of the cash below).
    select v_card_left - coalesce(sum(r.card_back_cents), 0), v_credit_left - coalesce(sum(r.credit_back_cents), 0)
    into v_card_left, v_credit_left
    from public.late_share_refunds r where r.share_id = v_share.id;

    if v_share.status = 'forfeited' then
      v_card_taken := v_share.amount_cents > 0 and v_share.stripe_payment_intent_id is not null
        and exists (select 1 from public.money_ledger m
                    where m.kind = 'capture' and m.stripe_id = v_share.stripe_payment_intent_id);
      v_window := 'venue';
      if v_share.amount_cents > 0 and v_share.stripe_payment_intent_id is not null and not v_card_taken then
        -- The card part was never taken: whatever hold is left is released.
        v_paid := v_share.amount_cents;
        v_value := v_paid + v_credit_left;
        v_action := 'release';
      else
        v_paid := case when v_card_taken then v_card_left else 0 end;
        v_value := v_paid + v_credit_left;
        -- P1a: under the new policy back at once, with no choice.
        v_action := case when v_value = 0 then 'none' when v_new then 'refund' else 'refund_choice' end;
        if v_value = 0 then
          v_window := null;
        end if;
      end if;
      v_refund := v_value;
      v_has_money := v_value > 0;
    else
      v_has_money := v_share.status in ('authorized', 'paid') and v_share.amount_cents + v_share.credit_cents > 0;
      v_value := case when v_has_money then v_card_left + v_credit_left else 0 end;
      v_paid := case when v_has_money then v_card_left else 0 end;

      if not v_has_money then
        v_action := case when v_share.stripe_payment_intent_id is not null and v_share.status = 'pending'
                         then 'release' else 'none' end;
      elsif v_full then
        v_window := 'venue';
        v_action := case when v_share.status = 'authorized' then 'release' when v_new then 'refund' else 'refund_choice' end;
        v_refund := v_value;
      elsif p_scope = 'my_spot' or v_share.is_booker or v_share.profile_id = v_side.captain_id then
        v_window := public.cancellation_window(v_share, v_kickoff, p_at);
        if v_window = 'free' then
          v_action := 'release';
          v_refund := v_value;
        elsif v_window = 'middle' and v_new then
          -- P1a: the fee is kept from the card part first, then the credit;
          -- the rest of the card part goes back to the card, the rest of the
          -- credit to the credit it came from.
          v_kept := least(v_value, v_keep_unit * v_team_players);
          v_kept_card := least(v_kept, v_paid);
          v_refund := v_paid - v_kept_card;
          v_credit := v_credit_left - (v_kept - v_kept_card);
          v_action := case when v_refund + v_credit > 0 then 'keep_and_refund' else 'keep' end;
          v_capture := v_share.status = 'authorized';
        elsif v_window = 'middle' then
          v_kept := least(v_value, v_keep_unit * v_team_players);
          v_credit := v_value - v_kept;
          v_action := case when v_credit > 0 then 'keep_and_credit' else 'keep' end;
          v_capture := v_share.status = 'authorized';
        else
          v_action := 'keep';
          v_kept := v_value;
          v_capture := v_share.status = 'authorized';
        end if;
      else
        v_window := 'other';
        if v_late_team then
          v_action := 'keep';
          v_kept := v_value;
          v_capture := v_share.status = 'authorized';
        elsif v_share.status = 'authorized' then
          v_action := 'release';
          v_refund := v_value;
        else
          v_action := case when v_new then 'refund' else 'refund_choice' end;   -- P1a
          v_refund := v_value;
        end if;
      end if;
    end if;

    -- Ticked cash (decided 13 November, Dimitris; for Panos to confirm)
    -- follows the cancellation rules as if it had been paid by card, beside
    -- the card amounts above, which alone reach Stripe: it goes back where a
    -- card player gets money back (the venue cancelling, a cancel in the
    -- free hour, a whole-team cancel more than 6 hours before kickoff); in
    -- the middle window the €1 is kept over card and cash together and the
    -- rest of the cash becomes credit at the venue; a late cancel keeps it.
    v_cash := coalesce((select sum(m.venue_cents) from public.money_ledger m
                        where m.share_id = v_share.id and m.kind = 'cash_received'), 0)
              -- P1a: under the new policy the switch's cash went back as a
              -- reversing cash_received row, already in the sum.
              -- P2: after 7 v 7 -> 5 v 5 too, on any booking.
              - case when v_share.payment_method = 'cash' and not v_new and v_booking.booked_amount_cents is null
                     then v_switch_new else 0 end;
    v_cash_back := 0;
    v_cash_credit := 0;
    v_cash_kept := 0;
    if v_cash > 0 then
      if v_full then
        v_cash_back := v_cash;
      elsif p_scope = 'my_spot' or v_share.is_booker or v_share.profile_id = v_side.captain_id then
        -- The window a card player who paid then would be in; with nothing
        -- paid in the app, the cash is the payment.
        v_cash_share := v_share;
        if v_cash_share.held_at is null and v_cash_share.paid_at is null then
          v_cash_share.held_at := v_cash_share.cash_received_at;
          v_cash_share.capture_due_at := null;
        end if;
        v_cash_window := public.cancellation_window(v_cash_share, v_kickoff, p_at);
        if v_cash_window = 'free' then
          v_cash_back := v_cash;
        elsif v_cash_window = 'middle' and v_new then
          -- P1a (Panos, 7 December): the fee comes from the card first, then
          -- the cash; the venue owes Futty what it kept from the cash, and
          -- hands the rest back in cash.
          v_cash_kept := least(v_cash, greatest(least(v_value + v_cash, v_keep_unit * v_team_players) - v_kept, 0));
          v_cash_back := v_cash - v_cash_kept;
          if v_cash_back > 0 and v_action in ('keep', 'none') then
            v_action := 'keep_and_refund';
          end if;
        elsif v_cash_window = 'middle' then
          v_cash_credit := v_cash - (least(v_value + v_cash,
                                           v_keep_unit * v_team_players)
                                     - v_kept);
          if v_cash_credit > 0 and v_action in ('keep', 'none') then
            v_action := 'keep_and_credit';
          end if;
        end if;
        v_window := coalesce(v_window, v_cash_window);
      elsif not v_late_team then
        v_cash_back := v_cash;
      end if;
    end if;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'share_id', v_share.id,
      'guarantee_id', null,
      'profile_id', v_share.profile_id,
      'is_booker', v_share.is_booker,
      'window', v_window,
      'action', v_action,
      'paid_cents', v_paid,
      'fee_cents', case when v_paid > 0 then coalesce(v_share.fee_cents, 0) else 0 end,
      'credit_used_cents', case when v_has_money then v_credit_left else 0 end,
      'value_cents', v_value,
      'kept_cents', v_kept,
      'credit_cents', v_credit,
      'refund_cents', v_refund,
      'needs_capture', v_capture,
      'stripe_intent_id', v_share.stripe_payment_intent_id,
      'cash_cents', v_cash,
      'cash_back_cents', v_cash_back,
      'cash_credit_cents', v_cash_credit,
      'cash_kept_cents', v_cash_kept
    ));
  end loop;

  -- B1c: a booking can have a guarantee per captain; a captain cancelling
  -- his side releases his own.
  if p_scope <> 'my_spot' then
    for v_guarantee in
      select * from public.booking_guarantees
      where booking_id = p_booking_id and status <> 'cancelled'
        and (v_side.booking_id is null or profile_id = v_side.captain_id)
      order by created_at, id
    loop
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'share_id', null, 'guarantee_id', v_guarantee.id, 'profile_id', v_guarantee.profile_id, 'is_booker', true,
        'window', null, 'action', 'release', 'paid_cents', 0, 'fee_cents', 0, 'credit_used_cents', 0,
        'value_cents', 0, 'kept_cents', 0, 'credit_cents', 0, 'refund_cents', 0, 'needs_capture', false,
        'stripe_intent_id', v_guarantee.stripe_payment_intent_id,
        'cash_cents', 0, 'cash_back_cents', 0, 'cash_credit_cents', 0));
    end loop;
  end if;

  -- B1c: after "Pay the whole pitch and play", his two payments are one
  -- "pay for everyone" booking (decided 23 November): the other half
  -- follows his first payment's window, €1 for each of its players kept in
  -- the middle window and the rest credit at the venue.
  if v_side.booking_id is not null then
    select * into v_other from public.booking_other_half_payments
    where booking_id = p_booking_id and profile_id = p_profile_id and status = 'paid';
    if v_other.id is not null then
      select public.cancellation_window(s, v_kickoff, p_at) into v_captain_window
      from public.booking_payment_shares s where s.booking_id = p_booking_id and s.profile_id = p_profile_id;
      v_kept := case v_captain_window
        when 'free' then 0
        when 'middle' then least(v_other.amount_cents, v_keep_unit * (v_booking.capacity / 2))
        else v_other.amount_cents end;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'share_id', null, 'guarantee_id', null, 'other_half_id', v_other.id, 'profile_id', p_profile_id, 'is_booker', true,
        'window', v_captain_window,
        -- P1a: under the new policy the card gets it back, never credit.
        'action', case
          when v_captain_window = 'free' then case when v_new then 'refund' else 'refund_choice' end
          when v_captain_window = 'middle' and v_other.amount_cents > v_kept
            then case when v_new then 'keep_and_refund' else 'keep_and_credit' end
          else 'keep' end,
        'paid_cents', v_other.amount_cents, 'fee_cents', v_other.fee_cents, 'credit_used_cents', 0,
        'value_cents', v_other.amount_cents, 'kept_cents', v_kept,
        'credit_cents', case when v_captain_window = 'middle' and not v_new then v_other.amount_cents - v_kept else 0 end,
        'refund_cents', case when v_captain_window = 'free' then v_other.amount_cents
                             when v_captain_window = 'middle' and v_new then v_other.amount_cents - v_kept
                             else 0 end,
        'needs_capture', false, 'stripe_intent_id', v_other.stripe_payment_intent_id,
        'cash_cents', 0, 'cash_back_cents', 0, 'cash_credit_cents', 0, 'cash_kept_cents', 0));
    end if;
  end if;

  -- B1c: on a half pitch, his side's players and his own charge.
  if p_scope = 'whole_team' and coalesce(v_side.payment_mode, v_booking.payment_mode) <> 'pay_all' and not v_late_team
     and not v_side_moved then
    select count(*) into v_taken from public.booking_payment_shares
    where booking_id = p_booking_id and not is_booker and status = 'paid' and amount_cents > 0
      and (v_side.booking_id is null or (profile_id <> v_side.captain_id and (v_both or side = v_side.side)));
    if v_taken > 0 then
      v_fee := jsonb_build_object('profile_id', coalesce(v_side.captain_id, v_booking.created_by), 'players', v_taken,
                                  'amount_cents', v_keep_unit * v_taken);   -- P1a: the booking's fee
    end if;
  end if;

  return jsonb_build_object(
    'booking_id', p_booking_id,
    'scope', p_scope,
    'payment_mode', v_booking.payment_mode,
    'kickoff_at', v_kickoff,
    'refunds_stop_at', v_kickoff - v_cutoff,   -- P1a: the booking's cutoff
    'cancels_booking', p_scope <> 'my_spot' and v_lone,
    'side', v_side.side,
    'lines', v_lines,
    'booker_fee', v_fee,
    'quote', md5(jsonb_build_object('booking_id', p_booking_id, 'scope', p_scope, 'lines', v_lines,
                                    'booker_fee', v_fee)::text)
  );
end;
$$;

revoke all on function public.cancellation_plan_modes(uuid, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.cancellation_plan_modes(uuid, text, uuid, timestamptz) to service_role;
