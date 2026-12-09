// Plain words for the codes log_match_result, set_match_stats and the side
// functions raise (S13B; docs/specs/match-record.md decision 1l, sections
// 5.2 and 5.4). Each is one line: what happened, and what to do.

import { t } from '@/lib/i18n';

/** Every code with its own words (match.errors.result.<code> in lib/i18n's
 *  words files). N4b-5a: the words are read when shown. */
const CODES = [
  'not_captain',
  'result_window_closed',
  // Decided by Panos, 30 November: logging opens at the end of the match.
  'too_early',
  'sides_locked',
  'not_in_match',
  'invalid_score',
  'match_not_found',
  'not_your_player',
  'score_mismatch',
  'too_many_assists',
  'stats_required',
  'invalid_stats',
  'match_not_confirmed',
  'scorers_window_closed',
  // Decided 25 November: who played, and the lone captain's score correction.
  'player_did_not_play',
  'cannot_remove_check_in',
  'check_in_used',
  'check_in_closed',
  'score_locked',
  // Levels like Playtomic (25 November): "Check the score".
  'cannot_check_score',
  // S10A (decision 1o): penalties in a drawn knockout game.
  'shootout_required',
  'invalid_shootout',
  'shootout_not_allowed',
  'tournament_always_competitive',
  // Decided by Panos, 2 December: no score without an opponent.
  'no_opponent',
];

export const MATCH_RESULT_ERROR_CODES = CODES;

/** Codes after which the match has moved on, so the screen should reload. */
export const STALE_RESULT_ERRORS = new Set([
  'result_window_closed',
  'too_early',
  'stats_required',
  'match_not_confirmed',
  'scorers_window_closed',
  'not_your_player',
  'cannot_remove_check_in',
  'check_in_used',
  'check_in_closed',
  'score_locked',
  'cannot_check_score',
  'no_opponent',
]);

export function describeMatchResultError(error: { message: string }): string {
  return CODES.includes(error.message) ? t(`match.errors.result.${error.message}`) : t('match.errors.generic');
}
