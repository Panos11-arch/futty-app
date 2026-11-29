-- S20B: the next game on the lock screen (decided by Panos, 22 and 29
-- November). An iOS Live Activity, started remotely by an APNs push
-- (push-to-start) so it appears even when the app is closed, then updated
-- (paid count, kick-off) and ended (end of the booking, cancelled, left,
-- switched off) by the live-activity-pushes Edge Function.
--
-- Decided by Panos, 29 November:
--   * Apple ends a Live Activity 8 hours after it starts, so it starts
--     8 hours before the END of the booking (a 1-hour game: 7 hours before
--     kick-off), or when the player joins the booking, if later; it ends at
--     the end of the booking.
--   * "8/10 paid": paid spots of the spots held, as the venue roster and the
--     24-hour reminder count them (booking_unpaid_count).
--   * A push-started activity can only be updated or ended once the app has
--     run and sent its update token (expo-widgets 55 doesn't report it in
--     the background); until then it counts down by itself.
--   * Android gets no push: the app shows an ongoing notification itself.
-- The 24-hour reminder (match_reminder_24h) is unchanged.
--
--   1. live_activity_start_tokens: each iPhone's push-to-start token.
--   2. live_activities: one per player per booking, with its update token.
--   3. The setting: notification type next_game_lock_screen (Settings →
--      Notifications, "Next game on the lock screen"; on by default). It is
--      only a setting: nothing is ever sent through send_notification.
--   4. The app: register_live_activity_start_token,
--      register_live_activity_token (an activity the app started or found).
--   5. The job: live_activities_due (what to start, update or end now),
--      live_activity_sent (what was sent), live_activity_token_gone.
--   6. apns_provider_tokens: the signed APNs token, reused for 40 minutes
--      (Apple refuses a new one more often than every 20 minutes).
-- No existing function or table is changed.

-- ---- 1. Push-to-start tokens ---------------------------------------------------------------

create table public.live_activity_start_tokens (
  token text primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- APNs environment that accepted this token; null until a push went through.
  environment text constraint live_activity_start_tokens_environment_check check (environment in ('sandbox', 'production')),
  updated_at timestamptz not null default now()
);
create index live_activity_start_tokens_profile_idx on public.live_activity_start_tokens (profile_id);

alter table public.live_activity_start_tokens enable row level security;
revoke all on public.live_activity_start_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.live_activity_start_tokens to service_role;

comment on table public.live_activity_start_tokens is
  'S20B: each iPhone''s Live Activity push-to-start token. Written by register_live_activity_start_token; read by live-activity-pushes only.';

-- ---- 2. One Live Activity per player per booking ---------------------------------------------

create table public.live_activities (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.venue_bookings (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- starting: push-to-start sent, no update token yet; active: the app sent
  -- its update token; ended: nothing more is sent.
  status text not null default 'starting'
    constraint live_activities_status_check check (status in ('starting', 'active', 'ended')),
  activity_token text,
  environment text constraint live_activities_environment_check check (environment in ('sandbox', 'production')),
  -- What the activity shows now (the last props sent, or started with).
  props jsonb,
  started_at timestamptz not null default now(),
  start_attempts integer not null default 0,
  last_sent_at timestamptz,
  last_error text,
  ended_at timestamptz,
  end_reason text constraint live_activities_end_reason_check
    check (end_reason in ('booking_end', 'cancelled', 'left', 'switched_off', 'start_failed')),
  constraint live_activities_one unique (booking_id, profile_id),
  constraint live_activities_ended_check check ((status = 'ended') = (ended_at is not null and end_reason is not null))
);
create index live_activities_open_idx on public.live_activities (status) where status <> 'ended';

alter table public.live_activities enable row level security;
revoke all on public.live_activities from public, anon, authenticated;
grant select, insert, update, delete on public.live_activities to service_role;

comment on table public.live_activities is
  'S20B: the lock-screen next game, one per player per booking: started by push-to-start or by the app, updated and ended by live-activity-pushes. service_role only.';

-- ---- 3. The setting ------------------------------------------------------------------------

insert into public.notification_types (type, always_sent, default_enabled) values ('next_game_lock_screen', false, true)
on conflict (type) do nothing;

-- ---- Helpers ---------------------------------------------------------------------------------

-- Does the player want the next game on the lock screen? (On unless switched off.)
create function public.live_activity_wanted(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.enabled from public.notification_settings s
     where s.profile_id = p_profile_id and s.type = 'next_game_lock_screen'),
    (select t.default_enabled from public.notification_types t where t.type = 'next_game_lock_screen'),
    true);
$$;

-- The player's spot in a confirmed app booking: his share holding a spot.
create function public.live_activity_share(p_booking_id uuid, p_profile_id uuid)
returns public.booking_payment_shares
language sql
stable
security definer
set search_path = ''
as $$
  select s.* from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.profile_id = p_profile_id
    and s.status in ('pending', 'authorized', 'paid', 'covered')
  order by s.created_at
  limit 1;
$$;

-- When the activity may start for a player: 8 hours before the end of the
-- booking, or when he joined it, if later.
create function public.live_activity_starts_at(p_ends_at timestamptz, p_joined_at timestamptz)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select greatest(p_ends_at - interval '8 hours', p_joined_at);
$$;

-- What the activity shows, from the server (p_now decides "playing").
--   bookingId, venue, pitch (the booking's pitches, by name), format,
--   kickoffAt, endsAt (ISO), time ('20:00', Cyprus), paid and spots
--   ("8/10 paid"), weather (Apple's conditionCode for the kick-off hour from
--   the venue's cached forecast, or null), status ('upcoming' or 'playing').
create function public.live_activity_props(p_booking_id uuid, p_now timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.venue_bookings;
  v_kickoff timestamptz;
  v_ends timestamptz;
  v_spots integer;
  v_unpaid integer;
  v_weather text;
begin
  select * into v from public.venue_bookings where id = p_booking_id;
  if not found then
    return null;
  end if;
  v_kickoff := (v.booking_day + v.start_time) at time zone 'Asia/Nicosia';
  v_ends := public.booking_ends_at(v.booking_day, v.end_time);
  select count(*)::integer into v_spots from public.booking_payment_shares s
  where s.booking_id = v.id and s.status in ('pending', 'authorized', 'paid', 'covered');
  v_unpaid := public.booking_unpaid_count(v.id);
  select h ->> 'conditionCode' into v_weather
  from public.weather_cache c, jsonb_array_elements(coalesce(c.body -> 'hours', '[]'::jsonb)) h
  where c.cache_key = 'venue:' || v.venue_id
    and (h ->> 'forecastStart')::timestamptz <= v_kickoff
    and (h ->> 'forecastStart')::timestamptz > v_kickoff - interval '1 hour'
  limit 1;

  return jsonb_build_object(
    'bookingId', v.id,
    'venue', (select ve.name from public.venues ve where ve.id = v.venue_id),
    'pitch', (select string_agg(p.name, ', ' order by p.sort_order, p.name)
              from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id
              where bp.booking_id = v.id),
    'format', v.format,
    'kickoffAt', to_char(v_kickoff at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'endsAt', to_char(v_ends at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'time', to_char(v_kickoff at time zone 'Asia/Nicosia', 'HH24:MI'),
    'paid', v_spots - v_unpaid,
    'spots', v_spots,
    'weather', v_weather,
    'status', case when p_now >= v_kickoff then 'playing' else 'upcoming' end);
end;
$$;

-- ---- 4. The app ----------------------------------------------------------------------------

-- The app sends the iPhone's push-to-start token (expo-widgets
-- addPushToStartTokenListener). A token moves to whoever signed in last on
-- that phone.
create function public.register_live_activity_start_token(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'not_signed_in';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{32,}$' or length(p_token) > 512 then
    raise exception 'invalid_token';
  end if;
  insert into public.live_activity_start_tokens (token, profile_id)
  values (p_token, v_me)
  on conflict (token) do update
  set profile_id = excluded.profile_id,
      environment = case when live_activity_start_tokens.profile_id = excluded.profile_id
                         then live_activity_start_tokens.environment end,
      updated_at = now();
end;
$$;

-- The app sends a running activity's update token: one it started when the
-- player opened the booking, or a push-started one it found on launch. Only
-- for a player holding a spot in that booking.
create function public.register_live_activity_token(p_booking_id uuid, p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
begin
  if v_me is null then
    raise exception 'not_signed_in';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{32,}$' or length(p_token) > 512 then
    raise exception 'invalid_token';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  v_share := public.live_activity_share(p_booking_id, v_me);
  if v_booking.id is null or v_share.id is null then
    raise exception 'not_in_booking';
  end if;
  insert into public.live_activities (booking_id, profile_id, status, activity_token, props, started_at)
  values (p_booking_id, v_me, 'active', p_token, public.live_activity_props(p_booking_id), now())
  on conflict (booking_id, profile_id) do update
  set activity_token = excluded.activity_token,
      -- A new token after the server sent a token-less one: send it again.
      status = case when live_activities.status = 'ended' then 'ended' else 'active' end,
      environment = case when live_activities.activity_token = excluded.activity_token
                         then live_activities.environment end,
      props = case when live_activities.activity_token = excluded.activity_token
                   then live_activities.props else null end;
end;
$$;

-- ---- 5. The job (live-activity-pushes, every minute) ------------------------------------------

-- What to send now, as a list of
--   { kind: 'start', bookingId, profileId, tokens: [{token, environment}], props }
--   { kind: 'update', bookingId, profileId, token, environment, props }
--   { kind: 'end', bookingId, profileId, token (or null), environment, props, reason }
-- start:  a player holding a spot in a confirmed app booking, from
--         live_activity_starts_at until its end, who wants it, with an
--         iPhone token, and no activity yet (or a failed start, tried up to
--         3 times).
-- update: an active activity whose props changed (paid count, kick-off).
-- end:    an open activity at the end of the booking, or whose booking was
--         cancelled, whose player left it, or who switched it off. Without an
--         update token it is only recorded as ended.
create function public.live_activities_due(p_now timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_out jsonb := '[]'::jsonb;
  r record;
  v_props jsonb;
  v_reason text;
  v_ends timestamptz;
begin
  -- Starts.
  for r in
    select b.id as booking_id, s.profile_id,
           jsonb_agg(jsonb_build_object('token', t.token, 'environment', t.environment) order by t.updated_at desc) as tokens
    from public.venue_bookings b
    join public.booking_payment_shares s
      on s.booking_id = b.id and s.profile_id is not null and s.status in ('pending', 'authorized', 'paid', 'covered')
    join public.live_activity_start_tokens t on t.profile_id = s.profile_id
    left join public.live_activities a on a.booking_id = b.id and a.profile_id = s.profile_id
    where b.status = 'confirmed' and b.booking_type = 'user_booking'
      and public.booking_ends_at(b.booking_day, b.end_time) > p_now
      and public.live_activity_starts_at(public.booking_ends_at(b.booking_day, b.end_time), s.created_at) <= p_now
      and public.live_activity_wanted(s.profile_id)
      and (a.id is null or (a.status = 'starting' and a.activity_token is null and a.last_error is not null
                            and a.start_attempts < 3))
    group by b.id, s.profile_id
    order by b.id, s.profile_id
  loop
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'kind', 'start', 'bookingId', r.booking_id, 'profileId', r.profile_id, 'tokens', r.tokens,
      'props', public.live_activity_props(r.booking_id, p_now)));
  end loop;

  -- Updates and ends.
  for r in
    select a.*, b.status as booking_status, b.booking_day, b.end_time
    from public.live_activities a
    join public.venue_bookings b on b.id = a.booking_id
    where a.status <> 'ended'
    order by a.booking_id, a.profile_id
  loop
    v_ends := public.booking_ends_at(r.booking_day, r.end_time);
    v_reason := case
      when r.booking_status = 'cancelled' then 'cancelled'
      when (public.live_activity_share(r.booking_id, r.profile_id)).id is null then 'left'
      when not public.live_activity_wanted(r.profile_id) then 'switched_off'
      when p_now >= v_ends then 'booking_end'
      when r.status = 'starting' and r.activity_token is null and r.last_error is not null and r.start_attempts >= 3
        then 'start_failed'
    end;
    v_props := public.live_activity_props(r.booking_id, p_now);
    if v_reason is not null then
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'kind', 'end', 'bookingId', r.booking_id, 'profileId', r.profile_id, 'token', r.activity_token,
        'environment', r.environment, 'props', v_props, 'reason', v_reason));
    elsif r.status = 'active' and r.activity_token is not null and r.props is distinct from v_props then
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'kind', 'update', 'bookingId', r.booking_id, 'profileId', r.profile_id, 'token', r.activity_token,
        'environment', r.environment, 'props', v_props));
    end if;
  end loop;
  return v_out;
end;
$$;

-- What live-activity-pushes sent (or failed to). p_kind 'start' | 'update'
-- | 'end'; p_environment the APNs environment that accepted it; p_error
-- APNs' reason when it failed. A start counts as sent once any of the
-- player's phones accepted it.
create function public.live_activity_sent(p_booking_id uuid, p_profile_id uuid, p_kind text, p_props jsonb,
                                          p_environment text default null, p_error text default null,
                                          p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind = 'start' then
    insert into public.live_activities (booking_id, profile_id, status, props, start_attempts, last_sent_at, last_error)
    values (p_booking_id, p_profile_id, 'starting', p_props, 1, case when p_error is null then now() end, left(p_error, 500))
    on conflict (booking_id, profile_id) do update
    set start_attempts = live_activities.start_attempts + 1,
        props = case when p_error is null then excluded.props else live_activities.props end,
        last_sent_at = coalesce(excluded.last_sent_at, live_activities.last_sent_at),
        last_error = excluded.last_error
    where live_activities.status = 'starting' and live_activities.activity_token is null;
  elsif p_kind = 'update' then
    update public.live_activities
    set props = case when p_error is null then p_props else props end,
        environment = coalesce(p_environment, environment),
        last_sent_at = case when p_error is null then now() else last_sent_at end,
        last_error = left(p_error, 500)
    where booking_id = p_booking_id and profile_id = p_profile_id and status = 'active';
  elsif p_kind = 'end' then
    -- Ended whatever APNs said: it can't be retried for ever, and Apple ends
    -- it on its own within 8 hours.
    update public.live_activities
    set status = 'ended', ended_at = now(), end_reason = coalesce(p_reason, 'booking_end'), props = p_props,
        environment = coalesce(p_environment, environment),
        last_sent_at = case when p_error is null then now() else last_sent_at end,
        last_error = left(p_error, 500)
    where booking_id = p_booking_id and profile_id = p_profile_id and status <> 'ended';
  else
    raise exception 'invalid_kind';
  end if;
end;
$$;

-- APNs answered for a push-to-start token: the environment that accepted
-- it, or (p_gone) that it is no longer valid, so it is forgotten.
create function public.live_activity_start_token_result(p_token text, p_environment text, p_gone boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_gone then
    delete from public.live_activity_start_tokens where token = p_token;
  else
    update public.live_activity_start_tokens set environment = p_environment where token = p_token;
  end if;
end;
$$;

-- An activity's update token APNs no longer accepts: forget it (the app
-- sends a new one when it runs).
create function public.live_activity_token_gone(p_booking_id uuid, p_profile_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.live_activities set activity_token = null, status = 'starting'
  where booking_id = p_booking_id and profile_id = p_profile_id and status = 'active';
$$;

-- ---- 6. The APNs provider token -------------------------------------------------------------

create table public.apns_provider_tokens (
  key_id text primary key,
  token text not null,
  issued_at timestamptz not null
);
alter table public.apns_provider_tokens enable row level security;
revoke all on public.apns_provider_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.apns_provider_tokens to service_role;

comment on table public.apns_provider_tokens is
  'S20B: the signed APNs provider token (a JWT, valid one hour), reused for 40 minutes. service_role only.';

-- The provider token for p_key_id while it is under 40 minutes old, else null.
create function public.apns_provider_token_get(p_key_id text, p_now timestamptz default now())
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select t.token from public.apns_provider_tokens t
  where t.key_id = p_key_id and t.issued_at > p_now - interval '40 minutes' and t.issued_at <= p_now + interval '1 minute';
$$;

-- A newly signed provider token.
create function public.apns_provider_token_put(p_key_id text, p_token text, p_issued_at timestamptz)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.apns_provider_tokens (key_id, token, issued_at) values (p_key_id, p_token, p_issued_at)
  on conflict (key_id) do update set token = excluded.token, issued_at = excluded.issued_at;
$$;

-- ---- Grants ------------------------------------------------------------------------------------

revoke all on function public.live_activity_wanted(uuid) from public, anon, authenticated;
revoke all on function public.live_activity_share(uuid, uuid) from public, anon, authenticated;
revoke all on function public.live_activity_starts_at(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.live_activity_props(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.register_live_activity_start_token(text) from public, anon;
revoke all on function public.register_live_activity_token(uuid, text) from public, anon;
revoke all on function public.live_activities_due(timestamptz) from public, anon, authenticated;
revoke all on function public.live_activity_sent(uuid, uuid, text, jsonb, text, text, text) from public, anon, authenticated;
revoke all on function public.live_activity_start_token_result(text, text, boolean) from public, anon, authenticated;
revoke all on function public.live_activity_token_gone(uuid, uuid) from public, anon, authenticated;
revoke all on function public.apns_provider_token_get(text, timestamptz) from public, anon, authenticated;
revoke all on function public.apns_provider_token_put(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.apns_provider_token_get(text, timestamptz) to service_role;
grant execute on function public.apns_provider_token_put(text, text, timestamptz) to service_role;

grant execute on function public.live_activity_wanted(uuid) to service_role;
grant execute on function public.live_activity_share(uuid, uuid) to service_role;
grant execute on function public.live_activity_starts_at(timestamptz, timestamptz) to service_role;
grant execute on function public.live_activity_props(uuid, timestamptz) to service_role;
grant execute on function public.register_live_activity_start_token(text) to authenticated, service_role;
grant execute on function public.register_live_activity_token(uuid, text) to authenticated, service_role;
grant execute on function public.live_activities_due(timestamptz) to service_role;
grant execute on function public.live_activity_sent(uuid, uuid, text, jsonb, text, text, text) to service_role;
grant execute on function public.live_activity_start_token_result(text, text, boolean) to service_role;
grant execute on function public.live_activity_token_gone(uuid, uuid) to service_role;
