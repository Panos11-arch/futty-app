-- P4b (La Rouleta): the games, the table and the finals. Spec:
-- docs/specs/13-payments-bookings.md, "La Rouleta quick tournaments"
-- (Panos, 7, 8 and 9 December; his answers a to e of 8 December).
--
-- A La Rouleta is confirmed 24 hours before kickoff with 4 teams (P4a,
-- la_rouleta_confirm). Its games are made then:
--   * three rounds of 30 minutes on the two pitches at once, each team
--     playing every other once (6 group games), then 30 minutes for the
--     final (1st v 2nd, pitch 1) and the third-place game (3rd v 4th,
--     pitch 2), filled from the table after round 3;
--   * every game is an ordinary named match between two Futty teams, so
--     scores go through the usual flow (log_match_result: both captains
--     enter them) and results count for levels, the team ranking and stats
--     like any team game (answer d);
--   * matches.booking_id is unique (one match per booking), so the games
--     don't carry the booking: la_rouleta_games links them. Nothing here has
--     a league or tournament fixture, so competition_premium_tick and the
--     PR 400 player syncs never touch them: Premium is checked only when a
--     player books or joins (answer e).
--
-- The table: points (3 a win, 1 a draw), goal difference, goals scored,
-- head-to-head, then team name: the league's order (answer b), as
-- league_standings computes it.
--
-- Filling the finals (answer c, confirmed by Panos on 9 December): each of
-- the 6 group games uses its confirmed score if it has one, otherwise the
-- first score entered, whichever captain entered it. Once all 6 have one,
-- the finals are filled and never change. The table that decided them is
-- kept (la_rouleta_table) and shown from then on, so it always matches the
-- finalists; a later different score or dispute changes only levels,
-- rankings and stats.
--
-- A missing score (Panos, 9 December): at the finals' start (kickoff + 1
-- hour 30), a group game still without a score counts as 0-0 for the table
-- and the finals only (used_a_score, used_b_score): it isn't written as the
-- match's result, so captains can still enter the real score for stats, and
-- the finalists don't change. Opening the La Rouleta page from then fills
-- them at once (la_rouleta_games_view); match_jobs_tick (every 15 minutes)
-- is the backstop.
--
-- A drawn final or third-place game goes to penalties: 3 each, then sudden
-- death, entered with the score (answer a). log_match_result treats them as
-- knockouts, as tournament knockouts (tournament_check_result).
--
-- My calls, where the spec is silent: the pairs and pitches of the group
-- games (round 1: 1 v 2 on pitch 1, 3 v 4 on pitch 2; round 2: 1 v 3, 2 v 4;
-- round 3: 1 v 4, 2 v 3; slot order, as admin_set_groups), the lower slot
-- (or the higher place in a final) is side a, and a booking cancelled after
-- confirmation voids the games still to come (as match_jobs_tick does for a
-- booking's match).
--
-- Re-created from their latest definitions, the diffs in the PR:
-- log_match_result (20261209085507_match_n4c_1c_notification_values: a La
-- Rouleta final or third-place game is a knockout) and match_jobs_tick
-- (20261129200000_match_s20c_opponent_matching: it also fills La Rouleta
-- finals whose start has come).

-- ---- Tables ------------------------------------------------------------------------------

-- The 8 games: 1 to 6 the group (rounds 1 to 3), 7 the final, 8 the
-- third-place game (round 4). A final has its teams and match once filled.
create table public.la_rouleta_games (
  booking_id uuid not null references public.la_rouleta_bookings (booking_id) on delete cascade,
  game_no smallint not null check (game_no between 1 and 8),
  round smallint not null check (round between 1 and 4),
  stage text not null check (stage in ('group', 'final', 'third')),
  pitch smallint not null check (pitch in (1, 2)),
  home_slot smallint check (home_slot between 1 and 4),
  away_slot smallint check (away_slot between 1 and 4),
  match_id uuid unique references public.matches (id) on delete set null,
  kickoff_at timestamptz not null,
  ends_at timestamptz not null,
  -- A group game: the score the finals were filled from.
  used_a_score integer check (used_a_score >= 0),
  used_b_score integer check (used_b_score >= 0),
  primary key (booking_id, game_no),
  check (ends_at > kickoff_at),
  check ((stage = 'group') = (round < 4)),
  check ((home_slot is null and away_slot is null) or (home_slot is not null and away_slot is not null and home_slot <> away_slot)),
  check (stage <> 'group' or home_slot is not null)
);

-- The table after round 3, kept when the finals are filled.
create table public.la_rouleta_table (
  booking_id uuid not null references public.la_rouleta_bookings (booking_id) on delete cascade,
  place smallint not null check (place between 1 and 4),
  slot smallint not null check (slot between 1 and 4),
  team_id uuid not null references public.teams (id),
  name text not null,
  played integer not null,
  won integer not null,
  drawn integer not null,
  lost integer not null,
  goals_for integer not null,
  goals_against integer not null,
  points integer not null,
  primary key (booking_id, place),
  unique (booking_id, slot)
);

alter table public.la_rouleta_bookings add column finals_filled_at timestamptz;

alter table public.la_rouleta_games enable row level security;
alter table public.la_rouleta_table enable row level security;
revoke all on public.la_rouleta_games, public.la_rouleta_table from public, anon, authenticated;
grant select on public.la_rouleta_games, public.la_rouleta_table to authenticated;
grant all on public.la_rouleta_games, public.la_rouleta_table to service_role;
-- Who can see the booking, or a player in the game (the match page finds
-- its La Rouleta through this).
create policy "La Rouleta games: who can see the booking or the match" on public.la_rouleta_games
  for select to authenticated
  using (public.can_view_booking(booking_id) or (match_id is not null and public.can_view_match(match_id)));
create policy "La Rouleta table: who can see the booking" on public.la_rouleta_table
  for select to authenticated using (public.can_view_booking(booking_id));

-- ---- Players -------------------------------------------------------------------------------

-- A game's players: each team's spot holders (as create_match_for_booking
-- takes a booking's), on their team's side; anyone who no longer holds a
-- spot has left.
create or replace function public.la_rouleta_game_players(p_game public.la_rouleta_games)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.match_players (match_id, profile_id, share_id, side)
  select p_game.match_id, s.profile_id, s.id, case t.slot when p_game.home_slot then 'a' else 'b' end
  from public.booking_payment_shares s
  join public.la_rouleta_teams t on t.id = s.rouleta_team_id
  where t.booking_id = p_game.booking_id and t.left_at is null and t.slot in (p_game.home_slot, p_game.away_slot)
    and s.status in ('pending', 'authorized', 'paid', 'covered')
  on conflict (match_id, profile_id) where profile_id is not null
  do update set side = excluded.side, share_id = excluded.share_id, left_at = null;

  update public.match_players mp
  set left_at = now()
  where mp.match_id = p_game.match_id and mp.profile_id is not null and mp.left_at is null
    and not exists (
      select 1 from public.booking_payment_shares s
      join public.la_rouleta_teams t on t.id = s.rouleta_team_id
      where t.booking_id = p_game.booking_id and t.left_at is null and t.slot in (p_game.home_slot, p_game.away_slot)
        and s.profile_id = mp.profile_id and s.status in ('pending', 'authorized', 'paid', 'covered'));
end;
$$;

-- A game's match: a named, competitive match between its two teams, with
-- the usual 24 hours to log the score and a check-in code.
create or replace function public.la_rouleta_make_match(p_game public.la_rouleta_games)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_rouleta public.la_rouleta_bookings;
  v_match uuid;
begin
  select * into v_booking from public.venue_bookings where id = p_game.booking_id;
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_game.booking_id;
  insert into public.matches (venue_id, kind, format, players_per_side, kickoff_at, ends_at, result_deadline_at)
  values (v_booking.venue_id, 'named', v_booking.format, greatest(v_rouleta.format_players, 1),
          p_game.kickoff_at, p_game.ends_at, p_game.ends_at + interval '24 hours')
  returning id into v_match;
  insert into public.match_sides (match_id, side, team_id, label, captain_profile_id)
  select v_match, case t.slot when p_game.home_slot then 'a' else 'b' end, t.team_id, tm.name, t.captain_id
  from public.la_rouleta_teams t
  join public.teams tm on tm.id = t.team_id
  where t.booking_id = p_game.booking_id and t.left_at is null and t.slot in (p_game.home_slot, p_game.away_slot);
  insert into public.match_check_in_codes (match_id, code)
  values (v_match, encode(extensions.gen_random_bytes(16), 'hex'));
  update public.la_rouleta_games set match_id = v_match
  where booking_id = p_game.booking_id and game_no = p_game.game_no;
  p_game.match_id := v_match;
  perform public.la_rouleta_game_players(p_game);
  return v_match;
end;
$$;

-- ---- The games, made at confirmation ------------------------------------------------------------

create or replace function public.la_rouleta_create_games(p_booking_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_kickoff timestamptz;
  v_game public.la_rouleta_games;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null or v_booking.status = 'cancelled'
     or exists (select 1 from public.la_rouleta_games where booking_id = p_booking_id) then
    return 0;
  end if;
  v_kickoff := public.la_rouleta_kickoff(v_booking);
  insert into public.la_rouleta_games (booking_id, game_no, round, stage, pitch, home_slot, away_slot, kickoff_at, ends_at)
  select p_booking_id, g.no, g.round, g.stage, g.pitch, g.home, g.away,
         v_kickoff + make_interval(mins => 30 * (g.round - 1)), v_kickoff + make_interval(mins => 30 * g.round)
  from (values (1, 1, 'group', 1, 1, 2), (2, 1, 'group', 2, 3, 4),
               (3, 2, 'group', 1, 1, 3), (4, 2, 'group', 2, 2, 4),
               (5, 3, 'group', 1, 1, 4), (6, 3, 'group', 2, 2, 3),
               (7, 4, 'final', 1, null, null), (8, 4, 'third', 2, null, null))
       as g (no, round, stage, pitch, home, away);
  for v_game in
    select * from public.la_rouleta_games where booking_id = p_booking_id and stage = 'group' order by game_no
  loop
    perform public.la_rouleta_make_match(v_game);
  end loop;
  return 6;
end;
$$;

create or replace function public.la_rouleta_games_on_confirm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.confirmed_at is null and new.confirmed_at is not null and new.cancelled_at is null then
    perform public.la_rouleta_create_games(new.booking_id);
  end if;
  return null;
end;
$$;

create trigger la_rouleta_bookings_games
  after update of confirmed_at on public.la_rouleta_bookings
  for each row execute function public.la_rouleta_games_on_confirm();

-- A spot filled or released after confirmation: the games still to come
-- follow the team's spot holders.
create or replace function public.la_rouleta_sync_players(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.la_rouleta_games;
begin
  for v_game in
    select * from public.la_rouleta_games g
    where g.booking_id = p_booking_id and g.match_id is not null and g.kickoff_at > now()
    order by g.game_no
  loop
    perform public.la_rouleta_game_players(v_game);
  end loop;
end;
$$;

create or replace function public.la_rouleta_games_on_share()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.rouleta_team_id is not null
     and exists (select 1 from public.la_rouleta_games g where g.booking_id = new.booking_id) then
    perform public.la_rouleta_sync_players(new.booking_id);
  end if;
  return null;
end;
$$;

create trigger booking_payment_shares_la_rouleta_games
  after insert or update of status on public.booking_payment_shares
  for each row execute function public.la_rouleta_games_on_share();

-- The booking cancelled after confirmation: the games still to come are void.
create or replace function public.la_rouleta_games_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' and new.booking_kind = 'la_rouleta' then
    update public.matches m set status = 'void'
    from public.la_rouleta_games g
    where g.booking_id = new.id and g.match_id = m.id and g.kickoff_at > now() and m.status = 'scheduled';
  end if;
  return null;
end;
$$;

create trigger venue_bookings_la_rouleta_games
  after update of status on public.venue_bookings
  for each row execute function public.la_rouleta_games_on_cancel();

-- ---- The table -------------------------------------------------------------------------

-- The score each group game counts with: its confirmed score, otherwise the
-- first score entered (whichever captain entered it). None for a void game
-- or one nobody has scored; 0-0 for those with p_missing_as_draw (from the
-- finals' start, Panos 9 December).
create or replace function public.la_rouleta_group_scores(p_booking_id uuid, p_missing_as_draw boolean default false)
returns table (game_no smallint, home_slot smallint, away_slot smallint, a integer, b integer)
language sql
stable
security definer
set search_path = ''
as $$
  select g.game_no, g.home_slot, g.away_slot, coalesce(s.a, 0), coalesce(s.b, 0)
  from public.la_rouleta_games g
  left join public.matches m on m.id = g.match_id
  left join lateral (
    select m.side_a_score as a, m.side_b_score as b
    where m.status = 'confirmed' and m.side_a_score is not null
    union all
    select x.a, x.b from (
      select e.side_a_score as a, e.side_b_score as b
      from public.match_score_entries e
      where e.match_id = m.id and m.status not in ('confirmed', 'void')
      order by e.entered_at, e.side
      limit 1) x
  ) s on true
  where g.booking_id = p_booking_id and g.stage = 'group' and (s.a is not null or p_missing_as_draw);
$$;

-- The table from the group scores so far, in the league's order: points,
-- goal difference, goals scored, head-to-head points among the teams level
-- on all three, then team name (league_standings).
create or replace function public.la_rouleta_live_table(p_booking_id uuid, p_missing_as_draw boolean default false)
returns table (place integer, slot integer, team_id uuid, name text, played integer, won integer, drawn integer,
               lost integer, goals_for integer, goals_against integer, points integer)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (
    select * from public.la_rouleta_group_scores(p_booking_id, p_missing_as_draw)
  ), res as (
    select s.home_slot as slot, s.away_slot as opp, s.a as gf, s.b as ga,
           case when s.a > s.b then 'W' when s.a = s.b then 'D' else 'L' end as result
    from s
    union all
    select s.away_slot, s.home_slot, s.b, s.a,
           case when s.b > s.a then 'W' when s.a = s.b then 'D' else 'L' end
    from s
  ), teams as (
    select t.slot, t.team_id, tm.name
    from public.la_rouleta_teams t
    join public.teams tm on tm.id = t.team_id
    where t.booking_id = p_booking_id and t.left_at is null
  ), base as (
    select tm.slot, tm.team_id, tm.name,
           count(r.result)::integer as p,
           (count(*) filter (where r.result = 'W'))::integer as w,
           (count(*) filter (where r.result = 'D'))::integer as d,
           (count(*) filter (where r.result = 'L'))::integer as l,
           coalesce(sum(r.gf), 0)::integer as gf,
           coalesce(sum(r.ga), 0)::integer as ga,
           ((count(*) filter (where r.result = 'W')) * 3 + count(*) filter (where r.result = 'D'))::integer as pts
    from teams tm
    left join res r on r.slot = tm.slot
    group by tm.slot, tm.team_id, tm.name
  ), h2h as (
    select a.slot,
           coalesce(sum(case r.result when 'W' then 3 when 'D' then 1 else 0 end), 0)::integer as pts
    from base a
    left join res r on r.slot = a.slot
      and r.opp in (select b.slot from base b
                    where b.slot <> a.slot and b.pts = a.pts and b.gf - b.ga = a.gf - a.ga and b.gf = a.gf)
    group by a.slot
  )
  select (row_number() over (order by b.pts desc, b.gf - b.ga desc, b.gf desc, h.pts desc, b.name, b.team_id))::integer,
         b.slot::integer, b.team_id, b.name, b.p, b.w, b.d, b.l, b.gf, b.ga, b.pts
  from base b join h2h h on h.slot = b.slot
  order by 1;
$$;

-- The table: kept as it was when the finals were filled, live before.
create or replace function public.la_rouleta_standings(p_booking_id uuid)
returns table (place integer, slot integer, team_id uuid, name text, played integer, won integer, drawn integer,
               lost integer, goals_for integer, goals_against integer, points integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if exists (select 1 from public.la_rouleta_table t where t.booking_id = p_booking_id) then
    return query
    select t.place::integer, t.slot::integer, t.team_id, t.name, t.played, t.won, t.drawn, t.lost,
           t.goals_for, t.goals_against, t.points
    from public.la_rouleta_table t where t.booking_id = p_booking_id order by t.place;
  else
    return query select * from public.la_rouleta_live_table(p_booking_id);
  end if;
end;
$$;

-- ---- The finals -------------------------------------------------------------------------

-- Once all 6 group games have a score (or, with p_missing_as_draw, from the
-- finals' start, any still missing as 0-0): the table is kept, the final
-- (1st v 2nd) and the third-place game (3rd v 4th) get their teams and
-- matches. Once only.
create or replace function public.la_rouleta_fill_finals(p_booking_id uuid, p_missing_as_draw boolean default false)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rouleta public.la_rouleta_bookings;
  v_game public.la_rouleta_games;
begin
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_booking_id for update;
  if v_rouleta.booking_id is null or v_rouleta.confirmed_at is null or v_rouleta.cancelled_at is not null
     or v_rouleta.finals_filled_at is not null
     or (select status from public.venue_bookings where id = p_booking_id) = 'cancelled'
     or (select count(*) from public.la_rouleta_group_scores(p_booking_id, p_missing_as_draw)) < 6 then
    return false;
  end if;

  insert into public.la_rouleta_table (booking_id, place, slot, team_id, name, played, won, drawn, lost,
                                       goals_for, goals_against, points)
  select p_booking_id, t.place, t.slot, t.team_id, t.name, t.played, t.won, t.drawn, t.lost,
         t.goals_for, t.goals_against, t.points
  from public.la_rouleta_live_table(p_booking_id, p_missing_as_draw) t;
  update public.la_rouleta_games g set used_a_score = s.a, used_b_score = s.b
  from public.la_rouleta_group_scores(p_booking_id, p_missing_as_draw) s
  where g.booking_id = p_booking_id and g.game_no = s.game_no;
  update public.la_rouleta_games g
  set home_slot = (select t.slot from public.la_rouleta_table t
                   where t.booking_id = p_booking_id and t.place = case g.stage when 'final' then 1 else 3 end),
      away_slot = (select t.slot from public.la_rouleta_table t
                   where t.booking_id = p_booking_id and t.place = case g.stage when 'final' then 2 else 4 end)
  where g.booking_id = p_booking_id and g.stage in ('final', 'third');
  update public.la_rouleta_bookings set finals_filled_at = now() where booking_id = p_booking_id;

  for v_game in
    select * from public.la_rouleta_games
    where booking_id = p_booking_id and stage in ('final', 'third') and match_id is null
    order by game_no
  loop
    perform public.la_rouleta_make_match(v_game);
  end loop;
  return true;
end;
$$;

-- The finals' start has come (kickoff + 1 hour 30) with a group score still
-- missing: it counts as 0-0 and the finals fill (Panos, 9 December). From
-- match_jobs_tick.
create or replace function public.la_rouleta_finals_tick(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking uuid;
  v_count integer := 0;
begin
  for v_booking in
    select r.booking_id
    from public.la_rouleta_bookings r
    join public.venue_bookings b on b.id = r.booking_id
    join public.la_rouleta_games g on g.booking_id = r.booking_id and g.stage = 'final'
    where r.confirmed_at is not null and r.cancelled_at is null and r.finals_filled_at is null
      and b.status <> 'cancelled' and g.kickoff_at <= p_now
    order by g.kickoff_at
  loop
    if public.la_rouleta_fill_finals(v_booking, true) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- A group score entered or a group game confirmed: maybe the last one.
create or replace function public.la_rouleta_games_on_score()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking uuid;
begin
  select g.booking_id into v_booking
  from public.la_rouleta_games g
  join public.la_rouleta_bookings r on r.booking_id = g.booking_id
  where g.match_id = new.match_id and g.stage = 'group' and r.finals_filled_at is null;
  if v_booking is not null then
    perform public.la_rouleta_fill_finals(v_booking);
  end if;
  return null;
end;
$$;

create trigger match_score_entries_la_rouleta_finals
  after insert or update on public.match_score_entries
  for each row execute function public.la_rouleta_games_on_score();

create or replace function public.la_rouleta_games_on_match()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking uuid;
begin
  select g.booking_id into v_booking
  from public.la_rouleta_games g
  join public.la_rouleta_bookings r on r.booking_id = g.booking_id
  where g.match_id = new.id and g.stage = 'group' and r.finals_filled_at is null;
  if v_booking is not null then
    perform public.la_rouleta_fill_finals(v_booking);
  end if;
  return null;
end;
$$;

create trigger matches_la_rouleta_finals
  after update of status, side_a_score, side_b_score on public.matches
  for each row
  when (new.status is distinct from old.status or new.side_a_score is distinct from old.side_a_score
        or new.side_b_score is distinct from old.side_b_score)
  execute function public.la_rouleta_games_on_match();

-- ---- What the La Rouleta page reads ---------------------------------------------------------

-- The games by round with their teams and scores (the confirmed score, or
-- the first one entered, not yet confirmed), the finals once filled,
-- whether it is waiting for scores, the table and the caller's team. For
-- whoever can read la_rouleta_detail.
--
-- Opened from the finals' start (kickoff + 1 hour 30) with the finals not
-- filled yet, it fills them first, a missing group score counting as 0-0
-- (Panos, 9 December), with the same function as match_jobs_tick, which
-- stays the backstop. Only after the access check, so a stranger never
-- fills anything; volatile, as it can write.
create or replace function public.la_rouleta_games_view(p_booking_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_rouleta public.la_rouleta_bookings;
  v_booking public.venue_bookings;
  v_detail jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  -- Panos's access check (P4a): not_found for anyone else. Its venue and
  -- pitches head the page.
  v_detail := public.la_rouleta_detail(p_booking_id);
  if exists (select 1 from public.la_rouleta_bookings r
             join public.venue_bookings b on b.id = r.booking_id
             join public.la_rouleta_games g on g.booking_id = r.booking_id and g.stage = 'final'
             where r.booking_id = p_booking_id and r.confirmed_at is not null and r.cancelled_at is null
               and r.finals_filled_at is null and b.status <> 'cancelled' and g.kickoff_at <= now()) then
    perform public.la_rouleta_fill_finals(p_booking_id, true);
  end if;
  select * into v_rouleta from public.la_rouleta_bookings where booking_id = p_booking_id;
  select * into v_booking from public.venue_bookings where id = p_booking_id;

  return jsonb_build_object(
    'booking_id', p_booking_id,
    'status', case when v_booking.status = 'cancelled' then 'cancelled'
                   when v_rouleta.confirmed_at is not null then 'confirmed' else 'open' end,
    'kickoff_at', public.la_rouleta_kickoff(v_booking),
    'venue_name', v_detail -> 'venue_name',
    'pitches', v_detail -> 'pitches',
    'finals_filled', v_rouleta.finals_filled_at is not null,
    'waiting_for_scores', v_booking.status <> 'cancelled' and v_rouleta.confirmed_at is not null
                          and v_rouleta.finals_filled_at is null,
    'my_team_ids', coalesce((
      select jsonb_agg(distinct t.team_id)
      from public.la_rouleta_teams t
      where t.booking_id = p_booking_id and t.left_at is null
        and (exists (select 1 from public.team_members tm where tm.team_id = t.team_id and tm.profile_id = v_uid)
             or exists (select 1 from public.booking_payment_shares s
                        where s.rouleta_team_id = t.id and s.profile_id = v_uid
                          and s.status in ('pending', 'authorized', 'paid', 'covered')))), '[]'::jsonb),
    'games', coalesce((
      select jsonb_agg(jsonb_build_object(
        'game_no', g.game_no, 'round', g.round, 'stage', g.stage, 'pitch', g.pitch,
        'kickoff_at', g.kickoff_at, 'ends_at', g.ends_at, 'match_id', g.match_id, 'match_status', m.status,
        'home', case when g.home_slot is null then null
                     else jsonb_build_object('slot', g.home_slot, 'team_id', th.team_id, 'name', nh.name) end,
        'away', case when g.away_slot is null then null
                     else jsonb_build_object('slot', g.away_slot, 'team_id', ta.team_id, 'name', na.name) end,
        'score', case
          when m.status = 'confirmed' and m.side_a_score is not null then jsonb_build_object(
            'a', m.side_a_score, 'b', m.side_b_score, 'pens_a', m.side_a_pens, 'pens_b', m.side_b_pens, 'confirmed', true)
          when m.status in ('scheduled', 'played', 'disputed') and e.match_id is not null then jsonb_build_object(
            'a', e.side_a_score, 'b', e.side_b_score, 'pens_a', e.side_a_pens, 'pens_b', e.side_b_pens, 'confirmed', false)
        end)
        order by g.game_no)
      from public.la_rouleta_games g
      left join public.matches m on m.id = g.match_id
      left join lateral (select x.* from public.match_score_entries x where x.match_id = g.match_id
                         order by x.entered_at, x.side limit 1) e on true
      left join public.la_rouleta_teams th on th.booking_id = g.booking_id and th.slot = g.home_slot and th.left_at is null
      left join public.teams nh on nh.id = th.team_id
      left join public.la_rouleta_teams ta on ta.booking_id = g.booking_id and ta.slot = g.away_slot and ta.left_at is null
      left join public.teams na on na.id = ta.team_id
      where g.booking_id = p_booking_id), '[]'::jsonb),
    'table', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', t.place, 'slot', t.slot, 'team_id', t.team_id, 'name', t.name,
        'played', t.played, 'won', t.won, 'drawn', t.drawn, 'lost', t.lost,
        'goals_for', t.goals_for, 'goals_against', t.goals_against,
        'goal_difference', t.goals_for - t.goals_against, 'points', t.points)
        order by t.place)
      from public.la_rouleta_standings(p_booking_id) t
      where v_rouleta.confirmed_at is not null), '[]'::jsonb));
end;
$$;

-- ---- log_match_result: a La Rouleta final or third-place game is a knockout ---------------------

-- log_match_result: from its latest definition (20261209085507_match_n4c_1c_notification_values).
create or replace function public.log_match_result(p_match_id uuid, p_side_a_score integer, p_side_b_score integer,
                                        p_stats jsonb, p_side_a_pens integer default null,
                                        p_side_b_pens integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_sides text[];
  v_side text;
  v_other text;
  v_mine public.match_score_entries;
  v_theirs public.match_score_entries;
  v_own_score integer;
  v_own_changed boolean;
  v_numbers_changed boolean;
  v_max integer := (public.app_rules_now()).match_score_tries;
  v_knockout boolean;
  s text;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'match_not_found';
  end if;
  v_sides := public.match_side_writer(p_match_id, v_uid);
  if v_sides is null then
    if public.match_is_member(p_match_id, v_uid) then
      raise exception 'not_captain';
    end if;
    raise exception 'not_in_match';
  end if;
  if v_match.status not in ('scheduled', 'played') or now() >= v_match.result_deadline_at then
    raise exception 'result_window_closed';
  end if;
  -- Change: logging opens at the end of the match, not at kickoff.
  if now() < v_match.ends_at then
    raise exception 'too_early';
  end if;
  -- Change: no score for a game with nobody to play against.
  if not coalesce(public.match_has_opponent(p_match_id), false) then
    raise exception 'no_opponent';
  end if;
  v_knockout := exists (select 1 from public.tournament_fixtures f
                        where f.id = v_match.tournament_fixture_id and f.stage <> 'group')
                -- P4b: a La Rouleta final or third-place game.
                or exists (select 1 from public.la_rouleta_games g
                           where g.match_id = p_match_id and g.stage <> 'group');
  perform public.tournament_check_result(v_knockout, p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens);
  if p_stats is null or jsonb_typeof(p_stats) <> 'object' then
    raise exception 'invalid_stats';
  end if;
  -- Stats for a side he doesn't write: those players aren't his.
  for s in select k from jsonb_object_keys(p_stats) k loop
    if s not in ('a', 'b') then
      raise exception 'invalid_stats';
    end if;
    if not s = any (v_sides) then
      raise exception 'not_your_player';
    end if;
  end loop;

  -- One captain writes both sides: his score is the result.
  if cardinality(v_sides) = 2 then
    if not (p_stats ? 'a' and p_stats ? 'b') then
      raise exception 'stats_required';
    end if;
    perform public.match_write_side_stats(p_match_id, 'a', p_stats -> 'a', p_side_a_score, v_uid);
    perform public.match_write_side_stats(p_match_id, 'b', p_stats -> 'b', p_side_b_score, v_uid);
    perform public.match_write_side_attendance(p_match_id, 'a', p_stats -> 'a', v_uid);
    perform public.match_write_side_attendance(p_match_id, 'b', p_stats -> 'b', v_uid);
    insert into public.match_score_entries (match_id, side, entered_by, side_a_score, side_b_score, side_a_pens, side_b_pens)
    values (p_match_id, 'a', v_uid, p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens)
    on conflict (match_id, side) do update
    set entered_by = excluded.entered_by, side_a_score = excluded.side_a_score, side_b_score = excluded.side_b_score,
        side_a_pens = excluded.side_a_pens, side_b_pens = excluded.side_b_pens, entered_at = now();
    insert into public.match_result_submissions (match_id, side, side_a_score, side_b_score, submitted_by)
    values (p_match_id, 'a', p_side_a_score, p_side_b_score, v_uid)
    on conflict (match_id) do nothing;
    update public.matches set score_tries = score_tries + 1 where id = p_match_id;
    perform public.match_confirm_result(p_match_id, p_side_a_score, p_side_b_score, 'agreed', now(), v_uid);
    -- The players who played check it for levels (decision 1l item 11).
    perform public.match_open_score_check(p_match_id);
    return jsonb_build_object('status', 'confirmed', 'tries', v_match.score_tries + 1, 'maxTries', v_max);
  end if;

  -- Two captains: each logs both scores and his own side's stats.
  v_side := v_sides[1];
  v_other := case v_side when 'a' then 'b' else 'a' end;
  v_own_score := case v_side when 'a' then p_side_a_score else p_side_b_score end;
  select * into v_mine from public.match_score_entries where match_id = p_match_id and side = v_side;
  v_own_changed := v_mine.match_id is null
                   or v_own_score <> case v_side when 'a' then v_mine.side_a_score else v_mine.side_b_score end;
  v_numbers_changed := v_mine.match_id is null
                       or (v_mine.side_a_score, v_mine.side_b_score, v_mine.side_a_pens, v_mine.side_b_pens)
                          is distinct from (p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens);

  if p_stats ? v_side then
    perform public.match_write_side_stats(p_match_id, v_side, p_stats -> v_side, v_own_score, v_uid);
    perform public.match_write_side_attendance(p_match_id, v_side, p_stats -> v_side, v_uid);
  elsif v_own_changed or public.match_side_goal_count(p_match_id, v_side) <> v_own_score then
    raise exception 'stats_required';
  end if;

  insert into public.match_score_entries (match_id, side, entered_by, side_a_score, side_b_score, side_a_pens, side_b_pens)
  values (p_match_id, v_side, v_uid, p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens)
  on conflict (match_id, side) do update
  set entered_by = excluded.entered_by, side_a_score = excluded.side_a_score, side_b_score = excluded.side_b_score,
      side_a_pens = excluded.side_a_pens, side_b_pens = excluded.side_b_pens, entered_at = now();
  insert into public.match_result_submissions (match_id, side, side_a_score, side_b_score, submitted_by)
  values (p_match_id, v_side, p_side_a_score, p_side_b_score, v_uid)
  on conflict (match_id) do nothing;

  select * into v_theirs from public.match_score_entries where match_id = p_match_id and side = v_other;
  if v_theirs.match_id is null then
    -- The other captain logs his.
    if v_mine.match_id is null then
      perform public.match_notify(p_match_id, 'match_result_submitted', 'Log the score',
        'The other captain logged the score. Add yours.', array[v_other], false, v_uid,
        -- N4c-1c: the variant the words are built from.
        jsonb_build_object('words', 'values', 'variant', 'log'));
    end if;
    return jsonb_build_object('status', 'waiting', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;
  if not v_numbers_changed then
    -- Only his stats changed: no new try.
    return jsonb_build_object('status', 'mismatch', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;

  update public.matches set score_tries = score_tries + 1 where id = p_match_id
  returning * into v_match;
  if (v_theirs.side_a_score, v_theirs.side_b_score, v_theirs.side_a_pens, v_theirs.side_b_pens)
     is not distinct from (p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens) then
    perform public.match_confirm_result(p_match_id, p_side_a_score, p_side_b_score, 'agreed', now(), v_uid);
    return jsonb_build_object('status', 'confirmed', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;
  if v_match.score_tries >= v_max then
    perform public.match_dispute_result(p_match_id, now());
    return jsonb_build_object('status', 'disputed', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;
  perform public.send_notification(c.captain, 'match_score_mismatch', jsonb_build_object(
    'title', 'Scores don''t match',
    'body', format('Check the score with the other captain. %s of %s tries left.', v_max - v_match.score_tries, v_max),
    'matchId', p_match_id,
    -- N4c-1c: the values the words are built from.
    'words', 'values', 'tries_left', v_max - v_match.score_tries, 'max_tries', v_max))
  from (select distinct coalesce(e.entered_by, ms.captain_profile_id) as captain
        from public.match_sides ms
        left join public.match_score_entries e on e.match_id = ms.match_id and e.side = ms.side
        where ms.match_id = p_match_id) c
  where c.captain is not null;
  return jsonb_build_object('status', 'mismatch', 'tries', v_match.score_tries, 'maxTries', v_max);
end;
$$;

-- ---- match_jobs_tick: La Rouleta finals at their start --------------------------------------

-- match_jobs_tick: from its latest definition (20261129200000_match_s20c_opponent_matching).
create or replace function public.match_jobs_tick()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_voided integer;
  v_played integer;
  v_confirmed integer := 0;
  v_disputed integer := 0;
  v_no_result integer;
  v_row record;
  v_opponent jsonb;
begin
  update public.matches m
  set status = 'void'
  from public.venue_bookings b
  where b.id = m.booking_id
    and b.status = 'cancelled'
    and m.status in ('scheduled', 'played')
    and coalesce((select min(c.cancelled_at) from public.booking_cancellations c
                  where c.booking_id = b.id and c.scope <> 'my_spot'), now()) < m.ends_at;
  get diagnostics v_voided = row_count;

  update public.matches set status = 'played' where status = 'scheduled' and ends_at <= now();
  get diagnostics v_played = row_count;

  for v_row in
    select m.id, m.result_deadline_at,
           (select count(*) from public.match_score_entries e where e.match_id = m.id) as entries,
           (select count(distinct (e.side_a_score, e.side_b_score, e.side_a_pens, e.side_b_pens))
            from public.match_score_entries e
            where e.match_id = m.id) as scores
    from public.matches m
    where m.status in ('scheduled', 'played') and m.result_deadline_at <= now()
      and exists (select 1 from public.match_score_entries e where e.match_id = m.id)
    order by m.result_deadline_at, m.id
    for update of m
  loop
    if v_row.scores > 1 then
      perform public.match_dispute_result(v_row.id, v_row.result_deadline_at);
      v_disputed := v_disputed + 1;
    else
      perform public.match_confirm_result(v_row.id, e.side_a_score, e.side_b_score, 'deadline', v_row.result_deadline_at, null)
      from public.match_score_entries e where e.match_id = v_row.id
      order by e.entered_at limit 1;
      v_confirmed := v_confirmed + 1;
    end if;
  end loop;

  update public.matches m
  set status = 'no_result'
  where m.status in ('scheduled', 'played') and m.result_deadline_at <= now()
    and not exists (select 1 from public.match_score_entries e where e.match_id = m.id);
  get diagnostics v_no_result = row_count;

  begin
    v_opponent := public.opponent_matching_tick();
  exception when others then
    raise warning 'opponent_matching_tick: %', sqlerrm;
    v_opponent := jsonb_build_object('error', sqlerrm);
  end;

  return jsonb_build_object('played', v_played, 'confirmed', v_confirmed, 'disputed', v_disputed,
                            'no_result', v_no_result, 'voided', v_voided)
         || public.match_reminders_tick(now())
         || jsonb_build_object('ratings', public.match_ratings_tick(now()))
         || jsonb_build_object('levels', public.match_levels_tick(now()))
         || jsonb_build_object('power_ranking', public.power_ranking_tick(now()))
         || jsonb_build_object('team_of_the_week', public.team_of_the_week_tick(now()))
         || jsonb_build_object('streak_badges', public.streak_badges_tick(now()))
         || jsonb_build_object('opponent_matching', v_opponent)
         -- P4b: La Rouleta finals whose start has come (a missing group score is 0-0).
         || jsonb_build_object('la_rouleta_finals', public.la_rouleta_finals_tick(now()));
end;
$$;

-- ---- Who may call what ----------------------------------------------------------------------

do $$
declare
  v_fn text;
begin
  -- The app's call.
  execute 'revoke all on function public.la_rouleta_games_view(uuid) from public, anon';
  execute 'grant execute on function public.la_rouleta_games_view(uuid) to authenticated, service_role';
  -- Internal: the triggers and the functions above.
  foreach v_fn in array array[
    'public.la_rouleta_game_players(public.la_rouleta_games)',
    'public.la_rouleta_make_match(public.la_rouleta_games)',
    'public.la_rouleta_create_games(uuid)',
    'public.la_rouleta_games_on_confirm()',
    'public.la_rouleta_sync_players(uuid)',
    'public.la_rouleta_games_on_share()',
    'public.la_rouleta_games_on_cancel()',
    'public.la_rouleta_group_scores(uuid, boolean)',
    'public.la_rouleta_live_table(uuid, boolean)',
    'public.la_rouleta_standings(uuid)',
    'public.la_rouleta_fill_finals(uuid, boolean)',
    'public.la_rouleta_finals_tick(timestamptz)',
    'public.la_rouleta_games_on_score()',
    'public.la_rouleta_games_on_match()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;
end;
$$;
