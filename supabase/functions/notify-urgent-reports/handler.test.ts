import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import { type DueAlert, type Email, resendSender, sendUrgentReportEmails, toEmail } from './handler.ts';

function alert(n: number): DueAlert {
  return {
    alert_id: `a${n}`,
    kind: 'minor_report',
    report_id: `r${n}`,
    context: 'player',
    created_at: '2026-11-24T21:30:00+00:00',
    tournament_id: null,
    tournament_name: null,
    fixture_id: null,
    stage: null,
    match_id: null,
    short_sides: null,
  };
}

function tournamentAlert(n: number, shortSides: string[] = ['Lions FC']): DueAlert {
  return {
    alert_id: `t${n}`,
    kind: 'tournament_not_premium',
    report_id: null,
    context: null,
    created_at: '2026-12-08T16:00:00+00:00',
    tournament_id: `tour${n}`,
    tournament_name: 'Limassol Cup',
    fixture_id: `fix${n}`,
    stage: 'group',
    match_id: `match${n}`,
    short_sides: shortSides,
  };
}

/** A fake queue with the real rule: an emailed alert isn't due again. */
function setup(queue: DueAlert[]) {
  const fake = createDbFake();
  let waiting = [...queue];
  fake.respond('urgent_report_alerts_due', () => waiting);
  fake.respond('urgent_report_alert_emailed', (args: Record<string, unknown>) => {
    waiting = waiting.filter((a) => a.alert_id !== args.p_alert_id);
    return null;
  });
  return fake;
}

Deno.test('each urgent report is emailed to the founders once, even when the job runs again', async () => {
  const fake = setup([alert(1), alert(2)]);
  const sent: Email[] = [];
  const send = (email: Email) => {
    sent.push(email);
    return Promise.resolve();
  };

  const first = await sendUrgentReportEmails({ db: fake.db, sendEmail: send });
  const second = await sendUrgentReportEmails({ db: fake.db, sendEmail: send });

  deepStrictEqual(first, { due: 2, sent: 2, failed: 0 });
  deepStrictEqual(second, { due: 0, sent: 0, failed: 0 });
  strictEqual(sent.length, 2);
  deepStrictEqual(fake.callsTo('urgent_report_alert_emailed').map((c) => c.args), [
    { p_alert_id: 'a1' },
    { p_alert_id: 'a2' },
  ]);
});

Deno.test('a failed email stays due for the next run, and the others still go', async () => {
  const fake = setup([alert(1), alert(2)]);
  const send = (email: Email) =>
    email.text.includes('r1') ? Promise.reject(new Error('resend down')) : Promise.resolve();

  const summary = await sendUrgentReportEmails({ db: fake.db, sendEmail: send });

  deepStrictEqual(summary, { due: 2, sent: 1, failed: 1 });
  deepStrictEqual(fake.callsTo('urgent_report_alert_emailed').map((c) => c.args), [{ p_alert_id: 'a2' }]);
});

Deno.test('nothing due sends nothing', async () => {
  const fake = createDbFake();
  fake.respond('urgent_report_alerts_due', null);
  const summary = await sendUrgentReportEmails({ db: fake.db, sendEmail: () => Promise.reject(new Error('no')) });
  deepStrictEqual(summary, { due: 0, sent: 0, failed: 0 });
});

Deno.test('the email names the report and the time in Cyprus, and nothing about the players', () => {
  const email = toEmail(alert(7));
  strictEqual(email.subject, 'Urgent: report involving a minor');
  strictEqual(email.text.includes('r7'), true);
  strictEqual(email.text.includes('player'), true);
  // 21:30 UTC on 24 November is 23:30 in Cyprus.
  strictEqual(email.text.includes('24/11/2026, 23:30'), true);
});

Deno.test('one email per alert of each kind, each marked emailed once', async () => {
  const fake = setup([alert(1), tournamentAlert(2)]);
  const sent: Email[] = [];
  const send = (email: Email) => {
    sent.push(email);
    return Promise.resolve();
  };

  const first = await sendUrgentReportEmails({ db: fake.db, sendEmail: send });
  const second = await sendUrgentReportEmails({ db: fake.db, sendEmail: send });

  deepStrictEqual(first, { due: 2, sent: 2, failed: 0 });
  deepStrictEqual(second, { due: 0, sent: 0, failed: 0 });
  deepStrictEqual(sent.map((e) => e.subject), [
    'Urgent: report involving a minor',
    'Tournament: not enough Premium players at kickoff',
  ]);
  deepStrictEqual(sent[0], toEmail(alert(1)));
  deepStrictEqual(fake.callsTo('urgent_report_alert_emailed').map((c) => c.args), [
    { p_alert_id: 'a1' },
    { p_alert_id: 't2' },
  ]);
});

Deno.test('the tournament email names the tournament, fixture, match and short side, and asks for admin_set_result', () => {
  const email = toEmail(tournamentAlert(3));
  strictEqual(email.subject, 'Tournament: not enough Premium players at kickoff');
  strictEqual(
    email.text,
    [
      'A side was short of eligible Premium players at kickoff, so the tick left the result alone.',
      '',
      'Tournament: Limassol Cup (tour3)',
      'Fixture: fix3 (group)',
      'Match: match3',
      'Short of Premium players: Lions FC',
      // 16:00 UTC on 8 December is 18:00 in Cyprus.
      'When: 08/12/2026, 18:00 (Cyprus)',
      '',
      'A tournament admin must set the result with admin_set_result.',
    ].join('\n'),
  );
});

Deno.test('the tournament email names both sides when both were short', () => {
  const email = toEmail(tournamentAlert(4, ['Lions FC', 'Tigers FC']));
  strictEqual(email.text.includes('Short of Premium players: Lions FC, Tigers FC'), true);
});

// Deploy order (PR "For Panos"): the function goes out before the migration.
// The old urgent_report_alerts_due returns only minor reports, with no kind,
// so those keep being emailed during the gap.
Deno.test('an alert with no kind gets the minor report email and is marked', async () => {
  const { kind: _kind, ...noKind } = alert(5);
  const fake = setup([noKind as DueAlert]);
  const sent: Email[] = [];
  const summary = await sendUrgentReportEmails({
    db: fake.db,
    sendEmail: (email) => {
      sent.push(email);
      return Promise.resolve();
    },
  });

  deepStrictEqual(summary, { due: 1, sent: 1, failed: 0 });
  deepStrictEqual(sent, [toEmail(alert(5))]);
  deepStrictEqual(fake.callsTo('urgent_report_alert_emailed').map((c) => c.args), [{ p_alert_id: 'a5' }]);
});

Deno.test('an alert of an unknown kind is counted as failed and not marked emailed', async () => {
  const fake = setup([{ ...alert(6), kind: 'something_else' } as unknown as DueAlert]);
  const sent: Email[] = [];
  const summary = await sendUrgentReportEmails({
    db: fake.db,
    sendEmail: (email) => {
      sent.push(email);
      return Promise.resolve();
    },
  });

  deepStrictEqual(summary, { due: 1, sent: 0, failed: 1 });
  strictEqual(sent.length, 0);
  strictEqual(fake.callsTo('urgent_report_alert_emailed').length, 0);
});

Deno.test('resendSender posts to Resend with the key and every founder', async () => {
  const requests: { url: string; init: RequestInit }[] = [];
  const fakeFetch = (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), init: init! });
    return Promise.resolve(new Response('{"id":"e1"}', { status: 200 }));
  };
  const send = resendSender(fakeFetch as typeof fetch, 'key_123', 'Futty <alerts@futty.app>', 'a@x.test, b@x.test');
  await send({ subject: 'S', text: 'T' });

  strictEqual(requests.length, 1);
  strictEqual(requests[0].url, 'https://api.resend.com/emails');
  strictEqual((requests[0].init.headers as Record<string, string>).Authorization, 'Bearer key_123');
  deepStrictEqual(JSON.parse(requests[0].init.body as string), {
    from: 'Futty <alerts@futty.app>',
    to: ['a@x.test', 'b@x.test'],
    subject: 'S',
    text: 'T',
  });
});

Deno.test('resendSender sends the HTML version when an email has one', async () => {
  const bodies: Record<string, unknown>[] = [];
  const fakeFetch = (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(init!.body as string));
    return Promise.resolve(new Response('{"id":"e1"}', { status: 200 }));
  };
  const send = resendSender(fakeFetch as typeof fetch, 'key_123', 'Futty <no-reply@futty.app>', 'desk@x.test');
  await send({ subject: 'S', text: 'T', html: '<p>T</p>' });
  await send({ subject: 'S', text: 'T' });
  deepStrictEqual(bodies[0], { from: 'Futty <no-reply@futty.app>', to: ['desk@x.test'], subject: 'S', text: 'T', html: '<p>T</p>' });
  deepStrictEqual(bodies[1], { from: 'Futty <no-reply@futty.app>', to: ['desk@x.test'], subject: 'S', text: 'T' });
});

Deno.test('resendSender throws when Resend refuses, so the alert stays due', async () => {
  const fakeFetch = () => Promise.resolve(new Response('bad', { status: 422 }));
  const send = resendSender(fakeFetch as typeof fetch, 'key', 'from@x.test', 'a@x.test');
  await rejects(send({ subject: 'S', text: 'T' }), /resend_422/);
});
