// Plain words for every code "How was the game?" raises (N3, spec 05
// section 17): submit_game_feedback, dismiss_game_feedback and
// get_game_feedback_status (supabase/migrations/20261205103138_match_game_feedback.sql).

import { t } from '@/lib/i18n';

/** Every code with its own words (match.errors.feedback.<code> in lib/i18n's
 *  words files). N4b-5a: the words are read when shown. */
const CODES = [
  'not_found',
  'too_early',
  'not_played',
  'already_answered',
  'invalid_stars',
  'comment_too_long',
  'demo_not_available',
];

export const GAME_FEEDBACK_ERROR_CODES = CODES;

/** Codes after which there's no question left to answer: the card goes away. */
export const STALE_GAME_FEEDBACK_ERRORS = new Set(['already_answered', 'not_played', 'not_found', 'demo_not_available']);

export function describeGameFeedbackError(error: { message: string }): string {
  return CODES.includes(error.message) ? t(`match.errors.feedback.${error.message}`) : t('match.errors.generic');
}
