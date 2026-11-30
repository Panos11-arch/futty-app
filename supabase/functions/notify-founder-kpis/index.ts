// Scheduled job (pg_cron + pg_net, Monday mornings): emails the founders last
// week's KPIs, once per week. See handler.ts. Authenticated by the cron
// secret, like notify-urgent-reports, and sends through the same Resend
// account to the same FOUNDERS_EMAIL.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { dbFromSupabase } from '../_shared/db.ts';
import { resendSender } from '../notify-urgent-reports/handler.ts';
import { sendFounderKpis } from './handler.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cronSecret = Deno.env.get('CRON_SECRET');
const resendApiKey = Deno.env.get('RESEND_API_KEY');
const foundersEmail = Deno.env.get('FOUNDERS_EMAIL');
const fromEmail = Deno.env.get('ALERTS_FROM_EMAIL') ?? 'Futty <alerts@futty.app>';

Deno.serve(async (req) => {
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) {
    return new Response('Unauthorized', { status: 401 });
  }
  if (!resendApiKey || !foundersEmail) {
    console.error('notify-founder-kpis: RESEND_API_KEY or FOUNDERS_EMAIL is not set');
    return new Response('not configured', { status: 500 });
  }
  const db = dbFromSupabase(createClient(supabaseUrl, serviceRoleKey));
  try {
    const summary = await sendFounderKpis({
      db,
      sendEmail: resendSender(fetch, resendApiKey, fromEmail, foundersEmail),
    });
    return new Response(JSON.stringify(summary), {
      status: summary.result === 'failed' ? 500 : 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('notify-founder-kpis failed:', err);
    return new Response('failed', { status: 500 });
  }
});

// DEPLOYMENT (Panos):
//
// 1. Apply the migration pay_founder_kpis. No new secret: it uses the
//    RESEND_API_KEY, FOUNDERS_EMAIL, ALERTS_FROM_EMAIL and CRON_SECRET that
//    notify-urgent-reports already uses.
//
// 2. Deploy WITHOUT JWT verification (pg_net calls it with the cron secret):
//      supabase functions deploy notify-founder-kpis --no-verify-jwt
//
// 3. Schedule it hourly on Monday mornings (05:00-10:00 UTC = 07:00-12:00
//    Cyprus in winter, 08:00-13:00 in summer). The first run sends; the log
//    makes the others do nothing, and they retry if the first one failed:
//      select cron.schedule('notify-founder-kpis', '0 5-10 * * 1', $$
//        select net.http_post(
//          url := 'https://<project-ref>.supabase.co/functions/v1/notify-founder-kpis',
//          headers := jsonb_build_object('x-cron-secret', '<CRON_SECRET>')
//        );
//      $$);
