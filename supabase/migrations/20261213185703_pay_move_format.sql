-- Moving a booking and changing its format (docs/specs/13-payments-bookings.md,
-- "Moving bookings, refunds until kickoff and phone numbers (decided by
-- Panos, 13 December)", sections 4 and 5; worked examples E, F and G).
-- Moving within a format is in 20261213142721_pay_move_bookings.sql and
-- 20261213170000_pay_booking_moved_padday.sql; this extends the same two
-- functions the dashboard calls, booking_move_check and booking_move, with an
-- optional p_format (null: the format the target takes, see
-- booking_move_target_format).
--
--   * Which bookings: a whole pitch the booker paid for everyone, by card:
--     his payment taken and no venue credit in it (Panos, 13 December), under
--     the 7 December cancellation rules. Once per booking, counting as its one
--     format switch (switched_at): a booking already switched can't change
--     format, and after a change the 5 v 5 <-> 6 v 6 switch says
--     already_switched. 5 v 5 <-> 6 v 6 on the same pitch stays the switch:
--     6 v 6 is the 5-a-side format, so moving it is a move within its format.
--   * New reasons, in the order booking_move_refusal_at checks them:
--       awaiting_payment         a format change is waiting for its difference
--                                (any move waits for it)
--       same_format_only         (worked example H) not a whole pitch the
--                                booker paid for everyone
--       old_cancellation_policy  a booking under the rules from before 7
--                                December (its cancel would give credit)
--       format_not_on_pitches    the target pitch or combination doesn't take
--                                the format asked for
--       already_switched         its one format switch is used
--       not_paid_by_card         the booker's payment isn't taken, or venue
--                                credit paid part of it
--       no_price                 the venue has no price for that format
--       price_difference         the new format's price goes the wrong way
--                                (a bigger format that costs no more, or a
--                                smaller one that costs more): the spec has no
--                                rule for it
--       remove_players_first     smaller: more players joined than it takes
--       slot_held                the target is held for another booking's
--                                format change
--   * The amounts are the server's (booking_move_format_amounts), from the
--     venue's prices: bigger, the pitch price difference plus the service fee
--     for each extra player (money_share, so a Premium booker's own spot stays
--     as it was): E €41.80; smaller, the pitch price difference back: G
--     €40.00. The venue's payout is the new price less €0.05 for each app
--     player (venue_app_fee_players: the new capacity).
--   * Bigger: booking_move only writes the charge (booking_format_moves,
--     status charging) and holds the target (slot_move_held, read by
--     slot_is_blocked, so nothing can book it); the booking stays where it
--     is. run-payment-jobs charges it off-session to the card the booker paid
--     with (move_format_charges_due), keyed on the booking and move ids. It
--     moves only when Stripe's verified webhook says it's paid
--     (booking_move_format_paid, ledger reason move_format_charge). On 3-D
--     Secure or a failed charge the booker is told once
--     (booking_move_pay_difference) and pays on /booking-payment
--     (my_share_payment.move_difference, the deadline from #517; the
--     pay-move-difference function). Unpaid after app_rules' payment window
--     (15 minutes): expired, the target released, nothing changes, and the
--     venue may try again (Panos, 13 December).
--   * Smaller: the booking moves at once; the pitch price difference goes
--     back to the booker's card by run-payment-jobs (move_format_refunds_due,
--     ledger reason move_format_refund); the service fee stays; the empty
--     spots go.
--   * Cancelling afterwards (Panos, 13 December): the booking's normal rules
--     on what was paid in total. After a bigger change the difference is a
--     second line (booking_cancellation_lines.move_charge_id) worked against
--     its own payment: what comes back is refunded from the original payment
--     first, then the difference; the difference has no free hour of its own;
--     in window 2 €0.50 is kept for each player paid for (booked_capacity);
--     the venue cancelling owes Stripe's fee on both payments. After a smaller
--     change what was given back is no longer the booker's.

-- ---- The format changes ---------------------------------------------------------

create table public.booking_format_moves (
  -- The move id: booking_moves.id once the booking moves, and in the
  -- idempotency keys of its Stripe calls.
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.venue_bookings (id) on delete cascade,
  -- The booker's share: the payment the difference is charged beside or
  -- refunded from.
  share_id uuid not null references public.booking_payment_shares (id) on delete cascade,
  requested_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  direction text not null check (direction in ('bigger', 'smaller')),
  from_format text not null,
  from_capacity integer not null,
  from_amount_cents integer not null,
  to_day date not null,
  to_start_time time not null,
  to_end_time time not null,
  to_pitch_ids uuid[] not null,
  to_format text not null,
  to_capacity integer not null check (to_capacity > 0),
  to_amount_cents integer not null check (to_amount_cents >= 0),
  -- Bigger: the charge; smaller: the refund.
  amount_cents integer not null check (amount_cents >= 0),
  -- Bigger: the service fee part of the charge (Futty's).
  fee_cents integer not null default 0 check (fee_cents >= 0 and fee_cents <= amount_cents),
  status text not null check (status in ('charging', 'awaiting_booker', 'moved', 'expired', 'refused',
                                         'refund_due', 'refunded')),
  pay_by timestamptz,
  stripe_payment_intent_id text,
  app_intent boolean not null default false,
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  last_error text,
  notified_at timestamptz,
  stripe_refund_id text,
  done_at timestamptz,
  constraint booking_format_moves_pay_by check ((direction = 'bigger') = (pay_by is not null))
);

create unique index booking_format_moves_one_open on public.booking_format_moves (booking_id)
  where status in ('charging', 'awaiting_booker');
create unique index booking_format_moves_once on public.booking_format_moves (booking_id)
  where status in ('moved', 'refund_due', 'refunded');
create index booking_format_moves_holds on public.booking_format_moves (to_day)
  where status in ('charging', 'awaiting_booker');

comment on table public.booking_format_moves is
  '13 December (spec 13, moving bookings, section 4): a move that changes a booking''s format, with the difference charged '
  'or refunded. Written only by booking_move and the payment jobs.';

alter table public.booking_format_moves enable row level security;
revoke all on table public.booking_format_moves from public, anon, authenticated;
-- The dashboard («Αναμονή πληρωμής») and the booker read it; never its Stripe ids.
grant select (id, booking_id, created_at, direction, from_format, from_capacity, from_amount_cents, to_day, to_start_time,
              to_end_time, to_pitch_ids, to_format, to_capacity, to_amount_cents, amount_cents, status, pay_by, done_at)
  on public.booking_format_moves to authenticated;
grant all on table public.booking_format_moves to service_role;

create policy "People in a booking and its venue read its format changes" on public.booking_format_moves
  for select to authenticated
  using (public.can_view_booking(booking_id));

insert into public.notification_types (type, always_sent) values ('booking_move_pay_difference', true)
on conflict (type) do nothing;

-- A cancellation line for the difference a bigger format change charged.
alter table public.booking_cancellation_lines
  add column move_charge_id uuid references public.booking_format_moves (id) on delete cascade;
alter table public.booking_cancellation_lines drop constraint booking_cancellation_lines_one_target;
alter table public.booking_cancellation_lines add constraint booking_cancellation_lines_one_target
  check (num_nonnulls(share_id, guarantee_id, other_half_id, move_charge_id) = 1);

-- ---- The hold ---------------------------------------------------------------------

-- Is any of p_pitch_ids held at p_day p_start-p_end for a format change
-- waiting for its difference (not p_except_booking's own)?
create or replace function public.slot_move_held(p_venue_id uuid, p_pitch_ids uuid[], p_day date, p_start time,
                                                 p_end time, p_except_booking uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.booking_format_moves m
    join public.venue_bookings b on b.id = m.booking_id
    where b.venue_id = p_venue_id
      and m.status in ('charging', 'awaiting_booker')
      and m.booking_id is distinct from p_except_booking
      and m.to_day = p_day
      and m.to_pitch_ids && p_pitch_ids
      and public.booking_slot_range(m.to_day, m.to_start_time, m.to_end_time)
          && public.booking_slot_range(p_day, p_start, p_end)
  );
$$;

revoke all on function public.slot_move_held(uuid, uuid[], date, time, time, uuid) from public, anon, authenticated;
grant execute on function public.slot_move_held(uuid, uuid[], date, time, time, uuid) to service_role;

-- As in 20261109010001_pay_venue_model_booking.sql, and a slot held for a
-- format change counts as blocked, so book_slot, the free-slot search and
-- every other booking path leave it alone.
create or replace function public.slot_is_blocked(p_venue_id uuid, p_pitch_ids uuid[], p_day date, p_start time, p_end time)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.venue_blocks b
    where b.venue_id = p_venue_id
      and b.block_day = p_day
      and (b.pitch_id is null or b.pitch_id = any (p_pitch_ids))
      and (b.starts_at is null or (b.starts_at < p_end and b.ends_at > p_start))
  ) or public.slot_move_held(p_venue_id, p_pitch_ids, p_day, p_start, p_end, null);
$$;

-- ---- The format and the amounts ---------------------------------------------------

-- The format a move to p_pitch_ids gives the booking: p_format when the
-- dashboard names one; otherwise its own when the target takes it, else the
-- combination's, else the pitch's size.
create or replace function public.booking_move_target_format(p_booking public.venue_bookings, p_pitch_ids uuid[],
                                                             p_format text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    p_format,
    case
      when cardinality(p_pitch_ids) = 1 and exists (
             select 1 from public.pitches p where p.id = p_pitch_ids[1] and p_booking.format = any (p.formats))
        then p_booking.format
      when exists (
             select 1 from public.pitch_combinations c
             where c.venue_id = p_booking.venue_id and c.format = p_booking.format
               and c.pitch_ids @> p_pitch_ids and c.pitch_ids <@ p_pitch_ids)
        then p_booking.format
    end,
    (select c.format from public.pitch_combinations c
     where c.venue_id = p_booking.venue_id and c.pitch_ids @> p_pitch_ids and c.pitch_ids <@ p_pitch_ids
     order by public.format_player_count(c.format), c.id limit 1),
    (select p.size from public.pitches p where cardinality(p_pitch_ids) = 1 and p.id = p_pitch_ids[1]),
    p_booking.format);
$$;

revoke all on function public.booking_move_target_format(public.venue_bookings, uuid[], text) from public, anon, authenticated;
grant execute on function public.booking_move_target_format(public.venue_bookings, uuid[], text) to service_role;

-- What changing p_booking to p_to_format at p_day p_start-p_end costs, from
-- the venue's prices; null without a price. Bigger: the pitch price
-- difference plus the service fee for each extra player (E: €40.00 + 4 ×
-- €0.45 = €41.80). Smaller: the pitch price difference back (G: €40.00);
-- the fee stays. The venue gets the new price less its fee for each app
-- player (a booking paid for everyone: all of them).
create or replace function public.booking_move_format_amounts(p_booking public.venue_bookings,
                                                              p_share public.booking_payment_shares,
                                                              p_to_format text, p_day date, p_start time, p_end time)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_price integer := public.slot_price_cents(p_booking.venue_id, p_day, p_start, p_end, p_to_format);
  v_capacity integer := public.format_player_count(p_to_format) * 2;
  v_premium boolean := exists (select 1 from public.profiles where id = p_share.profile_id and is_premium);
  v_old_fee integer;
  v_new_fee integer;
  v_bigger boolean;
  v_charge integer := 0;
  v_fee integer := 0;
  v_refund integer := 0;
begin
  if v_price is null or p_share.id is null then
    return null;
  end if;
  v_bigger := v_capacity > p_booking.capacity;
  if v_bigger then
    v_old_fee := (public.money_share(p_booking.amount_cents, p_booking.capacity, 'pay_all', true, v_premium, 'card')).fee_cents;
    v_new_fee := (public.money_share(v_price, v_capacity, 'pay_all', true, v_premium, 'card')).fee_cents;
    v_fee := v_new_fee - v_old_fee;
    v_charge := v_price - p_booking.amount_cents + v_fee;
  else
    v_refund := p_booking.amount_cents - v_price;
  end if;
  return jsonb_build_object(
    'direction', case when v_bigger then 'bigger' else 'smaller' end,
    'from_format', p_booking.format,
    'to_format', p_to_format,
    'from_capacity', p_booking.capacity,
    'to_capacity', v_capacity,
    'old_price_cents', p_booking.amount_cents,
    'new_price_cents', v_price,
    'price_difference_cents', abs(v_price - p_booking.amount_cents),
    'extra_players', greatest(v_capacity - p_booking.capacity, 0),
    'fee_per_player_cents', (public.app_rules_now()).fee_pay_all_cents,
    'charge_cents', v_charge,
    'fee_cents', v_fee,
    'refund_cents', v_refund,
    'total_paid_cents', p_share.amount_cents + v_charge - v_refund,
    'venue_gets_cents', v_price - v_capacity * p_booking.venue_fee_per_player_cents);
end;
$$;

revoke all on function public.booking_move_format_amounts(public.venue_bookings, public.booking_payment_shares, text, date,
                                                          time, time) from public, anon, authenticated;
grant execute on function public.booking_move_format_amounts(public.venue_bookings, public.booking_payment_shares, text, date,
                                                             time, time) to service_role;

-- The booker's share of a booking (the one paying for everyone).
create or replace function public.booking_booker_share(p_booking_id uuid)
returns public.booking_payment_shares
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.booking_payment_shares
  where booking_id = p_booking_id and is_booker
  order by (status not in ('cancelled', 'refunded')) desc, created_at desc
  limit 1;
$$;

revoke all on function public.booking_booker_share(uuid) from public, anon, authenticated;
grant execute on function public.booking_booker_share(uuid) to service_role;

-- Why p_booking can't change to p_to_format on p_pitch_ids, or null.
create or replace function public.booking_move_format_refusal(p_booking public.venue_bookings, p_to_format text,
                                                              p_pitch_ids uuid[], p_day date, p_start time, p_end time)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
  v_amounts jsonb;
begin
  if p_booking.booking_type <> 'user_booking' or p_booking.payment_mode is distinct from 'pay_all'
     or p_booking.booking_kind in ('half', 'la_rouleta') then
    return 'same_format_only';
  end if;
  if not p_booking.no_credit_refunds then
    return 'old_cancellation_policy';
  end if;
  if not (
    (cardinality(p_pitch_ids) = 1 and exists (
       select 1 from public.pitches p where p.id = p_pitch_ids[1] and p_to_format = any (p.formats)))
    or exists (
       select 1 from public.pitch_combinations c
       where c.venue_id = p_booking.venue_id and c.format = p_to_format
         and c.pitch_ids @> p_pitch_ids and c.pitch_ids <@ p_pitch_ids)
  ) then
    return 'format_not_on_pitches';
  end if;
  if p_booking.switched_at is not null or exists (
       select 1 from public.booking_format_moves m
       where m.booking_id = p_booking.id and m.status in ('moved', 'refund_due', 'refunded')) then
    return 'already_switched';
  end if;
  v_share := public.booking_booker_share(p_booking.id);
  if v_share.id is null or v_share.status <> 'paid' or v_share.payment_method is distinct from 'card'
     or coalesce(v_share.credit_cents, 0) > 0 or v_share.stripe_payment_intent_id is null or v_share.amount_cents <= 0 then
    return 'not_paid_by_card';
  end if;
  v_amounts := public.booking_move_format_amounts(p_booking, v_share, p_to_format, p_day, p_start, p_end);
  if v_amounts is null then
    return 'no_price';
  end if;
  if (v_amounts ->> 'direction' = 'bigger' and (v_amounts ->> 'charge_cents')::integer <= 0)
     or (v_amounts ->> 'direction' = 'smaller' and (v_amounts ->> 'refund_cents')::integer < 0) then
    return 'price_difference';
  end if;
  if v_amounts ->> 'direction' = 'smaller'
     and public.booking_spots_taken(p_booking.id) > (v_amounts ->> 'to_capacity')::integer then
    return 'remove_players_first';
  end if;
  return null;
end;
$$;

revoke all on function public.booking_move_format_refusal(public.venue_bookings, text, uuid[], date, time, time)
  from public, anon, authenticated;
grant execute on function public.booking_move_format_refusal(public.venue_bookings, text, uuid[], date, time, time)
  to service_role;

-- ---- The checks ----------------------------------------------------------------------

drop function public.booking_move_check(uuid, date, time, uuid[]);
drop function public.booking_move(uuid, date, time, uuid[]);
drop function public.booking_move_refusal_at(public.venue_bookings, date, time, uuid[], timestamptz);

-- As in 20261213142721_pay_move_bookings.sql, with this migration's changes
-- marked: p_format, the format change's reasons, the hold. p_paying is the
-- format change whose difference just arrived (it doesn't wait for itself).
create or replace function public.booking_move_refusal_at(p_booking public.venue_bookings, p_day date, p_start time,
                                                          p_pitch_ids uuid[], p_format text, p_now timestamptz,
                                                          p_paying uuid default null)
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
  v_to_format text;                -- format change
  v_reason text;                   -- format change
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
  -- Format change: one at a time, and no other move meanwhile.
  if exists (select 1 from public.booking_format_moves m
             where m.booking_id = p_booking.id and m.status in ('charging', 'awaiting_booker')
               and m.id is distinct from p_paying) then
    return 'awaiting_payment';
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

  v_to_format := public.booking_move_target_format(p_booking, p_pitch_ids, p_format);
  if v_to_format = p_booking.format then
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
  else
    -- Format change (section 4).
    v_reason := public.booking_move_format_refusal(p_booking, v_to_format, p_pitch_ids, p_day, p_start, v_end);
    if v_reason is not null then
      return v_reason;
    end if;
  end if;

  select * into v_hours from public.venue_hours_on(p_booking.venue_id, p_day);
  if v_hours.closed then
    return 'venue_closed';
  end if;
  if v_hours.opens is null or p_start < v_hours.opens or v_end > v_hours.closes then
    return 'outside_opening_hours';
  end if;
  -- Format change: held for another booking's format change.
  if public.slot_move_held(p_booking.venue_id, p_pitch_ids, p_day, p_start, v_end, p_booking.id) then
    return 'slot_held';
  end if;
  if exists (
    select 1 from public.venue_blocks b
    where b.venue_id = p_booking.venue_id and b.block_day = p_day
      and (b.pitch_id is null or b.pitch_id = any (p_pitch_ids))
      and (b.starts_at is null or (b.starts_at < v_end and b.ends_at > p_start))
  ) then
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

revoke all on function public.booking_move_refusal_at(public.venue_bookings, date, time, uuid[], text, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.booking_move_refusal_at(public.venue_bookings, date, time, uuid[], text, timestamptz, uuid)
  to service_role;

-- As in 20261213142721_pay_move_bookings.sql, with p_format and, for a
-- format change, what the server works out (format_change: direction,
-- charge_cents or refund_cents, total_paid_cents, venue_gets_cents and the
-- parts; null within the format).
create or replace function public.booking_move_check(p_booking_id uuid, p_day date, p_start time, p_pitch_ids uuid[],
                                                     p_format text default null)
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
  v_to_format text;
  v_change jsonb;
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
  v_reason := public.booking_move_refusal_at(v_booking, p_day, p_start, p_pitch_ids, p_format, now());
  select array_agg(bp.pitch_id order by p.sort_order, p.name, p.id) into v_current
  from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id
  where bp.booking_id = p_booking_id;
  if p_pitch_ids is not null and cardinality(p_pitch_ids) > 0 then
    v_to_format := public.booking_move_target_format(v_booking, p_pitch_ids, p_format);
  end if;
  if v_to_format is distinct from v_booking.format and v_to_format is not null and p_day is not null and p_start is not null
     and v_booking.payment_mode = 'pay_all' and public.booking_move_end(v_booking, p_day, p_start) is not null then
    v_change := public.booking_move_format_amounts(v_booking, public.booking_booker_share(p_booking_id), v_to_format,
                                                   p_day, p_start, public.booking_move_end(v_booking, p_day, p_start));
  end if;
  return jsonb_build_object(
    'ok', v_reason is null,
    'reason', v_reason,
    'booking_id', v_booking.id,
    'from', public.booking_move_slot_json(v_booking.booking_day, v_booking.start_time, v_booking.end_time, v_current),
    'to', public.booking_move_slot_json(p_day, p_start, public.booking_move_end(v_booking, p_day, p_start),
                                        array(select x from unnest(p_pitch_ids) x
                                              join public.pitches p on p.id = x and p.venue_id = v_booking.venue_id
                                              order by p.sort_order, p.name, p.id)),
    'format_change', v_change);
end;
$$;

revoke all on function public.booking_move_check(uuid, date, time, uuid[], text) from public, anon;
grant execute on function public.booking_move_check(uuid, date, time, uuid[], text) to authenticated, service_role;

-- ---- The move ---------------------------------------------------------------------------

-- The move itself, after booking_move (or the paid webhook) locked and
-- checked it: booking_move in 20261213170000_pay_booking_moved_padday.sql
-- from its checks on, with who moved it (p_by) and the move's id (p_move_id,
-- a format change's; null: a new one) given.
create or replace function public.booking_move_apply(p_booking_id uuid, p_day date, p_start time, p_pitch_ids uuid[],
                                                     p_by uuid, p_move_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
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
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  v_was := v_booking;
  v_end := public.booking_move_end(v_booking, p_day, p_start);
  select coalesce(array_agg(bp.pitch_id order by p.sort_order, p.name, p.id), '{}') into v_from
  from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id where bp.booking_id = p_booking_id;
  v_to := array(select p.id from public.pitches p where p.id = any (p_pitch_ids) order by p.sort_order, p.name, p.id);

  insert into public.booking_moves (id, booking_id, moved_by, from_day, from_start_time, from_end_time, from_pitch_ids,
                                    to_day, to_start_time, to_end_time, to_pitch_ids)
  values (coalesce(p_move_id, gen_random_uuid()), p_booking_id, p_by, v_booking.booking_day, v_booking.start_time,
          v_booking.end_time, v_from, p_day, p_start, v_end, v_to)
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
        'body', format('Your booking was moved: %s, %s, %s', to_char(p_day, 'Dy DD Mon'), to_char(p_start, 'HH24:MI'),
                       v_pitches),
        'bookingId', p_booking_id,
        'venueId', v_booking.venue_id,
        'moveId', v_move.id,
        'words', 'values',
        'pitches', v_pitches,
        'was_padday', to_char(v_was.booking_day, 'YYYY-MM-DD'),
        'was_time', to_char(v_was.start_time, 'HH24:MI'),
        'was_pitches', public.pitch_choice_label(v_from))
        || (public.booking_label_values(v_booking) - 'game_fullday')
        || jsonb_build_object('game_padday', to_char(p_day, 'YYYY-MM-DD')));
    end loop;
  end if;

  return jsonb_build_object(
    'booking_id', p_booking_id,
    'move_id', v_move.id,
    'from', public.booking_move_slot_json(v_move.from_day, v_move.from_start_time, v_move.from_end_time, v_from),
    'to', public.booking_move_slot_json(p_day, p_start, v_end, v_to));
end;
$$;

revoke all on function public.booking_move_apply(uuid, date, time, uuid[], uuid, uuid) from public, anon, authenticated;
grant execute on function public.booking_move_apply(uuid, date, time, uuid[], uuid, uuid) to service_role;

-- The booking takes its new format, once moved: its one format switch. The
-- pitch price at booking is kept (booked_amount_cents, booked_format, as the
-- 7 v 7 -> 5 v 5 switch keeps it, so venue_app_fee_players counts the new
-- capacity), and booked_capacity is the players paid for: the most it had
-- (window 2 keeps €0.50 for each).
create or replace function public.booking_move_format_settle(p_change public.booking_format_moves)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.venue_bookings
  set format = p_change.to_format, capacity = p_change.to_capacity, amount_cents = p_change.to_amount_cents,
      booked_amount_cents = coalesce(booked_amount_cents, p_change.from_amount_cents),
      booked_format = coalesce(booked_format, p_change.from_format),
      booked_capacity = greatest(coalesce(booked_capacity, p_change.from_capacity), p_change.to_capacity),
      switched_at = now(), switched_by = p_change.requested_by
  where id = p_change.booking_id;
  -- The match follows the booking's players per side.
  if exists (select 1 from public.matches where booking_id = p_change.booking_id) then
    perform public.create_match_for_booking(p_change.booking_id);
  end if;
end;
$$;

revoke all on function public.booking_move_format_settle(public.booking_format_moves) from public, anon, authenticated;
grant execute on function public.booking_move_format_settle(public.booking_format_moves) to service_role;

-- As in 20261213170000_pay_booking_moved_padday.sql, with p_format. Within
-- the format: moved at once (status moved). A format change (section 4):
-- bigger waits for the difference (status awaiting_payment, the target
-- held, pay_by); smaller moves at once and the difference goes back to the
-- booker's card. Both return the server's amounts (format_change).
create or replace function public.booking_move(p_booking_id uuid, p_day date, p_start time, p_pitch_ids uuid[],
                                               p_format text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_reason text;
  v_to_format text;
  v_end time;
  v_from uuid[];
  v_to uuid[];
  v_share public.booking_payment_shares;
  v_amounts jsonb;
  v_change public.booking_format_moves;
  v_result jsonb;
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
  perform 1 from public.booking_format_moves where booking_id = p_booking_id for update;

  v_reason := public.booking_move_refusal_at(v_booking, p_day, p_start, p_pitch_ids, p_format, now());
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;

  v_to_format := public.booking_move_target_format(v_booking, p_pitch_ids, p_format);
  if v_to_format = v_booking.format then
    return public.booking_move_apply(p_booking_id, p_day, p_start, p_pitch_ids, auth.uid(), null)
           || jsonb_build_object('status', 'moved', 'format_change', null);
  end if;

  -- Format change.
  v_end := public.booking_move_end(v_booking, p_day, p_start);
  v_share := public.booking_booker_share(p_booking_id);
  v_amounts := public.booking_move_format_amounts(v_booking, v_share, v_to_format, p_day, p_start, v_end);
  select coalesce(array_agg(bp.pitch_id order by p.sort_order, p.name, p.id), '{}') into v_from
  from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id where bp.booking_id = p_booking_id;
  v_to := array(select p.id from public.pitches p where p.id = any (p_pitch_ids) order by p.sort_order, p.name, p.id);

  insert into public.booking_format_moves (
    booking_id, share_id, requested_by, direction, from_format, from_capacity, from_amount_cents,
    to_day, to_start_time, to_end_time, to_pitch_ids, to_format, to_capacity, to_amount_cents,
    amount_cents, fee_cents, status, pay_by, next_attempt_at)
  values (
    p_booking_id, v_share.id, auth.uid(), v_amounts ->> 'direction', v_booking.format, v_booking.capacity,
    v_booking.amount_cents, p_day, p_start, v_end, v_to, v_to_format, (v_amounts ->> 'to_capacity')::integer,
    (v_amounts ->> 'new_price_cents')::integer,
    case when v_amounts ->> 'direction' = 'bigger' then (v_amounts ->> 'charge_cents')::integer
         else (v_amounts ->> 'refund_cents')::integer end,
    case when v_amounts ->> 'direction' = 'bigger' then (v_amounts ->> 'fee_cents')::integer else 0 end,
    case when v_amounts ->> 'direction' = 'bigger' then 'charging'
         when (v_amounts ->> 'refund_cents')::integer > 0 then 'refund_due' else 'refunded' end,
    case when v_amounts ->> 'direction' = 'bigger' then now() + public.rule_payment_window() end,
    now())
  returning * into v_change;

  if v_change.direction = 'bigger' then
    -- The charge is run-payment-jobs'; the booking moves when it's paid.
    return jsonb_build_object(
      'booking_id', p_booking_id,
      'move_id', v_change.id,
      'status', 'awaiting_payment',
      'pay_by', v_change.pay_by,
      'from', public.booking_move_slot_json(v_booking.booking_day, v_booking.start_time, v_booking.end_time, v_from),
      'to', public.booking_move_slot_json(p_day, p_start, v_end, v_to),
      'format_change', v_amounts);
  end if;

  v_result := public.booking_move_apply(p_booking_id, p_day, p_start, p_pitch_ids, auth.uid(), v_change.id);
  perform public.booking_move_format_settle(v_change);
  if v_change.status = 'refunded' then
    update public.booking_format_moves set done_at = now() where id = v_change.id;
  end if;
  return v_result || jsonb_build_object('status', 'moved', 'format_change', v_amounts);
end;
$$;

revoke all on function public.booking_move(uuid, date, time, uuid[], text) from public, anon;
grant execute on function public.booking_move(uuid, date, time, uuid[], text) to authenticated, service_role;

-- ---- Bigger: the difference -------------------------------------------------------------

-- The verified webhook: Stripe says the difference is paid. The money is
-- recorded (ledger reason move_format_charge) whatever happens next; the
-- booking moves if the change is still waiting and the move still allowed.
-- Otherwise 'refund': the webhook gives it all back.
create or replace function public.booking_move_format_paid(p_move_id uuid, p_intent_id text, p_amount_cents integer,
                                                           p_stripe_fee_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_change public.booking_format_moves;
  v_booking public.venue_bookings;
  v_reason text;
begin
  select * into v_change from public.booking_format_moves where id = p_move_id;
  if v_change.id is null then
    raise exception 'move_not_found';
  end if;
  -- booking_move's lock order.
  perform 1 from public.venues v join public.venue_bookings b on b.venue_id = v.id where b.id = v_change.booking_id
  for update of v;
  select * into v_booking from public.venue_bookings where id = v_change.booking_id for update;
  perform 1 from public.booking_payment_shares where booking_id = v_change.booking_id for update;
  perform 1 from public.booking_guarantees where booking_id = v_change.booking_id for update;
  select * into v_change from public.booking_format_moves where id = p_move_id for update;

  perform public.record_intent_capture(v_change.booking_id, null, null, p_intent_id, p_amount_cents,
                                       least(v_change.fee_cents, p_amount_cents), p_stripe_fee_cents, 'move_format_charge');
  if v_change.status = 'moved' and v_change.stripe_payment_intent_id = p_intent_id then
    return jsonb_build_object('result', 'duplicate', 'booking_id', v_change.booking_id);
  end if;
  if v_change.direction <> 'bigger' or v_change.status not in ('charging', 'awaiting_booker') then
    return jsonb_build_object('result', 'refund', 'booking_id', v_change.booking_id, 'reason', 'move_format_not_due');
  end if;
  if p_amount_cents is distinct from v_change.amount_cents then
    return jsonb_build_object('result', 'refund', 'booking_id', v_change.booking_id, 'reason', 'amount_mismatch');
  end if;

  v_reason := public.booking_move_refusal_at(v_booking, v_change.to_day, v_change.to_start_time, v_change.to_pitch_ids,
                                             v_change.to_format, now(), v_change.id);
  if v_reason is not null then
    update public.booking_format_moves
    set status = 'refused', stripe_payment_intent_id = p_intent_id, last_error = v_reason, next_attempt_at = null,
        done_at = now()
    where id = p_move_id;
    return jsonb_build_object('result', 'refund', 'booking_id', v_change.booking_id, 'reason', 'move_format_refused');
  end if;

  update public.booking_format_moves
  set status = 'moved', stripe_payment_intent_id = p_intent_id, next_attempt_at = null, last_error = null, done_at = now()
  where id = p_move_id
  returning * into v_change;
  perform public.booking_move_apply(v_change.booking_id, v_change.to_day, v_change.to_start_time, v_change.to_pitch_ids,
                                    v_change.requested_by, v_change.id);
  perform public.booking_move_format_settle(v_change);
  return jsonb_build_object('result', 'moved', 'booking_id', v_change.booking_id);
end;
$$;

revoke all on function public.booking_move_format_paid(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.booking_move_format_paid(uuid, text, integer, integer) to service_role;

-- run-payment-jobs: the differences to charge off-session, on the card the
-- booker paid with, until the payment window ends.
create or replace function public.move_format_charges_due()
returns table (move_id uuid, booking_id uuid, share_id uuid, profile_id uuid, amount_cents integer, fee_cents integer,
               stripe_customer_id text, stripe_payment_method_id text, previous_intent_id text, attempts integer)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.booking_id, m.share_id, s.profile_id, m.amount_cents, m.fee_cents, p.stripe_customer_id,
         s.stripe_payment_method_id, m.stripe_payment_intent_id, m.attempts
  from public.booking_format_moves m
  join public.booking_payment_shares s on s.id = m.share_id
  left join public.profiles p on p.id = s.profile_id
  where m.status = 'charging' and m.next_attempt_at <= now() and m.pay_by > now()
  order by m.next_attempt_at, m.id;
$$;

revoke all on function public.move_format_charges_due() from public, anon, authenticated;
grant execute on function public.move_format_charges_due() to service_role;

-- The charge went to Stripe and is paid or on its way: the webhook decides.
create or replace function public.move_format_charge_sent(p_move_id uuid, p_intent_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.booking_format_moves
  set stripe_payment_intent_id = p_intent_id, next_attempt_at = null, attempts = attempts + 1, last_error = null
  where id = p_move_id and status = 'charging';
  return found;
end;
$$;

revoke all on function public.move_format_charge_sent(uuid, text) from public, anon, authenticated;
grant execute on function public.move_format_charge_sent(uuid, text) to service_role;

-- The bank asks for 3-D Secure, or the card said no: the booker pays in
-- the app before the deadline, told once.
create or replace function public.move_format_charge_needs_booker(p_move_id uuid, p_intent_id text, p_error text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_change public.booking_format_moves;
  v_told boolean;
begin
  select * into v_change from public.booking_format_moves where id = p_move_id for update;
  if v_change.id is null or v_change.status not in ('charging', 'awaiting_booker') then
    return false;
  end if;
  v_told := v_change.notified_at is not null;
  update public.booking_format_moves
  set status = 'awaiting_booker', stripe_payment_intent_id = coalesce(p_intent_id, stripe_payment_intent_id),
      last_error = p_error, next_attempt_at = null, attempts = attempts + 1,
      notified_at = coalesce(notified_at, now())
  where id = p_move_id
  returning * into v_change;
  if not v_told then
    perform public.booking_move_pay_difference_notify(v_change);
  end if;
  return true;
end;
$$;

revoke all on function public.move_format_charge_needs_booker(uuid, text, text) from public, anon, authenticated;
grant execute on function public.move_format_charge_needs_booker(uuid, text, text) to service_role;

-- No answer from Stripe: the same charge (the same key) after a back-off.
-- Operational, not a money rule: 1 minute, doubling, at most 5.
create or replace function public.move_format_charge_errored(p_move_id uuid, p_intent_id text, p_error text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.booking_format_moves
  set attempts = attempts + 1, last_error = p_error,
      stripe_payment_intent_id = coalesce(p_intent_id, stripe_payment_intent_id),
      next_attempt_at = now() + least(interval '1 minute' * power(2, attempts), interval '5 minutes')
  where id = p_move_id and status = 'charging';
  return found;
end;
$$;

revoke all on function public.move_format_charge_errored(uuid, text, text) from public, anon, authenticated;
grant execute on function public.move_format_charge_errored(uuid, text, text) to service_role;

-- booking_move_pay_difference, to the booker only (always sent): «Pay the
-- difference for your new booking: €41.80 by 16:05», the deadline in Cyprus
-- time. Anghelo's words are built from the values.
create or replace function public.booking_move_pay_difference_notify(p_change public.booking_format_moves)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_pay_by text := to_char(p_change.pay_by at time zone 'Asia/Nicosia', 'HH24:MI');
begin
  select * into v_booking from public.venue_bookings where id = p_change.booking_id;
  perform public.send_notification(v_booking.created_by, 'booking_move_pay_difference', jsonb_build_object(
    'title', 'Pay the difference',
    'body', format('Pay the difference for your new booking: %s by %s', public.money_format_euros(p_change.amount_cents),
                   v_pay_by),
    'bookingId', p_change.booking_id,
    'words', 'values',
    'venue', (select v.name from public.venues v where v.id = v_booking.venue_id),
    'game_padday', to_char(p_change.to_day, 'YYYY-MM-DD'),
    'time', to_char(p_change.to_start_time, 'HH24:MI'),
    'amount_cents', p_change.amount_cents,
    'pay_by_time', v_pay_by));
end;
$$;

revoke all on function public.booking_move_pay_difference_notify(public.booking_format_moves) from public, anon, authenticated;
grant execute on function public.booking_move_pay_difference_notify(public.booking_format_moves) to service_role;

-- run-payment-jobs: differences not paid by their deadline (the payment, if
-- any, is cancelled at Stripe first; one paid or going through is left to
-- its webhook).
create or replace function public.move_format_expired_due()
returns table (move_id uuid, booking_id uuid, intent_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.booking_id, m.stripe_payment_intent_id
  from public.booking_format_moves m
  where m.status in ('charging', 'awaiting_booker') and m.pay_by <= now()
  order by m.pay_by, m.id;
$$;

revoke all on function public.move_format_expired_due() from public, anon, authenticated;
grant execute on function public.move_format_expired_due() to service_role;

-- Worked example F: unpaid in time, so nothing changes and the target is
-- released. Not the booking's format switch: the venue may try again.
create or replace function public.move_format_expired(p_move_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.booking_format_moves
  set status = 'expired', next_attempt_at = null, done_at = now()
  where id = p_move_id and status in ('charging', 'awaiting_booker');
  return found;
end;
$$;

revoke all on function public.move_format_expired(uuid) from public, anon, authenticated;
grant execute on function public.move_format_expired(uuid) to service_role;

-- pay-move-difference: what the booker pays in the app, for him only, while
-- it waits for him and before its deadline.
create or replace function public.move_format_app_payment(p_booking_id uuid, p_profile_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_change public.booking_format_moves;
begin
  select m.* into v_change from public.booking_format_moves m
  join public.venue_bookings b on b.id = m.booking_id
  where m.booking_id = p_booking_id and b.created_by = p_profile_id and m.direction = 'bigger'
  order by m.created_at desc, m.id desc limit 1;
  if v_change.id is null or v_change.status not in ('awaiting_booker', 'charging', 'expired') then
    raise exception 'nothing_to_pay';
  end if;
  if v_change.status = 'expired' or v_change.pay_by <= now() then
    raise exception 'payment_expired';
  end if;
  if v_change.status = 'charging' then
    -- The off-session charge is still going: its answer comes first.
    raise exception 'payment_in_progress';
  end if;
  return jsonb_build_object(
    'move_id', v_change.id,
    'booking_id', v_change.booking_id,
    'amount_cents', v_change.amount_cents,
    'fee_cents', v_change.fee_cents,
    'pay_by', v_change.pay_by,
    'intent_id', v_change.stripe_payment_intent_id,
    'app_intent', v_change.app_intent,
    'stripe_customer_id', (select stripe_customer_id from public.profiles where id = p_profile_id));
end;
$$;

revoke all on function public.move_format_app_payment(uuid, uuid) from public, anon, authenticated;
grant execute on function public.move_format_app_payment(uuid, uuid) to service_role;

-- The payment the booker makes in the app is the change's payment now.
create or replace function public.move_format_app_intent(p_move_id uuid, p_intent_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.booking_format_moves set stripe_payment_intent_id = p_intent_id, app_intent = true
  where id = p_move_id and status = 'awaiting_booker';
  return found;
end;
$$;

revoke all on function public.move_format_app_intent(uuid, text) from public, anon, authenticated;
grant execute on function public.move_format_app_intent(uuid, text) to service_role;

-- ---- Smaller: the refund ----------------------------------------------------------------

-- run-payment-jobs: the pitch price difference back to the booker's card.
create or replace function public.move_format_refunds_due()
returns table (move_id uuid, booking_id uuid, share_id uuid, stripe_intent_id text, amount_cents integer)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.booking_id, m.share_id, s.stripe_payment_intent_id, m.amount_cents
  from public.booking_format_moves m
  join public.booking_payment_shares s on s.id = m.share_id
  where m.status = 'refund_due' and m.next_attempt_at <= now() and s.stripe_payment_intent_id is not null
  order by m.next_attempt_at, m.id;
$$;

revoke all on function public.move_format_refunds_due() from public, anon, authenticated;
grant execute on function public.move_format_refunds_due() to service_role;

create or replace function public.move_format_refund_done(p_move_id uuid, p_refund_id text, p_amount_cents integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_change public.booking_format_moves;
begin
  select * into v_change from public.booking_format_moves where id = p_move_id for update;
  if v_change.id is null or v_change.direction <> 'smaller' then
    raise exception 'refund_not_found';
  end if;
  if v_change.status = 'refunded' then
    return false;
  end if;
  if v_change.status <> 'refund_due' then
    raise exception 'refund_not_due';
  end if;
  if p_amount_cents is distinct from v_change.amount_cents then
    raise exception 'amount_mismatch';
  end if;
  perform public.record_intent_refund((select stripe_payment_intent_id from public.booking_payment_shares
                                       where id = v_change.share_id),
                                      p_refund_id, p_amount_cents, 'move_format_refund');
  update public.booking_format_moves
  set status = 'refunded', stripe_refund_id = p_refund_id, next_attempt_at = null, last_error = null, done_at = now()
  where id = p_move_id;
  return true;
end;
$$;

revoke all on function public.move_format_refund_done(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.move_format_refund_done(uuid, text, integer) to service_role;

-- Tried again after a back-off (the same key, so never a second refund).
create or replace function public.move_format_refund_failed(p_move_id uuid, p_error text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.booking_format_moves
  set attempts = attempts + 1, last_error = p_error, next_attempt_at = public.money_release_retry_at(attempts + 1)
  where id = p_move_id and status = 'refund_due';
  return found;
end;
$$;

revoke all on function public.move_format_refund_failed(uuid, text) from public, anon, authenticated;
grant execute on function public.move_format_refund_failed(uuid, text) to service_role;

-- ---- The booker's screen ----------------------------------------------------------------

-- As in 20261212190000_pay_payment_deadlines.sql, and for the booker the
-- difference a bigger format change waits for (move_difference: its amount
-- and deadline, which /booking-payment counts down; expired once its time
-- ran out), from the latest format change while it's the latest.
create or replace function public.my_share_payment(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_change public.booking_format_moves;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  -- The same share booking_detail shows as `me`.
  select * into v_share from public.booking_payment_shares
  where booking_id = p_booking_id and profile_id = v_uid
  order by (status not in ('cancelled', 'refunded')) desc, created_at desc
  limit 1;
  if v_booking.id is null or v_share.id is null then
    return null;
  end if;
  if v_booking.created_by = v_uid then
    select * into v_change from public.booking_format_moves
    where booking_id = p_booking_id order by created_at desc, id desc limit 1;
  end if;
  return jsonb_build_object(
    'share_id', v_share.id,
    'status', v_share.status,
    'pay_by', public.share_pay_by(v_share, v_booking),
    'expired', v_share.status = 'cancelled' and v_share.payment_expired_at is not null,
    'move_difference', case when v_change.direction = 'bigger'
                             and v_change.status in ('charging', 'awaiting_booker', 'expired') then jsonb_build_object(
      'move_id', v_change.id,
      'status', v_change.status,
      'amount_cents', v_change.amount_cents,
      'pay_by', v_change.pay_by,
      'expired', v_change.status = 'expired' or v_change.pay_by <= now()) end);
end;
$$;

-- ---- Cancelling afterwards --------------------------------------------------------------

-- As in 20261109180842_pay_cancellations_work.sql, and the difference of a
-- bigger format change: the venue cancelling owes Stripe's fee on it too
-- (Panos, 13 December), once.
create or replace function public.cancellation_venue_payable(p_line public.booking_cancellation_lines)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee integer;
begin
  if p_line."window" <> 'venue' or p_line.stripe_intent_id is null or p_line.paid_cents = 0 then
    return;
  end if;
  select stripe_fee_cents into v_fee from public.money_ledger where kind = 'capture' and stripe_id = p_line.stripe_intent_id;
  if coalesce(v_fee, 0) = 0 then
    return;
  end if;
  if p_line.move_charge_id is not null then
    if exists (select 1 from public.money_ledger where kind = 'venue_payable'
               and ref = 'venue-payable-move-' || p_line.move_charge_id) then
      return;
    end if;
    insert into public.venue_payables (venue_id, booking_id, share_id, amount_cents, reason)
    values (p_line.venue_id, p_line.booking_id, null, v_fee, 'venue_cancelled_stripe_fee');
    perform public.record_ledger_entry(p_line.booking_id, null, null, 'venue_payable', v_fee,
      'venue-payable-move-' || p_line.move_charge_id, 'venue_cancelled_stripe_fee', -v_fee, v_fee, 0);
    return;
  end if;
  insert into public.venue_payables (venue_id, booking_id, share_id, amount_cents, reason)
  values (p_line.venue_id, p_line.booking_id, p_line.share_id, v_fee, 'venue_cancelled_stripe_fee')
  on conflict (share_id, reason) do nothing;
  if found then
    perform public.record_ledger_entry(p_line.booking_id, p_line.share_id, null, 'venue_payable', v_fee,
      'venue-payable-' || p_line.share_id, 'venue_cancelled_stripe_fee', -v_fee, v_fee, 0);
  end if;
end;
$$;

-- cancellation_plan_modes: as in 20261213142721_pay_move_bookings.sql, with
-- the format change marked (v_mc, v_change, v_move_back).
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
  v_change public.booking_format_moves;        -- format change: a bigger one's difference, paid
  v_move_back integer := 0;                    -- format change: what a smaller one gave back
  v_mc integer;                                -- format change: the difference on this share's line
  v_paid_o integer;                            -- format change: the original payment
  v_refund_o integer;
  v_refund_m integer;
  v_kept_o integer;
  v_kept_m integer;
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

  -- Format change (Panos, 13 December): the booking's normal rules on what
  -- was paid in total. A bigger change's difference is its own payment,
  -- worked as a second line beside the booker's; what a smaller one gave
  -- back is no longer his.
  select * into v_change from public.booking_format_moves
  where booking_id = p_booking_id and direction = 'bigger' and status = 'moved'
    and stripe_payment_intent_id is not null;
  select coalesce(sum(amount_cents), 0) into v_move_back from public.booking_format_moves
  where booking_id = p_booking_id and direction = 'smaller' and status in ('refund_due', 'refunded');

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
    -- Format change: the booker paid for everyone, by card.
    v_mc := 0;
    if v_share.is_booker and v_share.status = 'paid' then
      v_card_left := v_card_left - v_move_back;
      v_mc := coalesce(v_change.amount_cents, 0);
    end if;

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
      -- Format change: with the difference, counted as one payment.
      v_value := case when v_has_money then v_card_left + v_credit_left + v_mc else 0 end;
      v_paid := case when v_has_money then v_card_left + v_mc else 0 end;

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

    -- Format change: the plan above is for the booker's two payments as
    -- one. What comes back is refunded from the original payment first,
    -- then the difference; what's kept is the rest of each (Panos, 13
    -- December). In window 2 a line's fee is no more than it keeps, so the
    -- ledger's transfer leaves the venue nothing of a payment refunded past
    -- its pitch part.
    if v_mc > 0 and v_has_money then
      v_paid_o := v_paid - v_mc;
      v_refund_o := least(v_refund, v_paid_o + v_credit_left);
      v_refund_m := v_refund - v_refund_o;
      v_kept_o := v_paid_o + v_credit_left - v_credit - v_refund_o;
      v_kept_m := v_mc - v_refund_m;
      v_lines := jsonb_set(v_lines, array[(jsonb_array_length(v_lines) - 1)::text],
        (v_lines -> (jsonb_array_length(v_lines) - 1)) || jsonb_build_object(
          'action', case when v_action = 'keep_and_refund' and v_refund_o = 0 then 'keep' else v_action end,
          'paid_cents', v_paid_o,
          'fee_cents', case when v_window = 'middle' then least(coalesce(v_share.fee_cents, 0), v_kept_o)
                            else coalesce(v_share.fee_cents, 0) end,
          'value_cents', v_value - v_mc,
          'kept_cents', v_kept_o,
          'refund_cents', v_refund_o));
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'share_id', null,
        'guarantee_id', null,
        'move_charge_id', v_change.id,
        'profile_id', v_share.profile_id,
        'is_booker', true,
        'window', v_window,
        'action', case when v_action = 'keep_and_refund' and v_refund_m = 0 then 'keep' else v_action end,
        'paid_cents', v_mc,
        'fee_cents', case when v_window = 'middle' then least(v_change.fee_cents, v_kept_m) else v_change.fee_cents end,
        'credit_used_cents', 0,
        'value_cents', v_mc,
        'kept_cents', v_kept_m,
        'credit_cents', 0,
        'refund_cents', v_refund_m,
        'needs_capture', false,
        'stripe_intent_id', v_change.stripe_payment_intent_id,
        'cash_cents', 0,
        'cash_back_cents', 0,
        'cash_credit_cents', 0,
        'cash_kept_cents', 0));
    end if;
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

-- cancel_booking_internal_modes: as in 20261209200848_match_n4c_1e_notification_values.sql, with the
-- format change marked: the difference's line (move_charge_id), and the booker told about both payments as one.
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
  v_move public.booking_cancellation_lines;    -- format change: the difference's line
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
      cash_kept_cents, move_charge_id)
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
      coalesce((v_line ->> 'cash_kept_cents')::integer, 0), (v_line ->> 'move_charge_id')::uuid)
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
      -- N4c-1d: the variant and the booking label's values the words are built from.
      ) || jsonb_build_object('words', 'values', 'variant', 'dropped_out') || public.booking_label_values(v_booking));
    end loop;
  else
    v_who := case when p_scope = 'venue' then v_venue_name
                  when v_booking.booking_kind in ('half', 'la_rouleta') then 'Your captain' else 'The booker' end;  -- La Rouleta (P4a)
    for v_row in
      select * from public.booking_cancellation_lines
      where cancellation_id = v_cancellation_id and share_id is not null and profile_id <> p_profile_id
    loop
      -- Format change: the booker is told about both his payments as one.
      select * into v_move from public.booking_cancellation_lines
      where cancellation_id = v_cancellation_id and move_charge_id is not null and profile_id = v_row.profile_id;
      if v_move.id is not null then
        v_row.paid_cents := v_row.paid_cents + v_move.paid_cents;
        v_row.refund_cents := v_row.refund_cents + v_move.refund_cents;
        v_row.kept_cents := v_row.kept_cents + v_move.kept_cents;
      end if;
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
      -- N4c-1e: the variant (who cancelled), the outcome clause and the values
      -- the words are built from, each as the body above chooses and writes it.
      -- A refund of nothing at all writes no sentence: its own variant
      -- (*_no_amount), with no clause.
      ) || jsonb_build_object('words', 'values',
             'variant', case when p_scope = 'venue' then 'by_venue'
                             when v_booking.booking_kind in ('half', 'la_rouleta') then 'by_captain' else 'by_booker' end
                        || case when v_row.action = 'refund' and coalesce(v_row.paid_cents, 0) <= 0 and coalesce(v_row.credit_used_cents, 0) <= 0
                              and coalesce(v_row.cash_back_cents, 0) <= 0 then '_no_amount' else '' end)
        || case when v_row.action = 'refund' and coalesce(v_row.paid_cents, 0) <= 0 and coalesce(v_row.credit_used_cents, 0) <= 0
                              and coalesce(v_row.cash_back_cents, 0) <= 0 then '{}'::jsonb else jsonb_build_object(
             'outcome_clause', case v_row.action
               when 'refund_choice' then 'refund_choice'
               when 'release' then case when v_row.refund_cents > 0 then 'released' else 'not_charged' end
               when 'refund' then 'refund'
                 || case when coalesce(v_row.paid_cents, 0) > 0 then '_card' else '' end
                 || case when coalesce(v_row.credit_used_cents, 0) > 0 then '_credit' else '' end
                 || case when coalesce(v_row.cash_back_cents, 0) > 0 then '_cash' else '' end
               when 'keep' then 'kept'
               else 'not_charged' end) end
        || case v_row.action
             when 'refund_choice' then jsonb_build_object('refund_cents', v_row.refund_cents,
               'choice_minutes', public.rule_duration_minutes(public.rule_refund_choice()))
             when 'refund' then jsonb_build_object(
               'back_cents', coalesce(v_row.paid_cents, 0) + coalesce(v_row.credit_used_cents, 0),
               'card_cents', v_row.paid_cents, 'credit_cents', v_row.credit_used_cents,
               'cash_cents', v_row.cash_back_cents)
             when 'keep' then jsonb_build_object('cutoff_minutes',
               public.rule_duration_minutes(make_interval(hours => v_booking.refund_cutoff_hours)))
             else '{}'::jsonb end
        || public.booking_label_values(v_booking));
    end loop;
  end if;

  return v_plan || jsonb_build_object('cancellation_id', v_cancellation_id, 'fee_id', v_fee_id);
end;
$function$;

