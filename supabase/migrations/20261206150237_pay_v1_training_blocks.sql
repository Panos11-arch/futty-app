-- V1: recurring training slots that really block the pitches (spec 05
-- section 12 item 4; spec 13 "Blocking pitches"; decided by Panos 6 December).
--
-- The bug: the dashboard's training section inserted venue_bookings rows
-- (booking_type 'owner_block') straight from the app. They held no pitch (no
-- booking_pitches), so venue_free_pitches and book_slot still offered and
-- booked those pitches during training, and a second series at a time where
-- the staff member already had a row failed on
-- venue_bookings_active_slot_per_user with the raw database message.
--
-- Now a training series is a set of venue blocks, the ones closures already
-- use (public.venue_blocks, slot_is_blocked, notify_venue_block), on exactly
-- the pitches the venue picks, every chosen weekday, at the chosen start and
-- length, for 4, 8, 12 or 26 weeks. Only those pitches are blocked.
--
--   training_series_clashes  staff: the dates and every booking the series
--                            would clash with, through the single block's
--                            own list (block_clashes_internal) per pitch and
--                            date, each booking once, with one quote over all
--                            of it. Nothing changes;
--   create_training_series   staff: exactly as venue_add_block does for one
--                            block (decided 6 December, Panos: two steps, as
--                            a block): refused if the list changed since it
--                            was shown (clashes_changed) or an older booking
--                            is in it (legacy_booking); every app booking
--                            still clashing is cancelled by the venue
--                            (cancel_booking_internal, scope 'venue'), every
--                            walk-in or phone one as the dashboard cancels
--                            it; then one series and one block per pitch per
--                            date. Each block's insert runs notify_venue_block,
--                            as a single block's does;
--   cancel_training_series   staff: deletes that series' blocks from today
--                            (Cyprus) on. An old series (owner_block rows made
--                            before V1) is cancelled by its rows' ids, from
--                            today on, as the app's own update did;
--   venue_training_series    staff: every upcoming series, old ones included
--                            (marked old), and the venue's open pitches to
--                            pick from.
--
-- Dates are Cyprus dates: the first one on the chosen weekday from today,
-- today included (as the app's weekdayDates did; my call), then every 7 days.
-- Old owner_block rows are left as they are. Nothing creates them any more:
-- the insert policy the app used is dropped (decided 6 December, Panos).
--
-- No existing function is re-created.

-- 1. The series.
create table if not exists public.venue_training_series (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  -- 0 = Monday ... 6 = Sunday, as the app's day chips.
  weekday smallint not null check (weekday between 0 and 6),
  starts_at time not null,
  ends_at time not null,
  weeks integer not null check (weeks in (4, 8, 12, 26)),
  pitch_ids uuid[] not null check (cardinality(pitch_ids) > 0),
  note text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists venue_training_series_venue_idx on public.venue_training_series (venue_id);

-- Read and written only through the functions below.
alter table public.venue_training_series enable row level security;
revoke all on public.venue_training_series from public, anon, authenticated;
grant all on public.venue_training_series to service_role;

-- 2. A block made by a series (null: a single block, unchanged).
alter table public.venue_blocks
  add column if not exists series_id uuid references public.venue_training_series (id) on delete cascade;
create index if not exists venue_blocks_series_idx on public.venue_blocks (series_id) where series_id is not null;

-- 3. Nothing writes owner_block rows from the app any more.
drop policy if exists "Owners can block their own venue" on public.venue_bookings;

-- Internal: who may make this series and what it is. Raises the refusal, or
-- returns the end time, the pitches (the venue's order) and the dates.
create or replace function public.training_series_checked(
  p_venue_id uuid,
  p_weekday integer,
  p_start time,
  p_minutes integer,
  p_weeks integer,
  p_pitch_ids uuid[]
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Nicosia')::date;
  v_pitch_ids uuid[];
  v_start_min integer;
  v_end time;
  v_first date;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;
  if p_pitch_ids is null or cardinality(array_remove(p_pitch_ids, null)) = 0 then
    raise exception 'no_pitches';
  end if;
  -- Every pitch an open pitch of this venue.
  select array_agg(p.id order by p.sort_order, p.name) into v_pitch_ids
  from public.pitches p
  where p.id = any (p_pitch_ids) and p.venue_id = p_venue_id and p.is_open;
  if coalesce(cardinality(v_pitch_ids), 0)
     <> (select count(distinct x) from unnest(p_pitch_ids) as x where x is not null) then
    raise exception 'invalid_pitches';
  end if;
  if p_weekday is null or p_weekday not between 0 and 6 then
    raise exception 'invalid_weekday';
  end if;
  if p_weeks is null or p_weeks not in (4, 8, 12, 26) then
    raise exception 'invalid_weeks';
  end if;
  -- The app's lengths (1, 1.5 or 2 hours), from a 30-minute slot start, over
  -- by midnight (my call: the app's start times and lengths end by 24:00).
  v_start_min := extract(hour from p_start)::integer * 60 + extract(minute from p_start)::integer;
  if p_start is null or p_minutes is null or p_minutes not in (60, 90, 120)
     or extract(second from p_start) <> 0 or v_start_min % 30 <> 0
     or v_start_min + p_minutes > 24 * 60 then
    raise exception 'invalid_training_time';
  end if;
  v_end := case when v_start_min + p_minutes = 24 * 60 then time '24:00'
                else p_start + make_interval(mins => p_minutes) end;

  v_first := v_today + ((p_weekday - (extract(isodow from v_today)::integer - 1) + 7) % 7);
  return jsonb_build_object(
    'end', v_end,
    'pitch_ids', to_jsonb(v_pitch_ids),
    'dates', (select jsonb_agg(v_first + 7 * i order by i) from generate_series(0, p_weeks - 1) as i));
end;
$$;

-- Internal: every booking blocking these pitches on these dates would clash
-- with, through the single block's own list, each booking once (a game on a
-- combination of two chosen pitches is listed once). Moves are left out of a
-- series' list (decided 6 December, Panos): staff move a game from the
-- calendar's own block. One quote over every block's quote.
create or replace function public.training_series_clashes_internal(
  p_venue_id uuid,
  p_pitch_ids uuid[],
  p_dates date[],
  p_start time,
  p_end time
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day date;
  v_pitch uuid;
  v_list jsonb;
  v_item jsonb;
  v_seen uuid[] := '{}';
  v_items jsonb := '[]'::jsonb;
  v_fee integer := 0;
  v_hash text := '';
begin
  foreach v_day in array p_dates loop
    foreach v_pitch in array p_pitch_ids loop
      v_list := public.block_clashes_internal(p_venue_id, v_pitch, v_day, p_start, p_end);
      v_hash := v_hash || '|' || (v_list ->> 'quote');
      for v_item in select * from jsonb_array_elements(v_list -> 'clashes') loop
        continue when (v_item ->> 'id')::uuid = any (v_seen);
        v_seen := v_seen || (v_item ->> 'id')::uuid;
        v_items := v_items || jsonb_build_array((v_item - 'moves') || jsonb_build_object('day', v_day));
        v_fee := v_fee + coalesce((v_item ->> 'venue_stripe_fee_cents')::integer, 0);
      end loop;
    end loop;
  end loop;

  return jsonb_build_object(
    'clashes', v_items,
    'venue_stripe_fee_cents', v_fee,
    'quote', md5(v_hash));
end;
$$;

-- Venue staff: the dates a series falls on and what it would clash with.
-- Nothing changes.
create or replace function public.training_series_clashes(
  p_venue_id uuid,
  p_weekday integer,
  p_start time,
  p_minutes integer,
  p_weeks integer,
  p_pitch_ids uuid[]
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_check jsonb := public.training_series_checked(p_venue_id, p_weekday, p_start, p_minutes, p_weeks, p_pitch_ids);
  v_pitch_ids uuid[] := array(select jsonb_array_elements_text(v_check -> 'pitch_ids')::uuid);
  v_dates date[] := array(select jsonb_array_elements_text(v_check -> 'dates')::date);
begin
  return jsonb_build_object('dates', v_check -> 'dates')
         || public.training_series_clashes_internal(p_venue_id, v_pitch_ids, v_dates, p_start, (v_check ->> 'end')::time);
end;
$$;

-- Venue staff: saves the series, cancelling what still clashes, only if the
-- list is still the one whose quote staff saw (as venue_add_block).
create or replace function public.create_training_series(
  p_venue_id uuid,
  p_weekday integer,
  p_start time,
  p_minutes integer,
  p_weeks integer,
  p_pitch_ids uuid[],
  p_note text,
  p_expected_quote text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_check jsonb := public.training_series_checked(p_venue_id, p_weekday, p_start, p_minutes, p_weeks, p_pitch_ids);
  v_pitch_ids uuid[] := array(select jsonb_array_elements_text(v_check -> 'pitch_ids')::uuid);
  v_dates date[] := array(select jsonb_array_elements_text(v_check -> 'dates')::date);
  v_end time := (v_check ->> 'end')::time;
  v_ids uuid[];
  v_list jsonb;
  v_item jsonb;
  v_cancelled uuid[] := '{}';
  v_call jsonb := '[]'::jsonb;
  v_series_id uuid;
begin
  if p_expected_quote is null then
    raise exception 'quote_required';
  end if;

  -- Lock order as venue_add_block: the venue (as book_slot does, so no
  -- booking lands in the slots meanwhile), then the clashing bookings by id.
  perform 1 from public.venues where id = p_venue_id for update;
  select coalesce(array_agg(distinct x), '{}') into v_ids
  from unnest(v_dates) as d(day)
  cross join unnest(v_pitch_ids) as p(pitch_id)
  cross join unnest(public.block_clash_booking_ids(p_venue_id, p.pitch_id, d.day, p_start, v_end)) as x;
  perform 1 from public.venue_bookings where id = any (v_ids) order by id for update;

  v_list := public.training_series_clashes_internal(p_venue_id, v_pitch_ids, v_dates, p_start, v_end);
  if v_list ->> 'quote' is distinct from p_expected_quote then
    raise exception 'clashes_changed';
  end if;
  -- A booking from before P4a has no venue cancel; staff move it or cancel
  -- it from the booking first.
  if exists (select 1 from jsonb_array_elements(v_list -> 'clashes') c
             where c ->> 'kind' = 'app' and not (c ->> 'started')::boolean and (c ->> 'legacy')::boolean) then
    raise exception 'legacy_booking';
  end if;

  for v_item in select * from jsonb_array_elements(v_list -> 'clashes') loop
    continue when (v_item ->> 'started')::boolean;
    if v_item ->> 'kind' = 'app' then
      perform public.cancel_booking_internal((v_item ->> 'id')::uuid, 'venue', v_uid, v_item ->> 'quote');
    else
      perform public.cancel_counter_booking_internal((v_item ->> 'id')::uuid);
      v_call := v_call || jsonb_build_array(jsonb_build_object(
        'booking_id', v_item -> 'id',
        'source', v_item -> 'source',
        'contact_name', v_item -> 'contact_name',
        'phone', v_item -> 'phone',
        'day', v_item -> 'day',
        'start_time', v_item -> 'start_time',
        'refund_cents', v_item -> 'refund_cents'));
    end if;
    v_cancelled := v_cancelled || (v_item ->> 'id')::uuid;
  end loop;

  -- The slots are blocked, not freed: no saved-search alert for these cancels.
  delete from public.saved_search_events
  where kind = 'booking_cancelled' and booking_id = any (v_cancelled) and processed_at is null;

  insert into public.venue_training_series (venue_id, weekday, starts_at, ends_at, weeks, pitch_ids, note, created_by)
  values (p_venue_id, p_weekday, p_start, v_end, p_weeks, v_pitch_ids, nullif(btrim(p_note), ''), v_uid)
  returning id into v_series_id;

  -- One block per pitch per date; each insert runs notify_venue_block.
  insert into public.venue_blocks (venue_id, pitch_id, block_day, starts_at, ends_at, reason, created_by, series_id)
  select p_venue_id, p.pitch_id, d.day, p_start, v_end, nullif(btrim(p_note), ''), v_uid, v_series_id
  from unnest(v_dates) as d(day)
  cross join unnest(v_pitch_ids) as p(pitch_id)
  order by d.day, p.pitch_id;

  return jsonb_build_object(
    'series_id', v_series_id,
    'dates', v_check -> 'dates',
    'cancelled', cardinality(v_cancelled),
    'call_them', v_call);
end;
$$;

-- Venue staff: cancel a series from today (Cyprus) on. Removing its blocks
-- only reopens the slots to new bookings, as removing a block does. An old
-- series (owner_block rows from before V1) is cancelled by its rows' ids.
create or replace function public.cancel_training_series(
  p_venue_id uuid,
  p_series_id uuid,
  p_booking_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Nicosia')::date;
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;

  if p_series_id is not null then
    if not exists (select 1 from public.venue_training_series where id = p_series_id and venue_id = p_venue_id) then
      raise exception 'series_not_found';
    end if;
    delete from public.venue_blocks
    where series_id = p_series_id and venue_id = p_venue_id and block_day >= v_today;
    get diagnostics v_count = row_count;
  elsif coalesce(cardinality(p_booking_ids), 0) > 0 then
    update public.venue_bookings set status = 'cancelled'
    where id = any (p_booking_ids)
      and venue_id = p_venue_id
      and booking_type = 'owner_block'
      and status <> 'cancelled'
      and booking_day >= v_today;
    get diagnostics v_count = row_count;
  else
    raise exception 'series_not_found';
  end if;

  return jsonb_build_object('removed', v_count);
end;
$$;

-- Venue staff: every upcoming series (one with a date from today on), new
-- ones from their blocks and old ones (owner_block rows) grouped as the app
-- grouped them, and the venue's open pitches.
create or replace function public.venue_training_series(p_venue_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Nicosia')::date;
  v_series jsonb;
  v_old jsonb;
  v_pitches jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id,
           'old', false,
           'weekday', s.weekday,
           'start_time', s.starts_at,
           'end_time', s.ends_at,
           'pitch_names', (select coalesce(jsonb_agg(p.name order by p.sort_order, p.name), '[]'::jsonb)
                           from public.pitches p where p.id = any (s.pitch_ids)),
           'note', s.note,
           'dates_left', f.dates_left,
           'booking_ids', '[]'::jsonb)
         order by s.weekday, s.starts_at, s.created_at), '[]'::jsonb)
  into v_series
  from public.venue_training_series s
  cross join lateral (
    select count(distinct b.block_day)::integer as dates_left
    from public.venue_blocks b
    where b.series_id = s.id and b.block_day >= v_today
  ) f
  where s.venue_id = p_venue_id and f.dates_left > 0;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', null,
           'old', true,
           'weekday', g.weekday,
           'start_time', g.start_time,
           'end_time', g.end_time,
           'pitch_names', '[]'::jsonb,
           'note', g.note,
           'dates_left', g.dates_left,
           'booking_ids', to_jsonb(g.booking_ids))
         order by g.weekday, g.start_time), '[]'::jsonb)
  into v_old
  from (
    select extract(isodow from b.booking_day)::integer - 1 as weekday,
           b.start_time, b.end_time, b.note,
           count(distinct b.booking_day)::integer as dates_left,
           array_agg(b.id order by b.booking_day) as booking_ids
    from public.venue_bookings b
    where b.venue_id = p_venue_id
      and b.booking_type = 'owner_block'
      and b.status = 'confirmed'
      and b.booking_day >= v_today
    group by 1, b.start_time, b.end_time, b.note
  ) g;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.sort_order, p.name), '[]'::jsonb)
  into v_pitches
  from public.pitches p
  where p.venue_id = p_venue_id and p.is_open;

  return jsonb_build_object('series', v_series || v_old, 'pitches', v_pitches);
end;
$$;

revoke all on function public.training_series_checked(uuid, integer, time, integer, integer, uuid[]) from public, anon, authenticated;
grant execute on function public.training_series_checked(uuid, integer, time, integer, integer, uuid[]) to service_role;
revoke all on function public.training_series_clashes_internal(uuid, uuid[], date[], time, time) from public, anon, authenticated;
grant execute on function public.training_series_clashes_internal(uuid, uuid[], date[], time, time) to service_role;

revoke all on function public.training_series_clashes(uuid, integer, time, integer, integer, uuid[]) from public, anon;
grant execute on function public.training_series_clashes(uuid, integer, time, integer, integer, uuid[]) to authenticated, service_role;
revoke all on function public.create_training_series(uuid, integer, time, integer, integer, uuid[], text, text) from public, anon;
grant execute on function public.create_training_series(uuid, integer, time, integer, integer, uuid[], text, text) to authenticated, service_role;
revoke all on function public.cancel_training_series(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.cancel_training_series(uuid, uuid, uuid[]) to authenticated, service_role;
revoke all on function public.venue_training_series(uuid) from public, anon;
grant execute on function public.venue_training_series(uuid) to authenticated, service_role;
