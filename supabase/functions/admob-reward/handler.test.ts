import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import {
  adUnitAllowed,
  base64UrlDecode,
  derToP1363,
  handleRequest,
  splitSignedQuery,
  verifySignature,
  type VerifierKey,
} from './handler.ts';

const GRANT = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff';
const USER = '0b5a3c0e-1111-4222-8333-944455556666';
const UNIT = 'ca-app-pub-2436288039660225/1234567890';

function b64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A raw (r || s) ECDSA signature as DER, the form AdMob sends. */
function p1363ToDer(raw: Uint8Array) {
  const int = (bytes: Uint8Array) => {
    let i = 0;
    while (i < bytes.length - 1 && bytes[i] === 0) i++;
    let v = bytes.slice(i);
    if (v[0] & 0x80) v = new Uint8Array([0, ...v]);
    return [0x02, v.length, ...v];
  };
  const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  return new Uint8Array([0x30, body.length, ...body]);
}

async function keyPair(keyId = 3335741209) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
  const key: VerifierKey = { keyId, base64: btoa(String.fromCharCode(...spki)) };
  return { pair, key };
}

async function signedUrl(privateKey: CryptoKey, keyId: number, params: Record<string, string>) {
  const query = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(query)));
  return `https://x.supabase.co/functions/v1/admob-reward?${query}&signature=${b64url(p1363ToDer(raw))}&key_id=${keyId}`;
}

function callback(overrides: Record<string, string> = {}) {
  return {
    ad_network: '5450213213286189855',
    ad_unit: '1234567890',
    custom_data: GRANT,
    reward_amount: '1',
    reward_item: 'life',
    timestamp: '1765360800000',
    transaction_id: '123456789',
    user_id: USER,
    ...overrides,
  };
}

async function setup(result: unknown = 'credited') {
  const { pair, key } = await keyPair();
  const fake = createDbFake();
  fake.respond('games_credit_reward', () => result);
  const fetches: boolean[] = [];
  const config = {
    adUnits: [UNIT],
    fetchKeys: (force: boolean) => {
      fetches.push(force);
      return Promise.resolve([key]);
    },
  };
  return { pair, key, fake, config, fetches };
}

Deno.test('a verified callback credits the grant once, with the transaction and the unit', async () => {
  const { pair, fake, config } = await setup();
  const res = await handleRequest(new Request(await signedUrl(pair.privateKey, 3335741209, callback())), fake.db, config);
  strictEqual(res.status, 200);
  strictEqual(await res.text(), 'credited');
  deepStrictEqual(fake.callsTo('games_credit_reward').map((c) => c.args), [{
    p_grant_id: GRANT,
    p_user_id: USER,
    p_transaction_id: '123456789',
    p_ad_unit: '1234567890',
  }]);
});

Deno.test('a refusal from the database is answered 200, so AdMob does not retry it', async () => {
  const { pair, fake, config } = await setup('daily_limit');
  const res = await handleRequest(new Request(await signedUrl(pair.privateKey, 3335741209, callback())), fake.db, config);
  strictEqual(res.status, 200);
  strictEqual(await res.text(), 'daily_limit');
});

Deno.test('a database error is a 500, so AdMob tries again', async () => {
  const { pair, fake, config } = await setup();
  fake.fail('games_credit_reward', 'connection lost');
  const res = await handleRequest(new Request(await signedUrl(pair.privateKey, 3335741209, callback())), fake.db, config);
  strictEqual(res.status, 500);
});

Deno.test('a changed parameter breaks the signature: nothing credited', async () => {
  const { pair, fake, config } = await setup();
  const url = (await signedUrl(pair.privateKey, 3335741209, callback())).replace('reward_amount=1', 'reward_amount=9');
  const res = await handleRequest(new Request(url), fake.db, config);
  strictEqual(res.status, 403);
  strictEqual(fake.callsTo('games_credit_reward').length, 0);
});

Deno.test('another grant or player swapped in breaks the signature', async () => {
  const { pair, fake, config } = await setup();
  const url = await signedUrl(pair.privateKey, 3335741209, callback());
  const swapped = url.replace(`user_id=${USER}`, 'user_id=0b5a3c0e-0000-4000-8000-000000000000');
  strictEqual((await handleRequest(new Request(swapped), fake.db, config)).status, 403);
  strictEqual(fake.callsTo('games_credit_reward').length, 0);
});

Deno.test('signed by a key that is not Google\'s: refused', async () => {
  const { fake, config } = await setup();
  const other = await keyPair(3335741209);
  const res = await handleRequest(new Request(await signedUrl(other.pair.privateKey, 3335741209, callback())), fake.db, config);
  strictEqual(res.status, 403);
  strictEqual(fake.callsTo('games_credit_reward').length, 0);
});

Deno.test('an unknown key id fetches Google\'s keys again once, then refuses', async () => {
  const { pair, fake, config, fetches } = await setup();
  const res = await handleRequest(new Request(await signedUrl(pair.privateKey, 42, callback())), fake.db, config);
  strictEqual(res.status, 403);
  deepStrictEqual(fetches, [false, true]);
});

Deno.test('no signature, no key id, or not a GET: refused', async () => {
  const { fake, config } = await setup();
  strictEqual((await handleRequest(new Request('https://x/admob-reward?user_id=a'), fake.db, config)).status, 400);
  strictEqual((await handleRequest(new Request('https://x/admob-reward?user_id=a&signature=abc'), fake.db, config)).status, 400);
  strictEqual((await handleRequest(new Request('https://x/admob-reward', { method: 'POST' }), fake.db, config)).status, 405);
  strictEqual(fake.callsTo('games_credit_reward').length, 0);
});

Deno.test('a signed callback for another ad unit is ignored', async () => {
  const { pair, fake, config } = await setup();
  const res = await handleRequest(
    new Request(await signedUrl(pair.privateKey, 3335741209, callback({ ad_unit: '999' }))), fake.db, config);
  strictEqual(res.status, 200);
  strictEqual(await res.text(), 'ignored');
  strictEqual(fake.callsTo('games_credit_reward').length, 0);
});

Deno.test('AdMob\'s set-up test (no grant or player) is answered and ignored', async () => {
  const { pair, fake, config } = await setup();
  const params = callback();
  delete (params as Record<string, string>).custom_data;
  delete (params as Record<string, string>).user_id;
  const res = await handleRequest(new Request(await signedUrl(pair.privateKey, 3335741209, params)), fake.db, config);
  strictEqual(res.status, 200);
  strictEqual(await res.text(), 'ignored');
  const bad = await handleRequest(
    new Request(await signedUrl(pair.privateKey, 3335741209, callback({ custom_data: 'not-a-grant' }))), fake.db, config);
  strictEqual(await bad.text(), 'ignored');
  strictEqual(fake.callsTo('games_credit_reward').length, 0);
});

Deno.test('with no rewarded units set, nothing is credited', async () => {
  const { pair, fake, config } = await setup();
  const res = await handleRequest(
    new Request(await signedUrl(pair.privateKey, 3335741209, callback())), fake.db, { ...config, adUnits: [] });
  strictEqual(await res.text(), 'ignored');
  strictEqual(fake.callsTo('games_credit_reward').length, 0);
});

Deno.test('splitSignedQuery: the content is everything before &signature=', () => {
  deepStrictEqual(splitSignedQuery('a=1&b=x%20y&signature=SIG&key_id=7'), { content: 'a=1&b=x%20y', signature: 'SIG', keyId: '7' });
  strictEqual(splitSignedQuery('a=1&key_id=7'), null);
  strictEqual(splitSignedQuery('a=1&signature=SIG'), null);
});

Deno.test('derToP1363 pads short integers and drops sign bytes', () => {
  const r = new Uint8Array(32).fill(0x81);
  const s = new Uint8Array(32);
  s[31] = 5;
  const raw = new Uint8Array([...r, ...s]);
  deepStrictEqual(derToP1363(p1363ToDer(raw)), raw);
  strictEqual(derToP1363(new Uint8Array([0x31, 0])), null);
  strictEqual(derToP1363(new Uint8Array([0x30, 2, 0x05, 0])), null);
});

Deno.test('verifySignature never throws on rubbish', async () => {
  const { key } = await keyPair();
  strictEqual(await verifySignature('a=1', '!!!', key), false);
  strictEqual(await verifySignature('a=1', 'AAAA', { keyId: 1, base64: 'bm90IGEga2V5' }), false);
});

Deno.test('base64UrlDecode and adUnitAllowed', () => {
  deepStrictEqual([...base64UrlDecode('-_8')], [0xfb, 0xff]);
  strictEqual(adUnitAllowed('1234567890', [UNIT]), true);
  strictEqual(adUnitAllowed('1234567890', ['1234567890']), true);
  strictEqual(adUnitAllowed('1234567891', [UNIT]), false);
  strictEqual(adUnitAllowed(null, [UNIT]), false);
});
