// Scheduled job (pg_cron + pg_net, Monday mornings): emails each venue last
// week's numbers, once per venue and week. See handler.ts. Authenticated by
// the cron secret, like notify-founder-kpis, and sends through the same
// Resend account, to each venue's contact email.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { dbFromSupabase } from '../_shared/db.ts';
import { resendSender } from '../notify-urgent-reports/handler.ts';
import { sendVenueWeeklyReports } from './handler.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cronSecret = Deno.env.get('CRON_SECRET');
const resendApiKey = Deno.env.get('RESEND_API_KEY');
const fromEmail = Deno.env.get('VENUE_REPORT_FROM_EMAIL') ?? 'Futty <no-reply@futty.app>';

Deno.serve(async (req) => {
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) {
    return new Response('Unauthorized', { status: 401 });
  }
  if (!resendApiKey) {
    console.error('notify-venue-weekly-report: RESEND_API_KEY is not set');
    return new Response('not configured', { status: 500 });
  }
  const db = dbFromSupabase(createClient(supabaseUrl, serviceRoleKey));
  try {
    const summary = await sendVenueWeeklyReports({
      db,
      sendTo: (to, email) => resendSender(fetch, resendApiKey, fromEmail, to)(email),
    });
    return new Response(JSON.stringify(summary), {
      status: summary.result === 'done' && summary.failed > 0 ? 500 : 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('notify-venue-weekly-report failed:', err);
    return new Response('failed', { status: 500 });
  }
});

// DEPLOYMENT (Panos):
//
// 1. Apply the migration pay_venue_weekly_report. It uses the RESEND_API_KEY
//    and CRON_SECRET the other notify-* jobs use. Optional:
//    VENUE_REPORT_FROM_EMAIL (default "Futty <no-reply@futty.app>"; the
//    futty.app domain must be verified in Resend).
//
// 2. Deploy WITHOUT JWT verification (pg_net calls it with the cron secret):
//      supabase functions deploy notify-venue-weekly-report --no-verify-jwt
//
// 3. Schedule it hourly on Monday mornings (05:00-10:00 UTC = 07:00-12:00
//    Cyprus in winter, 08:00-13:00 in summer). Before 08:00 Cyprus a run
//    does nothing; the first run from 08:00 sends; the log makes the later
//    runs skip what was sent and retry what failed:
//      select cron.schedule('notify-venue-weekly-report', '0 5-10 * * 1', $$
//        select net.http_post(
//          url := 'https://<project-ref>.supabase.co/functions/v1/notify-venue-weekly-report',
//          headers := jsonb_build_object('x-cron-secret', '<CRON_SECRET>')
//        );
//      $$);
