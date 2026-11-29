// AdMob's reward callback for the G4b reward video (server-side verification).
//
// When a player has watched a whole rewarded video, AdMob calls this function
// (GET) with the reward in the query string, signed by Google:
//   ...&custom_data=<grant id>&...&transaction_id=..&user_id=<profile id>
//   &signature=<ECDSA P-256 / SHA-256, DER, web-safe base64>&key_id=<n>
// The signed content is the raw query string up to "&signature=". Google's
// public keys are at KEYS_URL. Only a callback with a valid signature, for one
// of Futty's rewarded ad units, reaches the database, which credits the life
// (games_credit_reward: right player, pending grant, daily limit, Cyprus day,
// one life per transaction). The app never credits a life.
//
// Answers: 200 when the callback was handled (credited, or refused by the
// database for a reason a retry won't change), so AdMob stops; 500 when the
// database couldn't be reached, so AdMob tries again; 400/403 for a callback
// that isn't AdMob's.
import { type Db, rpc } from '../_shared/db.ts';

export const KEYS_URL = 'https://www.gstatic.com/admob/reward/verifier-keys.json';

export type VerifierKey = { keyId: number | string; base64: string };

export type Config = {
  /** Futty's rewarded ad unit ids ("ca-app-pub-…/123" or "123"). */
  adUnits: string[];
  /** Google's verifier keys; `force` skips any cache. */
  fetchKeys: (force: boolean) => Promise<VerifierKey[]>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function base64UrlDecode(text: string): Uint8Array<ArrayBuffer> {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

/** The signed content, the signature and the key id from a raw query string. */
export function splitSignedQuery(rawQuery: string): { content: string; signature: string; keyId: string } | null {
  const at = rawQuery.indexOf('&signature=');
  if (at < 0) return null;
  const rest = new URLSearchParams(rawQuery.slice(at + 1));
  const signature = rest.get('signature');
  const keyId = rest.get('key_id');
  if (!signature || !keyId) return null;
  return { content: rawQuery.slice(0, at), signature, keyId };
}

/** A DER ECDSA signature as the 64-byte r || s WebCrypto expects; null if malformed. */
export function derToP1363(der: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (der[0] !== 0x30) return null;
  const out = new Uint8Array(64);
  let i = 2;
  for (let part = 0; part < 2; part++) {
    if (der[i] !== 0x02) return null;
    const len = der[i + 1];
    let value = der.slice(i + 2, i + 2 + len);
    while (value.length > 32 && value[0] === 0) value = value.slice(1);
    if (value.length > 32 || value.length === 0) return null;
    out.set(value, part * 32 + (32 - value.length));
    i += 2 + len;
  }
  return out;
}

/** Whether `signature` (DER, web-safe base64) signs `content` with `key`. Never throws. */
export async function verifySignature(content: string, signature: string, key: VerifierKey): Promise<boolean> {
  try {
    const raw = derToP1363(base64UrlDecode(signature));
    if (!raw) return false;
    const publicKey = await crypto.subtle.importKey(
      'spki',
      base64UrlDecode(key.base64),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, raw, new TextEncoder().encode(content));
  } catch {
    return false;
  }
}

/** The callback's ad_unit is the number after the slash of a full unit id. */
export function adUnitAllowed(adUnit: string | null, allowed: string[]): boolean {
  if (!adUnit) return false;
  return allowed.some((unit) => unit.split('/').pop() === adUnit);
}

async function findKey(config: Config, keyId: string): Promise<VerifierKey | undefined> {
  const find = (keys: VerifierKey[]) => keys.find((k) => String(k.keyId) === keyId);
  // Google rotates its keys: an unknown id fetches them again, once.
  return find(await config.fetchKeys(false)) ?? find(await config.fetchKeys(true));
}

export async function handleRequest(req: Request, db: Db, config: Config): Promise<Response> {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  const url = new URL(req.url);
  const signed = splitSignedQuery(url.search.replace(/^\?/, ''));
  if (!signed) return new Response('Bad request', { status: 400 });

  const key = await findKey(config, signed.keyId);
  if (!key || !(await verifySignature(signed.content, signed.signature, key))) {
    return new Response('Forbidden', { status: 403 });
  }

  const params = url.searchParams;
  const grantId = params.get('custom_data');
  const userId = params.get('user_id');
  const transactionId = params.get('transaction_id');
  const adUnit = params.get('ad_unit');
  // AdMob's set-up test, another app's unit, or a reward without a grant.
  if (!adUnitAllowed(adUnit, config.adUnits) || !grantId || !UUID.test(grantId) || !userId || !transactionId) {
    return new Response('ignored', { status: 200 });
  }

  try {
    const result = await rpc<string>(db, 'games_credit_reward', {
      p_grant_id: grantId,
      p_user_id: userId,
      p_transaction_id: transactionId,
      p_ad_unit: adUnit,
    });
    return new Response(result, { status: 200 });
  } catch (error) {
    console.error('admob-reward: games_credit_reward failed', (error as Error).message);
    return new Response('Try again', { status: 500 });
  }
}
