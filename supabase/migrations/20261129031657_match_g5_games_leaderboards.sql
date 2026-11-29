-- G5: Futty Games points, leaderboards and reminders (decided 22 November
-- 2026; scoring, layout, times and the team scope: Dimitris, 29 November
-- 2026; friend beat your score: Dimitris, 25 November 2026).
--
-- Points only, never money or prizes. Max 1000 per game:
--   Guess the player  won: 1000 - 150 per extra clue - 100 per wrong guess (min 100); lost: 0
--   Career path       won: 1000 - 100 per extra club - 100 per wrong guess (min 100); lost: 0
--   Grid              100 per filled square, +100 for all 9, -50 per wrong guess (min 0), won or lost
--   Quiz              100 per right answer, won or lost
-- A play scores only once it's finished: nothing while playing, nothing while
-- it's lost but held for a reward video (G4b). A day is the sum over games; a
-- week runs Monday to Sunday, Cyprus time.
--
-- Leaderboards: per game or all games, today or this week; Friends, one of
-- your teams, your city or all of Futty. Ties share a rank (1, 1, 3), as in
-- stats_leaderboards. A minor is the first name only (A5) and an adult can't
-- open a minor's profile from it. Blocked and deleted players are left out.
--
-- Notifications: one type, futty_games ("Futty Games reminders"), off by
-- default (Apple guideline 4.5.4). data.kind is
--   ready        "Today's games are ready", 09:00-19:00, not played yet today
--   streak       "Don't lose your streak", 19:00-22:00, a streak and not played yet today
--   friend_beat  "<first name> beat your score in <game>", when a friend passes you today
-- Never between 22:00 and 09:00 Cyprus time (not held for later: not sent);
-- with the setting off nothing is written, not even the bell row. At most one
-- of each kind a day per player: two reminders, one friend beat (only the
-- first friend who passes you; later ones show on the leaderboard only).
--
-- Schedule (Panos, by hand), plain SQL with no Edge Function and no secret;
-- the pushes go out through notify-send-pushes as usual:
--   select cron.schedule('games-reminders', '*/15 * * * *', $$ select public.games_reminders_tick(now()) $$);

-- ---- Points ------------------------------------------------------------------------

alter table public.game_plays add column score integer not null default 0;
alter table public.game_plays add constraint game_plays_score check (score between 0 and 1000);
create index game_plays_game_day on public.game_plays (game_id, day);

-- A play's points from its own columns (0 while playing). Held or not is
-- games_play_points' business: it changes without the row changing.
create or replace function public.games_play_score(p_play public.game_plays)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_board jsonb;
  v_filled integer;
begin
  if (p_play).status not in ('won', 'lost') then
    return 0;
  end if;
  case (p_play).game_id
    when 'guess_player' then
      return case when (p_play).status = 'won'
        then greatest(1000 - 150 * ((p_play).clues_shown - 1) - 100 * (p_play).wrong_guesses, 100) else 0 end;
    when 'career_path' then
      return case when (p_play).status = 'won'
        then greatest(1000 - 100 * ((p_play).clues_shown - 1) - 100 * (p_play).wrong_guesses, 100) else 0 end;
    when 'grid' then
      v_filled := cardinality(array_remove(coalesce((p_play).grid_cells, '{}'::text[]), null));
      return greatest(100 * v_filled + case when v_filled = 9 then 100 else 0 end - 50 * (p_play).wrong_guesses, 0);
    when 'quiz' then
      select d.board into v_board from public.daily_puzzles d where d.id = (p_play).puzzle_id;
      return least(100 * (
        select count(*)::integer
        from unnest((p_play).quiz_answers) with ordinality a(chosen, i)
        where a.chosen = (v_board->'questions'->(a.i::integer - 1)->>'answer')::smallint), 1000);
    else
      return 0;
  end case;
end;
$$;

-- Whether a lost play is held for a reward video, i.e. G4b's
-- games_reward_refusal is null. The same checks, except that ads_allowed
-- (premium_tier, P1) is read through games_unlimited_lives (the same column):
-- ads_allowed refuses a signed-in caller asking about someone else, and
-- leaderboards and friend checks look at other players' plays.
create or replace function public.games_play_held(p_play public.game_plays)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_board jsonb;
begin
  if (p_play).status is distinct from 'lost' or (p_play).answer_shown then
    return false;
  end if;
  if public.games_unlimited_lives((p_play).profile_id) then
    return false;
  end if;
  if public.games_reward_used((p_play).profile_id, (p_play).day) >= (public.app_rules_now()).games_reward_lives_per_day then
    return false;
  end if;
  if (p_play).game_id = 'quiz' then
    select d.board into v_board from public.daily_puzzles d where d.id = (p_play).puzzle_id;
    if cardinality((p_play).quiz_answers) >= jsonb_array_length(v_board->'questions') then
      return false;
    end if;
  end if;
  return true;
end;
$$;

-- Whether a play counts as finished on the leaderboard (not playing, not held).
create or replace function public.games_play_counts(p_play public.game_plays)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (p_play).status = 'won'
    or ((p_play).status = 'lost' and not public.games_play_held(p_play));
$$;

-- What a play counts on the leaderboard now: 0 while playing or held.
create or replace function public.games_play_points(p_play public.game_plays)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.games_play_counts(p_play) then (p_play).score else 0 end;
$$;

create or replace function public.game_plays_set_score()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.score := public.games_play_score(new);
  return new;
end;
$$;

create trigger game_plays_set_score
  before insert or update on public.game_plays
  for each row execute function public.game_plays_set_score();

-- Plays from before G5.
update public.game_plays gp set score = public.games_play_score(gp);

-- ---- Notifications -----------------------------------------------------------------

insert into public.notification_types (type, always_sent, default_enabled) values
  ('futty_games', false, false)
on conflict (type) do nothing;

-- One row per player, Cyprus day and kind: what makes "at most one a day".
create table public.games_notifications_log (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  kind text not null,
  sent_at timestamptz not null default now(),
  primary key (profile_id, day, kind),
  constraint games_notifications_log_kind check (kind in ('ready', 'streak', 'friend_beat'))
);
alter table public.games_notifications_log enable row level security;
-- No policies: the server only.

-- Sends one futty_games notification, or nothing: outside 09:00-22:00
-- Cyprus time, with the setting off, or when this kind was already sent to
-- the player on p_day. Returns whether it sent.
create or replace function public.games_notify_once(p_profile_id uuid, p_day date, p_kind text, p_data jsonb, p_now timestamptz)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_local time := (p_now at time zone 'Asia/Nicosia')::time;
  v_inserted integer;
begin
  if v_local < time '09:00' or v_local >= time '22:00' then
    return false;
  end if;
  if not coalesce(
    (select s.enabled from public.notification_settings s where s.profile_id = p_profile_id and s.type = 'futty_games'),
    (select t.default_enabled from public.notification_types t where t.type = 'futty_games')
  ) then
    return false;
  end if;
  if public.profile_is_deleted(p_profile_id) then
    return false;
  end if;

  insert into public.games_notifications_log (profile_id, day, kind, sent_at)
  values (p_profile_id, p_day, p_kind, p_now)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return false;
  end if;

  perform public.send_notification(p_profile_id, 'futty_games', p_data || jsonb_build_object('kind', p_kind));
  return true;
end;
$$;

-- Whether a player has finished (won or lost) a game on a Cyprus day.
create or replace function public.games_played_on(p_profile_id uuid, p_day date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.game_plays gp
    where gp.profile_id = p_profile_id and gp.day = p_day and gp.status in ('won', 'lost'));
$$;

-- The reminders, every 15 minutes. Only players who switched the setting on.
create or replace function public.games_reminders_tick(p_now timestamptz default now())
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date := public.cyprus_date(p_now);
  v_local time := (p_now at time zone 'Asia/Nicosia')::time;
  v_kind text;
  v_sent integer := 0;
  r record;
begin
  v_kind := case
    when v_local >= time '09:00' and v_local < time '19:00' then 'ready'
    when v_local >= time '19:00' and v_local < time '22:00' then 'streak'
  end;
  if v_kind is null then
    return jsonb_build_object('kind', null, 'sent', 0);
  end if;

  for r in
    select s.profile_id
    from public.notification_settings s
    where s.type = 'futty_games' and s.enabled
      and not exists (
        select 1 from public.games_notifications_log l
        where l.profile_id = s.profile_id and l.day = v_today and l.kind = v_kind)
      and not public.games_played_on(s.profile_id, v_today)
      and not public.profile_is_deleted(s.profile_id)
  loop
    if v_kind = 'streak' and public.games_streak_for(r.profile_id, p_now) < 1 then
      continue;
    end if;
    if public.games_notify_once(r.profile_id, v_today, v_kind,
      case v_kind
        when 'ready' then jsonb_build_object('title', 'Today''s games are ready')
        else jsonb_build_object('title', 'Don''t lose your streak')
      end, p_now) then
      v_sent := v_sent + 1;
    end if;
  end loop;
  return jsonb_build_object('kind', v_kind, 'sent', v_sent);
end;
$$;

-- Friend beat your score: when a play's points go up, every friend whose
-- finished play of the same puzzle it passes (not ties, not one already
-- behind before) gets one notification, their first of the day.
create or replace function public.game_plays_notify_friends()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old integer := public.games_play_points(old);
  v_new integer := public.games_play_points(new);
  v_at timestamptz := case when old.finished_at is null and new.finished_at is not null then new.finished_at else now() end;
  v_name text;
  v_game text;
  r record;
begin
  if v_new <= v_old or not public.games_play_counts(new) then
    return null;
  end if;
  select public.minor_first_name(p.first_name, p.full_name) into v_name
  from public.profiles p where p.id = new.profile_id;
  select g.title into v_game from public.games g where g.id = new.game_id;

  for r in
    select fp.profile_id
    from public.friendships f
    join public.game_plays fp
      on fp.profile_id = case when f.requester_id = new.profile_id then f.addressee_id else f.requester_id end
     and fp.puzzle_id = new.puzzle_id
    where f.status = 'accepted'
      and (f.requester_id = new.profile_id or f.addressee_id = new.profile_id)
      and public.games_play_counts(fp)
      and public.games_play_points(fp) >= v_old
      and public.games_play_points(fp) < v_new
      and not public.blocked_between(new.profile_id, fp.profile_id)
    order by fp.profile_id
  loop
    perform public.games_notify_once(r.profile_id, new.day, 'friend_beat', jsonb_build_object(
      'title', v_name || ' beat your score in ' || v_game,
      'gameId', new.game_id,
      'profileId', new.profile_id), v_at);
  end loop;
  return null;
end;
$$;

create trigger game_plays_notify_friends
  after update on public.game_plays
  for each row execute function public.game_plays_notify_friends();

-- ---- Leaderboards ------------------------------------------------------------------

-- p_game_id null = all games; p_period 'day' | 'week'; p_scope 'friends' |
-- 'team' (p_team_id, one of yours) | 'city' | 'futty'. The top 100 and you.
create or replace function public.games_leaderboard_for(
  p_profile_id uuid, p_game_id text, p_period text, p_scope text, p_team_id uuid, p_now timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := public.cyprus_date(p_now);
  v_from date;
  v_city text;
  v_viewer_minor boolean := public.is_minor(p_profile_id, p_now);
  v_rows jsonb;
begin
  if p_game_id is not null and not exists (select 1 from public.games g where g.id = p_game_id) then
    raise exception 'unknown_game';
  end if;
  v_from := case p_period
    when 'day' then v_today
    when 'week' then v_today - (extract(isodow from v_today)::integer - 1)
  end;
  if v_from is null then
    raise exception 'invalid_period';
  end if;
  if p_scope not in ('friends', 'team', 'city', 'futty') or p_scope is null then
    raise exception 'invalid_scope';
  end if;
  if p_scope = 'team' and not exists (
    select 1 from public.team_members tm join public.teams t on t.id = tm.team_id
    where tm.team_id = p_team_id and tm.profile_id = p_profile_id and t.deleted_at is null) then
    raise exception 'not_in_team';
  end if;
  if p_scope = 'city' then
    select lower(btrim(p.city)) into v_city from public.profiles p where p.id = p_profile_id;
    if coalesce(v_city, '') = '' then
      raise exception 'no_city';
    end if;
  end if;

  with members as (
    select p_profile_id as id
    union
    select case when f.requester_id = p_profile_id then f.addressee_id else f.requester_id end
    from public.friendships f
    where p_scope = 'friends' and f.status = 'accepted'
      and (f.requester_id = p_profile_id or f.addressee_id = p_profile_id)
    union
    select tm.profile_id from public.team_members tm
    where p_scope = 'team' and tm.team_id = p_team_id
    union
    select p.id from public.profiles p
    where p_scope = 'city' and lower(btrim(p.city)) = v_city
    union
    select gp.profile_id from public.game_plays gp
    where p_scope = 'futty' and gp.day between v_from and v_today
  ),
  totals as (
    select gp.profile_id, sum(public.games_play_points(gp))::integer as points
    from public.game_plays gp
    join members m on m.id = gp.profile_id
    where gp.day between v_from and v_today
      and (p_game_id is null or gp.game_id = p_game_id)
      and public.games_play_counts(gp)
    group by gp.profile_id
  ),
  ranked as (
    select t.profile_id, t.points,
      rank() over (order by t.points desc)::integer as rank,
      p.date_of_birth, p.first_name, p.full_name, p.username,
      p.avatar_style, p.avatar_kit_colour, p.avatar_number, p.avatar_illustration
    from totals t
    join public.profiles p on p.id = t.profile_id
    where (t.profile_id = p_profile_id or not public.blocked_between(p_profile_id, t.profile_id))
      and not public.profile_is_deleted(t.profile_id)
  ),
  ordered as (
    select r.*,
      case when r.profile_id <> p_profile_id and public.is_minor_dob(r.date_of_birth, p_now)
        then public.minor_first_name(r.first_name, r.full_name)
        else coalesce(nullif(btrim(r.full_name), ''), r.username, 'Player') end as name,
      row_number() over (order by r.rank, coalesce(nullif(btrim(r.full_name), ''), r.username, ''), r.profile_id) as ord
    from ranked r
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'rank', o.rank,
      'profileId', o.profile_id,
      'name', o.name,
      'username', case when o.profile_id <> p_profile_id and public.is_minor_dob(o.date_of_birth, p_now) then null else o.username end,
      'avatarStyle', o.avatar_style,
      'avatarKitColour', o.avatar_kit_colour,
      'avatarNumber', o.avatar_number,
      'avatarIllustration', o.avatar_illustration,
      'streak', public.games_streak_for(o.profile_id, p_now),
      'points', o.points,
      'isMe', o.profile_id = p_profile_id,
      -- A5: an adult doesn't open a minor's profile.
      'canOpen', o.profile_id <> p_profile_id
        and (v_viewer_minor or not public.is_minor_dob(o.date_of_birth, p_now)))
    order by o.ord), '[]'::jsonb)
  into v_rows
  from ordered o
  where o.ord <= 100 or o.profile_id = p_profile_id;

  return jsonb_build_object(
    'gameId', p_game_id,
    'period', p_period,
    'scope', p_scope,
    'teamId', case when p_scope = 'team' then p_team_id end,
    'from', v_from,
    'to', v_today,
    'rows', v_rows);
end;
$$;

-- What the scope picker offers: your teams and your city (null when none).
create or replace function public.games_leaderboard_scopes_for(p_profile_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by tm.joined_at, t.id)
      from public.team_members tm join public.teams t on t.id = tm.team_id
      where tm.profile_id = p_profile_id and t.deleted_at is null), '[]'::jsonb),
    'city', (select nullif(btrim(p.city), '') from public.profiles p where p.id = p_profile_id));
$$;

create or replace function public.games_leaderboard(p_game_id text, p_period text, p_scope text, p_team_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.games_me();
begin
  perform public.assert_age_ok();
  return public.games_leaderboard_for(v_me, p_game_id, p_period, p_scope, p_team_id, now());
end;
$$;

create or replace function public.games_leaderboard_scopes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.games_me();
begin
  perform public.assert_age_ok();
  return public.games_leaderboard_scopes_for(v_me);
end;
$$;

-- ---- Re-created --------------------------------------------------------------------

-- Re-created from G4b (20261129014856_match_g4b_reward_video.sql). Changed
-- (G5): each game has 'held', true while today's play is lost and a video
-- could still bring it back, so the hub shows Watch, not Done.
create or replace function public.games_today_for(p_profile_id uuid, p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date := public.cyprus_date(p_now);
  v_unlimited boolean := public.games_unlimited_lives(p_profile_id);
  v_lives integer := (public.app_rules_now()).games_lives_per_day;
  v_games jsonb;
begin
  perform public.games_pick_puzzles(p_now, 0);

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id,
      'title', g.title,
      'subtitle', g.subtitle,
      'available', d.id is not null,
      'status', coalesce(gp.status, 'play'),
      'livesLeft', case when v_unlimited then null
        else greatest(v_lives + coalesce(gp.extra_lives, 0) - coalesce(gp.wrong_guesses, 0), 0) end,
      -- G5: lost, answer held for a video.
      'held', case when gp.status = 'lost' then public.games_reward_refusal(gp) is null else false end)
    order by g.sort_order, g.id), '[]'::jsonb)
  into v_games
  from public.games g
  left join public.daily_puzzles d on d.game_id = g.id and d.day = v_today
  left join public.game_plays gp on gp.puzzle_id = d.id and gp.profile_id = p_profile_id
  where g.active;

  return jsonb_build_object(
    'day', v_today,
    'resetsAt', ((v_today + 1)::timestamp at time zone 'Asia/Nicosia'),
    'livesPerDay', v_lives,
    'unlimitedLives', v_unlimited,
    'streak', public.games_streak_for(p_profile_id, p_now),
    'playedToday', exists (
      select 1 from public.game_plays gp
      where gp.profile_id = p_profile_id and gp.day = v_today and gp.status in ('won', 'lost')),
    'games', v_games);
end;
$$;

-- ---- Grants ------------------------------------------------------------------------

revoke all on function public.games_play_score(public.game_plays) from public, anon, authenticated;
grant execute on function public.games_play_score(public.game_plays) to service_role;
revoke all on function public.games_play_held(public.game_plays) from public, anon, authenticated;
grant execute on function public.games_play_held(public.game_plays) to service_role;
revoke all on function public.games_play_points(public.game_plays) from public, anon, authenticated;
grant execute on function public.games_play_points(public.game_plays) to service_role;
revoke all on function public.games_play_counts(public.game_plays) from public, anon, authenticated;
grant execute on function public.games_play_counts(public.game_plays) to service_role;
revoke all on function public.game_plays_set_score() from public, anon, authenticated;
revoke all on function public.game_plays_notify_friends() from public, anon, authenticated;
revoke all on function public.games_notify_once(uuid, date, text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.games_notify_once(uuid, date, text, jsonb, timestamptz) to service_role;
revoke all on function public.games_played_on(uuid, date) from public, anon, authenticated;
grant execute on function public.games_played_on(uuid, date) to service_role;
revoke all on function public.games_reminders_tick(timestamptz) from public, anon, authenticated;
grant execute on function public.games_reminders_tick(timestamptz) to service_role;
revoke all on function public.games_leaderboard_for(uuid, text, text, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.games_leaderboard_for(uuid, text, text, text, uuid, timestamptz) to service_role;
revoke all on function public.games_leaderboard_scopes_for(uuid) from public, anon, authenticated;
grant execute on function public.games_leaderboard_scopes_for(uuid) to service_role;
revoke all on function public.games_today_for(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.games_today_for(uuid, timestamptz) to service_role;

revoke all on function public.games_leaderboard(text, text, text, uuid) from public, anon;
grant execute on function public.games_leaderboard(text, text, text, uuid) to authenticated, service_role;
revoke all on function public.games_leaderboard_scopes() from public, anon;
grant execute on function public.games_leaderboard_scopes() to authenticated, service_role;

revoke all on table public.games_notifications_log from public, anon, authenticated;
grant all on table public.games_notifications_log to service_role;
