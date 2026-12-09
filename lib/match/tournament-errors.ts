// S10A: plain words for the codes the tournament functions raise
// (20261127130200_match_s10a_tournament_play.sql; match-record.md 1o). Each
// is one line of at most 10 words: what happened, and what to do.

import { t } from '@/lib/i18n';

/** N4b-5b: the codes with words in the words files (leagues.errors.tournament.<code>),
 *  read when shown. Captains' and organisers' codes alike: the map is shared
 *  with the founders' admin screens (decision E keeps those screens English). */
const CODES = [
  // Captains: registration and squads.
  'not_authenticated',
  'not_captain',
  'tournament_not_found',
  'registration_closed',
  'deadline_passed',
  'already_registered',
  'tournament_full',
  'invalid_kit_colour',
  'squad_size',
  'not_team_member',
  'player_in_other_squad',
  'not_registered',
  // Admins.
  'not_admin',
  'invalid_status',
  'teams_missing',
  'invalid_groups',
  'fixture_not_found',
  'fixture_completed',
  'invalid_kickoff',
  'teams_not_set',
  'next_round_played',
  'draw_needed',
  'final_not_played',
  'format_locked',
  'unsupported_structure',
  'invalid_tournament',
  'invalid_entry_fee',
  'invalid_match_minutes',
  'invalid_dates',
  'invalid_venue',
  // Results the organiser enters.
  'invalid_score',
  'shootout_required',
  'invalid_shootout',
  'shootout_not_allowed',
];

/** E1: the EFEK tournament's options, in the words files (read when shown). */
const EFEK_CODES = new Set(['efek_running', 'too_many_teams', 'efek_sign_up_only']);

/** Premium to play (Panos, 7 December): every squad player needs Premium. */
const PREMIUM_CODES = new Set(['squad_not_premium']);

export const TOURNAMENT_ERROR_CODES = [...CODES, ...EFEK_CODES, ...PREMIUM_CODES];

export function describeTournamentError(error: { message: string }): string {
  if (EFEK_CODES.has(error.message)) return t(`efek.errors.${error.message}`);
  if (PREMIUM_CODES.has(error.message)) return t(`premiumToPlay.errors.${error.message}`);
  return t(CODES.includes(error.message) ? `leagues.errors.tournament.${error.message}` : 'leagues.errors.tournament.generic');
}
