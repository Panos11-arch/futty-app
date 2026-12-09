// Plain words for every code A5a's app functions raise (set_starting_level,
// set_match_competitive, balance_match_teams; docs/specs/match-record.md
// section 5.5). S13B: set_starting_level refuses a self-rating outside the
// range it expects (self_rating_out_of_range, the range in the detail). Kept apart
// from page-errors.ts: there not_captain and not_checked_in are about
// scorers and the vote.

import { t } from '@/lib/i18n';

/** N4b-5c: each code's line is in stats.teams.levelErrors, read when shown. */
const CODES = [
  'not_authenticated',
  'level_already_set',
  'invalid_answer',
  'match_not_found',
  'not_captain',
  'competitive_locked',
  'invalid_score',
  'self_rating_out_of_range',
  'not_pickup',
  'not_booker',
  'sides_locked',
];

export const LEVEL_ERROR_CODES = [...CODES];

/** Codes after which the match has moved on, so the page should reload. */
export const STALE_LEVEL_ERRORS = new Set([
  'competitive_locked',
  'sides_locked',
]);

export function describeLevelError(error: { message: string }): string {
  return CODES.includes(error.message) ? t(`stats.teams.levelErrors.${error.message}`) : t('match.errors.generic');
}

/** The self-ratings set_starting_level allows, from its refusal's detail; null for any other error. */
export function selfRatingRange(error: { message: string; details?: string | null }): { low: number; high: number } | null {
  if (error.message !== 'self_rating_out_of_range' || !error.details) return null;
  try {
    const range = JSON.parse(error.details) as { low?: unknown; high?: unknown };
    if (typeof range.low !== 'number' || typeof range.high !== 'number') return null;
    return { low: range.low, high: range.high };
  } catch {
    return null;
  }
}

/** The line under the rating question when the pick is out of range (the range comes from the server). */
export const selfRatingRangeLine = ({ low, high }: { low: number; high: number }) =>
  t('stats.teams.levelErrors.range', { low, high });
