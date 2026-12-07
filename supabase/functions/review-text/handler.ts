// N3b: the only way a review comment or a venue's reply is saved, after the
// same text check as Community posts (05-product.md section 17; Panos, 6
// December). Three kinds:
//
//   feedback  {match_id, stars, comment}  a player's "How was the game?"
//             answer with a comment (stars-only answers go straight to
//             submit_game_feedback from the app);
//   reply     {review_id, body}  the venue's staff write or edit their reply
//             (an edit is checked again);
//   backfill  {limit}  founders only: the one-off check of the comments saved
//             before N3b. A refused comment is marked (text_flagged_at) and
//             never picked up again, so `remaining` reaches 0 after one pass.
//
// In order: the cheap checks (eligible or staff, length, and, as Community
// does, age known, not suspended or banned, guidelines agreed), then the text
// check (word list, then the model), then the write as the service role.
// Flagged text: nothing is saved, the founders get an auto_text flag and the
// app shows Community's line (422 text_flagged with its category). A check
// that fails: nothing is saved, 503 check_unavailable. Every rule is checked
// again in SQL.

import { type Db, DbError, rpc } from '../_shared/db.ts';
import { CheckUnavailable, checkText, type TextModel } from '../_shared/text-check.ts';

export type Deps = {
  /** The database, as the service role. */
  db: Db;
  textModel: TextModel;
};

export type Result = { status: number; body: Record<string, unknown> };

const ok = (body: Record<string, unknown>): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

// What a database refusal means for the app.
const STATUS: Record<string, number> = {
  not_authenticated: 401,
  not_admin: 403,
  not_found: 404,
  not_played: 403,
  too_early: 400,
  already_answered: 409,
  demo_not_available: 400,
  invalid_stars: 400,
  comment_too_long: 400,
  reply_empty: 400,
  reply_too_long: 400,
  account_banned: 403,
  account_suspended: 403,
  too_young: 403,
  date_of_birth_required: 403,
  guidelines_required: 403,
};

function refused(err: unknown): Result {
  if (err instanceof DbError && err.message in STATUS) return fail(STATUS[err.message], err.message);
  throw err;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Verdict = { allowed: true } | { allowed: false; category: string | null; source: string } | 'unavailable';

async function verdictOf(deps: Deps, text: string): Promise<Verdict> {
  try {
    const verdict = await checkText(deps.textModel, text);
    return verdict.allowed ? { allowed: true } : { allowed: false, category: verdict.category ?? null, source: verdict.source };
  } catch (err) {
    if (err instanceof CheckUnavailable) {
      console.error('review-text: text check unavailable:', err.message);
      return 'unavailable';
    }
    throw err;
  }
}

/** null when the text passed; otherwise what to answer (and the flag is recorded). */
async function textPasses(deps: Deps, userId: string, kind: 'review' | 'reply', text: string): Promise<Result | null> {
  const verdict = await verdictOf(deps, text);
  if (verdict === 'unavailable') return fail(503, 'check_unavailable');
  if (verdict.allowed) return null;
  await rpc(deps.db, 'record_check_flag', {
    p_profile_id: userId,
    p_kind: 'auto_text',
    p_details: { text, kind, source: verdict.source, category: verdict.category },
  });
  return { status: 422, body: { error: 'text_flagged', category: verdict.category } };
}

async function feedback(deps: Deps, userId: string, req: Record<string, unknown>): Promise<Result> {
  const matchId = req.match_id;
  const stars = req.stars;
  const comment = typeof req.comment === 'string' ? req.comment.trim() : '';
  if (typeof matchId !== 'string' || !UUID.test(matchId)) return fail(400, 'invalid_request');
  if (typeof stars !== 'number' || !Number.isInteger(stars)) return fail(400, 'invalid_stars');
  if (!comment) return fail(400, 'invalid_request');
  const args = { p_profile_id: userId, p_match_id: matchId, p_stars: stars, p_comment: comment };

  try {
    await rpc(deps.db, 'game_feedback_precheck_internal', args);
    await rpc(deps.db, 'assert_can_interact', { p_profile_id: userId, p_needs_guidelines: true });
  } catch (err) {
    return refused(err);
  }
  const flagged = await textPasses(deps, userId, 'review', comment);
  if (flagged) return flagged;
  try {
    return ok(await rpc<Record<string, unknown>>(deps.db, 'submit_checked_game_feedback_internal', args));
  } catch (err) {
    return refused(err);
  }
}

async function reply(deps: Deps, userId: string, req: Record<string, unknown>): Promise<Result> {
  const reviewId = req.review_id;
  const body = typeof req.body === 'string' ? req.body.trim() : '';
  if (typeof reviewId !== 'string' || !UUID.test(reviewId)) return fail(400, 'invalid_request');
  const args = { p_profile_id: userId, p_review_id: reviewId, p_body: body };

  try {
    await rpc(deps.db, 'venue_review_reply_check_internal', args);
    await rpc(deps.db, 'assert_can_interact', { p_profile_id: userId, p_needs_guidelines: true });
  } catch (err) {
    return refused(err);
  }
  const flagged = await textPasses(deps, userId, 'reply', body);
  if (flagged) return flagged;
  try {
    return ok({ reply_id: await rpc<string>(deps.db, 'save_venue_review_reply_internal', args) });
  } catch (err) {
    return refused(err);
  }
}

const BACKFILL_DEFAULT = 20;
const BACKFILL_MAX = 100;

async function backfill(deps: Deps, userId: string, req: Record<string, unknown>): Promise<Result> {
  const limit = typeof req.limit === 'number' && Number.isInteger(req.limit)
    ? Math.min(Math.max(req.limit, 1), BACKFILL_MAX)
    : BACKFILL_DEFAULT;
  let rows: { id: string; comment: string }[];
  try {
    rows = await rpc(deps.db, 'unchecked_review_comments_internal', { p_admin_id: userId, p_limit: limit });
  } catch (err) {
    return refused(err);
  }
  let checked = 0;
  let flagged = 0;
  let unavailable = false;
  for (const row of rows ?? []) {
    const verdict = await verdictOf(deps, row.comment);
    // The check failed: stop; this comment and the rest stay for the next run.
    if (verdict === 'unavailable') {
      unavailable = true;
      break;
    }
    await rpc(deps.db, 'mark_review_comment_checked_internal', {
      p_admin_id: userId,
      p_review_id: row.id,
      p_passed: verdict.allowed,
      p_details: verdict.allowed ? null : { source: verdict.source, category: verdict.category },
    });
    if (verdict.allowed) checked += 1;
    else flagged += 1;
  }
  const remaining = await rpc<number>(deps.db, 'unchecked_review_comments_count_internal', { p_admin_id: userId });
  if (unavailable) return { status: 503, body: { error: 'check_unavailable', checked, flagged, remaining } };
  return ok({ checked, flagged, remaining });
}

export async function handle(deps: Deps, userId: string | null, request: unknown): Promise<Result> {
  if (!userId) return fail(401, 'not_authenticated');
  if (!request || typeof request !== 'object') return fail(400, 'invalid_request');
  const req = request as Record<string, unknown>;
  switch (req.kind) {
    case 'feedback':
      return feedback(deps, userId, req);
    case 'reply':
      return reply(deps, userId, req);
    case 'backfill':
      return backfill(deps, userId, req);
    default:
      return fail(400, 'invalid_request');
  }
}
