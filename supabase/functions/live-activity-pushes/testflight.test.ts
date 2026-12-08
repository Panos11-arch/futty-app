// TestFlight beta (decided by Panos, 1 December): a TestFlight build's APNs
// tokens are PRODUCTION tokens, while staging's APNS_ENVIRONMENT is sandbox.
// These tests run the real sender (_shared/apns.ts) and the real handler
// against a fake APNs that answers like Apple, and a store that does what the
// SQL functions do (20261129230000_match_s20b_live_activity.sql):
//   live_activity_start_token_result: gone deletes the start token, else
//     stores the environment it was given;
//   live_activity_sent ('update'): environment = coalesce(p_environment, environment);
//   live_activity_token_gone: forgets the activity token;
//   live_activities_due: each token with its stored environment.
// For both kinds of token: a production token with a sandbox default is
// refused by sandbox (BadDeviceToken), taken by production, stored as
// production, and its next push goes straight to production. A token both
// refuse is given up, never retried for ever.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { type ApnsConfig, type ApnsEnvironment, apnsSender } from '../_shared/apns.ts';
import { createDbFake } from '../_shared/db-fake.ts';
import { type DueItem, runLiveActivityPushes } from './handler.ts';
import type { NextGameProps } from './payload.ts';

const NOW = new Date('2026-12-02T12:00:00Z');
const PROPS: NextGameProps = {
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
};

// Staging: the default environment is sandbox.
const STAGING: ApnsConfig = {
  keyId: 'ABC123DEFG',
  teamId: '5Y987W9KDK',
  privateKey: 'unused: the provider token is stubbed',
  bundleId: 'com.panosalepis.futtyapp',
  defaultEnvironment: 'sandbox',
};

type Answer = { status: number; reason?: string };
const OK: Answer = { status: 200 };
const BAD: Answer = { status: 400, reason: 'BadDeviceToken' };

/** A fake APNs: `answers[env][token]` (or OK for the token's own environment, BadDeviceToken for the other). */
function fakeApns(home: Record<string, ApnsEnvironment | 'none'>, overrides: Partial<Record<ApnsEnvironment, Record<string, Answer[]>>> = {}) {
  const hits: { environment: ApnsEnvironment; token: string }[] = [];
  const fetcher = ((input: string | URL) => {
    const url = String(input);
    const environment: ApnsEnvironment = url.startsWith('https://api.sandbox.push.apple.com') ? 'sandbox' : 'production';
    const token = url.split('/3/device/')[1];
    hits.push({ environment, token });
    const queued = overrides[environment]?.[token];
    const answer = queued && queued.length > 0 ? queued.shift()! : home[token] === environment ? OK : BAD;
    return Promise.resolve(
      answer.status === 200
        ? new Response(null, { status: 200 })
        : new Response(JSON.stringify({ reason: answer.reason }), { status: answer.status }),
    );
  }) as typeof fetch;
  return { fetcher, hits };
}

/** What the database keeps, and what live_activities_due hands out. */
function store() {
  const startTokens = new Map<string, ApnsEnvironment | null>();
  const activity: { token: string | null; environment: ApnsEnvironment | null; status: 'starting' | 'active' } = {
    token: null,
    environment: null,
    status: 'starting',
  };
  let next: 'start' | 'update' = 'start';
  const db = createDbFake();
  db.respond('live_activities_due', (): DueItem[] =>
    next === 'start'
      ? [{
        kind: 'start',
        bookingId: 'b1',
        profileId: 'p1',
        tokens: [...startTokens].map(([token, environment]) => ({ token, environment })),
        props: PROPS,
      }]
      : activity.token
      ? [{ kind: 'update', bookingId: 'b1', profileId: 'p1', token: activity.token, environment: activity.environment, props: PROPS }]
      : []
  );
  db.respond('live_activity_start_token_result', (args: Record<string, unknown>) => {
    if (args.p_gone) startTokens.delete(args.p_token as string);
    else startTokens.set(args.p_token as string, args.p_environment as ApnsEnvironment);
    return null;
  });
  db.respond('live_activity_sent', (args: Record<string, unknown>) => {
    if (args.p_kind === 'update') activity.environment = (args.p_environment as ApnsEnvironment | null) ?? activity.environment;
    return null;
  });
  db.respond('live_activity_token_gone', () => {
    activity.token = null;
    activity.status = 'starting';
    return null;
  });
  // N4c-1a: the start alert's language (none = English).
  db.respond('profile_languages', {});
  return {
    db,
    startTokens,
    activity,
    /** The next run sends starts, or updates to the activity's token (the app registered it). */
    phase(kind: 'start' | 'update', activityToken?: string) {
      next = kind;
      if (activityToken) {
        activity.token = activityToken;
        activity.environment = null; // register_live_activity_token: a new token has no environment yet
        activity.status = 'active';
      }
    },
  };
}

function run(s: ReturnType<typeof store>, apns: ReturnType<typeof fakeApns>) {
  const send = apnsSender(apns.fetcher, STAGING, () => Promise.resolve('provider.jwt'));
  return runLiveActivityPushes({ db: s.db.db, send, now: () => NOW });
}

Deno.test('TestFlight start token on staging: sandbox refuses it, production takes it, production is stored, the next push goes straight there', async () => {
  const s = store();
  s.startTokens.set('tf-start', null);
  const apns = fakeApns({ 'tf-start': 'production' });

  deepStrictEqual(await run(s, apns), { started: 1, updated: 0, ended: 0, failed: 0 });
  deepStrictEqual(apns.hits, [
    { environment: 'sandbox', token: 'tf-start' },
    { environment: 'production', token: 'tf-start' },
  ]);
  strictEqual(s.startTokens.get('tf-start'), 'production', 'production stored');
  strictEqual(s.db.callsTo('live_activity_sent')[0].args.p_environment, 'production');

  apns.hits.length = 0;
  deepStrictEqual(await run(s, apns), { started: 1, updated: 0, ended: 0, failed: 0 });
  deepStrictEqual(apns.hits, [{ environment: 'production', token: 'tf-start' }], 'straight to production');
});

Deno.test('TestFlight activity token on staging: the same for updates', async () => {
  const s = store();
  s.phase('update', 'tf-activity');
  const apns = fakeApns({ 'tf-activity': 'production' });

  deepStrictEqual(await run(s, apns), { started: 0, updated: 1, ended: 0, failed: 0 });
  deepStrictEqual(apns.hits, [
    { environment: 'sandbox', token: 'tf-activity' },
    { environment: 'production', token: 'tf-activity' },
  ]);
  strictEqual(s.activity.environment, 'production', 'production stored');
  strictEqual(s.activity.token, 'tf-activity', 'kept');

  apns.hits.length = 0;
  deepStrictEqual(await run(s, apns), { started: 0, updated: 1, ended: 0, failed: 0 });
  deepStrictEqual(apns.hits, [{ environment: 'production', token: 'tf-activity' }], 'straight to production');
});

Deno.test('a development build\'s sandbox token on staging goes straight through, as before', async () => {
  const s = store();
  s.startTokens.set('dev-start', null);
  const apns = fakeApns({ 'dev-start': 'sandbox' });
  await run(s, apns);
  deepStrictEqual(apns.hits, [{ environment: 'sandbox', token: 'dev-start' }]);
  strictEqual(s.startTokens.get('dev-start'), 'sandbox');
});

Deno.test('a start token both environments refuse is given up: forgotten, never sent again', async () => {
  const s = store();
  s.startTokens.set('dead-start', null);
  const apns = fakeApns({ 'dead-start': 'none' });

  deepStrictEqual(await run(s, apns), { started: 0, updated: 0, ended: 0, failed: 1 });
  deepStrictEqual(apns.hits.map((h) => h.environment), ['sandbox', 'production'], 'each tried once');
  strictEqual(s.startTokens.has('dead-start'), false, 'forgotten');

  apns.hits.length = 0;
  await run(s, apns);
  deepStrictEqual(apns.hits, [], 'never sent again');
});

Deno.test('an activity token both environments refuse is given up: forgotten, never sent again', async () => {
  const s = store();
  s.phase('update', 'dead-activity');
  const apns = fakeApns({ 'dead-activity': 'none' });

  deepStrictEqual(await run(s, apns), { started: 0, updated: 0, ended: 0, failed: 1 });
  deepStrictEqual(apns.hits.map((h) => h.environment), ['sandbox', 'production'], 'each tried once');
  strictEqual(s.activity.token, null, 'forgotten (the app sends a new one when it runs)');
  strictEqual(s.db.callsTo('live_activity_token_gone').length, 1);

  apns.hits.length = 0;
  await run(s, apns);
  deepStrictEqual(apns.hits, [], 'never sent again');
});

Deno.test('a stored token that later stops working is given up, not bounced between environments', async () => {
  const s = store();
  s.startTokens.set('tf-start', 'production');
  const apns = fakeApns({ 'tf-start': 'none' });
  await run(s, apns);
  deepStrictEqual(apns.hits, [{ environment: 'production', token: 'tf-start' }], 'one try, where it was accepted');
  strictEqual(s.startTokens.has('tf-start'), false, 'forgotten');
});

// A failure that says nothing about the token (Apple busy, 503) must not pin
// the environment it happened in: otherwise a TestFlight token could be stored
// as sandbox, sent straight to sandbox next time, refused, and thrown away.
Deno.test('a TestFlight start token whose first try hits a busy sandbox is not pinned to sandbox, and still reaches production', async () => {
  const s = store();
  s.startTokens.set('tf-start', null);
  const apns = fakeApns({ 'tf-start': 'production' }, { sandbox: { 'tf-start': [{ status: 503, reason: 'ServiceUnavailable' }] } });

  deepStrictEqual(await run(s, apns), { started: 0, updated: 0, ended: 0, failed: 1 });
  strictEqual(s.startTokens.get('tf-start'), null, 'nothing learned, nothing stored');

  apns.hits.length = 0;
  deepStrictEqual(await run(s, apns), { started: 1, updated: 0, ended: 0, failed: 0 });
  deepStrictEqual(apns.hits.map((h) => h.environment), ['sandbox', 'production']);
  strictEqual(s.startTokens.get('tf-start'), 'production');
});

Deno.test('a TestFlight activity token whose first try hits a busy sandbox is not pinned to sandbox, and still reaches production', async () => {
  const s = store();
  s.phase('update', 'tf-activity');
  const apns = fakeApns({ 'tf-activity': 'production' }, { sandbox: { 'tf-activity': [{ status: 503, reason: 'ServiceUnavailable' }] } });

  deepStrictEqual(await run(s, apns), { started: 0, updated: 0, ended: 0, failed: 1 });
  strictEqual(s.activity.environment, null, 'nothing learned, nothing stored');

  apns.hits.length = 0;
  deepStrictEqual(await run(s, apns), { started: 0, updated: 1, ended: 0, failed: 0 });
  strictEqual(s.activity.environment, 'production');
  strictEqual(s.activity.token, 'tf-activity', 'never thrown away');
});
