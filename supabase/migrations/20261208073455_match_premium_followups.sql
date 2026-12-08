-- Premium follow-ups to match_premium_leagues (match-record.md 1q item 7):
--
--   1. The tournament_not_premium admin alert is emailed to the founders by
--      notify-urgent-reports, like a minor_report: once, then marked emailed
--      (Panos, 7 December). urgent_report_alerts_due returns both kinds, with
--      a kind column and the tournament, fixture, match, stage and short
--      sides' labels; a minor_report row reads as before (its tournament
--      columns null). urgent_report_alert_emailed marks both kinds.
--   2. competition_premium_tick's kickoff loop looks only at matches that
--      kicked off within app_rules.premium_kickoff_window_hours (6) before
--      p_now, and still never before app_rules.premium_competition_from
--      (Panos, 8 December). The re-sync part is unchanged.
--
-- DEPLOYMENT (Panos): deploy notify-urgent-reports FIRST, then push this
-- migration. The old function knows no kind and would email a
-- tournament_not_premium alert as a minor report and mark it emailed. The new
-- function on the old SQL (no kind column) treats no kind as a minor report,
-- so minor reports keep being emailed during the gap.
--
-- Re-created from their latest definitions (diffs in the PR):
--   urgent_report_alerts_due     20261124224929_match_age_safety.sql: dropped
--                                and re-created (new return type), grants again.
--   urgent_report_alert_emailed  20261124224929_match_age_safety.sql
--   competition_premium_tick     20261207180729_match_premium_leagues.sql
-- The last two keep their signatures, so their grants stay.

-- ---- 1. The rule ----------------------------------------------------------------------------------

-- The check is a sanity bound like the other hour rules, not a business rule.
alter table public.app_rules
  add column premium_kickoff_window_hours integer not null default 6
    constraint app_rules_premium_kickoff_window_hours check (premium_kickoff_window_hours between 1 and 48);
comment on column public.app_rules.premium_kickoff_window_hours is
  'competition_premium_tick checks only matches that kicked off at most this many hours before it runs (Panos, 8 December).';

-- ---- 2. The founders' email queue -----------------------------------------------------------------

-- Re-created. Changes: tournament_not_premium alerts are due too; new columns
-- kind, tournament_id, tournament_name, fixture_id, stage, match_id and
-- short_sides (the short sides' labels) after the old ones.
drop function public.urgent_report_alerts_due();
create function public.urgent_report_alerts_due()
returns table (alert_id uuid, report_id uuid, context text, created_at timestamptz, kind text,
               tournament_id uuid, tournament_name text, fixture_id uuid, stage text, match_id uuid,
               short_sides text[])
language sql
stable
security definer
set search_path = ''
as $$
  select a.id,
    case when a.kind = 'minor_report' then (a.details ->> 'report_id')::uuid end,
    case when a.kind = 'minor_report' then a.details ->> 'context' end,
    a.created_at,
    a.kind,
    t.id,
    t.name,
    case when a.kind = 'tournament_not_premium' then (a.details ->> 'fixture_id')::uuid end,
    case when a.kind = 'tournament_not_premium' then a.details ->> 'stage' end,
    case when a.kind = 'tournament_not_premium' then (a.details ->> 'match_id')::uuid end,
    case when a.kind = 'tournament_not_premium' then
      array(select coalesce(ms.label, s.side)
            from jsonb_array_elements_text(a.details -> 'short_sides') with ordinality s(side, n)
            left join public.match_sides ms
              on ms.match_id = (a.details ->> 'match_id')::uuid and ms.side = s.side
            order by s.n)
    end
  from public.admin_alerts a
  left join public.tournaments t
    on a.kind = 'tournament_not_premium' and t.id = (a.details ->> 'tournament_id')::uuid
  where a.kind in ('minor_report', 'tournament_not_premium') and a.emailed_at is null and a.resolved_at is null
  order by a.created_at
  limit 50;
$$;

revoke all on function public.urgent_report_alerts_due() from public, anon, authenticated;
grant execute on function public.urgent_report_alerts_due() to service_role;

-- Re-created. Change: marks tournament_not_premium alerts too.
create or replace function public.urgent_report_alert_emailed(p_alert_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.admin_alerts set emailed_at = now()
  where id = p_alert_id and kind in ('minor_report', 'tournament_not_premium') and emailed_at is null;
$$;

-- ---- 3. The tick ----------------------------------------------------------------------------------

-- Every 15 minutes (cron, see match_premium_leagues). Returns what it did.
--   1. Before kickoff: re-syncs a match where someone's right to play changed
--      (his grace ran out, or he renewed).
--   2. From kickoff: a side with fewer players who may play (at kickoff) than
--      the format's starters. Only matches that kicked off within
--      app_rules.premium_kickoff_window_hours before p_now, and from
--      app_rules.premium_competition_from.
-- Re-created. Change: the kickoff window (v_from).
create or replace function public.competition_premium_tick(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rules public.app_rules := public.app_rules_now();
  v_from timestamptz := greatest(v_rules.premium_competition_from,
                                 p_now - make_interval(hours => v_rules.premium_kickoff_window_hours));
  r record;
  v_need integer;
  v_short_a boolean;
  v_short_b boolean;
  v_label_a text;
  v_label_b text;
  v_captains uuid[];
  v_data jsonb;
  v_resynced integer := 0;
  v_forfeited integer := 0;
  v_alerted integer := 0;
begin
  -- 1. Re-sync.
  for r in
    select c.* from public.competition_premium_matches() c
    where c.status = 'scheduled' and c.kickoff_at > p_now
      and exists (
        select 1 from public.match_sides ms, public.competition_side_players(c.match_id, ms.side) x(profile_id)
        where ms.match_id = c.match_id
          and public.premium_eligible(x.profile_id, p_now) <> exists (
            select 1 from public.match_players mp
            where mp.match_id = c.match_id and mp.profile_id = x.profile_id and mp.left_at is null))
  loop
    if r.is_league then
      perform public.league_match_sync_players(r.match_id);
    else
      perform public.tournament_match_sync_players(r.match_id);
    end if;
    v_resynced := v_resynced + 1;
  end loop;

  -- 2. Kickoff.
  for r in
    select c.* from public.competition_premium_matches() c
    where c.status = 'scheduled' and c.kickoff_at <= p_now and c.kickoff_at >= v_from
      and (c.is_league or not exists (
        select 1 from public.admin_alerts a
        where a.kind = 'tournament_not_premium' and a.details ->> 'match_id' = c.match_id::text))
  loop
    v_need := public.tournament_starters(r.format);
    v_short_a := (select count(*) from public.competition_side_players(r.match_id, 'a') x(p)
                  where public.premium_eligible(x.p, r.kickoff_at)) < v_need;
    v_short_b := (select count(*) from public.competition_side_players(r.match_id, 'b') x(p)
                  where public.premium_eligible(x.p, r.kickoff_at)) < v_need;
    continue when not (v_short_a or v_short_b);
    -- League, both short: a double loss, not built yet (see match_premium_leagues).
    continue when r.is_league and v_short_a and v_short_b;

    select ms.label into v_label_a from public.match_sides ms where ms.match_id = r.match_id and ms.side = 'a';
    select ms.label into v_label_b from public.match_sides ms where ms.match_id = r.match_id and ms.side = 'b';
    select array_agg(ms.captain_profile_id) into v_captains from public.match_sides ms where ms.match_id = r.match_id;
    v_data := jsonb_build_object('matchId', r.match_id);

    if r.is_league then
      perform public.record_match_forfeit(r.match_id, case when v_short_a then 'a' else 'b' end, 'not_premium');
      perform public.tournament_notify(v_captains, 'competition_not_premium', 'Forfeit: not enough Premium players',
        format('%s didn''t have %s players with Premium at kickoff, so %s win by forfeit.',
               case when v_short_a then v_label_a else v_label_b end, v_need,
               case when v_short_a then v_label_b else v_label_a end),
        v_data);
      v_forfeited := v_forfeited + 1;
    else
      insert into public.admin_alerts (kind, details)
      values ('tournament_not_premium', jsonb_build_object(
        'match_id', r.match_id, 'fixture_id', r.fixture_id, 'tournament_id', r.tournament_id, 'stage', r.stage,
        'short_sides', to_jsonb(array_remove(array[case when v_short_a then 'a' end, case when v_short_b then 'b' end], null))));
      perform public.tournament_notify(v_captains, 'competition_not_premium', 'Not enough Premium players',
        case when v_short_a and v_short_b
             then 'Neither team had enough players with Premium at kickoff. The organiser will set the result.'
             else format('%s didn''t have %s players with Premium at kickoff. The organiser will set the result.',
                         case when v_short_a then v_label_a else v_label_b end, v_need)
        end,
        v_data || jsonb_build_object('tournamentId', r.tournament_id));
      v_alerted := v_alerted + 1;
    end if;
  end loop;

  return jsonb_build_object('resynced', v_resynced, 'forfeited', v_forfeited, 'alerted', v_alerted);
end;
$$;
