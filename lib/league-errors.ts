import type { PostgrestError } from '@supabase/supabase-js';

import { tooYoungMessage } from '@/lib/age';
import { FIXTURE_SCHEDULING_WINDOW_DAYS } from '@/lib/fixtures';
import { t } from '@/lib/i18n';
import { TEAM_NAME_TAKEN } from '@/lib/teams';

/** N4b-5b: the codes supabase/teams.sql and supabase/leagues.sql raise whose
 *  words are in the words files (leagues.errors.league.<code>), read when
 *  shown. The words guard checks every code has a key in both languages. */
export const LEAGUE_ERROR_CODES = [
  'not_authenticated',
  'name_required',
  'not_captain',
  'league_not_found',
  'league_full',
  'season_in_progress',
  'league_not_open',
  'already_joined',
  'not_a_participant',
  'not_in_signup',
  'not_an_open_league',
  'not_in_season',
  'not_open_for_new_division',
  'pool_empty',
  'pool_too_small',
  'not_an_open_league_pyramid',
  'divisions_not_found',
  'roster_incomplete',
  'already_have_team_in_league',
  'fixture_not_found',
  'date_out_of_range',
  'venue_not_found',
  // S12, A6 and A2.
  'minor_chat_blocked',
  'message_required',
  // S13: the messages rate limit also covers fixture chat.
  'rate_limited',
  'match_not_found',
  'score_not_open',
  'not_on_team',
  'too_early',
  'schedule_not_agreed',
  'score_locked',
  'already_completed',
  'window_not_elapsed',
  'already_scheduled',
  // S10.
  'competition_not_found',
  'premium_required',
  'use_match_flow',
];

// Premium to play (Panos, 7 December): Team Premium is dropped; every
// player needs their own Premium, and 9 and 11-a-side open by a rule.
const PREMIUM_CODES = new Set(['squad_not_premium', 'premium_required_to_join_team', 'league_format_closed']);

/** Maps the plain-text exceptions raised by supabase/teams.sql and
 *  supabase/leagues.sql to what the button should say. Any other message is
 *  the server's own and is shown as it came (its words are N4c's). */
export function describeLeagueError(error: PostgrestError) {
  const code = error.message;
  // R4e: a team name exists once in all of Futty.
  if (code === 'team_name_taken') return TEAM_NAME_TAKEN;
  if (code === 'too_young') return tooYoungMessage();
  if (PREMIUM_CODES.has(code)) return t(`premiumToPlay.errors.${code}`);
  if (!LEAGUE_ERROR_CODES.includes(code)) return error.message;
  return t(`leagues.errors.league.${code}`, { days: FIXTURE_SCHEDULING_WINDOW_DAYS });
}
