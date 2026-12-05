// Hooks for logging after the game (S13B): loading, error (with reload) or
// ready, like the other match hooks.
import { useAuth } from '@/lib/auth';
import type { MatchLog } from '@/lib/match/log-score';
import {
  getGameFeedbackStatus,
  getMyGameFeedbackDue,
  type GameFeedbackDue,
  type GameFeedbackStatus,
} from '@/lib/match/game-feedback-api';
import { getMatchLog, getMyMatchesToLog, type MatchToLog } from '@/lib/match/log-score-api';
import { getMyMotmVotes, type MotmVoteToCast } from '@/lib/match/page-api';
import type { ScoreToCheck } from '@/lib/match/score-check';
import { getMyScoresToCheck } from '@/lib/match/score-check-api';
import { useLoad } from '@/lib/match/use-match-result';

/** get_match_log; `log` is null when the match doesn't exist or can't be seen. */
export function useMatchLog(matchId: string | undefined) {
  const { state, reload } = useLoad<{ log: MatchLog | null }>(
    matchId
      ? async () => {
          const { log, error } = await getMatchLog(matchId);
          return error ? { error: error.message } : { value: { log } };
        }
      : null,
    matchId ?? ''
  );
  return { ...state, reload };
}

/** Home's "Log the score": the viewer's games still waiting for his score. */
export function useMyMatchesToLog() {
  const { user } = useAuth();
  const viewerId = user?.id ?? null;
  const { state, reload } = useLoad<{ matches: MatchToLog[] }>(
    viewerId
      ? async () => {
          const { matches, error } = await getMyMatchesToLog();
          return error ? { error: error.message } : { value: { matches } };
        }
      : null,
    viewerId ?? ''
  );
  return { ...state, reload };
}

/** Home's "Vote for man of the match" (decided by Panos, 30 November). */
export function useMyMotmVotes() {
  const { user } = useAuth();
  const viewerId = user?.id ?? null;
  const { state, reload } = useLoad<{ votes: MotmVoteToCast[] }>(
    viewerId
      ? async () => {
          const { votes, error } = await getMyMotmVotes();
          return error ? { error: error.message } : { value: { votes } };
        }
      : null,
    viewerId ?? ''
  );
  return { ...state, reload };
}

/** Home's "Check the score" (decision 1l item 11): pickups whose score the viewer can accept or reject. */
export function useMyScoresToCheck() {
  const { user } = useAuth();
  const viewerId = user?.id ?? null;
  const { state, reload } = useLoad<{ scores: ScoreToCheck[] }>(
    viewerId
      ? async () => {
          const { scores, error } = await getMyScoresToCheck();
          return error ? { error: error.message } : { value: { scores } };
        }
      : null,
    viewerId ?? ''
  );
  return { ...state, reload };
}

/** Home's "How was the game?" (N3, spec 05 section 17): games that ended within the rule's hours. */
export function useMyGameFeedbackDue() {
  const { user } = useAuth();
  const viewerId = user?.id ?? null;
  const { state, reload } = useLoad<{ due: GameFeedbackDue[] }>(
    viewerId
      ? async () => {
          const { due, error } = await getMyGameFeedbackDue();
          return error ? { error: error.message } : { value: { due } };
        }
      : null,
    viewerId ?? ''
  );
  return { ...state, reload };
}

/** One game's "How was the game?", with no time limit; `feedback` is null for someone else's game. */
export function useGameFeedbackStatus(matchId: string | undefined) {
  const { state, reload } = useLoad<{ feedback: GameFeedbackStatus | null }>(
    matchId
      ? async () => {
          const { status, error } = await getGameFeedbackStatus(matchId);
          return error ? { error: error.message } : { value: { feedback: status } };
        }
      : null,
    matchId ?? ''
  );
  return { ...state, reload };
}
