// AdMob's reward callback for the G4b reward video. See handler.ts.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { dbFromSupabase } from '../_shared/db.ts';
import { handleRequest, KEYS_URL, type VerifierKey } from './handler.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Comma-separated: Futty's iOS and Android rewarded ad unit ids.
const adUnits = (Deno.env.get('ADMOB_REWARDED_AD_UNITS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

// Google's keys, kept for a day (they change rarely; an unknown key id fetches again).
const KEYS_TTL_MS = 24 * 60 * 60 * 1000;
let keysCache: { at: number; keys: VerifierKey[] } | null = null;

async function fetchKeys(force: boolean): Promise<VerifierKey[]> {
  if (!force && keysCache && Date.now() - keysCache.at < KEYS_TTL_MS) return keysCache.keys;
  const res = await fetch(KEYS_URL);
  if (!res.ok) return keysCache?.keys ?? [];
  const body = (await res.json()) as { keys?: VerifierKey[] };
  keysCache = { at: Date.now(), keys: body.keys ?? [] };
  return keysCache.keys;
}

Deno.serve((req) => {
  if (adUnits.length === 0) return new Response('Not configured', { status: 503 });
  const db = dbFromSupabase(createClient(supabaseUrl, serviceRoleKey));
  return handleRequest(req, db, { adUnits, fetchKeys });
});

// DEPLOYMENT (Panos, when the rewarded ad units exist):
//
// 1. In AdMob, create one rewarded ad unit per platform (reward: 1 "life"),
//    and on each, under Server-side verification, set the callback URL
//      https://<project-ref>.supabase.co/functions/v1/admob-reward
//
// 2. Secret: both unit ids, comma-separated:
//      supabase secrets set ADMOB_REWARDED_AD_UNITS=ca-app-pub-…/…,ca-app-pub-…/…
//
// 3. Deploy WITHOUT JWT verification (AdMob calls it; Google's signature is the check):
//      supabase functions deploy admob-reward --no-verify-jwt
