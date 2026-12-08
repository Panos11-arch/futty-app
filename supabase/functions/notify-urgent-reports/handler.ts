// Emails the founders the admin alerts that can't wait:
//   * minor_report: every report that involves a minor (A7,
//     docs/specs/05-product.md section 16), written by the
//     reports_alert_urgent trigger;
//   * tournament_not_premium: a tournament side short of eligible Premium
//     players at kickoff, written by competition_premium_tick
//     (match-record.md 1q item 7; Panos, 7 December).
//
// This job reads the ones not yet emailed with urgent_report_alerts_due,
// emails each one, and marks it with urgent_report_alert_emailed. A failed
// email is left due for the next run, never thrown: one failure doesn't stop
// the others. An alert with no kind is a minor_report: the SQL before
// match_premium_followups returned only those, so minor reports keep going
// out while this function is deployed ahead of the migration. An alert of
// any other kind this function doesn't know counts as failed and stays due.
//
// The minor report email carries the report id, where it was made and when,
// never a name, a date of birth or the reason: the founders read the report
// itself in the admin_reports view (Supabase dashboard), urgent first.
import { CYPRUS_TIME_ZONE } from '../_shared/cyprus-time.ts';
import { type Db, rpc } from '../_shared/db.ts';

export type DueAlert = {
  alert_id: string;
  kind: 'minor_report' | 'tournament_not_premium';
  created_at: string;
  // minor_report
  report_id: string | null;
  context: string | null;
  // tournament_not_premium
  tournament_id: string | null;
  tournament_name: string | null;
  fixture_id: string | null;
  stage: string | null;
  match_id: string | null;
  short_sides: string[] | null;
};

/** text is always sent; html, when given, is the formatted version mail apps
 *  show instead (the weekly venue report's tables). */
export type Email = { subject: string; text: string; html?: string };

export type SendEmail = (email: Email) => Promise<void>;

export type Deps = { db: Db; sendEmail: SendEmail };

const cyprusTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: CYPRUS_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** No kind is a minor report (the old SQL); throws for any other kind it
 *  doesn't know, so the alert stays due. */
export function toEmail(alert: DueAlert): Email {
  const kind: unknown = (alert as { kind?: unknown }).kind ?? 'minor_report';
  switch (kind) {
    case 'minor_report':
      return minorReportEmail(alert);
    case 'tournament_not_premium':
      return tournamentNotPremiumEmail(alert);
    default:
      throw new Error(`unknown alert kind: ${String(kind)}`);
  }
}

function tournamentNotPremiumEmail(alert: DueAlert): Email {
  return {
    subject: 'Tournament: not enough Premium players at kickoff',
    text: [
      'A side was short of eligible Premium players at kickoff, so the tick left the result alone.',
      '',
      `Tournament: ${alert.tournament_name} (${alert.tournament_id})`,
      `Fixture: ${alert.fixture_id} (${alert.stage})`,
      `Match: ${alert.match_id}`,
      `Short of Premium players: ${(alert.short_sides ?? []).join(', ')}`,
      `When: ${cyprusTime.format(new Date(alert.created_at))} (Cyprus)`,
      '',
      'A tournament admin must set the result with admin_set_result.',
    ].join('\n'),
  };
}

function minorReportEmail(alert: DueAlert): Email {
  return {
    subject: 'Urgent: report involving a minor',
    text: [
      'A report involving a minor needs looking at now.',
      '',
      `Report: ${alert.report_id}`,
      `Where: ${alert.context}`,
      `When: ${cyprusTime.format(new Date(alert.created_at))} (Cyprus)`,
      '',
      'Open public.admin_reports in the Supabase dashboard.',
    ].join('\n'),
  };
}

export async function sendUrgentReportEmails(deps: Deps) {
  const summary = { due: 0, sent: 0, failed: 0 };
  const due = (await rpc<DueAlert[] | null>(deps.db, 'urgent_report_alerts_due')) ?? [];
  summary.due = due.length;

  for (const alert of due) {
    try {
      await deps.sendEmail(toEmail(alert));
    } catch (err) {
      console.error('urgent alert email failed:', alert.alert_id, err);
      summary.failed += 1;
      continue;
    }
    summary.sent += 1;
    try {
      await rpc(deps.db, 'urgent_report_alert_emailed', { p_alert_id: alert.alert_id });
    } catch (err) {
      // Sent but not marked: the next run emails it again, which is the safe side.
      console.error('urgent_report_alert_emailed failed:', alert.alert_id, err);
    }
  }
  return summary;
}

/** Sends through Resend's REST API to every address in `to` (comma separated). */
export function resendSender(fetchFn: typeof fetch, apiKey: string, from: string, to: string): SendEmail {
  const recipients = to.split(',').map((a) => a.trim()).filter(Boolean);
  return async (email) => {
    const response = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: recipients,
        subject: email.subject,
        text: email.text,
        ...(email.html ? { html: email.html } : {}),
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`resend_${response.status}`);
    }
    await response.body?.cancel();
  };
}
