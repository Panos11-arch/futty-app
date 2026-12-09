import { deepStrictEqual, match, ok, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import type { Email } from '../notify-urgent-reports/handler.ts';
import {
  countChange,
  cyprusHour,
  type DueVenue,
  moneyChange,
  pointsChange,
  reportedWeek,
  sendVenueWeeklyReports,
  toEmail,
  type WeeklyKpis,
} from './handler.ts';

function byDay(week: string, pcts: (number | null)[]) {
  return pcts.map((pct, i) => {
    const d = new Date(`${week}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return { day: d.toISOString().slice(0, 10), booked_h: 1, open_h: pct === null ? 0 : 12, pct };
  });
}

function addDay(week: string, n: number) {
  const d = new Date(`${week}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function kpis(week: string, overrides: Partial<WeeklyKpis> = {}): WeeklyKpis {
  const end = new Date(`${week}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 6);
  return {
    week_start: week,
    week_end: end.toISOString().slice(0, 10),
    bookings: { made: 57, played: 52, cancelled: 5 },
    revenue_cents: 206000,
    revenue_sources: { app_card: 150000, app_cash: 6000, walk_in: 40000, phone: 10000 },
    app_bookings: 33,
    counter_bookings: { walk_in: 18, phone: 6 },
    no_shows: 5,
    occupancy: {
      booked_h: 52,
      open_h: 100,
      pct: 52,
      by_day: byDay(week, [41, 47, null, 61, 68, 54, 38]),
      busiest: { day: addDay(week, 4), pct: 68 },
      quietest: { day: addDay(week, 6), pct: 38 },
    },
    rating: { average: 4.6, count: 18 },
    ...overrides,
  };
}

const lastWeek = kpis('2030-01-07');
const weekBefore = kpis('2029-12-31', {
  bookings: { made: 53, played: 49, cancelled: 4 },
  revenue_cents: 193000,
  app_bookings: 28,
  counter_bookings: { walk_in: 20, phone: 5 },
  no_shows: 6,
  occupancy: {
    booked_h: 49,
    open_h: 100,
    pct: 49,
    by_day: byDay('2029-12-31', [40, 40, 40, 40, 40, 40, 40]),
    busiest: { day: '2029-12-31', pct: 40 },
    quietest: { day: '2029-12-31', pct: 40 },
  },
});

// Monday 14 January 2030, 08:00 in Cyprus (UTC+2).
const mondayEight = new Date('2030-01-14T06:00:00Z');

const ARENA: DueVenue = { venue_id: 'v-arena', venue_name: 'Demo Arena', email: 'desk@arena.example.com', email_language: 'en' };
const PARK: DueVenue = { venue_id: 'v-park', venue_name: 'Pitch Park', email: 'hello@park.example.com', email_language: 'en' };

/** A fake database with the real log rule: a claimed week stays claimed until released. */
function setup(due: DueVenue[] = [ARENA], claimed: string[] = []) {
  const fake = createDbFake();
  const log = new Set(claimed);
  fake.respond('venue_weekly_reports_due', () => due.filter((v) => !log.has(v.venue_id)));
  fake.respond('venue_report_claim', (args: Record<string, unknown>) => {
    const key = args.p_venue_id as string;
    if (log.has(key)) return false;
    log.add(key);
    return true;
  });
  fake.respond('venue_report_release', (args: Record<string, unknown>) => {
    log.delete(args.p_venue_id as string);
    return null;
  });
  fake.respond('venue_weekly_kpis_internal', (args: Record<string, unknown>) =>
    args.p_week_start === '2030-01-07' ? lastWeek : weekBefore
  );
  return { fake, log };
}

function collect(fail: string[] = []) {
  const sent: { to: string; email: Email }[] = [];
  return {
    sent,
    sendTo: (to: string, email: Email) => {
      if (fail.includes(to)) return Promise.reject(new Error('resend_500'));
      sent.push({ to, email });
      return Promise.resolve();
    },
  };
}

Deno.test('the reported week is the one that ended last night, on a Cyprus Monday only', () => {
  strictEqual(reportedWeek(mondayEight), '2030-01-07');
  // Monday 00:30 in Cyprus is still Sunday in UTC.
  strictEqual(reportedWeek(new Date('2030-01-13T22:30:00Z')), '2030-01-07');
  // Sunday 23:30 in Cyprus is not Monday.
  strictEqual(reportedWeek(new Date('2030-01-13T21:30:00Z')), null);
  strictEqual(reportedWeek(new Date('2030-01-15T06:00:00Z')), null);
});

Deno.test('the hour is read on the Cyprus clock, summer and winter', () => {
  strictEqual(cyprusHour(mondayEight), 8);
  strictEqual(cyprusHour(new Date('2030-01-14T05:59:00Z')), 7);
  // Summer: UTC+3.
  strictEqual(cyprusHour(new Date('2030-07-15T05:00:00Z')), 8);
});

Deno.test('not Monday in Cyprus: nothing is read or sent', async () => {
  const { fake } = setup();
  const mail = collect();
  const summary = await sendVenueWeeklyReports({ db: fake.db, sendTo: mail.sendTo, now: new Date('2030-01-15T06:00:00Z') });
  deepStrictEqual(summary, { result: 'not_monday' });
  strictEqual(fake.calls.length, 0);
  strictEqual(mail.sent.length, 0);
});

Deno.test('Monday before 08:00 in Cyprus: nothing yet', async () => {
  const { fake } = setup();
  const mail = collect();
  const summary = await sendVenueWeeklyReports({ db: fake.db, sendTo: mail.sendTo, now: new Date('2030-01-14T05:59:00Z') });
  deepStrictEqual(summary, { result: 'too_early' });
  strictEqual(fake.calls.length, 0);
  strictEqual(mail.sent.length, 0);
});

Deno.test('Monday 08:00: each due venue gets its own report, once', async () => {
  const { fake } = setup([ARENA, PARK]);
  const mail = collect();
  const summary = await sendVenueWeeklyReports({ db: fake.db, sendTo: mail.sendTo, now: mondayEight });
  deepStrictEqual(summary, { result: 'done', week: '2030-01-07', sent: 2, skipped: 0, failed: 0 });
  deepStrictEqual(mail.sent.map((s) => s.to), ['desk@arena.example.com', 'hello@park.example.com']);
  deepStrictEqual(fake.callsTo('venue_weekly_reports_due')[0].args, { p_week_start: '2030-01-07' });
  // Last week and the week before, for each venue.
  deepStrictEqual(
    fake.callsTo('venue_weekly_kpis_internal').map((c) => [c.args.p_venue_id, c.args.p_week_start]),
    [['v-arena', '2030-01-07'], ['v-arena', '2029-12-31'], ['v-park', '2030-01-07'], ['v-park', '2029-12-31']],
  );
  strictEqual(fake.callsTo('venue_report_release').length, 0);

  // A second run an hour later sends nothing again.
  const again = await sendVenueWeeklyReports({ db: fake.db, sendTo: mail.sendTo, now: new Date('2030-01-14T07:00:00Z') });
  deepStrictEqual(again, { result: 'done', week: '2030-01-07', sent: 0, skipped: 0, failed: 0 });
  strictEqual(mail.sent.length, 2);
});

Deno.test('a week already claimed by another run is skipped, never sent twice', async () => {
  const fake = createDbFake();
  fake.respond('venue_weekly_reports_due', [ARENA]);
  fake.respond('venue_report_claim', false);
  const mail = collect();
  const summary = await sendVenueWeeklyReports({ db: fake.db, sendTo: mail.sendTo, now: mondayEight });
  deepStrictEqual(summary, { result: 'done', week: '2030-01-07', sent: 0, skipped: 1, failed: 0 });
  strictEqual(mail.sent.length, 0);
  strictEqual(fake.callsTo('venue_weekly_kpis_internal').length, 0);
  strictEqual(fake.callsTo('venue_report_release').length, 0);
});

Deno.test('no email or the email turned off: not in the due list, so not sent', async () => {
  // venue_weekly_reports_due leaves them out (SQL test 7); the job sends only what it returns.
  const { fake } = setup([]);
  const mail = collect();
  const summary = await sendVenueWeeklyReports({ db: fake.db, sendTo: mail.sendTo, now: mondayEight });
  deepStrictEqual(summary, { result: 'done', week: '2030-01-07', sent: 0, skipped: 0, failed: 0 });
  strictEqual(fake.callsTo('venue_report_claim').length, 0);
  strictEqual(mail.sent.length, 0);
});

Deno.test('a failed send releases the claim; the others still go; the next run retries', async () => {
  const { fake, log } = setup([ARENA, PARK]);
  const failing = collect(['desk@arena.example.com']);
  const summary = await sendVenueWeeklyReports({ db: fake.db, sendTo: failing.sendTo, now: mondayEight });
  deepStrictEqual(summary, { result: 'done', week: '2030-01-07', sent: 1, skipped: 0, failed: 1 });
  deepStrictEqual(fake.callsTo('venue_report_release').map((c) => c.args), [
    { p_venue_id: 'v-arena', p_week_start: '2030-01-07' },
  ]);
  ok(!log.has('v-arena') && log.has('v-park'));

  const mail = collect();
  const retry = await sendVenueWeeklyReports({ db: fake.db, sendTo: mail.sendTo, now: new Date('2030-01-14T07:00:00Z') });
  deepStrictEqual(retry, { result: 'done', week: '2030-01-07', sent: 1, skipped: 0, failed: 0 });
  deepStrictEqual(mail.sent.map((s) => s.to), ['desk@arena.example.com']);
});

Deno.test('reading the numbers fails: the claim is released and nothing is sent', async () => {
  const { fake, log } = setup([ARENA]);
  fake.fail('venue_weekly_kpis_internal', 'not_a_monday');
  const mail = collect();
  const summary = await sendVenueWeeklyReports({ db: fake.db, sendTo: mail.sendTo, now: mondayEight });
  deepStrictEqual(summary, { result: 'done', week: '2030-01-07', sent: 0, skipped: 0, failed: 1 });
  strictEqual(mail.sent.length, 0);
  deepStrictEqual(fake.callsTo('venue_report_release').map((c) => c.args), [
    { p_venue_id: 'v-arena', p_week_start: '2030-01-07' },
  ]);
  ok(!log.has('v-arena'), 'due again next run');
});

Deno.test('a failed claim or release is counted, and the run goes on', async () => {
  const fake = createDbFake();
  fake.respond('venue_weekly_reports_due', [ARENA]);
  fake.fail('venue_report_claim', 'connection lost');
  const mail = collect();
  const summary = await sendVenueWeeklyReports({ db: fake.db, sendTo: mail.sendTo, now: mondayEight });
  deepStrictEqual(summary, { result: 'done', week: '2030-01-07', sent: 0, skipped: 0, failed: 1 });

  const { fake: fake2 } = setup([ARENA]);
  fake2.fail('venue_weekly_kpis_internal', 'boom');
  fake2.fail('venue_report_release', 'connection lost');
  const summary2 = await sendVenueWeeklyReports({ db: fake2.db, sendTo: mail.sendTo, now: mondayEight });
  deepStrictEqual(summary2, { result: 'done', week: '2030-01-07', sent: 0, skipped: 0, failed: 1 });
  strictEqual(mail.sent.length, 0);
});

Deno.test('the email holds every number', () => {
  const email = toEmail('Demo Arena', lastWeek, weekBefore);
  strictEqual(email.subject, 'Your week at Demo Arena: 57 bookings, 52% full');
  const text = email.text;
  match(text, /^Your week at Demo Arena$/m);
  match(text, /Monday 7 January to Sunday 13 January 2030, Cyprus time\./);
  match(text, /^Bookings made\s+57\s+53\s+\+4$/m);
  match(text, /^Played\s+52\s+49\s+\+3$/m);
  match(text, /^Cancelled\s+5\s+4\s+\+1$/m);
  match(text, /^Total\s+€2060\.00\s+€1930\.00\s+\+7%$/m);
  match(text, /^ {2}App card\s+€1500\.00/m);
  match(text, /^ {2}Walk-in\s+€400\.00/m);
  match(text, /^Booked in Futty\s+33\s+28\s+\+5$/m);
  match(text, /^Walk-in\s+18\s+20\s+−2$/m);
  match(text, /^Phone\s+6\s+5\s+\+1$/m);
  match(text, /^Whole week\s+52%\s+49%\s+\+3 pts$/m);
  match(text, /^No-shows\s+5\s+6\s+−1$/m);
  match(text, /^Rating: 4\.6 of 5 from 18 ratings$/m);
  // Decision 6: the busiest and quietest day, by how full.
  match(text, /^Busiest\s+Friday, 68% full$/m);
  match(text, /^Quietest\s+Sunday, 38% full$/m);
  match(text, /^Mon\s+41%$/m);
  match(text, /^Wed\s+–$/m);
  match(text, /Sent every Monday at 08:00, Cyprus time\./);
  match(text, /To stop these emails, turn off Weekly email in Venue dashboard, Insights\./);
  // Aggregates only.
  ok(!/@/.test(text), 'no email addresses');
});

Deno.test('the email is laid out in sections, in the text and in the HTML (Panos, 7 December)', () => {
  const email = toEmail('Demo Arena', lastWeek, weekBefore);
  // Text: each section has its heading and its own columns.
  const text = email.text;
  for (const title of ['Bookings', 'Money', 'How they booked', 'How full']) {
    match(text, new RegExp(`^${title}$`, 'm'));
  }
  ok(text.indexOf('\nMoney\n') < text.indexOf('\nTotal'), 'Total sits under Money');
  ok(text.indexOf('\nHow they booked\n') < text.indexOf('\nBooked in Futty'), 'Booked in Futty sits under How they booked');

  // HTML: one table per section, every number in a cell of its own.
  const html = email.html ?? '';
  ok(html.startsWith('<div'), 'an HTML version is sent');
  for (const title of ['Bookings', 'Money', 'How they booked', 'How full']) {
    match(html, new RegExp(`<h2[^>]*>${title}</h2>`));
  }
  strictEqual((html.match(/<table/g) ?? []).length, 6, 'four sections, the busiest and quietest, and the days');
  for (const value of ['57', '53', '+4', '€2060.00', '€1930.00', '+7%', '52%', '49%', '+3 pts', '−1']) {
    ok(html.includes(`>${value}</td>`), `${value} has its own cell`);
  }
  match(html, />Mon</);
  match(html, />41%</);
  match(html, /Friday, 68% full/);
  match(html, /4\.6 of 5 from 18 ratings/);
  match(html, /Sent every Monday at 08:00, Cyprus time\./);
  ok(!/@/.test(html), 'no email addresses');
});

Deno.test('the venue name is escaped in the HTML', () => {
  const email = toEmail('Tom & Jerry <Arena>', lastWeek, weekBefore);
  match(email.html ?? '', /Your week at Tom &amp; Jerry &lt;Arena&gt;/);
  ok(!(email.html ?? '').includes('<Arena>'));
  // The subject and the text are plain text: no escaping there.
  match(email.subject, /^Your week at Tom & Jerry <Arena>:/);
});

Deno.test('no rating before the venue has enough; no fullness without open hours', () => {
  const email = toEmail('Demo Arena', kpis('2030-01-07', {
    rating: null,
    occupancy: {
      booked_h: 0,
      open_h: 0,
      pct: null,
      by_day: byDay('2030-01-07', [null, null, null, null, null, null, null]),
      busiest: null,
      quietest: null,
    },
  }), weekBefore);
  ok(!/Rating/.test(email.text));
  ok(!/Rating/.test(email.html ?? ''));
  // No bookings all week: neither line.
  ok(!/Busiest|Quietest/.test(email.text));
  ok(!/Busiest|Quietest/.test(email.html ?? ''));
  strictEqual(email.subject, 'Your week at Demo Arena: 57 bookings');
  match(email.text, /^Whole week\s+–\s+49%\s+–$/m);
});

Deno.test('changes: counts as a difference, money as a percentage, how full in points', () => {
  strictEqual(countChange(5, 5), '0');
  strictEqual(countChange(3, 5), '−2');
  strictEqual(moneyChange(206000, 193000), '+7%');
  strictEqual(moneyChange(100, 0), '–');
  strictEqual(moneyChange(0, 100), '−100%');
  strictEqual(pointsChange(52, 49), '+3 pts');
  strictEqual(pointsChange(null, 49), '–');
});

// ---- N4c-2a: the email in the venue's language (decision 4, Panos, 8 December) ----

const NBSP = String.fromCharCode(0xa0);

Deno.test('English is today’s email, word for word, when asked for it', () => {
  deepStrictEqual(toEmail('Demo Arena', lastWeek, weekBefore, 'en'), toEmail('Demo Arena', lastWeek, weekBefore));
});

Deno.test('the email in Greek: words, money and dates as the app writes them', () => {
  const email = toEmail('Demo Arena', lastWeek, weekBefore, 'el');
  strictEqual(email.subject, 'Demo Arena: η εβδομάδα σου, 57 κρατήσεις, πληρότητα 52%');
  const text = email.text;
  match(text, /^Demo Arena: η εβδομάδα σου$/m);
  match(text, /^Δευτέρα 7 Ιανουαρίου έως Κυριακή 13 Ιανουαρίου 2030, ώρα Κύπρου\.$/m);
  for (const title of ['Κρατήσεις', 'Οικονομικά', 'Τρόπος κράτησης', 'Πληρότητα']) {
    match(text, new RegExp(`^${title}$`, 'm'));
  }
  match(text, /^\s+Προηγούμενη εβδομάδα\s+Πριν από αυτή\s+Αλλαγή$/m);
  match(text, /^Κρατήσεις που έγιναν\s+57\s+53\s+\+4$/m);
  match(text, /^Απουσίες\s+5\s+6\s+−1$/m);
  // Decision A: "2.060,00 €", a dot from 1.000 up and a non-breaking space before €.
  match(text, new RegExp(`^Σύνολο\\s+2\\.060,00${NBSP}€\\s+1\\.930,00${NBSP}€\\s+\\+7%$`, 'm'));
  match(text, new RegExp(`^ {2}Κάρτα μέσω εφαρμογής\\s+1\\.500,00${NBSP}€`, 'm'));
  match(text, new RegExp(`^ {2}Επί τόπου\\s+400,00${NBSP}€`, 'm'));
  match(text, /^Μέσω Futty\s+33\s+28\s+\+5$/m);
  match(text, /^Όλη η εβδομάδα\s+52%\s+49%\s+\+3 μον\.$/m);
  match(text, /^Πιο γεμάτη\s+Παρασκευή, πληρότητα 68%$/m);
  match(text, /^Πιο ήσυχη\s+Κυριακή, πληρότητα 38%$/m);
  match(text, /^Πληρότητα ανά ημέρα$/m);
  match(text, /^Δευ\s+41%$/m);
  match(text, /^Τετ\s+–$/m);
  match(text, /^Βαθμολογία: 4,6 από 5, με 18 βαθμολογίες$/m);
  match(text, /^Οικονομικά: οι χρεώσεις Futty και Stripe δεν είναι μέρος των εσόδων σου\.$/m);
  match(text, /^Δες περισσότερα στο Futty: «Διαχείριση γηπέδου» › «Στατιστικά»\.$/m);
  match(text, /^Στέλνεται κάθε Δευτέρα στις 08:00, ώρα Κύπρου\.$/m);
  match(text, /^Για να μη λαμβάνεις αυτά τα email, απενεργοποίησε το «Εβδομαδιαίο email» στη «Διαχείριση γηπέδου» › «Στατιστικά»\.$/m);
  // No English left in the words (the venue's name and Futty, Stripe are names).
  ok(!/\b(Last week|Bookings|Total|Monday|Cyprus|pts|full|Rating)\b/.test(text), text);

  const html = email.html ?? '';
  strictEqual((html.match(/<table/g) ?? []).length, 6, 'the same layout');
  match(html, /<h1[^>]*>Demo Arena: η εβδομάδα σου<\/h1>/);
  match(html, /<h2[^>]*>Οικονομικά<\/h2>/);
  ok(html.includes(`>2.060,00${NBSP}€</td>`), 'Greek money in its own cell');
  ok(html.includes('>+3 μον.</td>'));
  match(html, />Προηγούμενη εβδομάδα</);
  match(html, />Δευ</);
  match(html, /<h2[^>]*>Βαθμολογία<\/h2><p[^>]*>4,6 από 5, με 18 βαθμολογίες<\/p>/);
  match(html, /«Διαχείριση γηπέδου» › «Στατιστικά»/);
  ok(!/Last week|Monday|Cyprus time/.test(html), 'no English in the HTML');
});

Deno.test('Greek plurals: one booking, one rating; no fullness without open hours', () => {
  const quiet = kpis('2030-01-07', {
    bookings: { made: 1, played: 1, cancelled: 0 },
    rating: { average: 5, count: 1 },
    occupancy: {
      booked_h: 0,
      open_h: 0,
      pct: null,
      by_day: byDay('2030-01-07', [null, null, null, null, null, null, null]),
      busiest: null,
      quietest: null,
    },
  });
  const email = toEmail('Demo Arena', quiet, weekBefore, 'el');
  strictEqual(email.subject, 'Demo Arena: η εβδομάδα σου, 1 κράτηση');
  match(email.text, /^Βαθμολογία: 5 από 5, με 1 βαθμολογία$/m);
  match(email.text, /^Όλη η εβδομάδα\s+–\s+49%\s+–$/m);
  ok(!/Πιο γεμάτη|Πιο ήσυχη/.test(email.text));
});

Deno.test('each venue gets the email in its own language', async () => {
  const greek: DueVenue = { ...ARENA, email_language: 'el' };
  const english: DueVenue = { ...PARK, email_language: 'en' };
  const { fake } = setup([greek, english]);
  const mail = collect();
  await sendVenueWeeklyReports({ db: fake.db, sendTo: mail.sendTo, now: mondayEight });
  strictEqual(mail.sent[0].email.subject, 'Demo Arena: η εβδομάδα σου, 57 κρατήσεις, πληρότητα 52%');
  strictEqual(mail.sent[1].email.subject, 'Your week at Pitch Park: 57 bookings, 52% full');

  // An unknown language (never from SQL's check) falls back to English.
  const { fake: fake2 } = setup([{ ...ARENA, email_language: 'fr' }]);
  const mail2 = collect();
  await sendVenueWeeklyReports({ db: fake2.db, sendTo: mail2.sendTo, now: mondayEight });
  strictEqual(mail2.sent[0].email.subject, 'Your week at Demo Arena: 57 bookings, 52% full');
});
