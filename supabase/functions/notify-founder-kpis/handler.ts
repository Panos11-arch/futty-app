// Emails the founders Futty's key numbers for the week that just ended
// (Founder KPIs). Called by a schedule on Monday mornings; on any other day
// in Cyprus it does nothing, and a week already in the log (founder_kpis_sent)
// is never sent again.
//
// Every number comes from founder_kpis (SQL); this file only lays them out.
// Aggregates only: no name, email, phone or id. The venue table names venues.
// Same email path and recipients as notify-urgent-reports.
import { cyprusToday } from '../_shared/cyprus-time.ts';
import { type Db, rpc } from '../_shared/db.ts';
import type { Email, SendEmail } from '../notify-urgent-reports/handler.ts';

export type VenueKpis = {
  name: string;
  open_h: number;
  app_h: number;
  counter_h: number;
  training_h: number;
  app_pct: number | null;
};

export type Kpis = {
  week_start: string;
  bookings: {
    made: number;
    played: number;
    cancelled_by_people: number;
    cancelled_due: number;
    cancelled_due_automatic: number;
  };
  bookers: { recurring: number; frequent: number };
  shares: { app: number; cash: number; guarantee_cash: number; app_pct: number | null };
  venues_live: number;
  venues: VenueKpis[];
};

export type Deps = { db: Db; sendEmail: SendEmail; now?: Date };

export type Summary =
  | { result: 'not_monday' }
  | { result: 'sent' | 'already_sent' | 'failed'; week: string };

const NONE = '–';

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** On a Monday in Cyprus, the Monday of the week that just ended; otherwise null. */
export function reportedWeek(now: Date): string | null {
  const today = cyprusToday(now);
  if (new Date(`${today}T00:00:00Z`).getUTCDay() !== 1) return null;
  return addDays(today, -7);
}

function longDate(day: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(`${day}T00:00:00Z`));
}

function change(now: number | null, before: number | null, unit = ''): string {
  if (now === null || before === null) return NONE;
  const diff = Math.round((now - before) * 10) / 10;
  return `${diff > 0 ? '+' : ''}${diff}${unit}`;
}

const pct = (value: number | null) => (value === null ? NONE : `${value}%`);
const hours = (value: number) => value.toFixed(1);

/** Left-aligned columns, two spaces apart. */
function table(rows: string[][]): string[] {
  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => row[col].length)));
  return rows.map((row) => row.map((cell, col) => cell.padEnd(widths[col] + 2)).join('').trimEnd());
}

export function toEmail(week: Kpis, before: Kpis, venuesLiveBefore: number | null): Email {
  const count = (label: string, now: number, then: number) => [label, String(now), String(then), change(now, then)];
  const b = week.bookings;
  const p = before.bookings;
  const due = (k: Kpis['bookings']) => `${k.cancelled_due} (${k.cancelled_due_automatic} automatic)`;

  const lines = [
    `Week of ${longDate(week.week_start)}, Monday to Sunday, Cyprus time.`,
    '',
    ...table([
      ['KPI', 'This week', 'Last week', 'Change'],
      count('Bookings made', b.made, p.made),
      count('Games played', b.played, p.played),
      count('Cancelled by players or venues', b.cancelled_by_people, p.cancelled_by_people),
      ['Cancelled games due this week (any reason)', due(b), due(p), change(b.cancelled_due, p.cancelled_due)],
      count('Recurring bookers', week.bookers.recurring, before.bookers.recurring),
      count('Bookers with 2+ bookings (4 weeks)', week.bookers.frequent, before.bookers.frequent),
      count('Paid in app', week.shares.app, before.shares.app),
      count('Cash ticked at venue', week.shares.cash, before.shares.cash),
      count("Cash covered by the booker's guarantee", week.shares.guarantee_cash, before.shares.guarantee_cash),
      [
        'Paid in app %',
        pct(week.shares.app_pct),
        pct(before.shares.app_pct),
        change(week.shares.app_pct, before.shares.app_pct, ' pts'),
      ],
      [
        'Venues live',
        String(week.venues_live),
        venuesLiveBefore === null ? NONE : String(venuesLiveBefore),
        change(week.venues_live, venuesLiveBefore),
      ],
    ]),
  ];

  if (week.venues.length > 0) {
    const rows = [['Venue', 'Open h', 'App h', 'Walk-in/phone h', 'App %', 'Last week', 'Change']];
    const training: Record<number, string> = {};
    for (const venue of week.venues) {
      const then = before.venues.find((v) => v.name === venue.name);
      rows.push([
        venue.name,
        hours(venue.open_h),
        hours(venue.app_h),
        hours(venue.counter_h),
        pct(venue.app_pct),
        then ? pct(then.app_pct) : NONE,
        then ? change(venue.app_pct, then.app_pct, ' pts') : NONE,
      ]);
      if (venue.training_h > 0) training[rows.length - 1] = `  Training: ${venue.training_h} h`;
    }
    lines.push('', 'Slots booked through Futty, pitch-hours', '');
    table(rows).forEach((line, i) => {
      lines.push(line);
      if (training[i]) lines.push(training[i]);
    });
  }

  return { subject: `Futty KPIs, week of ${longDate(week.week_start)}`, text: lines.join('\n') };
}

export async function sendFounderKpis(deps: Deps): Promise<Summary> {
  const week = reportedWeek(deps.now ?? new Date());
  if (!week) return { result: 'not_monday' };

  if ((await rpc<unknown>(deps.db, 'founder_kpis_sent', { p_week_start: week })) !== null) {
    return { result: 'already_sent', week };
  }

  const weekBefore = addDays(week, -7);
  const kpis = await rpc<Kpis>(deps.db, 'founder_kpis', { p_week_start: week });
  const before = await rpc<Kpis>(deps.db, 'founder_kpis', { p_week_start: weekBefore });
  // is_live has no history: last week's count is what was sent last week.
  const sentBefore = await rpc<Partial<Kpis> | null>(deps.db, 'founder_kpis_sent', { p_week_start: weekBefore });

  try {
    await deps.sendEmail(toEmail(kpis, before, sentBefore?.venues_live ?? null));
  } catch (err) {
    console.error('founder KPIs email failed:', week, err);
    return { result: 'failed', week };
  }
  try {
    await rpc(deps.db, 'founder_kpis_mark_sent', { p_week_start: week, p_kpis: kpis });
  } catch (err) {
    // Sent but not logged: the next run sends it again, the safe side.
    console.error('founder_kpis_mark_sent failed:', week, err);
  }
  return { result: 'sent', week };
}
