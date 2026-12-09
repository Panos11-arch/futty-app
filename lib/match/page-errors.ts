// Plain words for every code set_match_goals, cast_motm_vote,
// set_match_lineup and get_match_page raise (docs/specs/match-record.md
// section 5.3, A4a). Kept apart from result-errors.ts: there not_captain is
// about entering the score.

import { t } from '@/lib/i18n';

/** Every code with its own words (match.errors.page.<code> in lib/i18n's
 *  words files). N4b-5a: the words are read when shown. */
const CODES = [
  'match_not_found',
  'not_in_match',
  'not_captain',
  'invalid_side',
  'match_not_confirmed',
  'scorers_window_closed',
  'invalid_goals',
  'score_mismatch',
  // QR check-in is gone (decided by Panos, 30 November): "played".
  'not_checked_in',
  'voting_closed',
  'cannot_vote_for_self',
  'nominee_not_eligible',
  'already_voted',
  'lineup_locked',
  'unknown_formation',
  'invalid_position',
  'duplicate_player',
];

export const MATCH_PAGE_ERROR_CODES = CODES;

/** Codes after which the match has moved on, so the page should reload. */
export const STALE_PAGE_ERRORS = new Set([
  'match_not_confirmed',
  'scorers_window_closed',
  'voting_closed',
  'already_voted',
  'lineup_locked',
  'not_in_match',
]);

export function describeMatchPageError(error: { message: string }): string {
  return CODES.includes(error.message) ? t(`match.errors.page.${error.message}`) : t('match.errors.generic');
}
