// S20B: live-activity-pushes. The database decides what is due; this sends
// it to APNs and records the outcome. One failure never stops the others.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import type { ApnsResult, ApnsSend } from '../_shared/apns.ts';
import { createDbFake } from '../_shared/db-fake.ts';
import { type DueItem, runLiveActivityPushes } from './handler.ts';
import { ACTIVITY_NAME, endPayload, type NextGameProps, startPayload, updatePayload } from './payload.ts';

const NOW = new Date('2026-12-02T12:00:00Z');
const props = (over: Partial<NextGameProps> = {}): NextGameProps => ({
  bookingId: 'b1',
  venue: 'Kato Park',
  pitch: 'Pitch 2',
  format: '5-a-side',
  kickoffAt: '2026-12-02T18:00:00Z',
  endsAt: '2026-12-02T19:00:00Z',
  time: '20:00',
  paid: 8,
  spots: 10,
  weather: 'Clear',
  status: 'upcoming',
  ...over,
});

type Call = { token: string; payload: unknown; environment: string | null };
function setup(due: DueItem[], answer: (token: string) => ApnsResult | Error = () => ({ ok: true, environment: 'sandbox' })) {
  const db = createDbFake();
  db.respond('live_activities_due', due);
  db.respond('live_activity_sent', null);
  db.respond('live_activity_start_token_result', null);
  db.respond('live_activity_token_gone', null);
  db.respond('profile_languages', {});
  const calls: Call[] = [];
  const send: ApnsSend = (token, payload, { environment }) => {
    calls.push({ token, payload, environment });
    const a = answer(token);
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
  };
  return { db, calls, deps: { db: db.db, send, now: () => NOW } };
}

Deno.test('payloads: expo-widgets\' LiveActivityAttributes, the props as JSON, start alert, stale and dismissal dates', () => {
  const p = props();
  const start = startPayload(p, NOW);
  deepStrictEqual(start, {
    aps: {
      timestamp: 1796212800,
      event: 'start',
      'attributes-type': 'LiveActivityAttributes',
      attributes: {},
      'content-state': { name: ACTIVITY_NAME, props: JSON.stringify(p) },
      'stale-date': 1796238000,
      alert: { title: 'Next game', body: 'Kato Park, 20:00' },
    },
  });
  strictEqual(startPayload(props({ venue: null }), NOW).aps.alert.body, '20:00', 'no venue name');
  deepStrictEqual(updatePayload(p, NOW), {
    aps: { timestamp: 1796212800, event: 'update', 'content-state': { name: 'NextGame', props: JSON.stringify(p) }, 'stale-date': 1796238000 },
  });
  deepStrictEqual(endPayload(p, NOW), {
    aps: { timestamp: 1796212800, event: 'end', 'content-state': { name: 'NextGame', props: JSON.stringify(p) }, 'dismissal-date': 1796212800 },
  });
});

Deno.test('start: push-to-start to each of the player\'s iPhones, then recorded with the environment that took it', async () => {
  const { db, calls, deps } = setup([
    { kind: 'start', bookingId: 'b1', profileId: 'p1', tokens: [{ token: 't-old', environment: null }, { token: 't-new', environment: 'production' }], props: props() },
  ], (token) => (token === 't-old'
    ? { ok: false, environment: 'production', status: 410, reason: 'Unregistered', gone: true }
    : { ok: true, environment: 'production' }));
  const summary = await runLiveActivityPushes(deps);

  deepStrictEqual(db.callsTo('live_activities_due')[0].args, { p_now: NOW.toISOString() });
  deepStrictEqual(calls.map((c) => [c.token, c.environment, (c.payload as { aps: { event: string } }).aps.event]), [
    ['t-old', null, 'start'], ['t-new', 'production', 'start'],
  ]);
  deepStrictEqual(db.callsTo('live_activity_start_token_result').map((c) => c.args), [
    { p_token: 't-old', p_environment: 'production', p_gone: true },
    { p_token: 't-new', p_environment: 'production', p_gone: false },
  ]);
  deepStrictEqual(db.callsTo('live_activity_sent')[0].args, {
    p_booking_id: 'b1', p_profile_id: 'p1', p_kind: 'start', p_props: props(), p_environment: 'production', p_error: null,
  });
  deepStrictEqual(summary, { started: 1, updated: 0, ended: 0, failed: 0 });
});

Deno.test('start refused by every phone (or the network): recorded with the reasons, tried again by the database', async () => {
  const { db, deps } = setup([
    { kind: 'start', bookingId: 'b1', profileId: 'p1', tokens: [{ token: 't1', environment: 'sandbox' }, { token: 't2', environment: null }], props: props() },
  ], (token) => (token === 't1' ? new Error('network down') : { ok: false, environment: 'sandbox', status: 429, reason: 'TooManyRequests', gone: false }));
  const summary = await runLiveActivityPushes(deps);
  strictEqual(db.callsTo('live_activity_sent')[0].args.p_error, 'network down; TooManyRequests');
  strictEqual(db.callsTo('live_activity_sent')[0].args.p_environment, null);
  // A busy APNs (429) says nothing about the token: nothing is recorded on
  // it, so its environment isn't pinned (TestFlight beta, testflight.test.ts).
  strictEqual(db.callsTo('live_activity_start_token_result').length, 0, 'only answers about the token are recorded on it');
  deepStrictEqual(summary, { started: 0, updated: 0, ended: 0, failed: 1 });
});

Deno.test('update on a new payment: to the activity\'s own token, "9/10 paid"', async () => {
  const p = props({ paid: 9 });
  const { db, calls, deps } = setup([{ kind: 'update', bookingId: 'b1', profileId: 'p1', token: 'act', environment: 'sandbox', props: p }]);
  const summary = await runLiveActivityPushes(deps);
  deepStrictEqual(calls[0].payload, updatePayload(p, NOW));
  strictEqual(JSON.parse((calls[0].payload as { aps: { 'content-state': { props: string } } }).aps['content-state'].props).paid, 9);
  deepStrictEqual(db.callsTo('live_activity_sent')[0].args, {
    p_booking_id: 'b1', p_profile_id: 'p1', p_kind: 'update', p_props: p, p_environment: 'sandbox', p_error: null,
  });
  deepStrictEqual(summary, { started: 0, updated: 1, ended: 0, failed: 0 });
});

Deno.test('update to a token APNs no longer takes: forgotten until the app sends a new one; other refusals recorded', async () => {
  const gone = setup([{ kind: 'update', bookingId: 'b1', profileId: 'p1', token: 'act', environment: 'sandbox', props: props() }],
    () => ({ ok: false, environment: 'sandbox', status: 410, reason: 'ExpiredToken', gone: true }));
  deepStrictEqual(await runLiveActivityPushes(gone.deps), { started: 0, updated: 0, ended: 0, failed: 1 });
  deepStrictEqual(gone.db.callsTo('live_activity_token_gone')[0].args, { p_booking_id: 'b1', p_profile_id: 'p1' });
  strictEqual(gone.db.callsTo('live_activity_sent').length, 0);

  const busy = setup([{ kind: 'update', bookingId: 'b1', profileId: 'p1', token: 'act', environment: null, props: props() }],
    () => new Error('timeout'));
  await runLiveActivityPushes(busy.deps);
  deepStrictEqual(busy.db.callsTo('live_activity_sent')[0].args.p_error, 'timeout');
  strictEqual(busy.db.callsTo('live_activity_sent')[0].args.p_environment, null);
});

Deno.test('ended on cancellation: an end push, dismissed at once, recorded with the reason', async () => {
  const p = props();
  const { db, calls, deps } = setup([
    { kind: 'end', bookingId: 'b1', profileId: 'p1', token: 'act', environment: 'production', props: p, reason: 'cancelled' },
  ], () => ({ ok: true, environment: 'production' }));
  const summary = await runLiveActivityPushes(deps);
  deepStrictEqual(calls[0].payload, endPayload(p, NOW));
  deepStrictEqual(db.callsTo('live_activity_sent')[0].args, {
    p_booking_id: 'b1', p_profile_id: 'p1', p_kind: 'end', p_props: p, p_environment: 'production', p_error: null, p_reason: 'cancelled',
  });
  deepStrictEqual(summary, { started: 0, updated: 0, ended: 1, failed: 0 });
});

Deno.test('ended without a token (push-started, the app never ran), or refused by APNs: recorded as ended all the same', async () => {
  const none = setup([{ kind: 'end', bookingId: 'b1', profileId: 'p1', token: null, environment: null, props: props(), reason: 'switched_off' }]);
  deepStrictEqual(await runLiveActivityPushes(none.deps), { started: 0, updated: 0, ended: 1, failed: 0 });
  strictEqual(none.calls.length, 0, 'nothing to send to');
  strictEqual(none.db.callsTo('live_activity_sent')[0].args.p_reason, 'switched_off');

  const refused = setup([{ kind: 'end', bookingId: 'b1', profileId: 'p1', token: 'act', environment: 'sandbox', props: props(), reason: 'left' }],
    () => ({ ok: false, environment: 'sandbox', status: 410, reason: 'Unregistered', gone: true }));
  deepStrictEqual(await runLiveActivityPushes(refused.deps), { started: 0, updated: 0, ended: 0, failed: 1 });
  deepStrictEqual(refused.db.callsTo('live_activity_sent')[0].args, {
    // Refused: no environment took it, so none is recorded.
    p_booking_id: 'b1', p_profile_id: 'p1', p_kind: 'end', p_props: props(), p_environment: null, p_error: 'Unregistered', p_reason: 'left',
  });

  const thrown = setup([{ kind: 'end', bookingId: 'b1', profileId: 'p1', token: 'act', environment: 'sandbox', props: props(), reason: 'left' }],
    () => new Error('reset'));
  await runLiveActivityPushes(thrown.deps);
  strictEqual(thrown.db.callsTo('live_activity_sent')[0].args.p_error, 'reset');
});

Deno.test('one failing item doesn\'t stop the others; nothing due sends nothing', async () => {
  const { db, deps } = setup([
    { kind: 'update', bookingId: 'b1', profileId: 'p1', token: 'act', environment: 'sandbox', props: props() },
    { kind: 'end', bookingId: 'b2', profileId: 'p2', token: null, environment: null, props: null, reason: 'booking_end' },
  ]);
  let first = true;
  db.respond('live_activity_sent', () => {
    if (first) {
      first = false;
      throw new Error('db down');
    }
    return null;
  });
  deepStrictEqual(await runLiveActivityPushes(deps), { started: 0, updated: 0, ended: 1, failed: 1 });

  const empty = setup([]);
  deepStrictEqual(await runLiveActivityPushes(empty.deps), { started: 0, updated: 0, ended: 0, failed: 0 });
  strictEqual(empty.calls.length, 0);
});

// N4c-1a: the start alert's words come from the server copy of the words
// files, in the player's profiles.language (none = English).
Deno.test('N4c-1a: the start alert in each language', () => {
  deepStrictEqual(startPayload(props(), NOW, 'el').aps.alert, { title: 'Επόμενος αγώνας', body: 'Kato Park, 20:00' });
  deepStrictEqual(startPayload(props({ venue: null }), NOW, 'el').aps.alert, { title: 'Επόμενος αγώνας', body: '20:00' });
  deepStrictEqual(startPayload(props(), NOW, 'en').aps.alert, { title: 'Next game', body: 'Kato Park, 20:00' });
  deepStrictEqual(startPayload(props(), NOW, null).aps.alert, { title: 'Next game', body: 'Kato Park, 20:00' });
});

Deno.test('N4c-1a: a start reads the players\' languages once, and each player gets theirs', async () => {
  const s = setup([
    { kind: 'start', bookingId: 'b1', profileId: 'p-el', tokens: [{ token: 't1', environment: null }], props: props() },
    { kind: 'start', bookingId: 'b1', profileId: 'p-none', tokens: [{ token: 't2', environment: null }], props: props() },
  ]);
  s.db.respond('profile_languages', { 'p-el': 'el' });
  await runLiveActivityPushes(s.deps);
  deepStrictEqual(s.db.callsTo('profile_languages').map((c) => c.args), [{ p_profile_ids: ['p-el', 'p-none'] }]);
  const alerts = s.calls.map((c) => (c.payload as ReturnType<typeof startPayload>).aps.alert);
  deepStrictEqual(alerts, [
    { title: 'Επόμενος αγώνας', body: 'Kato Park, 20:00' },
    { title: 'Next game', body: 'Kato Park, 20:00' },
  ]);
});

Deno.test('N4c-1a: if the languages can\'t be read (before the migration), the alert is English', async () => {
  const s = setup([{ kind: 'start', bookingId: 'b1', profileId: 'p-el', tokens: [{ token: 't1', environment: null }], props: props() }]);
  s.db.fail('profile_languages', 'function public.profile_languages does not exist');
  const summary = await runLiveActivityPushes(s.deps);
  strictEqual(summary.started, 1);
  deepStrictEqual((s.calls[0].payload as ReturnType<typeof startPayload>).aps.alert, { title: 'Next game', body: 'Kato Park, 20:00' });
});

Deno.test('N4c-1a: no start due, no language read', async () => {
  const s = setup([{ kind: 'update', bookingId: 'b1', profileId: 'p1', token: 't1', environment: null, props: props() }]);
  await runLiveActivityPushes(s.deps);
  strictEqual(s.db.callsTo('profile_languages').length, 0);
});
