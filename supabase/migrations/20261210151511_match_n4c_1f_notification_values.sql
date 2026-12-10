-- N4c-1f: notifications for venue staff in each reader's language.
--
-- Each converted writer keeps storing today's English in title and body and
-- adds its values and the marker "words": "values" to data (#420's pattern).
-- The inbox (lib/notification-words.ts) and notify-send-pushes
-- (_shared/notification-text.ts) build the words in the reader's
-- profiles.language, none = English (D1, Panos, 9 December: staff read their
-- own language, as players do; a venue's staff can differ).
--
-- Converted here: venue_new_booking, venue_booking_cancelled,
-- venue_short_game, venue_daily_summary, venue_player_requested,
-- venue_player_accepted, venue_player_declined, venue_player_removed,
-- venue_player_withdrawn, venue_player_added, venue_player_offered,
-- venue_credit_refunded, venue_credit_dispute_lost and venue_pitch_freed
-- (new since #420; Panos, 10 December: in this batch). None is a WhatsApp type.
--
-- The clauses become values: venue_notice_day is notice_longdate (a Cyprus
-- date, YYYY-MM-DD; its words are the _longdate style, as saved_search_match
-- has them), venue_player_when is notice_longdate and time. Both helpers are
-- unchanged (other writers still call them). venue_daily_summary_body's
-- sentence moves into venue_daily_summary_words, which also gives its
-- values; venue_daily_summary_body is now a thin wrapper (#456's pattern).
--
-- Amounts are the cents each writer already has; none is worked out again.
-- Each writer below is re-created from its latest definition, word for word
-- apart from the lines marked N4c-1f.

-- venue_daily_summary_words: venue_daily_summary_body from
-- 20261118001124_p6e_audit_fixes.sql, returning { body, values } (N4c-1f).
-- The body is word for word the old one.
create function public.venue_daily_summary_words(p_content jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_games integer := (p_content ->> 'gameCount')::integer;
  v_app_games integer := (p_content ->> 'appGameCount')::integer;
  v_app_cash integer := (p_content ->> 'appCashCents')::integer;
  v_counter integer := (p_content ->> 'counterUnpaidCents')::integer;
  v_blocks integer := (p_content ->> 'blockCount')::integer;
  v_flags integer := (p_content ->> 'flagCount')::integer;
  v_venue_players integer := coalesce((p_content ->> 'appVenuePlayers')::integer, 0);  -- P6e audit
  v_body text;
  v_extras text[] := '{}';
begin
  v_body := public.venue_notice_day((p_content ->> 'day')::date) || ': '
    || case v_games when 0 then 'No games' when 1 then '1 game' else v_games || ' games' end
    || case when v_app_games > 0
            then format(', %s of %s players in', p_content ->> 'appJoined', p_content ->> 'appPlayers')
                 -- P6e audit: "10 of 10 players in (1 venue player)".
                 || case v_venue_players when 0 then '' when 1 then ' (1 venue player)'
                         else format(' (%s venue players)', v_venue_players) end
            else '' end
    || '.';
  if v_app_cash > 0 or v_counter > 0 then
    v_body := v_body || format(' Cash expected: %s from app players, %s at the counter.',
                               public.money_format_euros(v_app_cash), public.money_format_euros(v_counter));
  end if;
  if v_blocks > 0 then
    v_extras := v_extras || (v_blocks || case when v_blocks = 1 then ' block' else ' blocks' end);
  end if;
  if v_flags > 0 then
    v_extras := v_extras || (v_flags || case when v_flags = 1 then ' conditions flag' else ' conditions flags' end);
  end if;
  if cardinality(v_extras) > 0 then
    v_body := v_body || ' ' || array_to_string(v_extras, ', ') || '.';
  end if;
  -- N4c-1f: the body and the values its words are built from
  -- ("{notice_longdate}: {game}{app}.{cash}{block}{flag}").
  return jsonb_build_object('body', v_body, 'values', jsonb_build_object(
    'notice_longdate', to_char((p_content ->> 'day')::date, 'YYYY-MM-DD'),
    'game_clause', case when v_games = 0 then 'none' else 'some' end,
    'game_count', v_games,
    'app_clause', case when v_app_games = 0 then null when v_venue_players = 0 then 'in' else 'in_venue' end,
    'app_joined', (p_content -> 'appJoined'),
    'app_players', (p_content -> 'appPlayers'),
    'app_count', v_venue_players,
    'cash_clause', case when v_app_cash > 0 or v_counter > 0 then 'expected' end,
    'app_cash_cents', v_app_cash,
    'counter_unpaid_cents', v_counter,
    'block_clause', case when v_blocks = 0 then null when v_flags > 0 then 'more' else 'end' end,
    'block_count', v_blocks,
    'flag_clause', case when v_flags > 0 then 'end' end,
    'flag_count', v_flags));
end;
$$;

-- venue_daily_summary_body: N4c-1f: now the body venue_daily_summary_words
-- gives (one copy of the sentence's logic).
create or replace function public.venue_daily_summary_body(p_content jsonb)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select public.venue_daily_summary_words(p_content) ->> 'body';
$$;

-- venue_notifications_tick: latest definition in 20261118175212_pay_saved_searches.sql
create or replace function public.venue_notifications_tick(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_since timestamptz;
  v_local timestamp := p_now at time zone 'Asia/Nicosia';
  v_day date;
  v_row record;
  v_staff uuid;
  v_joined integer;
  v_extra integer;
  v_venue_players integer;  -- P6e audit
  v_pitches text;
  v_content jsonb;
  v_summary jsonb;  -- N4c-1f
  v_new integer := 0;
  v_cancelled integer := 0;
  v_short integer := 0;
  v_summaries integer := 0;
  v_saved integer := 0;
begin
  select s.since into v_since from public.venue_staff_notify_since s;

  -- New app bookings, confirmed, not yet kicked off.
  for v_row in
    select b.id, b.venue_id, b.booking_day, b.start_time, b.format, b.created_by
    from public.venue_bookings b
    where b.booking_type = 'user_booking' and b.payment_mode is not null and b.status = 'confirmed'
      and b.created_at >= v_since
      and (b.booking_day + b.start_time) at time zone 'Asia/Nicosia' > p_now
    order by b.created_at, b.id
  loop
    v_pitches := public.venue_notice_pitches(v_row.id);
    for v_staff in select public.venue_staff_profiles(v_row.venue_id) loop
      if public.venue_staff_notify_once(v_row.venue_id, v_staff, 'venue_new_booking', v_row.id::text,
           jsonb_build_object(
             'title', 'New booking',
             'body', format('%s at %s%s: %s, booked by %s.',
                            public.venue_notice_day(v_row.booking_day), to_char(v_row.start_time, 'HH24:MI'),
                            coalesce(', ' || v_pitches, ''), v_row.format,
                            public.profile_display_name(v_row.created_by)),
             'bookingId', v_row.id,
             -- N4c-1f: the values the words are built from.
             'words', 'values', 'notice_longdate', to_char(v_row.booking_day, 'YYYY-MM-DD'),
             'time', to_char(v_row.start_time, 'HH24:MI'),
             'pitch_list_clause', case when v_pitches is not null then 'some' end, 'pitch_names', v_pitches,
             'format', v_row.format, 'booker', public.profile_display_name(v_row.created_by))) then
        v_new := v_new + 1;
      end if;
    end loop;
  end loop;

  -- The booker cancelled the whole booking. (A player leaving is my_spot;
  -- the venue's own cancel is venue.)
  for v_row in
    select b.id, b.venue_id, b.booking_day, b.start_time, b.format, c.cancelled_by
    from public.booking_cancellations c
    join public.venue_bookings b on b.id = c.booking_id
    where c.scope = 'whole_team' and c.cancelled_at >= v_since
      and b.booking_type = 'user_booking' and b.payment_mode is not null
    order by c.cancelled_at, c.id
  loop
    for v_staff in select public.venue_staff_profiles(v_row.venue_id) loop
      -- P6e audit: only staff who were told about the booking hear it was
      -- cancelled (one confirmed and cancelled between runs tells nobody).
      if not exists (select 1 from public.venue_staff_notification_log l
                     where l.venue_id = v_row.venue_id and l.profile_id = v_staff
                       and l.type = 'venue_new_booking' and l.event_key = v_row.id::text) then
        continue;
      end if;
      if public.venue_staff_notify_once(v_row.venue_id, v_staff, 'venue_booking_cancelled', v_row.id::text,
           jsonb_build_object(
             'title', 'Booking cancelled',
             'body', format('%s cancelled %s at %s (%s). The slot is free again.',
                            public.profile_display_name(v_row.cancelled_by),
                            public.venue_notice_day(v_row.booking_day), to_char(v_row.start_time, 'HH24:MI'),
                            v_row.format),
             'bookingId', v_row.id,
             -- N4c-1f: the values the words are built from.
             'words', 'values', 'name', public.profile_display_name(v_row.cancelled_by),
             'notice_longdate', to_char(v_row.booking_day, 'YYYY-MM-DD'),
             'time', to_char(v_row.start_time, 'HH24:MI'), 'format', v_row.format)) then
        v_cancelled := v_cancelled + 1;
      end if;
    end loop;
  end loop;

  -- Short games: checked 6 hours before kickoff, counted as the players'
  -- warning counts them (send_short_game_warnings), before kickoff.
  for v_row in
    select b.id, b.venue_id, b.booking_day, b.start_time, b.capacity
    from public.venue_bookings b
    where b.booking_type = 'user_booking' and b.status = 'confirmed'
      and b.payment_mode in ('each_pays_responsible', 'each_pays_own_spot')
      and b.short_game_warned_at is not null and b.short_game_warned_at >= v_since
      and (b.booking_day + b.start_time) at time zone 'Asia/Nicosia' > p_now
      and exists (select 1 from public.venue_staff_profiles(b.venue_id) s(profile_id)
                  where not exists (select 1 from public.venue_staff_notification_log l
                                    where l.venue_id = b.venue_id and l.profile_id = s.profile_id
                                      and l.type = 'venue_short_game' and l.event_key = b.id::text))
    order by b.booking_day, b.start_time, b.id
  loop
    select count(*), coalesce(min(a.due_pitch_cents - a.normal_pitch_cents) filter (where not a.is_booker),
                              max(a.due_pitch_cents - a.normal_pitch_cents))
    into v_joined, v_extra
    from public.collection_amounts(v_row.id) a;
    if v_joined = 0 or v_joined >= v_row.capacity or v_extra <= 0 then
      continue;
    end if;
    -- P6e audit: staff count accepted venue players as joined; when they fill
    -- the gap, staff aren't told. (The players' warning and their amounts
    -- still count him as an empty spot.)
    v_venue_players := (select count(*) from public.booking_venue_players vp
                        where vp.booking_id = v_row.id and vp.status = 'accepted');
    v_joined := v_joined + v_venue_players;
    if v_joined >= v_row.capacity then
      continue;
    end if;
    v_pitches := public.venue_notice_pitches(v_row.id);
    for v_staff in select public.venue_staff_profiles(v_row.venue_id) loop
      if public.venue_staff_notify_once(v_row.venue_id, v_staff, 'venue_short_game', v_row.id::text,
           jsonb_build_object(
             'title', format('Short game: %s of %s', v_joined, v_row.capacity)
                      -- P6e audit: "Short game: 8 of 10 (1 venue player)".
                      || case v_venue_players when 0 then '' when 1 then ' (1 venue player)'
                              else format(' (%s venue players)', v_venue_players) end,
             'body', format('%s at %s%s. You can offer a player.',
                            public.venue_notice_day(v_row.booking_day), to_char(v_row.start_time, 'HH24:MI'),
                            coalesce(', ' || v_pitches, '')),
             'bookingId', v_row.id,
             'joined', v_joined,
             'venuePlayers', v_venue_players,  -- P6e audit
             'players', v_row.capacity,
             -- N4c-1f: the values the words are built from, beside joined and players above.
             'words', 'values',
             'venue_players_clause', case when v_venue_players > 0 then 'some' end,
             'venue_players_count', v_venue_players,
             'notice_longdate', to_char(v_row.booking_day, 'YYYY-MM-DD'),
             'time', to_char(v_row.start_time, 'HH24:MI'),
             'pitch_list_clause', case when v_pitches is not null then 'some' end, 'pitch_names', v_pitches)) then
        v_short := v_short + 1;
      end if;
    end loop;
  end loop;

  -- Tomorrow's summary, from 20:00 Cyprus time until midnight.
  if v_local::time >= time '20:00' then
    v_day := v_local::date + 1;
    for v_row in
      select v.id, v.name from public.venues v
      where exists (select 1 from public.venue_staff_profiles(v.id) s(profile_id)
                    where not exists (select 1 from public.venue_staff_notification_log l
                                      where l.venue_id = v.id and l.profile_id = s.profile_id
                                        and l.type = 'venue_daily_summary' and l.event_key = v_day::text))
      order by v.id
    loop
      v_content := public.venue_daily_summary_content(v_row.id, v_day);
      if (v_content ->> 'gameCount')::integer = 0 and (v_content ->> 'blockCount')::integer = 0
         and (v_content ->> 'flagCount')::integer = 0 then
        continue;
      end if;
      v_summary := public.venue_daily_summary_words(v_content);  -- N4c-1f
      for v_staff in select public.venue_staff_profiles(v_row.id) loop
        if public.venue_staff_notify_once(v_row.id, v_staff, 'venue_daily_summary', v_day::text,
             v_content || jsonb_build_object(
               'title', 'Tomorrow at ' || coalesce(v_row.name, 'your venue'),
               -- N4c-1f: the body and its values from venue_daily_summary_words.
               'body', v_summary ->> 'body', 'words', 'values', 'venue', v_row.name)
             || (v_summary -> 'values')) then
          v_summaries := v_summaries + 1;
        end if;
      end loop;
    end loop;
  end if;

  -- Saved searches (pay_saved_searches): match the queued events.
  v_saved := public.saved_searches_tick(p_now);

  return jsonb_build_object('new_booking', v_new, 'booking_cancelled', v_cancelled, 'short_game', v_short,
                            'daily_summary', v_summaries, 'saved_search_match', v_saved);
end;
$$;

-- request_venue_player: latest definition in 20261206053949_pay_venue_player_requests.sql
create or replace function public.request_venue_player(p_booking_id uuid, p_players integer)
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
        'players', p_players,
        -- N4c-1f: the values the words are built from, beside players above.
        'words', 'values', 'who', v_who, 'notice_longdate', to_char(v_booking.booking_day, 'YYYY-MM-DD'),
        'time', to_char(v_booking.start_time, 'HH24:MI')));
  end loop;

  return public.venue_player_request_json(v_request);
end;
$$;

-- answer_venue_player: latest definition in 20261206053949_pay_venue_player_requests.sql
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
        'name', v_offer.name,
        -- N4c-1f: the values the words are built from, beside name above.
        'words', 'values', 'booker', public.profile_display_name(v_uid),
        'notice_longdate', to_char(v_booking.booking_day, 'YYYY-MM-DD'),
        'time', to_char(v_booking.start_time, 'HH24:MI')));
  end loop;

  return jsonb_build_object('id', v_offer.id, 'name', v_offer.name, 'state', v_offer.status);
end;
$$;

-- offer_venue_player: latest definition in 20261206053949_pay_venue_player_requests.sql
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
        'venueId', v_booking.venue_id,
        -- N4c-1f: the values the words are built from, beside name above.
        'words', 'values', 'venue', v_venue, 'notice_longdate', to_char(v_booking.booking_day, 'YYYY-MM-DD'),
        'time', to_char(v_booking.start_time, 'HH24:MI')));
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
    'actions', jsonb_build_array('accept', 'decline'),
    -- N4c-1f: the values the words are built from, beside name above.
    'words', 'values',
    'venue', coalesce((select v.name from public.venues v where v.id = v_booking.venue_id), 'The venue'),
    'notice_longdate', to_char(v_booking.booking_day, 'YYYY-MM-DD'), 'time', to_char(v_booking.start_time, 'HH24:MI')));

  return jsonb_build_object('id', v_offer.id, 'name', v_offer.name, 'state', v_offer.status);
end;
$function$;

-- remove_venue_player: latest definition in 20261117164214_pay_venue_player_lock_order.sql
create or replace function public.remove_venue_player(p_offer_id uuid)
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
  select * into v_booking from public.venue_bookings where id = v_offer.booking_id for update;
  select * into v_offer from public.booking_venue_players where id = p_offer_id for update;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if v_offer.status <> 'accepted' then
    raise exception 'offer_not_open';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    raise exception 'booking_started';
  end if;

  update public.match_players set left_at = now() where id = v_offer.match_player_id and left_at is null;
  update public.booking_venue_players set status = 'removed', ended_at = now()
  where id = p_offer_id
  returning * into v_offer;

  for v_staff in select public.venue_staff_profiles(v_booking.venue_id) loop
    perform public.venue_staff_notify_once(v_booking.venue_id, v_staff, 'venue_player_removed', p_offer_id::text,
      jsonb_build_object(
        'title', 'Venue player removed',
        'body', format('%s removed %s from %s.',
                       public.profile_display_name(v_uid), v_offer.name, public.venue_player_when(v_booking)),
        'bookingId', v_booking.id,
        'offerId', p_offer_id,
        'name', v_offer.name,
        -- N4c-1f: the values the words are built from, beside name above.
        'words', 'values', 'booker', public.profile_display_name(v_uid),
        'notice_longdate', to_char(v_booking.booking_day, 'YYYY-MM-DD'),
        'time', to_char(v_booking.start_time, 'HH24:MI')));
  end loop;

  return jsonb_build_object('id', v_offer.id, 'name', v_offer.name, 'state', v_offer.status);
end;
$$;

-- withdraw_venue_player: latest definition in 20261117164214_pay_venue_player_lock_order.sql
create or replace function public.withdraw_venue_player(p_offer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.booking_venue_players;
  v_booking public.venue_bookings;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_offer from public.booking_venue_players where id = p_offer_id;
  if v_offer.id is null then
    raise exception 'offer_not_found';
  end if;
  -- Lock order: check staff with a plain select first, so a non-staff caller
  -- never takes the booking lock.
  select * into v_booking from public.venue_bookings where id = v_offer.booking_id;
  if not public.is_venue_staff(v_booking.venue_id) then
    raise exception 'not_venue_staff';
  end if;
  select * into v_booking from public.venue_bookings where id = v_offer.booking_id for update;
  select * into v_offer from public.booking_venue_players where id = p_offer_id for update;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if v_offer.status not in ('offered', 'accepted') then
    raise exception 'offer_not_open';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    raise exception '%', case when v_offer.status = 'offered' then 'offer_closed' else 'booking_started' end;
  end if;

  update public.match_players set left_at = now() where id = v_offer.match_player_id and left_at is null;
  update public.booking_venue_players set status = 'withdrawn', ended_at = now()
  where id = p_offer_id
  returning * into v_offer;

  perform public.send_notification(v_booking.created_by, 'venue_player_withdrawn', jsonb_build_object(
    'title', 'Venue player withdrawn',
    'body', format('%s withdrew %s from %s.',
                   coalesce((select v.name from public.venues v where v.id = v_booking.venue_id), 'The venue'),
                   v_offer.name, public.venue_player_when(v_booking)),
    'bookingId', v_booking.id,
    'offerId', p_offer_id,
    'name', v_offer.name,
    'venueId', v_booking.venue_id,
    -- N4c-1f: the values the words are built from, beside name above.
    'words', 'values',
    'venue', coalesce((select v.name from public.venues v where v.id = v_booking.venue_id), 'The venue'),
    'notice_longdate', to_char(v_booking.booking_day, 'YYYY-MM-DD'), 'time', to_char(v_booking.start_time, 'HH24:MI')));

  return jsonb_build_object('id', v_offer.id, 'name', v_offer.name, 'state', v_offer.status);
end;
$$;

-- credit_purchase_refunded: latest definition in 20261209200848_match_n4c_1e_notification_values.sql
create or replace function public.credit_purchase_refunded(p_intent_id text, p_charge_id text, p_refunded_total_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
  v_new integer;
  v_take integer;
  v_venue text;
  v_amount text;
  v_key text;
  v_staff uuid;  -- N4c-1f
begin
  select * into v_purchase from public.credit_purchases where stripe_payment_intent_id = p_intent_id for update;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_purchase.status <> 'paid' then
    return public.credit_purchase_not_paid(v_purchase, 'refund',
      jsonb_build_object('charge_id', p_charge_id, 'refunded_cents', p_refunded_total_cents));
  end if;
  if p_charge_id is null or p_refunded_total_cents is null or p_refunded_total_cents < 0
     or p_refunded_total_cents > v_purchase.amount_cents then
    raise exception 'invalid_refund';
  end if;
  v_new := p_refunded_total_cents - v_purchase.refunded_cents;
  if v_new <= 0 then
    return jsonb_build_object('result', 'duplicate');
  end if;

  update public.credit_purchases set refunded_cents = p_refunded_total_cents where id = v_purchase.id;
  v_key := p_charge_id || ':refunded:' || p_refunded_total_cents;
  v_take := public.credit_purchase_take_back(v_purchase.id, v_key, v_new, 'credit_purchase_refunded');

  if v_take > 0 then
    v_venue := (select name from public.venues where id = v_purchase.venue_id);
    v_amount := public.money_format_euros(v_take);
    -- N4c-1e: the player's notice as credit_purchase_notify sent it, plus the
    -- values and the "words": "values" marker; the staff notice is unchanged.
    if v_purchase.profile_id is not null then
      perform public.send_notification(v_purchase.profile_id, 'credit_refunded', jsonb_build_object(
        'venueId', v_purchase.venue_id, 'creditPurchaseId', v_purchase.id, 'amountCents', v_take,
        'title', 'Credit refunded',
        'body', format('%s of your credit at %s was refunded to your card.', v_amount, v_venue),
        'words', 'values', 'amount_cents', v_take, 'venue', v_venue));
    end if;
    -- N4c-1f: the staff notice as credit_purchase_notify sent it (the same
    -- staff, event key and data), plus the values and the marker.
    for v_staff in select public.venue_staff_profiles(v_purchase.venue_id) loop
      perform public.venue_staff_notify_once(v_purchase.venue_id, v_staff, 'venue_credit_refunded', v_key,
        jsonb_build_object(
          'venueId', v_purchase.venue_id, 'creditPurchaseId', v_purchase.id, 'amountCents', v_take,
          'title', 'Credit refunded',
          'body', format('A %s credit purchase was refunded. It comes off your next payout.', v_amount),
          'words', 'values', 'amount_cents', v_take));
    end loop;
  end if;
  return jsonb_build_object('result', 'refunded', 'refunded_cents', v_new, 'taken_back_cents', v_take);
end;
$$;

-- credit_purchase_dispute_closed: latest definition in 20261209200848_match_n4c_1e_notification_values.sql
create or replace function public.credit_purchase_dispute_closed(p_intent_id text, p_dispute_id text, p_status text,
                                                      p_amount_cents integer, p_fee_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
  v_credit public.venue_credits;
  v_lost boolean := p_status = 'lost';
  v_was_frozen boolean := false;
  v_left integer := 0;
  v_take integer;
  v_venue text;
  v_staff uuid;  -- N4c-1f
begin
  select * into v_purchase from public.credit_purchases where stripe_payment_intent_id = p_intent_id for update;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_purchase.status <> 'paid' then
    return public.credit_purchase_not_paid(v_purchase, 'dispute',
      jsonb_build_object('dispute_id', p_dispute_id, 'dispute_status', p_status, 'dispute_cents', p_amount_cents));
  end if;
  if p_dispute_id is null or p_status not in ('won', 'lost', 'warning_closed')
     or p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > v_purchase.amount_cents
     or (v_lost and (p_fee_cents is null or p_fee_cents < 0)) then
    raise exception 'invalid_dispute';
  end if;
  if v_purchase.dispute_id is not null and v_purchase.dispute_id <> p_dispute_id then
    perform public.credit_purchase_money_alert(p_intent_id, 'dispute',
      jsonb_build_object('dispute_id', p_dispute_id, 'problem', 'second_dispute'));
    return jsonb_build_object('result', 'ignored');
  end if;
  if v_purchase.dispute_status in ('won', 'lost') then
    return jsonb_build_object('result', 'duplicate');
  end if;

  update public.credit_purchases
  set dispute_id = p_dispute_id, dispute_status = case when v_lost then 'lost' else 'won' end,
      dispute_amount_cents = p_amount_cents, dispute_opened_at = coalesce(dispute_opened_at, now()),
      dispute_closed_at = now(), dispute_fee_cents = case when v_lost then p_fee_cents end
  where id = v_purchase.id;

  -- Unfrozen, won or lost: the expiry moves later by the time it was frozen.
  if v_purchase.credit_id is not null then
    select * into v_credit from public.venue_credits where id = v_purchase.credit_id for update;
    if v_credit.frozen_at is not null then
      v_was_frozen := true;
      update public.venue_credits
      set expires_at = expires_at + (now() - frozen_at), frozen_at = null
      where id = v_credit.id
      returning * into v_credit;
      v_left := greatest(v_credit.remaining_cents, 0);
      insert into public.money_ledger (credit_purchase_id, credit_id, kind, amount_cents, ref, reason,
                                       venue_cents, futty_cents, credit_cents)
      values (v_purchase.id, v_credit.id, 'credit_released', v_left, 'credit-released-' || p_dispute_id,
              case when v_lost then 'credit_dispute_lost' else 'credit_dispute_won' end, 0, 0, 0);
    end if;
  end if;

  v_venue := (select name from public.venues where id = v_purchase.venue_id);
  if not v_lost then
    -- N4c-1a: as credit_purchase_notify sends it (the player only; no staff
    -- notice here), plus the values and the "words": "values" marker.
    if v_was_frozen and v_left > 0 and v_purchase.profile_id is not null then
      perform public.send_notification(v_purchase.profile_id, 'credit_released', jsonb_build_object(
        'venueId', v_purchase.venue_id, 'creditPurchaseId', v_purchase.id, 'amountCents', v_left,
        'title', 'Credit released',
        'body', format('Your %s credit at %s can be used again.', public.money_format_euros(v_left), v_venue),
        'words', 'values', 'amount_cents', v_left, 'venue', v_venue));
    end if;
    return jsonb_build_object('result', 'won', 'released_cents', v_left);
  end if;

  v_take := public.credit_purchase_take_back(v_purchase.id, p_dispute_id, p_amount_cents, 'credit_dispute_lost');
  select * into v_purchase from public.credit_purchases where id = v_purchase.id;
  if p_fee_cents > 0 then
    insert into public.money_ledger (credit_purchase_id, kind, amount_cents, stripe_intent_id, stripe_id, reason,
                                     venue_cents, futty_cents, stripe_fee_cents, credit_cents)
    values (v_purchase.id, 'dispute_fee', p_fee_cents, v_purchase.stripe_payment_intent_id, p_dispute_id,
            'credit_dispute_fee', 0, -p_fee_cents, p_fee_cents, 0);
    perform public.credit_purchase_owe(v_purchase, p_fee_cents, 'credit_dispute_fee');
  end if;
  if v_take > 0 then
    -- N4c-1e: the player's notice as credit_purchase_notify sent it, plus the
    -- values and the "words": "values" marker; the staff notice is unchanged.
    if v_purchase.profile_id is not null then
      perform public.send_notification(v_purchase.profile_id, 'credit_dispute_lost', jsonb_build_object(
        'venueId', v_purchase.venue_id, 'creditPurchaseId', v_purchase.id, 'amountCents', v_take,
        'title', 'Credit removed',
        'body', format('%s of your credit at %s was removed after your bank''s decision.', public.money_format_euros(v_take), v_venue),
        'words', 'values', 'amount_cents', v_take, 'venue', v_venue));
    end if;
    -- N4c-1f: the staff notice as credit_purchase_notify sent it (the same
    -- staff, event key and data), plus the values and the marker.
    for v_staff in select public.venue_staff_profiles(v_purchase.venue_id) loop
      perform public.venue_staff_notify_once(v_purchase.venue_id, v_staff, 'venue_credit_dispute_lost',
        p_dispute_id || ':closed',
        jsonb_build_object(
          'venueId', v_purchase.venue_id, 'creditPurchaseId', v_purchase.id, 'amountCents', v_take,
          'title', 'Dispute lost',
          'body', format('A %s credit purchase was lost in a card dispute. %s and Stripe''s %s fee come off your next payout.',
                         public.money_format_euros(p_amount_cents), public.money_format_euros(v_take),
                         public.money_format_euros(p_fee_cents)),
          'words', 'values', 'dispute_cents', p_amount_cents, 'taken_cents', v_take, 'fee_cents', p_fee_cents));
    end loop;
  end if;
  return jsonb_build_object('result', 'lost', 'taken_back_cents', v_take, 'dispute_fee_cents', p_fee_cents);
end;
$$;

-- switch_half_seven_to_five: latest definition in 20261209214512_match_n4c_1e2_notification_values.sql
create or replace function public.switch_half_seven_to_five(p_booking_id uuid, p_uid uuid, p_choices jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_sd public.booking_sides;
  v_counts record;
  v_extras integer;
  v_marked integer;
  v_valid integer;
  v_kept_pitch uuid;
  v_freed_pitch uuid;
  v_new_price integer;
  v_half integer;
  v_benched integer := 0;
  v_removed integer := 0;
  v_old_capacity integer;
  v_share public.booking_payment_shares;
  v_price record;
  v_refund integer := 0;
  v_kept_name text;
  v_freed_name text;
  v_staff uuid;
  v_notice jsonb;  -- N4c-1e2
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  select * into v_side from public.booking_sides
  where booking_id = p_booking_id and captain_id = p_uid and left_at is null
  order by side limit 1;
  select * into v_counts from public.switch_side_counts(v_booking);
  -- switch_refusal let him: his team has more than 5 and the other 5 or
  -- fewer, or both have 5 or fewer (nothing to mark).
  v_extras := greatest(case v_side.side when 'a' then v_counts.side_a else v_counts.side_b end - 5, 0);

  if p_choices is null or jsonb_typeof(p_choices) <> 'object' then
    raise exception 'invalid_choices';
  end if;
  select count(*) into v_marked from jsonb_object_keys(p_choices);
  if v_extras > 0 and v_marked = 0 then
    raise exception 'choices_needed';
  end if;
  select count(*) into v_valid
  from jsonb_each_text(p_choices) c
  join public.booking_payment_shares s on s.id::text = c.key
  where s.booking_id = p_booking_id and s.side = v_side.side and s.profile_id is distinct from v_side.captain_id
    and s.status in ('pending', 'authorized', 'paid', 'covered') and c.value in ('bench', 'remove');
  if v_marked <> v_extras or v_valid <> v_marked then
    raise exception 'invalid_choices';
  end if;

  select p.kept_pitch_id, p.freed_pitch_id into v_kept_pitch, v_freed_pitch from public.switch_seven_pitches(v_booking) p;
  v_new_price := public.slot_price_cents(v_booking.venue_id, v_booking.booking_day, v_booking.start_time,
                                         v_booking.end_time, '5-a-side');
  -- Each team's half, rounded down: Futty absorbs an odd cent.
  v_half := v_new_price / 2;

  -- Removed: everything back (a side paying for everyone: the spot just goes).
  for v_share in
    select s.* from public.booking_payment_shares s join jsonb_each_text(p_choices) c on c.key = s.id::text
    where s.booking_id = p_booking_id and c.value = 'remove'
    order by s.created_at, s.id
  loop
    perform public.switch_remove_share(v_share.id, p_uid);
    v_removed := v_removed + 1;
  end loop;
  -- Benched: in the booking, paying an equal share of the team's half.
  update public.booking_payment_shares s set switch_choice = 'bench'
  from jsonb_each_text(p_choices) c
  where s.booking_id = p_booking_id and c.key = s.id::text and c.value = 'bench';
  get diagnostics v_benched = row_count;

  -- The game keeps the combination's first pitch; the other is free now.
  delete from public.booking_pitches where booking_id = p_booking_id and pitch_id = v_freed_pitch;
  v_old_capacity := v_booking.capacity;
  update public.venue_bookings
  set booked_amount_cents = amount_cents, booked_format = format,
      booked_capacity = coalesce(booked_capacity, capacity),
      amount_cents = v_new_price, format = '5-a-side', pitches = 1,
      capacity = 10 + v_benched,
      switch_benched = v_benched, switch_freed_pitch_id = v_freed_pitch,
      switched_at = now(), switched_by = p_uid
  where id = p_booking_id
  returning * into v_booking;
  -- Each team: half the 5-a-side price, for 5 (the switching team: 5 + its benched).
  update public.booking_sides
  set pitch_cents = v_half, players = 5 + case when side = v_side.side then v_benched else 0 end
  where booking_id = p_booking_id and left_at is null;
  -- A captain's guarantee not held yet holds his new half.
  update public.booking_guarantees set amount_cents = v_half
  where booking_id = p_booking_id and status in ('awaiting_card', 'scheduled', 'failed') and amount_cents > v_half;

  -- The money, team by team.
  for v_sd in select * from public.booking_sides where booking_id = p_booking_id and left_at is null order by side loop
    for v_share in
      select * from public.booking_payment_shares
      where booking_id = p_booking_id and side = v_sd.side and status in ('pending', 'authorized', 'paid')
        and (v_sd.payment_mode = 'each_pays_responsible' or profile_id = v_sd.captain_id)
      order by (profile_id = v_sd.captain_id) desc, created_at, id
    loop
      if v_share.status = 'pending' and v_sd.payment_mode = 'each_pays_responsible'
         and v_share.stripe_payment_intent_id is null and v_share.stripe_setup_intent_id is null then
        -- Not paying yet: shown at the new part (paying prices it again).
        select * into v_price from public.money_share(v_sd.pitch_cents, v_sd.players, v_sd.payment_mode,
          v_share.profile_id = v_sd.captain_id,
          exists (select 1 from public.profiles where id = v_share.profile_id and is_premium), 'card');
        update public.booking_payment_shares
        set amount_cents = v_price.card_cents, pitch_cents = v_price.pitch_cents, fee_cents = v_price.fee_cents,
            cash_cents = v_price.cash_cents
        where id = v_share.id;
      elsif v_share.status in ('authorized', 'paid') then
        -- A part that went down goes back to the card (when the payment is
        -- taken, if it is only held); one that went up is topped up after
        -- the match (collection_amounts_side).
        update public.booking_payment_shares set switch_credit_cents = public.switch_credit_due(v_share)
        where id = v_share.id
        returning * into v_share;
        if v_share.status = 'paid' then
          v_refund := v_refund + public.issue_switch_credit(v_share.id);
        end if;
      end if;
    end loop;
  end loop;

  -- The venue's staff: the other pitch is free, by the captain who switched.
  select name into v_kept_name from public.pitches where id = v_kept_pitch;
  select name into v_freed_name from public.pitches where id = v_freed_pitch;
  for v_staff in select public.venue_staff_profiles(v_booking.venue_id) loop
    perform public.venue_staff_notify_once(v_booking.venue_id, v_staff, 'venue_pitch_freed', v_booking.id::text,
      jsonb_build_object(
        'title', format('%s is free', v_freed_name),
        'body', format('%s switched %s at %s to 5 v 5 on %s, so %s is free to book.',
                       public.profile_display_name(p_uid), public.venue_notice_day(v_booking.booking_day),
                       to_char(v_booking.start_time, 'HH24:MI'), v_kept_name, v_freed_name),
        'bookingId', v_booking.id,
        'pitchId', v_freed_pitch,
        -- N4c-1f: the values the words are built from.
        'words', 'values', 'name', public.profile_display_name(p_uid),
        'notice_longdate', to_char(v_booking.booking_day, 'YYYY-MM-DD'),
        'time', to_char(v_booking.start_time, 'HH24:MI'), 'kept_pitch', v_kept_name, 'freed_pitch', v_freed_name));
  end loop;

  -- Both teams' players are told, with what it means for them.
  for v_share in
    select * from public.booking_payment_shares
    where booking_id = p_booking_id
      and (status in ('pending', 'authorized', 'paid', 'covered') or switch_choice = 'remove')
    order by side, is_booker desc, created_at, id
  loop
    -- N4c-1e2: the words and their values, worked out once.
    v_notice := public.switch_notice(v_booking, v_share, v_old_capacity);
    perform public.send_notification(v_share.profile_id, 'booking_switched', jsonb_build_object(
      'title', 'Now 5 v 5',
      'body', v_notice ->> 'body',  -- N4c-1e2: switch_notice's words
      'bookingId', v_booking.id,
      'playersPerSide', 5,
      'creditCents', v_share.switch_credit_cents,
      'removed', v_share.switch_choice = 'remove')  -- N4c-1e2
      -- N4c-1e2: the variant and values the words are built from.
      || jsonb_build_object('words', 'values') || (v_notice -> 'values'));
  end loop;

  if exists (select 1 from public.matches where booking_id = p_booking_id) then
    perform public.create_match_for_booking(p_booking_id);
  end if;

  return jsonb_build_object('booking_id', v_booking.id, 'players_per_side', public.booking_players_per_side(v_booking),
                            'capacity', v_booking.capacity, 'credit_cents', 0, 'refund_cents', v_refund,
                            'removed', v_removed, 'benched', v_benched, 'freed_pitch', v_freed_name);
end;
$$;

-- switch_players_per_side: latest definition in 20261209214512_match_n4c_1e2_notification_values.sql
create or replace function public.switch_players_per_side(p_booking_id uuid, p_players_per_side integer,
                                                          p_choices jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_old_capacity integer;
  v_refusal text;
  v_share public.booking_payment_shares;
  v_part integer;
  v_price record;
  v_credit integer := 0;
  -- P2: 7 v 7 -> 5 v 5.
  v_seven boolean;
  v_choices jsonb := coalesce(p_choices, '{}'::jsonb);
  v_extras integer := 0;
  v_marked integer;
  v_valid integer;
  v_kept_pitch uuid;
  v_freed_pitch uuid;
  v_new_price integer;
  v_benched integer := 0;
  v_removed integer := 0;
  v_kept_name text;
  v_freed_name text;
  v_staff uuid;
  v_notice jsonb;  -- N4c-1e2
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if public.venue_is_demo(v_booking.venue_id) then
    raise exception 'demo_not_available';
  end if;
  -- Every share too, so no payment lands half-way through.
  perform 1 from public.booking_payment_shares where booking_id = p_booking_id for update;
  v_refusal := public.switch_refusal(v_booking, v_uid, p_players_per_side);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  -- P2b: a half pitch, team by team.
  if v_booking.booking_kind = 'half' then
    perform 1 from public.booking_sides where booking_id = p_booking_id for update;
    return public.switch_half_seven_to_five(p_booking_id, v_uid, v_choices);
  end if;

  -- P2: the booker's choices for the players above 10.
  v_seven := v_booking.format = '7-a-side';
  if jsonb_typeof(v_choices) <> 'object' then
    raise exception 'invalid_choices';
  end if;
  if v_seven then
    v_extras := greatest(public.booking_spots_taken(p_booking_id) - 10, 0);
    select count(*) into v_marked from jsonb_object_keys(v_choices);
    if v_extras > 0 and v_marked = 0 then
      raise exception 'choices_needed';
    end if;
    select count(*) into v_valid
    from jsonb_each_text(v_choices) c
    join public.booking_payment_shares s on s.id::text = c.key
    where s.booking_id = p_booking_id and not s.is_booker
      and s.status in ('pending', 'authorized', 'paid', 'covered') and c.value in ('bench', 'remove');
    if v_marked <> v_extras or v_valid <> v_marked then
      raise exception 'invalid_choices';
    end if;
  elsif v_choices <> '{}'::jsonb then
    raise exception 'invalid_choices';
  end if;

  v_old_capacity := v_booking.capacity;
  if v_seven then
    select p.kept_pitch_id, p.freed_pitch_id into v_kept_pitch, v_freed_pitch from public.switch_seven_pitches(v_booking) p;
    v_new_price := public.slot_price_cents(v_booking.venue_id, v_booking.booking_day, v_booking.start_time,
                                           v_booking.end_time, '5-a-side');
    -- Removed: everything back, the spot gone.
    for v_share in
      select s.* from public.booking_payment_shares s join jsonb_each_text(v_choices) c on c.key = s.id::text
      where s.booking_id = p_booking_id and c.value = 'remove'
      order by s.created_at, s.id
    loop
      perform public.switch_remove_share(v_share.id, v_uid);
      v_removed := v_removed + 1;
    end loop;
    -- Benched: in the booking, paying an equal share.
    update public.booking_payment_shares s set switch_choice = 'bench'
    from jsonb_each_text(v_choices) c
    where s.booking_id = p_booking_id and c.key = s.id::text and c.value = 'bench';
    get diagnostics v_benched = row_count;

    -- The game keeps the combination's first pitch; the other is free now.
    delete from public.booking_pitches where booking_id = p_booking_id and pitch_id = v_freed_pitch;
    update public.venue_bookings
    set booked_amount_cents = amount_cents, booked_format = format,
        booked_capacity = coalesce(booked_capacity, capacity),
        amount_cents = v_new_price, format = '5-a-side', pitches = 1,
        capacity = greatest(10, public.booking_spots_taken(p_booking_id)),
        switch_benched = v_benched, switch_freed_pitch_id = v_freed_pitch,
        switched_at = now(), switched_by = v_uid
    where id = p_booking_id
    returning * into v_booking;
    -- A guarantee not held yet holds the new price.
    if v_new_price > 0 then
      update public.booking_guarantees set amount_cents = v_new_price
      where booking_id = p_booking_id and status in ('awaiting_card', 'scheduled', 'failed')
        and amount_cents > v_new_price;
    end if;

    select name into v_kept_name from public.pitches where id = v_kept_pitch;
    select name into v_freed_name from public.pitches where id = v_freed_pitch;
    for v_staff in select public.venue_staff_profiles(v_booking.venue_id) loop
      perform public.venue_staff_notify_once(v_booking.venue_id, v_staff, 'venue_pitch_freed', v_booking.id::text,
        jsonb_build_object(
          'title', format('%s is free', v_freed_name),
          'body', format('%s switched %s at %s to 5 v 5 on %s, so %s is free to book.',
                         public.profile_display_name(v_booking.created_by), public.venue_notice_day(v_booking.booking_day),
                         to_char(v_booking.start_time, 'HH24:MI'), v_kept_name, v_freed_name),
          'bookingId', v_booking.id,
          'pitchId', v_freed_pitch,
          -- N4c-1f: the values the words are built from.
          'words', 'values', 'name', public.profile_display_name(v_booking.created_by),
          'notice_longdate', to_char(v_booking.booking_day, 'YYYY-MM-DD'),
          'time', to_char(v_booking.start_time, 'HH24:MI'), 'kept_pitch', v_kept_name, 'freed_pitch', v_freed_name));
    end loop;
  else
    update public.venue_bookings
    set capacity = p_players_per_side * 2, booked_capacity = coalesce(booked_capacity, capacity),
        switched_at = now(), switched_by = v_uid
    where id = p_booking_id
    returning * into v_booking;
  end if;

  if v_booking.payment_mode in ('each_pays_responsible', 'each_pays_own_spot') then
    for v_share in
      select * from public.booking_payment_shares
      where booking_id = p_booking_id and status in ('pending', 'authorized', 'paid')
      order by is_booker desc, created_at, id
    loop
      if v_share.payment_method = 'cash' and v_share.cash_received_at is null then
        -- Cash not yet paid: they owe the new pitch part at the venue.
        v_part := public.switch_pitch_part(v_booking, v_share, v_booking.capacity);
        update public.booking_payment_shares set pitch_cents = v_part, cash_cents = v_part where id = v_share.id;
      elsif v_share.status = 'pending' and v_share.payment_method = 'card'
            and v_share.stripe_payment_intent_id is null and v_share.stripe_setup_intent_id is null then
        -- Not paying yet: shown at the new price (paying prices it again).
        select * into v_price from public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode,
          v_share.is_booker, exists (select 1 from public.profiles where id = v_share.profile_id and is_premium), 'card');
        update public.booking_payment_shares
        set amount_cents = v_price.card_cents, pitch_cents = v_price.pitch_cents, fee_cents = v_price.fee_cents,
            cash_cents = v_price.cash_cents
        where id = v_share.id;
      elsif v_share.status in ('authorized', 'paid') or v_share.payment_method = 'cash' then
        -- Paid (or held, or cash received): back if the pitch part went down.
        update public.booking_payment_shares set switch_credit_cents = public.switch_credit_due(v_share)
        where id = v_share.id
        returning * into v_share;
        if v_share.status = 'paid' or v_share.payment_method = 'cash' then
          v_credit := v_credit + public.issue_switch_credit(v_share.id);
        end if;
      end if;
    end loop;
  elsif v_seven and v_booking.payment_mode = 'pay_all' then
    -- P2: the booker paid for everyone: the pitch-price difference goes back
    -- to his card (when his payment is taken, if it is only held).
    for v_share in
      select * from public.booking_payment_shares
      where booking_id = p_booking_id and is_booker and status in ('authorized', 'paid')
    loop
      update public.booking_payment_shares set switch_credit_cents = public.switch_credit_due(v_share)
      where id = v_share.id
      returning * into v_share;
      if v_share.status = 'paid' then
        v_credit := v_credit + public.issue_switch_credit(v_share.id);
      end if;
    end loop;
  end if;

  -- Every player is told, with what it means for them (P2: the removed too).
  for v_share in
    select * from public.booking_payment_shares
    where booking_id = p_booking_id
      and (status in ('pending', 'authorized', 'paid', 'covered') or switch_choice = 'remove')
    order by is_booker desc, created_at, id
  loop
    -- N4c-1e2: the words and their values, worked out once.
    v_notice := public.switch_notice(v_booking, v_share, v_old_capacity);
    perform public.send_notification(v_share.profile_id, 'booking_switched', jsonb_build_object(
      'title', format('Now %s v %s', public.booking_players_per_side(v_booking), public.booking_players_per_side(v_booking)),
      'body', v_notice ->> 'body',  -- N4c-1e2: switch_notice's words
      'bookingId', v_booking.id,
      'playersPerSide', public.booking_players_per_side(v_booking),
      'creditCents', v_share.switch_credit_cents,
      'removed', v_share.switch_choice = 'remove')  -- N4c-1e2
      -- N4c-1e2: the variant and values the words are built from.
      || jsonb_build_object('words', 'values') || (v_notice -> 'values'));
  end loop;

  -- The match follows the booking's players per side.
  if exists (select 1 from public.matches where booking_id = p_booking_id) then
    perform public.create_match_for_booking(p_booking_id);
  end if;

  -- P1a: under the new policy what goes back is refunded (to the card, the
  -- credit that paid, or in cash), never credit. P2: after 7 v 7 -> 5 v 5 on
  -- any booking.
  return jsonb_build_object('booking_id', v_booking.id, 'players_per_side', public.booking_players_per_side(v_booking),
                            'capacity', v_booking.capacity,
                            'credit_cents', case when v_booking.no_credit_refunds or v_seven then 0 else v_credit end,
                            'refund_cents', case when v_booking.no_credit_refunds or v_seven then v_credit else 0 end,
                            'removed', v_removed, 'benched', v_benched, 'freed_pitch', v_freed_name);
end;
$$;

-- The new helper is internal: service_role only. The re-created functions
-- keep their grants (create or replace keeps them).
revoke all on function public.venue_daily_summary_words(jsonb) from public, anon, authenticated;
grant execute on function public.venue_daily_summary_words(jsonb) to service_role;
