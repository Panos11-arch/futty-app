-- Android bug hunt 12 Dec (bug 11, Panos): EFEK tournaments (efek: true) are
-- played in the UK, so the notifications that show an EFEK match's time show
-- it in UK time (Europe/London) with " UK time": the 24-hour and 2-hour match
-- reminders, a followed team's match, and the man-of-the-match vote. Their
-- day word (today / tomorrow) and "tonight" use the UK day and evening too
-- (display only; Anghelo, 12 December). Every other match is unchanged, word
-- for word. Only what is shown changes: when they are sent, and every rule
-- and deadline, stay in Cyprus time (CLAUDE.md rule 3).
--
-- New value kind (N4c-1 batch rules): an EFEK notification's data also holds
-- time_clock (the instant) and efek: true. The app's inbox and the pushes
-- (_shared/notification-text.ts) show {time} from time_clock, in UK time with
-- "UK time" / «ώρα Αγγλίας». time stays (the UK clock for EFEK) for app builds
-- already on phones; the stored English still equals the built English
-- (drift guard).
--
-- New internal functions (service_role only):
--   match_day_word_tz: match_day_word in another zone. A new name, not a new
--     argument on match_day_word, so there is no overload (Common rules §6);
--     match_day_word stays exactly as it is.
--   match_is_efek: is a match an EFEK tournament's fixture.
--
-- match_motm_notify and match_reminders_tick: from their latest definition
-- (20261209085507_match_n4c_1c_notification_values), word for word apart
-- from the lines marked "Bug hunt 12 Dec". Same signatures, so create or
-- replace keeps their grants.

create or replace function public.match_day_word_tz(p_at timestamptz, p_now timestamptz, p_tz text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case ((p_at at time zone p_tz)::date - (p_now at time zone p_tz)::date)
           when 0 then 'today'
           when 1 then 'tomorrow'
           else to_char(p_at at time zone p_tz, 'FMDay')
         end;
$$;

revoke all on function public.match_day_word_tz(timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.match_day_word_tz(timestamptz, timestamptz, text) to service_role;

create or replace function public.match_is_efek(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select t.efek
    from public.matches m
    join public.tournament_fixtures f on f.id = m.tournament_fixture_id
    join public.tournaments t on t.id = f.tournament_id
    where m.id = p_match_id), false);
$$;

revoke all on function public.match_is_efek(uuid) from public, anon, authenticated;
grant execute on function public.match_is_efek(uuid) to service_role;

-- match_motm_notify: from its latest definition (20261209085507_match_n4c_1c_notification_values).
create or replace function public.match_motm_notify(p_match_id uuid, p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
  v_closes timestamptz;
  v_body text;
  v_profile uuid;
  -- Bug hunt 12 Dec (bug 11): an EFEK match's times in UK time.
  v_efek boolean;
  v_zone text;
  v_time text;
  v_day text;
begin
  select * into v_match from public.matches where id = p_match_id;
  if not found or v_match.status <> 'confirmed' or v_match.forfeit_side is not null then
    return;
  end if;
  v_closes := v_match.confirmed_at + interval '24 hours';
  if now() >= v_closes then
    return;
  end if;
  -- Bug hunt 12 Dec (bug 11): the UK clock and UK day for an EFEK match.
  v_efek := public.match_is_efek(p_match_id);
  v_zone := case when v_efek then 'Europe/London' else 'Asia/Nicosia' end;
  v_day := case when v_efek then public.match_day_word_tz(v_closes, now(), v_zone) else public.match_day_word(v_closes, now()) end;
  v_time := to_char(v_closes at time zone v_zone, 'HH24:MI');
  v_body := format('%s. Who was man of the match? Voting closes %s at %s%s.',
                   public.match_score_line(p_match_id, v_match.side_a_score, v_match.side_b_score),
                   v_day, v_time, case when v_efek then ' UK time' else '' end);
  for v_profile in
    select mp.profile_id from public.match_players mp
    join public.match_attendance a on a.match_id = mp.match_id and a.profile_id = mp.profile_id
    where mp.match_id = p_match_id and mp.left_at is null
      and (p_profile_id is null or mp.profile_id = p_profile_id)
  loop
    perform public.match_notify_once(p_match_id, v_profile, 'motm_vote_open',
      jsonb_build_object('title', 'Man of the match', 'body', v_body, 'matchId', p_match_id)
      -- N4c-1c: the day word is the variant (today or tomorrow: voting closes
      -- within 24 hours; any other day has no words, so the stored English
      -- shows); the values the words are built from.
      || jsonb_build_object('words', 'values', 'variant', v_day, 'time', v_time)
      -- Bug hunt 12 Dec (bug 11): an EFEK match also stores the instant and
      -- efek (the time_clock value kind), so the words say «ώρα Αγγλίας».
      || case when v_efek then jsonb_build_object('time_clock', v_closes, 'efek', true) else '{}'::jsonb end
      || public.match_score_values(p_match_id, v_match.side_a_score, v_match.side_b_score));
  end loop;
end;
$$;

-- match_reminders_tick: from its latest definition (20261209085507_match_n4c_1c_notification_values).
create or replace function public.match_reminders_tick(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_24h integer := 0;
  v_2h integer := 0;
  v_followed integer := 0;
  v_after integer := 0;
  v_feedback integer := 0;
  v_time text;
  v_day text;
  -- Bug hunt 12 Dec (bug 11): an EFEK match's times in UK time.
  v_efek boolean;
  v_zone text;
  v_uk text;
  v_tonight boolean;
begin
  -- 24 hours before.
  for v_row in
    select m.id, m.booking_id, m.kickoff_at, mp.profile_id, v.name as venue_name
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled'
      and mp.profile_id is not null and mp.left_at is null
      and m.kickoff_at - interval '24 hours' <= p_now and p_now < m.kickoff_at - interval '2 hours'
      and m.created_at <= m.kickoff_at - interval '24 hours'
    order by m.kickoff_at, m.id, mp.profile_id
  loop
    -- Bug hunt 12 Dec (bug 11): the UK clock and UK day for an EFEK match.
    v_efek := public.match_is_efek(v_row.id);
    v_zone := case when v_efek then 'Europe/London' else 'Asia/Nicosia' end;
    v_uk := case when v_efek then ' UK time' else '' end;
    v_day := case when v_efek then public.match_day_word_tz(v_row.kickoff_at, p_now, v_zone) else public.match_day_word(v_row.kickoff_at, p_now) end;
    v_time := to_char(v_row.kickoff_at at time zone v_zone, 'HH24:MI');
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_reminder_24h', jsonb_build_object(
         'title', 'Game ' || v_day,
         'body', case when v_row.venue_name is null then initcap(left(v_day, 1)) || substr(v_day, 2)
                      else v_row.venue_name || ', ' || v_day end
                 || ' at ' || v_time || v_uk || '. ' || public.match_roster_line(v_row.id),
         'matchId', v_row.id, 'bookingId', v_row.booking_id,
         -- N4c-1c: the day word (today or tomorrow in this window; any other
         -- day has no words, so the stored English shows) and a game with no
         -- venue make the variant; the values the words are built from.
         'words', 'values', 'variant', v_day || case when v_row.venue_name is null then '_no_venue' else '' end,
         'venue', v_row.venue_name, 'time', v_time)
         || case when v_efek then jsonb_build_object('time_clock', v_row.kickoff_at, 'efek', true) else '{}'::jsonb end
         || public.match_roster_values(v_row.id)) then
      v_24h := v_24h + 1;
    end if;
  end loop;

  -- 2 hours before.
  for v_row in
    select m.id, m.booking_id, m.kickoff_at, mp.profile_id, v.name as venue_name
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled'
      and mp.profile_id is not null and mp.left_at is null
      and m.kickoff_at - interval '2 hours' <= p_now and p_now < m.kickoff_at
      and m.created_at <= m.kickoff_at - interval '2 hours'
    order by m.kickoff_at, m.id, mp.profile_id
  loop
    -- Bug hunt 12 Dec (bug 11): the UK clock for an EFEK match.
    v_efek := public.match_is_efek(v_row.id);
    v_zone := case when v_efek then 'Europe/London' else 'Asia/Nicosia' end;
    v_uk := case when v_efek then ' UK time' else '' end;
    v_time := to_char(v_row.kickoff_at at time zone v_zone, 'HH24:MI');
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_reminder_2h', jsonb_build_object(
         'title', 'Kick-off in 2 hours',
         'body', coalesce(v_row.venue_name || ' at ', 'At ') || v_time || v_uk || '. ' || public.match_roster_line(v_row.id),
         'matchId', v_row.id, 'bookingId', v_row.booking_id,
         -- N4c-1c: a game with no venue is its own variant; the values the words are built from.
         'words', 'values', 'venue', v_row.venue_name, 'time', v_time)
         || case when v_row.venue_name is null then jsonb_build_object('variant', 'no_venue') else '{}'::jsonb end
         || case when v_efek then jsonb_build_object('time_clock', v_row.kickoff_at, 'efek', true) else '{}'::jsonb end
         || public.match_roster_values(v_row.id)) then
      v_2h := v_2h + 1;
    end if;
  end loop;

  -- "X play Y tonight": followers of a named team who aren't in the match,
  -- once each (a follower of both teams hears about side a).
  for v_row in
    select distinct on (m.id, f.follower_id)
           m.id, m.kickoff_at, f.follower_id, s.team_id, s.label, o.label as opponent_label, v.name as venue_name
    from public.matches m
    join public.match_sides s on s.match_id = m.id and s.team_id is not null
    join public.match_sides o on o.match_id = m.id and o.side <> s.side
    join public.user_follows f on f.target_type = 'team' and f.target_id = s.team_id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled' and m.kind = 'named'
      and m.kickoff_at - interval '2 hours' <= p_now and p_now < m.kickoff_at
      and m.created_at <= m.kickoff_at - interval '2 hours'
      and not public.match_is_member(m.id, f.follower_id)
    order by m.id, f.follower_id, s.side
  loop
    -- Bug hunt 12 Dec (bug 11): the UK clock, and tonight from 18:00 UK time, for an EFEK match.
    v_efek := public.match_is_efek(v_row.id);
    v_zone := case when v_efek then 'Europe/London' else 'Asia/Nicosia' end;
    v_uk := case when v_efek then ' UK time' else '' end;
    v_time := to_char(v_row.kickoff_at at time zone v_zone, 'HH24:MI');
    v_tonight := (v_row.kickoff_at at time zone v_zone)::time >= time '18:00';
    if public.match_notify_once(v_row.id, v_row.follower_id, 'followed_team_match', jsonb_build_object(
         'title', v_row.label,
         'body', format('%s play %s %s at %s%s%s.', v_row.label, v_row.opponent_label,
                        case when v_tonight then 'tonight' else 'today' end,
                        v_time, v_uk, coalesce(', ' || v_row.venue_name, '')),
         'matchId', v_row.id, 'teamId', v_row.team_id,
         -- N4c-1c: tonight (from 18:00, Cyprus time) or today, and a game with
         -- no venue, make the variant; the values the words are built from.
         'words', 'values',
         'variant', case when v_tonight then 'tonight' else 'today' end
                    || case when v_row.venue_name is null then '_no_venue' else '' end,
         'team', v_row.label, 'opponent', v_row.opponent_label, 'time', v_time, 'venue', v_row.venue_name)
         || case when v_efek then jsonb_build_object('time_clock', v_row.kickoff_at, 'efek', true) else '{}'::jsonb end) then
      v_followed := v_followed + 1;
    end if;
  end loop;

  -- After the game: from the end until the result deadline.
  for v_row in
    select m.id, m.booking_id, mp.profile_id
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    where m.status <> 'void'
      and mp.profile_id is not null and mp.left_at is null
      and m.ends_at <= p_now and p_now < m.result_deadline_at
      and coalesce(public.match_has_opponent(m.id), false)
    order by m.ends_at, m.id, mp.profile_id
  loop
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_after_game', jsonb_build_object(
         'title', 'How did it go?',
         'body', 'Confirm the score, vote for man of the match and rate the players.',
         'matchId', v_row.id, 'bookingId', v_row.booking_id,
         'words', 'values')) then  -- N4c-1c: fixed words, no values.
      v_after := v_after + 1;
    end if;
  end loop;

  -- N3 (05 section 17): a game with nothing to log gets no after-game push,
  -- so its players get one "How was the game at <venue>?" instead: in the
  -- same window, only for games that ended once this went live, and not
  -- for players who already answered or said "Not now".
  for v_row in
    select m.id, mp.profile_id, v.name as venue_name
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    join public.venues v on v.id = m.venue_id
    where m.status <> 'void' and not v.is_demo
      and mp.profile_id is not null and mp.left_at is null
      and m.ends_at <= p_now and p_now < m.result_deadline_at
      and m.ends_at >= (select r.game_feedback_from from public.app_rules r where r.id)
      and not coalesce(public.match_has_opponent(m.id), true)
      and public.game_feedback_eligible(m.id, mp.profile_id)
      and not exists (select 1 from public.game_feedback f where f.match_id = m.id and f.profile_id = mp.profile_id)
    order by m.ends_at, m.id, mp.profile_id
  loop
    if public.match_notify_once(v_row.id, v_row.profile_id, 'game_feedback', jsonb_build_object(
         'title', format('How was the game at %s?', v_row.venue_name),
         'matchId', v_row.id,
         'words', 'values', 'venue', v_row.venue_name)) then  -- N4c-1c: the values the words are built from.
      v_feedback := v_feedback + 1;
    end if;
  end loop;

  return jsonb_build_object('reminder_24h', v_24h, 'reminder_2h', v_2h,
                            'followed_team_match', v_followed, 'after_game', v_after,
                            'game_feedback', v_feedback);
end;
$$;
