// S20B: Apple Push Notification service for Live Activities (token-based
// auth). A provider token is a JWT signed with the team's .p8 key (ES256),
// valid for an hour; Apple refuses a new one more often than every 20
// minutes, so it is kept in the database (apns_provider_tokens) and reused
// for 40 minutes. The key, its id, the team id and the bundle id come from
// Supabase secrets, never the app or the repo.
//
// Each push goes to https://api[.sandbox].push.apple.com/3/device/<token>
// with apns-push-type liveactivity and apns-topic
// <bundle id>.push-type.liveactivity. A development build's tokens are
// sandbox tokens; TestFlight and App Store builds' are production. The
// environment that accepted a token is remembered; for a token never sent
// to, the default (APNS_ENVIRONMENT) is tried first, then the other one if
// Apple answers BadDeviceToken.
import { type Db, rpc } from './db.ts';

export type ApnsEnvironment = 'sandbox' | 'production';

export const APNS_HOSTS: Record<ApnsEnvironment, string> = {
  sandbox: 'https://api.sandbox.push.apple.com',
  production: 'https://api.push.apple.com',
};

export type ApnsConfig = {
  keyId: string;
  teamId: string;
  /** The .p8 file's contents (PEM, PKCS #8). */
  privateKey: string;
  /** The app's bundle id (not the widget extension's). */
  bundleId: string;
  defaultEnvironment: ApnsEnvironment;
};

/** Reads the APNs secrets; null when any is missing. */
export function apnsConfigFromEnv(get: (name: string) => string | undefined): ApnsConfig | null {
  const keyId = get('APNS_KEY_ID');
  const teamId = get('APNS_TEAM_ID');
  const privateKey = get('APNS_PRIVATE_KEY');
  const bundleId = get('APNS_BUNDLE_ID');
  const environment = get('APNS_ENVIRONMENT') ?? 'production';
  if (!keyId || !teamId || !privateKey || !bundleId) return null;
  if (environment !== 'sandbox' && environment !== 'production') return null;
  return { keyId, teamId, privateKey: privateKey.replace(/\\n/g, '\n'), bundleId, defaultEnvironment: environment };
}

function base64url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  let binary = '';
  for (const b of raw) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  const binary = atob(body);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

/** A provider token: an ES256 JWT { alg, kid } . { iss: team id, iat }. */
export async function signProviderToken(config: ApnsConfig, issuedAt: Date): Promise<string> {
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(config.privateKey),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const header = base64url(JSON.stringify({ alg: 'ES256', kid: config.keyId }));
  const claims = base64url(JSON.stringify({ iss: config.teamId, iat: Math.floor(issuedAt.getTime() / 1000) }));
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(`${header}.${claims}`),
  );
  // WebCrypto's ECDSA signature is r || s, which is what JWS ES256 wants.
  return `${header}.${claims}.${base64url(new Uint8Array(signature))}`;
}

/** The stored provider token while it is under 40 minutes old, else a new one (stored). */
export async function providerToken(db: Db, config: ApnsConfig, now: Date): Promise<string> {
  const kept = await rpc<string | null>(db, 'apns_provider_token_get', { p_key_id: config.keyId, p_now: now.toISOString() });
  if (kept) return kept;
  const token = await signProviderToken(config, now);
  await rpc(db, 'apns_provider_token_put', { p_key_id: config.keyId, p_token: token, p_issued_at: now.toISOString() });
  return token;
}

export type ApnsResult =
  | { ok: true; environment: ApnsEnvironment }
  | {
    ok: false;
    environment: ApnsEnvironment;
    status: number;
    reason: string;
    /** The token is no longer valid: forget it. */
    gone: boolean;
  };

/** Apple's reasons that mean the token will never work again. */
const GONE = new Set(['BadDeviceToken', 'Unregistered', 'ExpiredToken', 'DeviceTokenNotForTopic']);

export type ApnsSend = (
  deviceToken: string,
  payload: unknown,
  options: { environment: ApnsEnvironment | null; priority?: 5 | 10 },
) => Promise<ApnsResult>;

/** Sends Live Activity pushes with fetch (HTTP/2, as APNs requires). */
export function apnsSender(fetcher: typeof fetch, config: ApnsConfig, token: () => Promise<string>): ApnsSend {
  async function once(environment: ApnsEnvironment, deviceToken: string, payload: unknown, priority: 5 | 10) {
    const response = await fetcher(`${APNS_HOSTS[environment]}/3/device/${deviceToken}`, {
      method: 'POST',
      headers: {
        authorization: `bearer ${await token()}`,
        'apns-push-type': 'liveactivity',
        'apns-topic': `${config.bundleId}.push-type.liveactivity`,
        'apns-priority': String(priority),
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      await response.body?.cancel();
      return { ok: true as const, environment };
    }
    let reason = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { reason?: string };
      if (body?.reason) reason = body.reason;
    } catch {
      // No JSON body: keep the status.
    }
    return {
      ok: false as const,
      environment,
      status: response.status,
      reason,
      gone: response.status === 410 || GONE.has(reason),
    };
  }

  return async (deviceToken, payload, { environment, priority = 10 }) => {
    const first = environment ?? config.defaultEnvironment;
    const result = await once(first, deviceToken, payload, priority);
    // A token never sent to may belong to the other environment.
    if (!result.ok && environment === null && result.reason === 'BadDeviceToken') {
      const other: ApnsEnvironment = first === 'sandbox' ? 'production' : 'sandbox';
      return await once(other, deviceToken, payload, priority);
    }
    return result;
  };
}
