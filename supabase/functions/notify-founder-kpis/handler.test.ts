import { deepStrictEqual, match, ok, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import type { Email } from '../notify-urgent-reports/handler.ts';
import { type Kpis, reportedWeek, sendFounderKpis, toEmail } from './handler.ts';

function kpis(week: string, overrides: Partial<Kpis> = {}): Kpis {
  return {
    week_start: week,
    bookings: { made: 12, played: 10, cancelled_by_people: 2, cancelled_due: 3, cancelled_due_automatic: 1 },
    bookers: { recurring: 4, frequent: 6 },
    shares: { app: 40, cash: 10, guarantee_cash: 2, app_pct: 80 },
    venues_live: 3,
    venues: [
      { name: 'Arena One', open_h: 59, app_h: 3.5, counter_h: 2, training_h: 2, app_pct: 6 },
      { name: 'Pitch Park', open_h: 120, app_h: 30, counter_h: 10, training_h: 0, app_pct: 25 },
    ],
    ...overrides,
  };
}

const lastWeek = kpis('2030-01-07', {
  bookings: { made: 9, played: 10, cancelled_by_people: 3, cancelled_due: 1, cancelled_due_automatic: 0 },
  bookers: { recurring: 4, frequent: 5 },
  shares: { app: 30, cash: 10, guarantee_cash: 0, app_pct: 75 },
  venues_live: 3,
  venues: [{ name: 'Arena One', open_h: 84, app_h: 0, counter_h: 0, training_h: 0, app_pct: 0 }],
});

// Monday 14 January 2030, 08:00 in Cyprus (UTC+2).
const mondayMorning = new Date('2030-01-14T06:00:00Z');

/** A fake database with the real log rule: a week marked sent stays sent. */
function setup(log: Record<string, unknown> = {}) {
  const fake = createDbFake();
  const sent = { ...log };
  fake.respond('founder_kpis', (args: Record<string, unknown>) => (args.p_week_start === '2030-01-07' ? kpis('2030-01-07') : lastWeek));
  fake.respond('founder_kpis_sent', (args: Record<string, unknown>) => sent[args.p_week_start as string] ?? null);
  fake.respond('founder_kpis_mark_sent', (args: Record<string, unknown>) => {
    if (sent[args.p_week_start as string]) return false;
    sent[args.p_week_start as string] = args.p_kpis;
    return true;
  });
  return fake;
}

function collect() {
  const emails: Email[] = [];
  return {
    emails,
    send: (email: Email) => {
      emails.push(email);
      return Promise.resolve();
    },
  };
}

Deno.test('the reported week is the one that ended last night, on a Cyprus Monday only', () => {
  strictEqual(reportedWeek(mondayMorning), '2030-01-07');
  // Monday 00:30 in Cyprus is still Sunday in UTC.
  strictEqual(reportedWeek(new Date('2030-01-13T22:30:00Z')), '2030-01-07');
  // Sunday 23:30 in Cyprus.
  strictEqual(reportedWeek(new Date('2030-01-13T21:30:00Z')), null);
  strictEqual(reportedWeek(new Date('2030-01-15T06:00:00Z')), null);
  // Across a month and a year.
  strictEqual(reportedWeek(new Date('2030-03-04T06:00:00Z')), '2030-02-25');
  strictEqual(reportedWeek(new Date('2029-12-31T06:00:00Z')), '2029-12-24');
});

Deno.test('on Monday it emails last week once, and logs it', async () => {
  const fake = setup({ '2029-12-31': { venues_live: 2 } });
  const mail = collect();

  const first = await sendFounderKpis({ db: fake.db, sendEmail: mail.send, now: mondayMorning });
  const second = await sendFounderKpis({ db: fake.db, sendEmail: mail.send, now: mondayMorning });

  deepStrictEqual(first, { result: 'sent', week: '2030-01-07' });
  deepStrictEqual(second, { result: 'already_sent', week: '2030-01-07' });
  strictEqual(mail.emails.length, 1);
  deepStrictEqual(fake.callsTo('founder_kpis').map((c) => c.args), [
    { p_week_start: '2030-01-07' },
    { p_week_start: '2029-12-31' },
  ]);
  deepStrictEqual(fake.callsTo('founder_kpis_mark_sent').map((c) => c.args), [
    { p_week_start: '2030-01-07', p_kpis: kpis('2030-01-07') },
  ]);
});

Deno.test('on other days it does nothing', async () => {
  const fake = setup();
  const mail = collect();
  for (const day of ['2030-01-15', '2030-01-16', '2030-01-17', '2030-01-18', '2030-01-19', '2030-01-20']) {
    deepStrictEqual(await sendFounderKpis({ db: fake.db, sendEmail: mail.send, now: new Date(`${day}T06:00:00Z`) }), {
      result: 'not_monday',
    });
  }
  strictEqual(mail.emails.length, 0);
  strictEqual(fake.calls.length, 0);
});

Deno.test('a week already sent is not computed or sent again', async () => {
  const fake = setup({ '2030-01-07': { venues_live: 3 } });
  const mail = collect();
  deepStrictEqual(await sendFounderKpis({ db: fake.db, sendEmail: mail.send, now: mondayMorning }), {
    result: 'already_sent',
    week: '2030-01-07',
  });
  strictEqual(mail.emails.length, 0);
  strictEqual(fake.callsTo('founder_kpis').length, 0);
});

Deno.test('a failed email is not logged, so the next run tries again', async () => {
  const fake = setup();
  const failed = await sendFounderKpis({
    db: fake.db,
    sendEmail: () => Promise.reject(new Error('resend_500')),
    now: mondayMorning,
  });
  deepStrictEqual(failed, { result: 'failed', week: '2030-01-07' });
  strictEqual(fake.callsTo('founder_kpis_mark_sent').length, 0);

  const mail = collect();
  deepStrictEqual(await sendFounderKpis({ db: fake.db, sendEmail: mail.send, now: mondayMorning }), {
    result: 'sent',
    week: '2030-01-07',
  });
  strictEqual(mail.emails.length, 1);
});

Deno.test('the email: subject, one line per KPI, then the venue table', () => {
  const email = toEmail(kpis('2030-01-07'), lastWeek, 2);
  strictEqual(email.subject, 'Futty KPIs, week of 7 January 2030');
  strictEqual(
    email.text,
    [
      'Week of 7 January 2030, Monday to Sunday, Cyprus time.',
      '',
      'KPI                                         This week        Last week        Change',
      'Bookings made                               12               9                +3',
      'Games played                                10               10               0',
      'Cancelled by players or venues              2                3                -1',
      'Cancelled games due this week (any reason)  3 (1 automatic)  1 (0 automatic)  +2',
      'Recurring bookers                           4                4                0',
      'Bookers with 2+ bookings (4 weeks)          6                5                +1',
      'Paid in app                                 40               30               +10',
      'Cash ticked at venue                        10               10               0',
      "Cash covered by the booker's guarantee      2                0                +2",
      'Paid in app %                               80%              75%              +5 pts',
      'Venues live                                 3                2                +1',
      '',
      'Slots booked through Futty, pitch-hours',
      '',
      'Venue       Open h  App h  Walk-in/phone h  App %  Last week  Change',
      'Arena One   59.0    3.5    2.0              6%     0%         +6 pts',
      '  Training: 2 h',
      'Pitch Park  120.0   30.0   10.0             25%    –          –',
    ].join('\n'),
  );
});

Deno.test('the email shows – where there is nothing to compare', () => {
  const quiet = kpis('2030-01-07', {
    shares: { app: 0, cash: 0, guarantee_cash: 0, app_pct: null },
    venues: [{ name: 'Arena One', open_h: 0, app_h: 0, counter_h: 0, training_h: 2.5, app_pct: null }],
  });
  const text = toEmail(quiet, lastWeek, null).text;
  match(text, /\nPaid in app % {2,}– {2,}75% {2,}–\n/);
  match(text, /\nVenues live {2,}3 {2,}– {2,}–\n/);
  match(text, /\nArena One {2,}0\.0 {2,}0\.0 {2,}0\.0 {2,}– {2,}0% {2,}–\n {2}Training: 2\.5 h$/);
});

Deno.test('the email has no venues section when no venue is live', () => {
  const text = toEmail(kpis('2030-01-07', { venues_live: 0, venues: [] }), lastWeek, 2).text;
  ok(!text.includes('Slots booked through Futty'));
});

Deno.test('the email carries no personal data: no email address, id or phone number', () => {
  const text = toEmail(kpis('2030-01-07'), lastWeek, 2).text;
  ok(!text.includes('@'));
  ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(text));
  ok(!/\d{8,}/.test(text));
  ok(!text.includes('+357'));
});
