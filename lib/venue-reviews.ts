// N3b: the venue's public reviews (05-product.md section 17; Panos, 6
// December). The server decides everything: which comments are reviews,
// who shows as "A player" (an under-18: no name, no avatar), blocks, and
// whether the caller can reply (the venue's staff). The app never sends a
// name, an age or a status. Comments and replies are saved only through the
// review-text Edge Function, after the same text check as Community posts
// (supabase/migrations/20261206202656_match_n3b_public_reviews.sql).
import { readFunctionError } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
import { describeGameFeedbackError, GAME_FEEDBACK_ERROR_CODES } from '@/lib/match/game-feedback-errors';
import { reportContent } from '@/lib/moderation';
import { postErrorMessage } from '@/lib/posts/posts';
import { supabase } from '@/lib/supabase';
import type { AvatarRow } from '@/lib/avatar';

export type VenueReviewReply = {
  id: string;
  venue_name: string;
  body: string;
  created_at: string;
  updated_at: string;
  can_report: boolean;
};

export type VenueReview = {
  id: string;
  /** The first name; null for an under-18 ("A player"). */
  name: string | null;
  /** The avatar's look; null for an under-18 (a plain circle). */
  avatar: AvatarRow;
  stars: number;
  created_at: string;
  comment: string;
  can_report: boolean;
  reply: VenueReviewReply | null;
};

export type VenueReviewsPage = { can_reply: boolean; reviews: VenueReview[]; has_more: boolean };

/** How many the venue page's Home tab shows before "See all". */
export const REVIEWS_ON_HOME = 3;
/** How many "See all" and the dashboard load at a time. */
export const REVIEWS_PAGE = 20;

/** "See all": every review of the venue. From the dashboard, its staff view
 *  (every review, blocks or not, with Reply, Edit and Delete). */
export const venueReviewsHref = (venueId: string, view: 'page' | 'dashboard' = 'page') =>
  view === 'dashboard'
    ? ({ pathname: '/venue-reviews/[id]', params: { id: venueId, view: 'dashboard' } } as const)
    : (`/venue-reviews/${venueId}` as const);

/** Newest first, `limit` at a time before `before` (a review's created_at). Throws a line to show. */
export async function fetchVenueReviews(venueId: string, before: string | null, limit: number): Promise<VenueReviewsPage> {
  const { data, error } = await supabase.rpc('venue_reviews', { p_venue_id: venueId, p_before: before, p_limit: limit });
  if (error || !data) throw new Error(t('venueReviews.loadError'));
  const page = data as VenueReviewsPage;
  return { can_reply: page.can_reply === true, reviews: page.reviews ?? [], has_more: page.has_more === true };
}

/** The dashboard's reviews, for the venue's staff (Panos, 7 December): every
 *  review, blocks or not; one between this staff member and a player who
 *  blocked each other comes back as "A player" (no name, no avatar). Throws a line to show. */
export async function fetchVenueDashboardReviews(
  venueId: string,
  before: string | null,
  limit: number,
): Promise<VenueReviewsPage> {
  const { data, error } = await supabase.rpc('venue_dashboard_reviews', { p_venue_id: venueId, p_before: before, p_limit: limit });
  if (error || !data) throw new Error(t('venueReviews.loadError'));
  const page = data as VenueReviewsPage;
  return { can_reply: page.can_reply === true, reviews: page.reviews ?? [], has_more: page.has_more === true };
}

/** Decision 1: whether the player's review would show their first name. Null when unknown. */
export async function fetchMyReviewShowsName(): Promise<boolean | null> {
  try {
    const { data, error } = await supabase.rpc('my_review_shows_name');
    return error || typeof data !== 'boolean' ? null : data;
  } catch {
    return null;
  }
}

export type ReviewTextError = { code: string; message: string };

/** One line for a refusal of a review comment or a reply. */
export function reviewTextErrorMessage(code: string, category: string | null, kind: 'feedback' | 'reply'): string {
  if (code === 'reply_empty') return t('venueReviews.errors.replyEmpty');
  if (code === 'reply_too_long') return t('venueReviews.errors.replyTooLong');
  if (kind === 'reply' && code === 'not_found') return t('venueReviews.errors.reviewGone');
  if (kind === 'feedback' && GAME_FEEDBACK_ERROR_CODES.includes(code)) return describeGameFeedbackError({ message: code });
  // Flagged text, check_unavailable and the account checks: Community's lines.
  return postErrorMessage(code, category, 'comment');
}

async function callReviewText(
  body: Record<string, unknown>,
  kind: 'feedback' | 'reply',
): Promise<{ data: Record<string, unknown> | null; error: ReviewTextError | null }> {
  try {
    const { data, error } = await supabase.functions.invoke<Record<string, unknown>>('review-text', { body });
    if (!error && data) return { data, error: null };
    const { message, body: errorBody } = await readFunctionError(error);
    const category = typeof errorBody?.category === 'string' ? errorBody.category : null;
    return { data: null, error: { code: message, message: reviewTextErrorMessage(message, category, kind) } };
  } catch {
    return { data: null, error: { code: 'unknown', message: reviewTextErrorMessage('unknown', null, kind) } };
  }
}

/** An answer with a comment: checked, then saved. The venue's Google review link comes back. */
export async function sendFeedbackComment(
  matchId: string,
  stars: number,
  comment: string,
): Promise<{ googleReviewUrl: string | null; error: ReviewTextError | null }> {
  const { data, error } = await callReviewText(
    { kind: 'feedback', match_id: matchId, stars, comment: comment.trim() },
    'feedback',
  );
  if (error) return { googleReviewUrl: null, error };
  const url = data?.google_review_url;
  return { googleReviewUrl: typeof url === 'string' ? url : null, error: null };
}

/** The venue's staff write or edit their reply: checked, then saved. */
export async function saveReviewReply(reviewId: string, body: string): Promise<{ error: ReviewTextError | null }> {
  const { error } = await callReviewText({ kind: 'reply', review_id: reviewId, body: body.trim() }, 'reply');
  return { error };
}

/** The venue's staff delete their reply. Resolves with a line to show, or null. */
export async function deleteReviewReply(reviewId: string): Promise<string | null> {
  try {
    const { error } = await supabase.rpc('delete_venue_review_reply', { p_review_id: reviewId });
    if (!error) return null;
    return error.message === 'not_found' ? t('venueReviews.errors.reviewGone') : t('venueReviews.errors.deleteFailed');
  } catch {
    return t('venueReviews.errors.deleteFailed');
  }
}

/** Reports a review or a reply. Resolves with a line to show, or null once sent. */
export async function reportReview(
  reporterId: string,
  kind: 'venue_review' | 'venue_review_reply',
  id: string,
  reason: string,
): Promise<string | null> {
  try {
    const { error } = await reportContent(reporterId, kind, id, reason);
    if (!error) return null;
    const code = (error as { message?: string }).message ?? 'unknown';
    if (code === 'not_found') return t('venueReviews.errors.reviewGone');
    if (code === 'cannot_report_self') return t('venueReviews.errors.reportOwn');
    return t('venueReviews.errors.reportFailed');
  } catch {
    return t('venueReviews.errors.reportFailed');
  }
}
