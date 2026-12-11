-- Awards: Premium-only nominations and the Golden Boot (Panos, 11 December;
-- match-record.md 1n item 5 and 1o item 10).
--
-- Decisions (Panos, 11 December):
--   * New award, the Golden Boot: the player who scored the most goals in a
--     tournament, shown once the tournament has finished. Ties: fewer matches
--     played in that tournament, then more assists; still level, they share it.
--   * Golden Boot, Player and Team of the tournament, Player and Team of the
--     season: only Premium players can be nominated or win, EFEK included.
--     This reverses the 27 November "stays false".
--   * Premium is checked when the competition finishes, with the 7-day grace:
--     premium_eligible(profile, finish time).
--   * A skipped player stays in the lists, marked eligible = false; the award
--     goes to the best eligible player.
--   * Goals and assists come from competition_player_rows (the confirmed
--     records the player stats use): own goals have no scorer and forfeits
--     have no player rows (match-record 1g.3), so neither counts.
--
-- Decisions (Panos, 11 December, on finished_at):
--   * tournaments.finished_at is set wherever a tournament becomes
--     'finished'. That is admin_close_tournament only: the final's result
--     doesn't finish a tournament, the admin closes it.
--   * A cancelled tournament keeps finished_at null and gets no awards.
--   * Seasons use leagues.ended_at.
--   * Tournaments already finished get the kickoff of their last confirmed
--     match, or updated_at when there is none. Production has no
--     tournaments yet, so this back-fill only changes staging.
--
-- Decisions (Anghelo, 11 December):
--   * Running competitions, a Team of one matchday, and standard leagues
--     that never finish keep today's behaviour (everyone eligible) until Panos
--     decides: competition_award_eligible returns true with no finish time.
--
-- 1. tournaments.finished_at (new, nullable) and its back-fill.
-- 2. admin_close_tournament, re-created from
--    20261127130200_match_s10a_tournament_play.sql (its only definition).
--    Changed: sets finished_at = now().
-- 3. app_rules.competition_awards_premium_only: true, and its default.
-- 4. competition_award_rows, re-created from
--    20261126230200_match_s10_competition.sql (its only definition).
--    Changed: no Premium filter; get_competition_awards decides eligibility.
--    Its only caller is get_competition_awards.
-- 5. competition_award_finish and competition_award_eligible (new, internal).
-- 6. get_competition_awards, re-created from
--    20261127130400_match_s10a_tournament_reads.sql (its latest definition).
--    Same signature and grants. Changed: winners are the best eligible
--    players; new keys finished, finishedAt, playerList, playerWouldHaveWon,
--    teamSkipped and goldenBoot. player and team keep their shape for older
--    app builds.

-- ---- 1. tournaments.finished_at ----------------------------------------------------------

alter table public.tournaments add column finished_at timestamptz;

comment on column public.tournaments.finished_at is
  'When admin_close_tournament finished it; the awards check Premium at this time (Panos, 11 December).';

update public.tournaments t
set finished_at = coalesce(
  (select max(m.kickoff_at)
   from public.tournament_fixtures f
   join public.matches m on m.tournament_fixture_id = f.id
   where f.tournament_id = t.id and m.status = 'confirmed'),
  t.updated_at)
where t.status = 'finished' and t.finished_at is null;

-- ---- 2. admin_close_tournament -----------------------------------------------------------

-- Ends the tournament once the final has a result; records the champion.
create or replace function public.admin_close_tournament(p_tournament_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_champion uuid;
begin
  if not exists (select 1 from public.tournaments where id = p_tournament_id) then
    raise exception 'tournament_not_found';
  end if;
  v_champion := public.tournament_winner((select id from public.tournament_fixtures
                                          where tournament_id = p_tournament_id and slot = 'F'));
  if v_champion is null then
    raise exception 'final_not_played';
  end if;
  update public.tournaments set status = 'finished', champion_team_id = v_champion, updated_at = now(),
                                finished_at = now()
  where id = p_tournament_id;
end;
$$;

-- ---- 3. Premium-only awards --------------------------------------------------------------

alter table public.app_rules alter column competition_awards_premium_only set default true;
update public.app_rules set competition_awards_premium_only = true where id;

-- ---- 4. competition_award_rows -----------------------------------------------------------

-- The rows that count for Player and Team of the season: rated. Who is
-- eligible is decided in get_competition_awards (competition_award_eligible).
create or replace function public.competition_award_rows(p_season_id uuid)
returns table (profile_id uuid, match_id uuid, matchday integer, team_id uuid, kickoff_at timestamptz,
               goals integer, assists integer, rating numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select x.profile_id, x.match_id, x.matchday, x.team_id, x.kickoff_at, x.goals, x.assists, x.rating
  from public.competition_player_rows(p_season_id) x
  where x.rating is not null;
$$;

-- ---- 5. Finish time and eligibility ------------------------------------------------------

-- When the competition finished: a tournament's finished_at, a season's
-- ended_at; null while it runs (and for a standard league, which never ends).
create function public.competition_award_finish(p_season_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select t.finished_at from public.tournaments t where t.id = p_season_id and t.status = 'finished'),
    (select l.ended_at from public.leagues l where l.id = p_season_id));
$$;

-- Whether p_profile can be nominated for an award of a competition that
-- finished at p_finish: Premium at the finish, with the 7-day grace
-- (premium_eligible), when app_rules.competition_awards_premium_only is on.
-- TODO(Panos): no finish time (a running competition, a Team of one
-- matchday, a standard league) keeps today's behaviour, everyone, until
-- Panos decides. Proposal: premium_eligible(now()) while running, the end
-- of the matchday's week for a Team of one matchday.
create function public.competition_award_eligible(p_profile_id uuid, p_finish timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_finish is null
      or not (public.app_rules_now()).competition_awards_premium_only
      or public.premium_eligible(p_profile_id, p_finish);
$$;

revoke all on function public.competition_award_finish(uuid) from public, anon, authenticated;
revoke all on function public.competition_award_eligible(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.competition_award_finish(uuid) to service_role;
grant execute on function public.competition_award_eligible(uuid, timestamptz) to service_role;

-- ---- 6. get_competition_awards -----------------------------------------------------------

-- Player of the season (or tournament): the highest average rating with at
-- least competition_player_min_matches matches; ties as Team of the Week.
-- Team of the season: Team of the Week's selection and placement. Golden
-- Boot (tournaments, once finished): the most goals; ties to fewer
-- matches, then more assists; still level, shared. Each award goes to the
-- best eligible player (competition_award_eligible); its list keeps the
-- skipped players with eligible = false. Lists leave out players blocked
-- either way; winners are the same for everyone.
create or replace function public.get_competition_awards(p_season_id uuid, p_matchday integer default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.app_rules := public.app_rules_now();
  v_me uuid;
  v_season uuid;
  v_format text;
  v_shape public.team_of_the_week_shapes;
  v_finish timestamptz;
  v_team_finish timestamptz;
  v_tournament boolean;
  v_top constant integer := 10;  -- how many of each list are shown (my call: "the top 10", Panos's example)
  v_player jsonb;
  v_player_list jsonb;
  v_player_would jsonb;
  v_picked jsonb;
  v_team jsonb;
  v_team_skipped jsonb;
  v_boot jsonb;
begin
  v_me := public.competition_require_player();
  v_season := public.competition_season(p_season_id);
  v_format := public.competition_format(v_season);
  select * into v_shape from public.team_of_the_week_shapes s where s.format = v_format;
  v_finish := public.competition_award_finish(v_season);
  v_team_finish := case when p_matchday is null then v_finish end;
  v_tournament := exists (select 1 from public.tournaments t where t.id = v_season);

  -- Player of the season or tournament.
  with c as (
    select w.profile_id, (array_agg(w.team_id order by w.kickoff_at desc))[1] as team_id,
           round(avg(w.rating), 2) as rating, count(distinct w.match_id) as games, p.created_at
    from public.competition_award_rows(v_season) w join public.profiles p on p.id = w.profile_id
    group by w.profile_id, p.created_at
    having count(distinct w.match_id) >= r.competition_player_min_matches
  ), o as (
    select c.*, row_number() over (order by c.rating desc, c.games desc, c.created_at, c.profile_id) as pos,
           public.competition_award_eligible(c.profile_id, v_finish) as eligible
    from c
  ), w as (
    select min(o.pos) as win from o where o.eligible
  )
  select
    (select public.competition_player_json(o.profile_id) || jsonb_build_object(
              'teamId', o.team_id, 'teamName', t.name, 'rating', o.rating, 'matches', o.games)
     from o join w on o.pos = w.win left join public.teams t on t.id = o.team_id),
    coalesce((select jsonb_agg(public.competition_player_json(o.profile_id) || jsonb_build_object(
                       'rank', o.pos, 'teamId', o.team_id, 'teamName', t.name, 'rating', o.rating,
                       'matches', o.games, 'eligible', o.eligible) order by o.pos)
              from o cross join w left join public.teams t on t.id = o.team_id
              where (o.pos <= v_top or o.pos = w.win) and not public.blocked_between(v_me, o.profile_id)),
             '[]'::jsonb),
    coalesce((select jsonb_agg(o.profile_id) from o where o.pos = 1 and not o.eligible), '[]'::jsonb)
  into v_player, v_player_list, v_player_would;

  -- Team of the season or tournament (or of one matchday).
  with c as (
    select w.profile_id, count(distinct w.match_id)::integer as games, sum(w.goals)::integer as goals,
           sum(w.assists)::integer as assists, round(avg(w.rating), 2) as rating, p.created_at,
           (array_agg(w.team_id order by w.kickoff_at desc))[1] as team_id
    from public.competition_award_rows(v_season) w join public.profiles p on p.id = w.profile_id
    where p_matchday is null or w.matchday = p_matchday
    group by w.profile_id, p.created_at
  ), o as (
    select c.*, row_number() over (order by c.rating desc, c.games desc, c.created_at, c.profile_id) as pos,
           public.competition_award_eligible(c.profile_id, v_team_finish) as eligible
    from c
  ), e as (
    select o.*, row_number() over (order by o.pos) as eligible_pos from o where o.eligible
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object(
                       'profile_id', e.profile_id, 'games', e.games, 'goals', e.goals, 'assists', e.assists,
                       'rating', e.rating, 'signed_up_at', e.created_at, 'team_id', e.team_id) order by e.pos)
              from e where e.eligible_pos <= coalesce(v_shape.players, 0)), '[]'::jsonb),
    coalesce((select jsonb_agg(public.competition_player_json(o.profile_id) || jsonb_build_object(
                       'teamId', o.team_id, 'teamName', t.name, 'rating', o.rating, 'matches', o.games,
                       'goals', o.goals, 'assists', o.assists, 'eligible', false) order by o.pos)
              from o left join public.teams t on t.id = o.team_id
              where not o.eligible and o.pos <= coalesce(v_shape.players, 0)
                and not public.blocked_between(v_me, o.profile_id)), '[]'::jsonb)
  into v_picked, v_team_skipped;

  select coalesce(jsonb_agg(public.competition_player_json(x.profile_id) || jsonb_build_object(
           'slot', x.slot, 'sort', x.sort, 'best', x.player_of_the_week,
           'teamId', (c ->> 'team_id')::uuid, 'teamName', t.name,
           'rating', (c ->> 'rating')::numeric, 'matches', (c ->> 'games')::integer,
           'goals', (c ->> 'goals')::integer, 'assists', (c ->> 'assists')::integer) order by x.sort), '[]'::jsonb)
  into v_team
  from public.team_of_the_week_place(v_format, v_picked) x
  join jsonb_array_elements(v_picked) c on (c ->> 'profile_id')::uuid = x.profile_id
  left join public.teams t on t.id = (c ->> 'team_id')::uuid;

  -- Golden Boot: a finished tournament only.
  if v_tournament and v_finish is not null then
    with g as (
      select x.profile_id, (array_agg(x.team_id order by x.kickoff_at desc))[1] as team_id,
             sum(x.goals)::integer as goals, sum(x.assists)::integer as assists,
             count(distinct x.match_id)::integer as games
      from public.competition_player_rows(v_season) x
      group by x.profile_id
      having sum(x.goals) > 0
    ), o as (
      select g.*, dense_rank() over (order by g.goals desc, g.games, g.assists desc) as rnk,
             row_number() over (order by g.goals desc, g.games, g.assists desc, g.profile_id) as pos,
             public.competition_award_eligible(g.profile_id, v_finish) as eligible
      from g
    ), w as (
      select min(o.rnk) as win from o where o.eligible
    )
    select jsonb_build_object(
      'winners', coalesce((select jsonb_agg(public.competition_player_json(o.profile_id) || jsonb_build_object(
                                    'teamId', o.team_id, 'teamName', t.name, 'goals', o.goals,
                                    'matches', o.games, 'assists', o.assists) order by o.pos)
                           from o join w on o.rnk = w.win left join public.teams t on t.id = o.team_id
                           where o.eligible), '[]'::jsonb),
      'list', coalesce((select jsonb_agg(public.competition_player_json(o.profile_id) || jsonb_build_object(
                                 'rank', o.rnk, 'teamId', o.team_id, 'teamName', t.name, 'goals', o.goals,
                                 'matches', o.games, 'assists', o.assists, 'eligible', o.eligible) order by o.pos)
                        from o cross join w left join public.teams t on t.id = o.team_id
                        where (o.pos <= v_top or (o.rnk = w.win and o.eligible))
                          and not public.blocked_between(v_me, o.profile_id)), '[]'::jsonb),
      'wouldHaveWon', coalesce((select jsonb_agg(o.profile_id order by o.pos) from o
                                where o.rnk = 1 and not o.eligible), '[]'::jsonb))
    into v_boot;
  end if;

  return jsonb_build_object(
    'premiumOnly', r.competition_awards_premium_only,
    'finished', v_finish is not null,
    'finishedAt', v_finish,
    'matchdays', coalesce((select jsonb_agg(distinct w.matchday order by w.matchday) from public.competition_award_rows(v_season) w
                           where w.matchday is not null), '[]'::jsonb),
    'player', v_player,
    'playerList', v_player_list,
    'playerWouldHaveWon', v_player_would,
    'team', jsonb_build_object(
      'format', v_format,
      'matchday', p_matchday,
      'shape', jsonb_build_object('keepers', v_shape.keepers, 'defenders', v_shape.defenders,
                                  'midfielders', v_shape.midfielders, 'strikers', v_shape.strikers),
      'players', v_team),
    'teamSkipped', v_team_skipped,
    'goldenBoot', v_boot);
end;
$$;
