// Scheduled job (pg_cron + pg_net, every minute): the next game on the lock
// screen (S20B). See handler.ts. Authenticated by the cron secret, like
// notify-send-pushes.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { apnsConfigFromEnv, apnsSender, providerToken } from '../_shared/apns.ts';
import { dbFromSupabase } from '../_shared/db.ts';
import { runLiveActivityPushes } from './handler.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cronSecret = Deno.env.get('CRON_SECRET');
const config = apnsConfigFromEnv((name) => Deno.env.get(name));

Deno.serve(async (req) => {
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) {
    return new Response('Unauthorized', { status: 401 });
  }
  if (!config) {
    console.error('live-activity-pushes: the APNS_* secrets are not set');
    return new Response('not configured', { status: 503 });
  }
  const db = dbFromSupabase(createClient(supabaseUrl, serviceRoleKey));
  const now = new Date();
  // One provider token per run (kept in the database for 40 minutes).
  let token: Promise<string> | null = null;
  const send = apnsSender(fetch, config, () => (token ??= providerToken(db, config, now)));
  try {
    const summary = await runLiveActivityPushes({ db, send, now: () => now });
    return new Response(JSON.stringify(summary), { headers: { 'Content-Type': 'application/json' } });
  } catch (err) {
    console.error('live-activity-pushes failed:', err);
    return new Response('failed', { status: 500 });
  }
});

// DEPLOYMENT (Panos; staging first):
//
// 1. Secrets (Supabase → Edge Functions → Secrets, or `supabase secrets set`):
//      APNS_KEY_ID       the APNs key's 10-character Key ID
//      APNS_TEAM_ID      5Y987W9KDK
//      APNS_PRIVATE_KEY  the whole AuthKey_<KEY ID>.p8 file, BEGIN/END lines included:
//                          supabase secrets set APNS_PRIVATE_KEY="$(cat AuthKey_XXXXXXXXXX.p8)"
//      APNS_BUNDLE_ID    com.panosalepis.futtyapp (the app's, not the widget extension's)
//      APNS_ENVIRONMENT  sandbox on staging (development builds), production on production
//    It also uses the existing CRON_SECRET.
//
// 2. Deploy WITHOUT JWT verification (pg_net calls it with the cron secret):
//      supabase functions deploy live-activity-pushes --no-verify-jwt
//
// 3. Schedule it every minute:
//      select cron.schedule('live-activity-pushes', '* * * * *', $$
//        select net.http_post(
//          url := 'https://<project-ref>.supabase.co/functions/v1/live-activity-pushes',
//          headers := jsonb_build_object('x-cron-secret', '<CRON_SECRET>')
//        );
//      $$);
