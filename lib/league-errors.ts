import type { PostgrestError } from '@supabase/supabase-js';

import { TOO_YOUNG_MESSAGE } from '@/lib/age';
import { FIXTURE_SCHEDULING_WINDOW_DAYS } from '@/lib/fixtures';
import { t } from '@/lib/i18n';
import { TEAM_NAME_TAKEN } from '@/lib/teams';

/** Maps the plain-text exceptions raised by supabase/teams.sql and
 *  supabase/leagues.sql to what the button should say. */
export function describeLeagueError(error: PostgrestError) {
  switch (error.message) {
    case 'not_authenticated':
      return 'Sign in again to continue.';
    case 'name_required':
      return 'Give the team a name.';
    // R4e: a team name exists once in all of Futty.
    case 'team_name_taken':
      return TEAM_NAME_TAKEN;
    case 'not_captain':
      return 'Only the team captain can do that.';
    case 'league_not_found':
      return 'That league no longer exists.';
    case 'league_full':
      return 'This league is at capacity.';
    case 'season_in_progress':
      return "This league's season has started. Sign-up is closed.";
    case 'league_not_open':
      return 'This league isn’t open for sign-up right now.';
    case 'already_joined':
      return 'Your team is already registered in this league.';
    case 'not_a_participant':
      return 'Only captains of teams in this league can do that.';
    case 'not_in_signup':
      return 'This league has already moved past signup.';
    case 'not_an_open_league':
      return 'Only capacity-limited Open Leagues split into divisions.';
    case 'not_in_season':
      return "This league's season hasn't started yet.";
    case 'not_open_for_new_division':
      return 'This league is not currently forming new divisions.';
    case 'pool_empty':
      return 'No teams are waiting in the pool yet.';
    case 'pool_too_small':
      return 'A new division needs at least 4 teams waiting.';
    case 'not_an_open_league_pyramid':
      return 'This league has no divisions to promote or relegate between.';
    case 'divisions_not_found':
      return 'This league’s divisions weren’t found. Try again.';
    // Premium to play (Panos, 7 December): Team Premium is dropped; every
    // player needs his own Premium, and 9 and 11-a-side open by a rule.
    case 'squad_not_premium':
    case 'premium_required_to_join_team':
    case 'league_format_closed':
      return t(`premiumToPlay.errors.${error.message}`);
    case 'roster_incomplete':
      return 'Add your full squad before registering for a league.';
    case 'already_have_team_in_league':
      return 'You already have a team here. One per captain.';
    case 'fixture_not_found':
      return 'That fixture no longer exists.';
    case 'date_out_of_range':
      return `Pick a date within the next ${FIXTURE_SCHEDULING_WINDOW_DAYS} days.`;
    case 'venue_not_found':
      return 'Pick a pitch from the list.';
    // S12, A6 and A2.
    case 'minor_chat_blocked':
      return 'Chat is off for this fixture. Propose a date instead.';
    case 'too_young':
      return TOO_YOUNG_MESSAGE;
    case 'message_required':
      return 'Write a message first.';
    // S13: the messages rate limit also covers fixture chat.
    case 'rate_limited':
      return 'Too many messages. Try again in a minute.';
    case 'match_not_found':
      return 'That match no longer exists.';
    case 'score_not_open':
      return 'This match already has a final score.';
    case 'not_on_team':
      return 'Only players from either team can log this score.';
    case 'too_early':
      return 'Too early. Log the score after the game.';
    case 'schedule_not_agreed':
      return 'Captains must agree a date and pitch first.';
    case 'score_locked':
      return 'No score agreed after 3 tries. This fixture is locked.';
    case 'already_completed':
      return 'This fixture already has a final score.';
    case 'window_not_elapsed':
      return `Wait until ${FIXTURE_SCHEDULING_WINDOW_DAYS} days have passed since this fixture appeared.`;
    case 'already_scheduled':
      return 'This fixture already has an agreed (or completed) schedule.';
    // S10.
    case 'competition_not_found':
      return 'That league no longer exists.';
    case 'premium_required':
      return 'Player stats need Premium. Get Premium to see them.';
    case 'use_match_flow':
      return 'Log this score from the match. Open it from Home.';
    default:
      return error.message;
  }
}
