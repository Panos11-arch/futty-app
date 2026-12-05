// Plain words for every code "How was the game?" raises (N3, spec 05
// section 17): submit_game_feedback, dismiss_game_feedback and
// get_game_feedback_status (supabase/migrations/20261205103138_match_game_feedback.sql).

const WORDS: Record<string, string> = {
  not_found: "We couldn't find this game.",
  too_early: "The game hasn't ended yet. Try again later.",
  not_played: 'Only players who played can rate this game.',
  already_answered: "You've already answered for this game.",
  invalid_stars: 'Choose 1 to 5 stars, then send.',
  comment_too_long: 'Your comment is too long. Shorten it and send.',
  demo_not_available: 'This is a demo venue, so nothing to rate.',
};

export const GAME_FEEDBACK_ERROR_CODES = Object.keys(WORDS);

/** Codes after which there's no question left to answer: the card goes away. */
export const STALE_GAME_FEEDBACK_ERRORS = new Set(['already_answered', 'not_played', 'not_found', 'demo_not_available']);

export function describeGameFeedbackError(error: { message: string }): string {
  return WORDS[error.message] ?? "That didn't go through. Try again.";
}
