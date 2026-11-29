// S20B: APNs for Live Activities: the ES256 provider token, reused for 40
// minutes, and each push's host, headers and environment fallback.
import { deepStrictEqual, ok, strictEqual } from 'node:assert/strict';
import { type ApnsConfig, apnsConfigFromEnv, apnsSender, providerToken, signProviderToken } from './apns.ts';
import { createDbFake } from './db-fake.ts';

async function testKey() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  let binary = '';
  for (const b of der) binary += String.fromCharCode(b);
  const body = btoa(binary).match(/.{1,64}/g)!.join('\n');
  return { pem: `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----\n`, publicKey: pair.publicKey };
}

const config = (privateKey: string, defaultEnvironment: 'sandbox' | 'production' = 'sandbox'): ApnsConfig => ({
  keyId: 'ABC123DEFG',
  teamId: '5Y987W9KDK',
  privateKey,
  bundleId: 'com.panosalepis.futtyapp',
  defaultEnvironment,
});

function fromBase64url(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(b.length));
  for (let i = 0; i < b.length; i += 1) out[i] = b.charCodeAt(i);
  return out;
}

Deno.test('the provider token: ES256, kid = key id, iss = team id, iat in seconds, verifiable', async () => {
  const { pem, publicKey } = await testKey();
  const jwt = await signProviderToken(config(pem), new Date('2026-12-01T10:00:00Z'));
  const [h, c, s] = jwt.split('.');
  deepStrictEqual(JSON.parse(new TextDecoder().decode(fromBase64url(h))), { alg: 'ES256', kid: 'ABC123DEFG' });
  deepStrictEqual(JSON.parse(new TextDecoder().decode(fromBase64url(c))), { iss: '5Y987W9KDK', iat: 1796119200 });
  strictEqual(fromBase64url(s).length, 64, 'r || s');
  ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, fromBase64url(s), new TextEncoder().encode(`${h}.${c}`)));
});

Deno.test('the provider token is reused while the database keeps it, else signed and stored', async () => {
  const { pem } = await testKey();
  const db = createDbFake();
  db.respond('apns_provider_token_get', 'kept.jwt');
  strictEqual(await providerToken(db.db, config(pem), new Date()), 'kept.jwt');
  strictEqual(db.callsTo('apns_provider_token_put').length, 0);

  const fresh = createDbFake();
  fresh.respond('apns_provider_token_get', null);
  fresh.respond('apns_provider_token_put', null);
  const now = new Date('2026-12-01T10:00:00Z');
  const token = await providerToken(fresh.db, config(pem), now);
  strictEqual(token.split('.').length, 3);
  deepStrictEqual(fresh.callsTo('apns_provider_token_put')[0].args, {
    p_key_id: 'ABC123DEFG', p_token: token, p_issued_at: '2026-12-01T10:00:00.000Z',
  });
});

Deno.test('secrets: all four needed; APNS_ENVIRONMENT defaults to production; an escaped key is unescaped', () => {
  const env: Record<string, string> = {
    APNS_KEY_ID: 'K', APNS_TEAM_ID: '5Y987W9KDK', APNS_PRIVATE_KEY: 'a\\nb', APNS_BUNDLE_ID: 'com.panosalepis.futtyapp',
  };
  deepStrictEqual(apnsConfigFromEnv((n) => env[n]), {
    keyId: 'K', teamId: '5Y987W9KDK', privateKey: 'a\nb', bundleId: 'com.panosalepis.futtyapp', defaultEnvironment: 'production',
  });
  strictEqual(apnsConfigFromEnv((n) => ({ ...env, APNS_ENVIRONMENT: 'sandbox' })[n])?.defaultEnvironment, 'sandbox');
  strictEqual(apnsConfigFromEnv((n) => ({ ...env, APNS_ENVIRONMENT: 'staging' })[n]), null, 'a bad environment');
  for (const missing of Object.keys(env)) {
    strictEqual(apnsConfigFromEnv((n) => (n === missing ? undefined : env[n])), null, `without ${missing}`);
  }
});

type Sent = { url: string; init: RequestInit };
function fakeFetch(answers: Array<{ status: number; reason?: string }>) {
  const sent: Sent[] = [];
  const fetcher = ((url: string, init: RequestInit) => {
    sent.push({ url, init });
    const a = answers.shift() ?? { status: 200 };
    return Promise.resolve(
      a.status === 200 ? new Response(null, { status: 200 }) : new Response(JSON.stringify({ reason: a.reason }), { status: a.status }),
    );
  }) as unknown as typeof fetch;
  return { sent, fetcher };
}

Deno.test('a push: the environment\'s host, the device token, liveactivity headers, the topic, JSON body', async () => {
  const { sent, fetcher } = fakeFetch([{ status: 200 }]);
  const send = apnsSender(fetcher, config('unused'), () => Promise.resolve('jwt.token'));
  deepStrictEqual(await send('abc', { aps: { event: 'update' } }, { environment: 'production' }), { ok: true, environment: 'production' });
  strictEqual(sent[0].url, 'https://api.push.apple.com/3/device/abc');
  deepStrictEqual(sent[0].init.headers, {
    authorization: 'bearer jwt.token',
    'apns-push-type': 'liveactivity',
    'apns-topic': 'com.panosalepis.futtyapp.push-type.liveactivity',
    'apns-priority': '10',
    'content-type': 'application/json',
  });
  strictEqual(sent[0].init.body, JSON.stringify({ aps: { event: 'update' } }));
});

Deno.test('a token never sent to: the default environment first, then the other on BadDeviceToken', async () => {
  const { sent, fetcher } = fakeFetch([{ status: 400, reason: 'BadDeviceToken' }, { status: 200 }]);
  const send = apnsSender(fetcher, config('unused', 'sandbox'), () => Promise.resolve('jwt'));
  deepStrictEqual(await send('abc', {}, { environment: null }), { ok: true, environment: 'production' });
  deepStrictEqual(sent.map((s) => new URL(s.url).host), ['api.sandbox.push.apple.com', 'api.push.apple.com']);
});

Deno.test('a known environment is not retried; gone tokens are flagged; other errors are not', async () => {
  const bad = fakeFetch([{ status: 400, reason: 'BadDeviceToken' }]);
  deepStrictEqual(await apnsSender(bad.fetcher, config('unused'), () => Promise.resolve('jwt'))('abc', {}, { environment: 'sandbox' }), {
    ok: false, environment: 'sandbox', status: 400, reason: 'BadDeviceToken', gone: true,
  });
  strictEqual(bad.sent.length, 1);

  const unregistered = fakeFetch([{ status: 410, reason: 'Unregistered' }]);
  const r410 = await apnsSender(unregistered.fetcher, config('unused'), () => Promise.resolve('jwt'))('abc', {}, { environment: 'sandbox' });
  strictEqual(!r410.ok && r410.gone, true);

  const busy = fakeFetch([{ status: 429, reason: 'TooManyRequests' }]);
  const r429 = await apnsSender(busy.fetcher, config('unused'), () => Promise.resolve('jwt'))('abc', {}, { environment: null, priority: 5 });
  deepStrictEqual(r429, { ok: false, environment: 'sandbox', status: 429, reason: 'TooManyRequests', gone: false });
  strictEqual((busy.sent[0].init.headers as Record<string, string>)['apns-priority'], '5');

  const empty = fakeFetch([]);
  const emptyFetch = ((url: string, init: RequestInit) => {
    empty.sent.push({ url, init });
    return Promise.resolve(new Response('not json', { status: 500 }));
  }) as unknown as typeof fetch;
  const r500 = await apnsSender(emptyFetch, config('unused'), () => Promise.resolve('jwt'))('abc', {}, { environment: 'sandbox' });
  deepStrictEqual(r500, { ok: false, environment: 'sandbox', status: 500, reason: 'HTTP 500', gone: false });
});
