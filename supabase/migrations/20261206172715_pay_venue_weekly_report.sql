-- N1: venue Insights and the Monday weekly report (spec 05 section 12;
-- decisions answered 5 December 2026, and 6 December by Anghelo).
--   * The report goes to the venue's contact email from Venue > Contact only
--     (decision 1). That field is new: it lives in venue_report_settings, not
--     in venues, because every signed-in user can read venues rows (the
--     "Signed-in users read visible venues" policy). The table is read and
--     written only through the functions below. No email, no report; the
--     dashboard's Insights still work.
--   * The week is Monday 00:00 to Sunday 23:59 Cyprus time, sent Monday at
--     08:00 Cyprus time (decision 2) by notify-venue-weekly-report.
--   * A venue can turn the email off; on by default (decision 5). The one
--     switch is on the Insights screen's "Contact and weekly email" row
--     (decision 7, Panos, 6 December; Venue > Contact keeps only the Email
--     field, Anghelo's call).
--   * venue_weekly_kpis: aggregates only, no player names, emails or phones.
--       bookings.made       made in the week (created_at, Cyprus)
--       bookings.played     due in the week (booking_day), not cancelled, ended
--       bookings.cancelled  due in the week, cancelled
--       app_bookings        due in the week, not cancelled, booked in the app
--       counter_bookings    the same, walk-in and phone (venue_counter_bookings)
--       revenue_cents       the Money screen's Total for the week: venue_cents
--                           of revenue_rows, all four sources, dated by when
--                           the money moved; F1's fee per app player is in it
--                           (Anghelo, 6 December)
--       no_shows            final no-shows (match_attendance_state) of games
--                           that kicked off in the week
--       occupancy           hours booked (app and counter) / open hours, per
--                           pitch, by day and by hour; open hours are the
--                           opening hours of each open pitch less closures,
--                           blocks (V1 training is blocks) and old owner_block
--                           training, as founder_kpis counts them
--       occupancy.busiest, occupancy.quietest
--                           the fullest and emptiest open day (decision 6,
--                           Panos, 6 December): closed days left out, a tie is
--                           the earlier day, none without booked hours
--       rating              the all-time venue_rating, as venue_page (hidden
--                           below venue_rating_min_count; Anghelo, 6 December)
--     Made, played and cancelled follow founder_kpis (my call). "Slots Futty
--     filled that would have been empty" is not measured (decision 4).
--   * venue_reports_sent: one row per venue and week, claimed before the
--     email is sent and released if it fails, so a week is never sent twice
--     (my call).
--
-- Re-created from its latest definition (the diff is in the PR):
--   set_venue_contact (20261205103138_match_game_feedback): plus p_email.

-- ---- The settings ------------------------------------------------------------------------

create table public.venue_report_settings (
  venue_id uuid primary key references public.venues (id) on delete cascade,
  contact_email text check (contact_email is null or char_length(contact_email) <= 254),
  weekly_report_on boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.venue_report_settings enable row level security;
revoke all on public.venue_report_settings from public, anon, authenticated;
grant all on public.venue_report_settings to service_role;

-- ---- set_venue_contact: plus the contact email -------------------------------------------

drop function public.set_venue_contact(uuid, text, text, text);

-- As 20261205103138, plus p_email: the venue's contact email, where the
-- weekly report goes. Up to 254 characters, one @, a dot in the domain, no
-- spaces (invalid_email). Blank clears it; null (an app build from before N1)
-- leaves it as it is (my call).
create function public.set_venue_contact(p_venue_id uuid, p_phone text, p_website text, p_google_review_url text,
                                         p_email text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := nullif(btrim(p_phone), '');
  v_website text := nullif(btrim(p_website), '');
  v_review text := nullif(btrim(p_google_review_url), '');
  v_email text := nullif(btrim(p_email), '');
  v_host text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;

  if v_phone is not null
     and (v_phone !~ '^\+?[0-9 ()-]{6,20}$' or char_length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 6) then
    raise exception 'invalid_phone';
  end if;

  if v_website is not null then
    if v_website !~* '^[a-z][a-z0-9+.-]*:' then
      v_website := 'https://' || v_website;
    end if;
    if char_length(v_website) > 200
       or v_website !~* '^https?://[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]+)?(/[^[:space:]]*)?$' then
      raise exception 'invalid_website';
    end if;
  end if;

  -- A Google review link only (Panos, 5 December): https, and the host,
  -- lower-cased and compared exactly, is google.com or a subdomain of it,
  -- g.page or maps.app.goo.gl. No user part, no port.
  if v_review is not null then
    if v_review !~* '^[a-z][a-z0-9+.-]*:' then
      v_review := 'https://' || v_review;
    end if;
    v_host := lower(substring(v_review from '^[Hh][Tt][Tt][Pp][Ss]://([A-Za-z0-9.-]+)(/[^[:space:]]*)?$'));
    if char_length(v_review) > 200
       or v_host is null
       or not (v_host ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)*google\.com$'
               or v_host in ('g.page', 'maps.app.goo.gl')) then
      raise exception 'invalid_review_link';
    end if;
  end if;

  -- N1: the contact email.
  if v_email is not null
     and (char_length(v_email) > 254 or v_email !~ '^[^@[:space:],;]+@[^@[:space:],;]+\.[^@[:space:],;.]+$') then
    raise exception 'invalid_email';
  end if;

  update public.venues set phone = v_phone, website = v_website, google_review_url = v_review where id = p_venue_id;
  if p_email is not null then
    insert into public.venue_report_settings (venue_id, contact_email) values (p_venue_id, v_email)
    on conflict (venue_id) do update set contact_email = excluded.contact_email, updated_at = now();
  end if;
  return jsonb_build_object('phone', v_phone, 'website', v_website, 'google_review_url', v_review,
                            'email', (select s.contact_email from public.venue_report_settings s
                                      where s.venue_id = p_venue_id));
end;
$$;

revoke all on function public.set_venue_contact(uuid, text, text, text, text) from public, anon;
grant execute on function public.set_venue_contact(uuid, text, text, text, text) to authenticated, service_role;

-- Staff: the contact email and whether the weekly email is on. Only here:
-- venue_page is public and never has the email.
create function public.venue_weekly_email_settings(p_venue_id uuid)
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
  return jsonb_build_object(
    'email', (select s.contact_email from public.venue_report_settings s where s.venue_id = p_venue_id),
    'weekly_report_on', coalesce((select s.weekly_report_on from public.venue_report_settings s
                                  where s.venue_id = p_venue_id), true));
end;
$$;

revoke all on function public.venue_weekly_email_settings(uuid) from public, anon;
grant execute on function public.venue_weekly_email_settings(uuid) to authenticated, service_role;

-- Staff turn the weekly email on or off (decision 5).
create function public.set_venue_weekly_report(p_venue_id uuid, p_on boolean)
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
  insert into public.venue_report_settings (venue_id, weekly_report_on) values (p_venue_id, p_on)
  on conflict (venue_id) do update set weekly_report_on = excluded.weekly_report_on, updated_at = now();
end;
$$;

revoke all on function public.set_venue_weekly_report(uuid, boolean) from public, anon;
grant execute on function public.set_venue_weekly_report(uuid, boolean) to authenticated, service_role;

-- ---- The numbers ---------------------------------------------------------------------------

-- Internal: one week's numbers for one venue (see the top of this file).
create function public.venue_weekly_kpis_internal(p_venue_id uuid, p_week_start date)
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
  v_bookings jsonb;
  v_revenue jsonb;
  v_no_shows integer;
  v_occupancy jsonb;
begin
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'not_a_monday';
  end if;
  v_t0 := v_ws::timestamp at time zone 'Asia/Nicosia';
  v_t1 := (v_ws + 7)::timestamp at time zone 'Asia/Nicosia';

  -- Bookings: app and counter (walk-in and phone); training is not a booking.
  with b as (
    select b.created_at, b.booking_day, b.end_time, b.booking_type, c.source,
           (b.status = 'cancelled' or c.cancelled_at is not null) as cancelled
    from public.venue_bookings b
    left join public.venue_counter_bookings c on c.booking_id = b.id
    where b.venue_id = p_venue_id
      and (b.booking_type = 'user_booking' or (b.booking_type = 'counter' and c.booking_id is not null))
  )
  select jsonb_build_object(
    'bookings', jsonb_build_object(
      'made', count(*) filter (where b.created_at >= v_t0 and b.created_at < v_t1),
      'played', count(*) filter (where b.booking_day >= v_ws and b.booking_day < v_ws + 7 and not b.cancelled
                                   and public.booking_ends_at(b.booking_day, b.end_time) <= now()),
      'cancelled', count(*) filter (where b.booking_day >= v_ws and b.booking_day < v_ws + 7 and b.cancelled)),
    'app_bookings', count(*) filter (where b.booking_day >= v_ws and b.booking_day < v_ws + 7 and not b.cancelled
                                       and b.booking_type = 'user_booking'),
    'counter_bookings', jsonb_build_object(
      'walk_in', count(*) filter (where b.booking_day >= v_ws and b.booking_day < v_ws + 7 and not b.cancelled
                                    and b.source = 'walk_in'),
      'phone', count(*) filter (where b.booking_day >= v_ws and b.booking_day < v_ws + 7 and not b.cancelled
                                  and b.source = 'phone')))
  into v_bookings
  from b;

  -- Money: the Money screen's rows for the week, so the Total is the same.
  with r as (select * from public.revenue_rows(p_venue_id, v_t0, v_t1))
  select jsonb_build_object(
    'revenue_cents', coalesce((select sum(r.venue_cents) from r), 0)::integer,
    'revenue_sources', (
      select jsonb_object_agg(src.source, coalesce((select sum(r.venue_cents) from r where r.source = src.source), 0)::integer)
      from unnest(array['app_card', 'app_cash', 'walk_in', 'phone']) as src (source)))
  into v_revenue;

  select count(*)::integer
  into v_no_shows
  from public.matches m
  join public.match_players mp on mp.match_id = m.id
  where m.venue_id = p_venue_id and m.kickoff_at >= v_t0 and m.kickoff_at < v_t1 and mp.profile_id is not null
    and public.match_attendance_state(m.id, mp.profile_id) = 'no_show';

  -- How full. Booking days and pitch slots are Cyprus wall-clock time already.
  with pitch_days as (
    select p.id as pitch_id, p.name, p.sort_order, d.day,
           tsrange(d.day::timestamp, (d.day + 1)::timestamp, '[)') as whole_day,
           case when p.is_open and not h.closed and h.opens is not null
                then tsmultirange(tsrange(d.day + h.opens, d.day + h.closes, '[)'))
                else '{}'::tsmultirange end as opening
    from public.pitches p
    cross join (select v_ws + i as day from generate_series(0, 6) as i) as d
    cross join lateral public.venue_hours_on(p_venue_id, d.day) as h
    where p.venue_id = p_venue_id
  ),
  ranges as (
    select pd.pitch_id, pd.name, pd.sort_order, pd.day,
           pd.opening
             - coalesce((
                 select range_agg(case when vb.starts_at is null then pd.whole_day
                                       else tsrange(pd.day + vb.starts_at, pd.day + vb.ends_at, '[)') end)
                 from public.venue_blocks vb
                 where vb.venue_id = p_venue_id and vb.block_day = pd.day
                   and (vb.pitch_id is null or vb.pitch_id = pd.pitch_id)), '{}'::tsmultirange)
             - coalesce((
                 select range_agg(bp.slot)
                 from public.booking_pitches bp
                 join public.venue_bookings b on b.id = bp.booking_id
                 where bp.pitch_id = pd.pitch_id and b.booking_type = 'owner_block'
                   and b.status is distinct from 'cancelled' and bp.slot && pd.whole_day), '{}'::tsmultirange)
             as open_mr,
           coalesce((
             select range_agg(bp.slot * pd.whole_day)
             from public.booking_pitches bp
             join public.venue_bookings b on b.id = bp.booking_id
             where bp.pitch_id = pd.pitch_id and b.venue_id = p_venue_id
               and b.status is distinct from 'cancelled' and bp.slot && pd.whole_day
               and (b.booking_type = 'user_booking'
                    or (b.booking_type = 'counter'
                        and exists (select 1 from public.venue_counter_bookings c
                                    where c.booking_id = b.id and c.cancelled_at is null)))), '{}'::tsmultirange)
             as booked_mr
    from pitch_days pd
  ),
  hours as (
    select r.*, public.founder_kpi_hours(r.open_mr) as open_h, public.founder_kpi_hours(r.booked_mr) as booked_h
    from ranges r
  ),
  cells as (
    select extract(isodow from h.day)::integer as isodow, g.hour,
           sum(public.founder_kpi_hours(h.open_mr * tsmultirange(tsrange(h.day + make_interval(hours => g.hour),
                                                                         h.day + make_interval(hours => g.hour + 1), '[)'))))
             as open_h,
           sum(public.founder_kpi_hours(h.booked_mr * tsmultirange(tsrange(h.day + make_interval(hours => g.hour),
                                                                           h.day + make_interval(hours => g.hour + 1), '[)'))))
             as booked_h
    from hours h
    cross join generate_series(0, 23) as g (hour)
    group by 1, 2
  )
  select jsonb_build_object(
    'booked_h', round(coalesce(sum(h.booked_h), 0), 1),
    'open_h', round(coalesce(sum(h.open_h), 0), 1),
    'pct', case when sum(h.open_h) > 0 then round(100.0 * sum(h.booked_h) / sum(h.open_h))::integer end,
    'by_pitch', coalesce((
      select jsonb_agg(jsonb_build_object('pitch_id', x.pitch_id, 'name', x.name, 'booked_h', round(x.booked_h, 1),
                                          'open_h', round(x.open_h, 1),
                                          'pct', case when x.open_h > 0 then round(100.0 * x.booked_h / x.open_h)::integer end)
                       order by x.sort_order, x.name)
      from (select hp.pitch_id, hp.name, hp.sort_order, sum(hp.booked_h) as booked_h, sum(hp.open_h) as open_h
            from hours hp group by hp.pitch_id, hp.name, hp.sort_order) as x
      where x.open_h > 0 or x.booked_h > 0), '[]'::jsonb),
    'by_day', (
      select jsonb_agg(jsonb_build_object('day', x.day, 'booked_h', round(x.booked_h, 1), 'open_h', round(x.open_h, 1),
                                          'pct', case when x.open_h > 0 then round(100.0 * x.booked_h / x.open_h)::integer end)
                       order by x.day)
      from (select v_ws + i as day,
                   coalesce((select sum(hd.booked_h) from hours hd where hd.day = v_ws + i), 0) as booked_h,
                   coalesce((select sum(hd.open_h) from hours hd where hd.day = v_ws + i), 0) as open_h
            from generate_series(0, 6) as i) as x),
    'by_hour', coalesce((
      select jsonb_agg(jsonb_build_object('isodow', c.isodow, 'hour', c.hour, 'booked_h', round(c.booked_h, 1),
                                          'open_h', round(c.open_h, 1),
                                          'pct', case when c.open_h > 0 then round(100.0 * c.booked_h / c.open_h)::integer end)
                       order by c.isodow, c.hour)
      from cells c
      where c.open_h > 0 or c.booked_h > 0), '[]'::jsonb),
    -- Decision 6 (Panos, 6 December): the busiest and quietest day by how
    -- full (hours booked / open hours, compared before rounding). A day the
    -- venue was closed (no open hours) is left out; a tie is the earlier
    -- day; no booked hours all week, neither.
    'busiest', (
      select jsonb_build_object('day', x.day, 'pct', round(100.0 * x.booked_h / x.open_h)::integer)
      from (select hd.day, sum(hd.booked_h) as booked_h, sum(hd.open_h) as open_h from hours hd group by hd.day) as x
      where x.open_h > 0 and (select sum(hb.booked_h) from hours hb) > 0
      order by x.booked_h / x.open_h desc, x.day
      limit 1),
    'quietest', (
      select jsonb_build_object('day', x.day, 'pct', round(100.0 * x.booked_h / x.open_h)::integer)
      from (select hd.day, sum(hd.booked_h) as booked_h, sum(hd.open_h) as open_h from hours hd group by hd.day) as x
      where x.open_h > 0 and (select sum(hb.booked_h) from hours hb) > 0
      order by x.booked_h / x.open_h, x.day
      limit 1))
  into v_occupancy
  from hours h;

  return jsonb_build_object('week_start', v_ws, 'week_end', v_ws + 6)
         || v_bookings
         || v_revenue
         || jsonb_build_object('no_shows', v_no_shows, 'occupancy', v_occupancy,
                               'rating', public.venue_rating(p_venue_id));
end;
$$;

revoke all on function public.venue_weekly_kpis_internal(uuid, date) from public, anon, authenticated;
grant execute on function public.venue_weekly_kpis_internal(uuid, date) to service_role;

-- Staff: one week's numbers, this week or an earlier one. Anyone else
-- (another venue's staff, a player, a venue that doesn't exist) gets
-- not_found.
create function public.venue_weekly_kpis(p_venue_id uuid, p_week_start date)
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
  if p_venue_id is null or not public.is_venue_staff(p_venue_id) then
    raise exception 'not_found';
  end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'not_a_monday';
  end if;
  if p_week_start > date_trunc('week', (now() at time zone 'Asia/Nicosia'))::date then
    raise exception 'invalid_week';
  end if;
  return public.venue_weekly_kpis_internal(p_venue_id, p_week_start);
end;
$$;

revoke all on function public.venue_weekly_kpis(uuid, date) from public, anon;
grant execute on function public.venue_weekly_kpis(uuid, date) to authenticated, service_role;

-- ---- The Monday email ----------------------------------------------------------------------

-- One row per venue and week: claimed just before the email is sent,
-- removed again if sending fails, so a week is never sent twice.
create table public.venue_reports_sent (
  venue_id uuid not null references public.venues (id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  sent_at timestamptz not null default now(),
  primary key (venue_id, week_start)
);

alter table public.venue_reports_sent enable row level security;
revoke all on public.venue_reports_sent from public, anon, authenticated;
grant all on public.venue_reports_sent to service_role;

-- The venues to send p_week_start's report to: live, not the demo venue,
-- with a contact email, the email on, and not sent yet.
create function public.venue_weekly_reports_due(p_week_start date)
returns table (venue_id uuid, venue_name text, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.name, s.contact_email
  from public.venues v
  join public.venue_report_settings s on s.venue_id = v.id
  where v.is_live and not v.is_demo
    and s.contact_email is not null and s.weekly_report_on
    and not exists (select 1 from public.venue_reports_sent r where r.venue_id = v.id and r.week_start = p_week_start)
  order by v.name, v.id;
$$;

-- Claims a venue's week: true if this run may send it, false if it is taken.
create function public.venue_report_claim(p_venue_id uuid, p_week_start date)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted integer;
begin
  insert into public.venue_reports_sent (venue_id, week_start) values (p_venue_id, p_week_start)
  on conflict (venue_id, week_start) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted = 1;
end;
$$;

-- Gives a claimed week back after a failure, so the next run tries again.
create function public.venue_report_release(p_venue_id uuid, p_week_start date)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.venue_reports_sent where venue_id = p_venue_id and week_start = p_week_start;
$$;

revoke all on function public.venue_weekly_reports_due(date) from public, anon, authenticated;
grant execute on function public.venue_weekly_reports_due(date) to service_role;
revoke all on function public.venue_report_claim(uuid, date) from public, anon, authenticated;
grant execute on function public.venue_report_claim(uuid, date) to service_role;
revoke all on function public.venue_report_release(uuid, date) from public, anon, authenticated;
grant execute on function public.venue_report_release(uuid, date) to service_role;
