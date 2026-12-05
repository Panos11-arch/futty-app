// "How was the game?" (N3, spec 05 section 17). The server decides who is
// asked, when, and the venue's rating; the app sends only the match id, the
// stars and the comment (supabase/migrations/20261205103138_match_game_feedback.sql).
import { supabase } from '@/lib/supabase';

type ApiError = { message: string };

/** A game on Home's card: ended less than the rule's hours ago. */
export type GameFeedbackDue = { match_id: string; venue_id: string; venue_name: string; ends_at: string };

/** One game, with no time limit (the after-game sheet and the notification). */
export type GameFeedbackStatus = { due: boolean; venue_name: string | null };

export async function getMyGameFeedbackDue(): Promise<{ due: GameFeedbackDue[]; error: ApiError | null }> {
  const { data, error } = await supabase.rpc('get_my_game_feedback_due');
  if (error) return { due: [], error };
  return { due: (data as GameFeedbackDue[] | null) ?? [], error: null };
}

/** The status, or null for not_found (someone else's game, or no such game). */
export async function getGameFeedbackStatus(
  matchId: string,
): Promise<{ status: GameFeedbackStatus | null; error: ApiError | null }> {
  const { data, error } = await supabase.rpc('get_game_feedback_status', { p_match_id: matchId });
  if (error) return error.message === 'not_found' ? { status: null, error: null } : { status: null, error };
  return { status: data as GameFeedbackStatus, error: null };
}

/** Sends the answer; the venue's Google review link comes back, whatever the stars. */
export async function submitGameFeedback(
  matchId: string,
  stars: number,
  comment: string | null,
): Promise<{ googleReviewUrl: string | null; error: ApiError | null }> {
  const { data, error } = await supabase.rpc('submit_game_feedback', {
    p_match_id: matchId,
    p_stars: stars,
    p_comment: comment?.trim() ? comment : null,
  });
  if (error) return { googleReviewUrl: null, error };
  return { googleReviewUrl: (data as { google_review_url: string | null } | null)?.google_review_url ?? null, error: null };
}

/** "Not now": not asked again about this game. */
export async function dismissGameFeedback(matchId: string): Promise<{ error: ApiError | null }> {
  const { error } = await supabase.rpc('dismiss_game_feedback', { p_match_id: matchId });
  return { error: error ?? null };
}
