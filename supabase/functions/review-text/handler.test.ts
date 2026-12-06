// N3b: review-text. Nothing is saved unless the cheap checks and the text
// check pass; flagged text is never written; a check that fails saves
// nothing; the backfill is for the founders, and a refused old comment is
// marked once so it is never picked up again. Fakes stand in for the
// database and the model.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';

import { createDbFake } from '../_shared/db-fake.ts';
import { createTextModelFake } from '../_shared/moderation-fakes.ts';
import { type Deps, handle } from './handler.ts';

const USER = '11111111-1111-4111-8111-111111111111';
const MATCH = '33333333-3333-4333-8333-333333333333';
const REVIEW = '44444444-4444-4444-8444-444444444444';

function setup() {
  const db = createDbFake();
  db.respond('game_feedback_precheck_internal', 'venue-1');
  db.respond('assert_can_interact', null);
  db.respond('record_check_flag', 'flag-1');
  db.respond('submit_checked_game_feedback_internal', { google_review_url: 'https://g.page/r/x/review' });
  db.respond('venue_review_reply_check_internal', null);
  db.respond('save_venue_review_reply_internal', 'reply-1');
  const text = createTextModelFake();
  const deps: Deps = { db: db.db, textModel: text.model };
  return { db, text, deps };
}

const fns = (db: ReturnType<typeof createDbFake>) => db.calls.map((c) => c.fn);
const feedback = { kind: 'feedback', match_id: MATCH, stars: 4, comment: '  Great pitch  ' };
const reply = { kind: 'reply', review_id: REVIEW, body: ' Thanks! ' };

Deno.test('signed out: nothing is called', async () => {
  const { db, deps } = setup();
  const result = await handle(deps, null, feedback);
  strictEqual(result.status, 401);
  deepStrictEqual(result.body, { error: 'not_authenticated' });
  strictEqual(db.calls.length, 0);
});

Deno.test('a bad request', async () => {
  const { db, deps } = setup();
  strictEqual((await handle(deps, USER, null)).status, 400);
  strictEqual((await handle(deps, USER, { kind: 'post' })).status, 400);
  strictEqual((await handle(deps, USER, { ...feedback, match_id: 'nope' })).status, 400);
  strictEqual((await handle(deps, USER, { ...feedback, comment: '   ' })).status, 400);
  deepStrictEqual((await handle(deps, USER, { ...feedback, stars: 'five' })).body, { error: 'invalid_stars' });
  strictEqual((await handle(deps, USER, { ...reply, review_id: 7 })).status, 400);
  strictEqual(db.calls.length, 0);
});

Deno.test('feedback: checks in order, then saved with the trimmed comment', async () => {
  const { db, text, deps } = setup();
  const result = await handle(deps, USER, feedback);
  strictEqual(result.status, 200);
  deepStrictEqual(result.body, { google_review_url: 'https://g.page/r/x/review' });
  deepStrictEqual(fns(db), ['game_feedback_precheck_internal', 'assert_can_interact', 'submit_checked_game_feedback_internal']);
  deepStrictEqual(db.callsTo('submit_checked_game_feedback_internal')[0].args, {
    p_profile_id: USER,
    p_match_id: MATCH,
    p_stars: 4,
    p_comment: 'Great pitch',
  });
  deepStrictEqual(db.callsTo('assert_can_interact')[0].args, { p_profile_id: USER, p_needs_guidelines: true });
  deepStrictEqual(text.calls, ['Great pitch']);
});

Deno.test('feedback: not eligible is refused before the text check', async () => {
  const { db, text, deps } = setup();
  db.fail('game_feedback_precheck_internal', 'not_played');
  const result = await handle(deps, USER, feedback);
  deepStrictEqual(result, { status: 403, body: { error: 'not_played' } });
  strictEqual(text.calls.length, 0);
  strictEqual(db.callsTo('submit_checked_game_feedback_internal').length, 0);
});

Deno.test('feedback: guidelines not agreed, as Community', async () => {
  const { db, text, deps } = setup();
  db.fail('assert_can_interact', 'guidelines_required');
  deepStrictEqual(await handle(deps, USER, feedback), { status: 403, body: { error: 'guidelines_required' } });
  strictEqual(text.calls.length, 0);
});

Deno.test('feedback: suspended players are refused', async () => {
  const { db, deps } = setup();
  db.fail('assert_can_interact', 'account_suspended');
  deepStrictEqual(await handle(deps, USER, feedback), { status: 403, body: { error: 'account_suspended' } });
});

Deno.test('feedback: flagged text is refused, flagged for the founders, and nothing is saved', async () => {
  const { db, text, deps } = setup();
  text.flag('harassment');
  const result = await handle(deps, USER, feedback);
  deepStrictEqual(result, { status: 422, body: { error: 'text_flagged', category: 'harassment' } });
  strictEqual(db.callsTo('submit_checked_game_feedback_internal').length, 0);
  deepStrictEqual(db.callsTo('record_check_flag')[0].args, {
    p_profile_id: USER,
    p_kind: 'auto_text',
    p_details: { text: 'Great pitch', kind: 'review', source: 'model', category: 'harassment' },
  });
});

Deno.test('feedback: the check fails, nothing is saved', async () => {
  const { db, text, deps } = setup();
  text.fail = new Error('down');
  deepStrictEqual(await handle(deps, USER, feedback), { status: 503, body: { error: 'check_unavailable' } });
  strictEqual(db.callsTo('submit_checked_game_feedback_internal').length, 0);
  strictEqual(db.callsTo('record_check_flag').length, 0);
});

Deno.test('feedback: answered meanwhile', async () => {
  const { db, deps } = setup();
  db.fail('submit_checked_game_feedback_internal', 'already_answered');
  deepStrictEqual(await handle(deps, USER, feedback), { status: 409, body: { error: 'already_answered' } });
});

Deno.test('reply: staff only, checked before the text check', async () => {
  const { db, text, deps } = setup();
  db.fail('venue_review_reply_check_internal', 'not_found');
  deepStrictEqual(await handle(deps, USER, reply), { status: 404, body: { error: 'not_found' } });
  strictEqual(text.calls.length, 0);
  strictEqual(db.callsTo('save_venue_review_reply_internal').length, 0);
});

Deno.test('reply: saved after the check', async () => {
  const { db, text, deps } = setup();
  const result = await handle(deps, USER, reply);
  deepStrictEqual(result, { status: 200, body: { reply_id: 'reply-1' } });
  deepStrictEqual(fns(db), ['venue_review_reply_check_internal', 'assert_can_interact', 'save_venue_review_reply_internal']);
  deepStrictEqual(db.callsTo('save_venue_review_reply_internal')[0].args, {
    p_profile_id: USER,
    p_review_id: REVIEW,
    p_body: 'Thanks!',
  });
  deepStrictEqual(text.calls, ['Thanks!']);
});

Deno.test('reply: an edit is checked again, and a flagged edit saves nothing', async () => {
  const { db, text, deps } = setup();
  await handle(deps, USER, reply);
  text.flag('spam');
  const result = await handle(deps, USER, { ...reply, body: 'Edited' });
  deepStrictEqual(result, { status: 422, body: { error: 'text_flagged', category: 'spam' } });
  deepStrictEqual(text.calls, ['Thanks!', 'Edited']);
  strictEqual(db.callsTo('save_venue_review_reply_internal').length, 1);
  strictEqual((db.callsTo('record_check_flag')[0].args.p_details as Record<string, unknown>).kind, 'reply');
});

Deno.test('reply: too long and empty come from SQL', async () => {
  const { db, deps } = setup();
  db.fail('venue_review_reply_check_internal', 'reply_too_long');
  deepStrictEqual(await handle(deps, USER, reply), { status: 400, body: { error: 'reply_too_long' } });
  db.fail('venue_review_reply_check_internal', 'reply_empty');
  deepStrictEqual(await handle(deps, USER, { ...reply, body: '  ' }), { status: 400, body: { error: 'reply_empty' } });
});

Deno.test('backfill: founders only', async () => {
  const { db, text, deps } = setup();
  db.fail('unchecked_review_comments_internal', 'not_admin');
  deepStrictEqual(await handle(deps, USER, { kind: 'backfill' }), { status: 403, body: { error: 'not_admin' } });
  strictEqual(text.calls.length, 0);
  strictEqual(db.callsTo('mark_review_comment_checked_internal').length, 0);
});

// A tiny stand-in for the table: a refused comment gets text_flagged_at and
// is never returned again, and only the first mark records a flag.
function backfillDb(db: ReturnType<typeof createDbFake>, comments: Record<string, string>) {
  const decided = new Map<string, 'passed' | 'flagged'>();
  let flags = 0;
  const unchecked = () => Object.entries(comments).filter(([id]) => !decided.has(id));
  db.respond('unchecked_review_comments_internal', (args: Record<string, unknown>) =>
    unchecked().slice(0, args.p_limit as number).map(([id, comment]) => ({ id, comment })));
  db.respond('unchecked_review_comments_count_internal', () => unchecked().length);
  db.respond('mark_review_comment_checked_internal', (args: Record<string, unknown>) => {
    const id = args.p_review_id as string;
    if (decided.has(id)) return null;
    decided.set(id, args.p_passed ? 'passed' : 'flagged');
    if (!args.p_passed) flags += 1;
    return null;
  });
  return { decided, flags: () => flags };
}

Deno.test('backfill: one pass decides every old comment, remaining reaches 0', async () => {
  const { db, deps } = setup();
  const table = backfillDb(db, { a: 'Lovely', b: 'Refused words', c: 'Fine pitch' });
  const flaggedText = new Set(['Refused words']);
  deps.textModel = (t) => Promise.resolve(flaggedText.has(t) ? { verdict: 'block', category: 'hate' } : { verdict: 'allow' });

  const result = await handle(deps, USER, { kind: 'backfill', limit: 100 });
  deepStrictEqual(result, { status: 200, body: { checked: 2, flagged: 1, remaining: 0 } });
  strictEqual(table.decided.get('b'), 'flagged');
  strictEqual(table.flags(), 1);
  deepStrictEqual(db.callsTo('mark_review_comment_checked_internal').find((c) => c.args.p_review_id === 'b')?.args, {
    p_admin_id: USER,
    p_review_id: 'b',
    p_passed: false,
    p_details: { source: 'model', category: 'hate' },
  });
  // The flag is recorded in SQL, once, not by record_check_flag here.
  strictEqual(db.callsTo('record_check_flag').length, 0);

  // The next run finds nothing: the refused comment isn't picked up again.
  const again = await handle(deps, USER, { kind: 'backfill' });
  deepStrictEqual(again, { status: 200, body: { checked: 0, flagged: 0, remaining: 0 } });
  strictEqual(table.flags(), 1);
});

Deno.test('backfill: in batches', async () => {
  const { db, deps } = setup();
  backfillDb(db, { a: 'One', b: 'Two', c: 'Three' });
  deepStrictEqual((await handle(deps, USER, { kind: 'backfill', limit: 2 })).body, { checked: 2, flagged: 0, remaining: 1 });
  deepStrictEqual((await handle(deps, USER, { kind: 'backfill', limit: 2 })).body, { checked: 1, flagged: 0, remaining: 0 });
});

Deno.test('backfill: the check fails, the rest wait for the next run', async () => {
  const { db, text, deps } = setup();
  const table = backfillDb(db, { a: 'One', b: 'Two' });
  text.fail = new Error('down');
  const result = await handle(deps, USER, { kind: 'backfill' });
  deepStrictEqual(result, { status: 503, body: { error: 'check_unavailable', checked: 0, flagged: 0, remaining: 2 } });
  strictEqual(table.decided.size, 0);
});
