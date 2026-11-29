-- Founder KPIs: a weekly email to the founders with Futty's key numbers
-- (notify-founder-kpis). Read-only aggregates, never a name, email, phone or
-- id; the per-venue table names venues (businesses).
--
--   founder_kpis(p_week_start)   the KPIs of one Cyprus week, Monday 00:00
--                                to Sunday 24:00 (Asia/Nicosia)
--   founder_kpi_emails           one row per week emailed: sends it once, and
--                                keeps what was sent (last week's "Venues
--                                live" is read from it: is_live has no history)
--   founder_kpis_sent / founder_kpis_mark_sent   read and write that log
--
-- All service_role only. The founders' own test bookings (app_admins) are
-- left out of KPIs 1, 2, 3 and 5. Venue state with no history (is_live,
-- pitches, opening hours, prices, pitches.is_open) is today's for any week.

create table public.founder_kpi_emails (
  week_start date primary key,
  kpis jsonb not null,
  sent_at timestamptz not null default now()
);

alter table public.founder_kpi_emails enable row level security;
revoke all on public.founder_kpi_emails from public, anon, authenticated;
grant select, insert on public.founder_kpi_emails to service_role;

-- Hours in a tsmultirange.
create or replace function public.founder_kpi_hours(p_ranges tsmultirange)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select coalesce(sum(extract(epoch from upper(r) - lower(r))), 0) / 3600
  from unnest(p_ranges) as r;
$$;

-- The bookings KPIs 1-3 count: Booking v2 app bookings (booking_kind set) at
-- live venues, without the founders' own (app_admins).
create or replace function public.founder_kpi_bookings()
returns table (id uuid, created_by uuid, created_at timestamptz, booking_day date, status text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.created_by, b.created_at, b.booking_day, b.status
  from public.venue_bookings b
  join public.venues v on v.id = b.venue_id
  where b.booking_type = 'user_booking'
    and b.booking_kind is not null
    and v.is_live
    and not exists (select 1 from public.app_admins a where a.profile_id = b.created_by);
$$;

-- The KPIs of the week starting p_week_start (a Monday, Cyprus date):
--
-- 1 bookings  Booking v2 app bookings (booking_kind set) at live venues:
--     made                      created in the week
--     played                    kickoff in the week, not cancelled
--     cancelled_by_people       a cancellation that ended the booking was
--                               logged in the week (player, captain or venue)
--     cancelled_due             cancelled, kickoff was in the week (any reason)
--     cancelled_due_automatic   of those, with no cancellation logged (lapsed)
-- 2 bookers  (booker = created_by, those same bookings, any status)
--     recurring   booked in the week and in the 4 weeks before it
--     frequent    2+ bookings made in the 4 weeks ending this Sunday
-- 3 shares  of the games played in the week:
--     app             card shares paid or covered, plus cash parts the player
--                     paid by card in the app after the match
--                     (cash_paid_by_card: cash_received_at set, by null)
--     cash            cash ticked at the venue by staff (cash_received_by set)
--     guarantee_cash  unticked cash taken from the booker's guarantee
--     app_pct         app / (app + cash), rounded; null when both are 0
-- 4 venues_live  live, at least one pitch, a price for every format offered
--     (the pitches' formats and the venue's combinations)
-- 5 venues  per live venue (as in 4), per open pitch, per day: opening hours
--     (none on a closure day) minus blocks minus Training (owner_block)
--     = open_h; training_h what Training took; app_h pitch-hours of app
--     bookings (any app build) and counter_h of walk-in and phone bookings,
--     not cancelled, inside the week; app_pct = app_h / open_h, rounded
--     (null when nothing was open).
create or replace function public.founder_kpis(p_week_start date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ws date := p_week_start;
  -- Cyprus midnight at each edge, for timestamptz columns.
  v_t0 timestamptz;
  v_t1 timestamptz;
  v_before timestamptz;
  v_four_weeks timestamptz;
  v_week tsrange;
  v_bookings jsonb;
  v_bookers jsonb;
  v_shares jsonb;
  v_live integer;
  v_venues jsonb;
begin
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'not_a_monday';
  end if;
  v_t0 := v_ws::timestamp at time zone 'Asia/Nicosia';
  v_t1 := (v_ws + 7)::timestamp at time zone 'Asia/Nicosia';
  v_before := (v_ws - 28)::timestamp at time zone 'Asia/Nicosia';
  v_four_weeks := (v_ws - 21)::timestamp at time zone 'Asia/Nicosia';
  -- Booking days and pitch slots are Cyprus wall-clock time already.
  v_week := tsrange(v_ws::timestamp, (v_ws + 7)::timestamp, '[)');

  -- 1
  select jsonb_build_object(
    'made', count(*) filter (where b.created_at >= v_t0 and b.created_at < v_t1),
    'played', count(*) filter (where b.booking_day >= v_ws and b.booking_day < v_ws + 7
                                 and b.status is distinct from 'cancelled'),
    'cancelled_by_people', count(*) filter (
      where exists (select 1 from public.booking_cancellations c
                    where c.booking_id = b.id and c.ends_booking and c.cancelled_at >= v_t0 and c.cancelled_at < v_t1)),
    'cancelled_due', count(*) filter (where b.status = 'cancelled' and b.booking_day >= v_ws and b.booking_day < v_ws + 7),
    'cancelled_due_automatic', count(*) filter (
      where b.status = 'cancelled' and b.booking_day >= v_ws and b.booking_day < v_ws + 7
        and not exists (select 1 from public.booking_cancellations c where c.booking_id = b.id and c.ends_booking))
  )
  into v_bookings
  from public.founder_kpi_bookings() b;

  -- 2
  select jsonb_build_object(
    'recurring', (
      select count(distinct b.created_by)
      from public.founder_kpi_bookings() b
      where b.created_at >= v_t0 and b.created_at < v_t1
        and exists (select 1 from public.founder_kpi_bookings() e
                    where e.created_by = b.created_by and e.created_at >= v_before and e.created_at < v_t0)),
    'frequent', (
      select count(*)
      from (select b.created_by
            from public.founder_kpi_bookings() b
            where b.created_by is not null and b.created_at >= v_four_weeks and b.created_at < v_t1
            group by b.created_by
            having count(*) >= 2) as f)
  )
  into v_bookers;

  -- 3
  with played as (
    select b.id from public.founder_kpi_bookings() b
    where b.booking_day >= v_ws and b.booking_day < v_ws + 7 and b.status is distinct from 'cancelled'
  ),
  shares as (
    select
      count(*) filter (where (s.payment_method = 'card' and s.status in ('paid', 'covered'))
                          or (s.payment_method = 'cash' and s.status not in ('refunded', 'cancelled')
                              and s.cash_received_at is not null and s.cash_received_by is null)) as app,
      count(*) filter (where s.payment_method = 'cash' and s.status not in ('refunded', 'cancelled')
                         and s.cash_received_by is not null) as cash
    from public.booking_payment_shares s
    join played p on p.id = s.booking_id
    where not exists (select 1 from public.app_admins a where a.profile_id = s.profile_id)
  )
  select jsonb_build_object(
    'app', s.app,
    'cash', s.cash,
    'guarantee_cash', (
      select count(*)
      from public.booking_collection_items i
      join played p on p.id = i.booking_id
      where i.kind = 'unpaid_cash' and i.status = 'covered'
        and not exists (select 1 from public.app_admins a where a.profile_id = i.profile_id)),
    'app_pct', case when s.app + s.cash > 0 then round(100.0 * s.app / (s.app + s.cash))::integer end
  )
  into v_shares
  from shares s;

  -- 4 and 5
  with live as (
    select v.id, v.name
    from public.venues v
    where v.is_live
      and exists (select 1 from public.pitches p where p.venue_id = v.id)
      and not exists (
        select 1
        from (select unnest(p.formats) as format from public.pitches p where p.venue_id = v.id
              union
              select c.format from public.pitch_combinations c where c.venue_id = v.id) as offered
        where not exists (select 1 from public.price_rules r where r.venue_id = v.id and r.format = offered.format))
  ),
  pitch_days as (
    select l.id as venue_id, p.id as pitch_id, g.day::date as day,
           tsmultirange(tsrange(g.day::date + h.opens, g.day::date + h.closes, '[)')) as opening
    from live l
    join public.pitches p on p.venue_id = l.id and p.is_open
    cross join generate_series(v_ws::timestamp, (v_ws + 6)::timestamp, interval '1 day') as g (day)
    cross join lateral public.venue_hours_on(l.id, g.day::date) as h
    where not h.closed and h.opens is not null
  ),
  free as (
    select d.venue_id, d.pitch_id, d.day,
           d.opening - coalesce((
             select range_agg(case when vb.starts_at is null
                                   then tsrange(d.day::timestamp, (d.day + 1)::timestamp, '[)')
                                   else tsrange(d.day + vb.starts_at, d.day + vb.ends_at, '[)') end)
             from public.venue_blocks vb
             where vb.venue_id = d.venue_id and vb.block_day = d.day
               and (vb.pitch_id is null or vb.pitch_id = d.pitch_id)), '{}'::tsmultirange) as unblocked
    from pitch_days d
  ),
  open_time as (
    select f.venue_id,
           sum(public.founder_kpi_hours(f.unblocked - t.training)) as open_h,
           sum(public.founder_kpi_hours(f.unblocked) - public.founder_kpi_hours(f.unblocked - t.training)) as training_h
    from free f
    cross join lateral (
      select coalesce(range_agg(bp.slot), '{}'::tsmultirange) as training
      from public.booking_pitches bp
      join public.venue_bookings b on b.id = bp.booking_id
      where bp.pitch_id = f.pitch_id and b.booking_type = 'owner_block' and b.status is distinct from 'cancelled'
        and bp.slot && tsrange(f.day::timestamp, (f.day + 1)::timestamp, '[)')
    ) as t
    group by f.venue_id
  ),
  booked as (
    select b.venue_id,
           sum(extract(epoch from upper(bp.slot * v_week) - lower(bp.slot * v_week)))
             filter (where b.booking_type = 'user_booking') / 3600 as app_h,
           sum(extract(epoch from upper(bp.slot * v_week) - lower(bp.slot * v_week)))
             filter (where b.booking_type = 'counter') / 3600 as counter_h
    from public.booking_pitches bp
    join public.venue_bookings b on b.id = bp.booking_id
    where b.venue_id in (select id from live)
      and bp.slot && v_week
      and b.status is distinct from 'cancelled'
      and (b.booking_type = 'user_booking'
           or (b.booking_type = 'counter'
               and exists (select 1 from public.venue_counter_bookings c
                           where c.booking_id = b.id and c.cancelled_at is null)))
      and not exists (select 1 from public.app_admins a where a.profile_id = b.created_by)
    group by b.venue_id
  ),
  per_venue as (
    select l.name,
           round(coalesce(o.open_h, 0), 1) as open_h,
           round(coalesce(k.app_h, 0), 1) as app_h,
           round(coalesce(k.counter_h, 0), 1) as counter_h,
           round(coalesce(o.training_h, 0), 1) as training_h,
           case when coalesce(o.open_h, 0) > 0 then round(100.0 * coalesce(k.app_h, 0) / o.open_h)::integer end as app_pct
    from live l
    left join open_time o on o.venue_id = l.id
    left join booked k on k.venue_id = l.id
  )
  select (select count(*) from live),
         coalesce((select jsonb_agg(jsonb_build_object('name', v.name, 'open_h', v.open_h, 'app_h', v.app_h,
                                                       'counter_h', v.counter_h, 'training_h', v.training_h,
                                                       'app_pct', v.app_pct)
                                    order by v.name)
                   from per_venue v), '[]'::jsonb)
  into v_live, v_venues;

  return jsonb_build_object(
    'week_start', v_ws,
    'bookings', v_bookings,
    'bookers', v_bookers,
    'shares', v_shares,
    'venues_live', v_live,
    'venues', v_venues
  );
end;
$$;

-- What was emailed for that week, or null if it hasn't been.
create or replace function public.founder_kpis_sent(p_week_start date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select e.kpis from public.founder_kpi_emails e where e.week_start = p_week_start;
$$;

-- Logs a week as emailed, once. False if it already was.
create or replace function public.founder_kpis_mark_sent(p_week_start date, p_kpis jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted integer;
begin
  insert into public.founder_kpi_emails (week_start, kpis) values (p_week_start, p_kpis)
  on conflict (week_start) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted = 1;
end;
$$;

revoke all on function public.founder_kpi_hours(tsmultirange) from public, anon, authenticated;
grant execute on function public.founder_kpi_hours(tsmultirange) to service_role;
revoke all on function public.founder_kpi_bookings() from public, anon, authenticated;
grant execute on function public.founder_kpi_bookings() to service_role;
revoke all on function public.founder_kpis(date) from public, anon, authenticated;
grant execute on function public.founder_kpis(date) to service_role;
revoke all on function public.founder_kpis_sent(date) from public, anon, authenticated;
grant execute on function public.founder_kpis_sent(date) to service_role;
revoke all on function public.founder_kpis_mark_sent(date, jsonb) from public, anon, authenticated;
grant execute on function public.founder_kpis_mark_sent(date, jsonb) to service_role;
