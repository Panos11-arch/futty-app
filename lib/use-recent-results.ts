import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { cyprusWallTime } from '@/lib/calendar/cyprus-time';
import { listFixturesForTeams } from '@/lib/fixtures';
import { listFriendlyMatchesForTeams } from '@/lib/friendly-matches';
import { t } from '@/lib/i18n';
import { findMatchLinks } from '@/lib/match/results-api';
import { scoreLine } from '@/lib/match/score-format';
import type { FormResult, MatchKind, PlayerRecentMatchRow } from '@/lib/match/types';
import { supabase } from '@/lib/supabase';
import { useMyTeams } from '@/lib/use-my-teams';

export type RecentResult = {
  key: string;
  /** 'match': a game in the match system, which has a match page. 'friendly'
   *  and 'league': games recorded before it (no match), kept so none is lost. */
  kind: 'match' | 'friendly' | 'league';
  /** For a match, the player's own side first. */
  homeTeamName: string;
  awayTeamName: string;
  /** S22: the teams behind the names, so each can open its team page. None
   *  for a pickup side, or when the team is gone ("Unknown team"). */
  homeTeamId?: string;
  awayTeamId?: string;
  homeScore: number;
  awayScore: number;
  /** When the match kicked off, as an ISO instant. Show it in Cyprus time. */
  playedAt: string;
  /** A match: its page (/match/[id]) and whether it was a pickup. */
  matchId?: string;
  matchKind?: MatchKind;
  /** A match the player was in: his own result, the server's. */
  result?: FormResult;
  friendlyMatchId?: string;
  leagueFixtureId?: string;
};

type RecentResultsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; results: RecentResult[] };

const DEFAULT_MAX_RESULTS = 5;

type MatchRow = Pick<
  PlayerRecentMatchRow,
  'match_id' | 'kickoff_at' | 'kind' | 'label' | 'opponent_label' | 'team_id' | 'opponent_team_id' | 'goals_for' | 'goals_against' | 'result'
>;

/** "Pickup game", "Team game", "Friendly" or "League", under a result. */
export function resultKindLabel(result: Pick<RecentResult, 'kind' | 'matchKind'>): string {
  if (result.kind === 'league') return t('leagues.page.league');
  if (result.kind === 'friendly') return t('match.type.friendly');
  return t(result.matchKind === 'pickup' ? 'stats.profile.recent.pickup' : 'stats.profile.recent.teamGame');
}

/** "Bibs 2 : 1 Non-bibs". */
export function resultLine(result: Pick<RecentResult, 'homeTeamName' | 'homeScore' | 'awayScore' | 'awayTeamName'>): string {
  return scoreLine(result.homeTeamName, result.homeScore, result.awayScore, result.awayTeamName);
}

/** The signed-in player's results, newest first (decided by Panos, 30
 *  November): every match in the match system he played in whose score he
 *  may see (player_recent_matches: confirmed, so a pickup booker's score
 *  shows at once and a named game's once both sides agree; a forfeit has no
 *  score), plus his teams' friendlies and league fixtures recorded before
 *  the match system. A friendly or fixture that has a match shows once, as
 *  the match. venue_bookings.result is no longer read: the after-game flow
 *  never writes it.
 *
 *  `limit` defaults to 5; Home passes 3 and app/account/activity/matches.tsx
 *  a much higher number for the full history page. */
export function useRecentResults(limit: number = DEFAULT_MAX_RESULTS) {
  const { user } = useAuth();
  const myTeams = useMyTeams();
  const [state, setState] = useState<RecentResultsState>({ status: 'loading' });
  const requestIdRef = useRef(0);

  const teamIds = myTeams.status === 'ready' ? myTeams.teams.map(({ team }) => team.id) : [];
  const teamIdsKey = teamIds.join(',');

  const reload = useCallback(async () => {
    if (myTeams.status !== 'ready' || !user) return;

    const requestId = ++requestIdRef.current;
    setState({ status: 'loading' });

    const [
      { data: friendlies, error: friendliesError },
      { data: fixtures, error: fixturesError },
      { data: matches, error: matchesError },
    ] = await Promise.all([
      listFriendlyMatchesForTeams(teamIds),
      listFixturesForTeams(teamIds),
      supabase
        .from('player_recent_matches')
        .select('match_id, kickoff_at, kind, label, opponent_label, team_id, opponent_team_id, goals_for, goals_against, result')
        .eq('profile_id', user.id)
        .is('forfeit_side', null)
        .order('kickoff_at', { ascending: false })
        .order('match_id', { ascending: true })
        .limit(limit),
    ]);

    if (requestIdRef.current !== requestId) return;

    const firstError = matchesError ?? friendliesError ?? fixturesError;
    if (firstError) {
      setState({ status: 'error', message: firstError.message });
      return;
    }

    const doneFriendlies = friendlies.filter(
      (m) => m.status === 'confirmed' && m.home_score !== null && m.away_score !== null && m.post?.scheduled_at
    );
    const doneFixtures = fixtures.filter(
      (f) => f.status === 'completed' && f.home_score !== null && f.away_score !== null && f.scheduled_day
    );

    // A friendly or fixture with a match is shown as the match, once.
    const { links, error: linksError } = await findMatchLinks({
      friendlyMatchIds: doneFriendlies.map((m) => m.id),
      leagueFixtureIds: doneFixtures.map((f) => f.id),
    });
    if (requestIdRef.current !== requestId) return;
    if (linksError) {
      setState({ status: 'error', message: linksError.message });
      return;
    }

    const matchResults: RecentResult[] = ((matches ?? []) as MatchRow[])
      .filter((m) => m.goals_for !== null && m.goals_against !== null)
      .map((m) => ({
        key: `match:${m.match_id}`,
        kind: 'match' as const,
        matchId: m.match_id,
        matchKind: m.kind,
        result: m.result,
        homeTeamName: m.label,
        awayTeamName: m.opponent_label,
        homeTeamId: m.team_id ?? undefined,
        awayTeamId: m.opponent_team_id ?? undefined,
        homeScore: m.goals_for as number,
        awayScore: m.goals_against as number,
        playedAt: m.kickoff_at,
      }));

    const friendlyResults: RecentResult[] = doneFriendlies
      .filter((m) => !links.byFriendlyMatchId.has(m.id))
      .map((m) => ({
        key: `friendly:${m.id}`,
        kind: 'friendly' as const,
        friendlyMatchId: m.id,
        homeTeamName: m.home_team?.name ?? t('match.fixtures.unknownTeam'),
        awayTeamName: m.away_team?.name ?? t('match.fixtures.unknownTeam'),
        homeTeamId: m.home_team?.id,
        awayTeamId: m.away_team?.id,
        homeScore: m.home_score as number,
        awayScore: m.away_score as number,
        playedAt: m.post!.scheduled_at,
      }));

    const fixtureResults: RecentResult[] = doneFixtures
      .filter((f) => !links.byLeagueFixtureId.has(f.id))
      .map((f) => ({
        key: `league:${f.id}`,
        kind: 'league' as const,
        leagueFixtureId: f.id,
        homeTeamName: f.home_team?.name ?? t('match.fixtures.unknownTeam'),
        awayTeamName: f.away_team?.name ?? t('match.fixtures.unknownTeam'),
        homeTeamId: f.home_team?.id,
        awayTeamId: f.away_team?.id,
        homeScore: f.home_score as number,
        awayScore: f.away_score as number,
        // Fixture days and times are Cyprus wall-clock time, so turn them
        // into the instant here rather than let the phone's zone read them.
        playedAt: cyprusWallTime(f.scheduled_day as string, f.scheduled_time ?? '00:00:00').toISOString(),
      }));

    const results = [...matchResults, ...friendlyResults, ...fixtureResults]
      .sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime())
      .slice(0, limit);

    setState({ status: 'ready', results });
    // teamIdsKey (not teamIds) is the real dependency — a new array with the
    // same ids shouldn't trigger a refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myTeams.status, teamIdsKey, user, limit]);

  useEffect(() => {
    reload();
    return () => {
      requestIdRef.current += 1;
    };
  }, [reload]);

  return { ...state, reload };
}
