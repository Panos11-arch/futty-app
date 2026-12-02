-- One sign-up status (Panos, 1 December, from his TestFlight recording).
--
-- Home's featured card worked out "sign-up open" from the tournament's status
-- and a second read of its deadline, while the tournament page showed the
-- status alone, so the same tournament could read "Sign-up open" on Home and
-- something else on its page. Now the server says it once, in every
-- tournament header (list_tournaments, get_tournament and the rest), and both
-- places show that field:
--   signUp = 'not_open'  status coming_soon (before sign-up opens);
--            'open'      status registration, its deadline not passed;
--            'closed'    status registration, its deadline passed (or handled
--                        by the deadline job): the same test register_team
--                        uses (tournament_deadline_passed);
--            null        once the groups start, finished or cancelled.
--
-- Re-created from its latest definition (20261129120000_pay_s10b_tournament_entry.sql);
-- the only change is the signUp key. Grants are kept by create or replace
-- (internal: service_role only, called by the security definer reads).

create or replace function public.tournament_header_json(p_tournament public.tournaments)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_tournament.id,
    'name', p_tournament.name,
    'area', p_tournament.area,
    'country', p_tournament.country,
    'format', p_tournament.format,
    'status', p_tournament.status,
    'comingSoon', p_tournament.status = 'coming_soon',
    'signUp', case
      when p_tournament.status = 'coming_soon' then 'not_open'
      when p_tournament.status = 'registration' then
        case when public.tournament_deadline_passed(p_tournament) then 'closed' else 'open' end
    end,
    'startDate', p_tournament.start_date,
    'endDate', p_tournament.end_date,
    'venueId', p_tournament.venue_id,
    'venueName', (select v.name from public.venues v where v.id = p_tournament.venue_id),
    'maxTeams', p_tournament.max_teams,
    'teamsCount', (select count(*) from public.tournament_teams tt
                   where tt.tournament_id = p_tournament.id and tt.place = 'spot'),
    'waitingCount', (select count(*) from public.tournament_teams tt
                     where tt.tournament_id = p_tournament.id and tt.place = 'waiting'),
    'entryFeeCents', p_tournament.entry_fee_cents,
    'firstKickoffAt', (select min(f.kickoff_at) from public.tournament_fixtures f where f.tournament_id = p_tournament.id),
    'championTeamId', p_tournament.champion_team_id);
$$;
