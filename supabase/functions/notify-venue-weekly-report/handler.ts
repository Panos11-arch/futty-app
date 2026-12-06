// N1: emails each venue last week's numbers, every Monday at 08:00 Cyprus
// time (decision 2), to the venue's contact email from Venue > Contact only
// (decision 1). Called by a schedule on Monday mornings; on any other day in
// Cyprus, and before 08:00 on a Monday, it does nothing.
//
// Who is due comes from venue_weekly_reports_due: live, not the demo venue,
// with a contact email and the weekly email on (decision 5), not sent yet.
// Each venue's week is claimed in venue_reports_sent before anything else
// and released again on any error after that (reading the numbers or
// sending), so a week is never sent twice and a failure is tried again on
// the next run.
//
// Every number comes from venue_weekly_kpis_internal (SQL); this file only
// lays them out. Aggregates only: no player names, emails or phones.
import { CYPRUS_TIME_ZONE, cyprusToday } from '../_shared/cyprus-time.ts';
import { type Db, rpc } from '../_shared/db.ts';
import { euros } from '../_shared/rules.ts';
import type { Email } from '../notify-urgent-reports/handler.ts';

export type DayOccupancy = { day: string; booked_h: number; open_h: number; pct: number | null };
/** Decision 6: the fullest or emptiest open day; null without booked hours. */
export type DayPick = { day: string; pct: number } | null;

export type WeeklyKpis = {
  week_start: string;
  week_end: string;
  bookings: { made: number; played: number; cancelled: number };
  revenue_cents: number;
  revenue_sources: { app_card: number; app_cash: number; walk_in: number; phone: number };
  app_bookings: number;
  counter_bookings: { walk_in: number; phone: number };
  no_shows: number;
  occupancy: {
    booked_h: number;
    open_h: number;
    pct: number | null;
    by_day: DayOccupancy[];
    busiest: DayPick;
    quietest: DayPick;
  };
  rating: { average: number; count: number } | null;
};

export type DueVenue = { venue_id: string; venue_name: string; email: string };

export type SendTo = (to: string, email: Email) => Promise<void>;

export type Deps = { db: Db; sendTo: SendTo; now?: Date };

export type Summary =
  | { result: 'not_monday' | 'too_early' }
  | { result: 'done'; week: string; sent: number; skipped: number; failed: number };

/** Sent from 08:00 on Monday, Cyprus time (decision 2). */
export const SEND_FROM_HOUR = 8;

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

/** The hour (0-23) on the clock in Cyprus. */
export function cyprusHour(now: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: CYPRUS_TIME_ZONE, hour: '2-digit', hourCycle: 'h23' }).format(now),
  );
}

const dayMonth = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(new Date(`${day}T00:00:00Z`));
const longDate = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(`${day}T00:00:00Z`),
  );
const weekday = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' }).format(new Date(`${day}T00:00:00Z`));
const longWeekday = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' }).format(new Date(`${day}T00:00:00Z`));

const signed = (n: number, unit = '') => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}${unit}`;

/** A count's change: the difference. */
export const countChange = (now: number, before: number) => signed(now - before);

/** Money's change: the percentage, whole; none when the week before had none. */
export function moneyChange(now: number, before: number): string {
  if (before <= 0) return NONE;
  return signed(Math.round(((now - before) * 100) / before), '%');
}

/** How full's change: the difference in points. */
export function pointsChange(now: number | null, before: number | null): string {
  if (now === null || before === null) return NONE;
  return signed(now - before, ' pts');
}

const pct = (value: number | null) => (value === null ? NONE : `${value}%`);

/** Left-aligned columns, two spaces apart. */
function table(rows: string[][]): string[] {
  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => row[col].length)));
  return rows.map((row) => row.map((cell, col) => cell.padEnd(widths[col] + 2)).join('').trimEnd());
}

export function toEmail(venueName: string, week: WeeklyKpis, before: WeeklyKpis): Email {
  const count = (label: string, now: number, then: number) => [label, String(now), String(then), countChange(now, then)];
  const money = (label: string, now: number, then: number) => [label, euros(now), euros(then), moneyChange(now, then)];
  const o = week.occupancy;

  const lines = [
    `Your week at ${venueName}`,
    `Monday ${dayMonth(week.week_start)} to Sunday ${longDate(week.week_end)}, Cyprus time.`,
    '',
    ...table([
      ['', 'Last week', 'Week before', 'Change'],
      count('Bookings made', week.bookings.made, before.bookings.made),
      count('Played', week.bookings.played, before.bookings.played),
      count('Cancelled', week.bookings.cancelled, before.bookings.cancelled),
      money('Money: Total', week.revenue_cents, before.revenue_cents),
      money('  App card', week.revenue_sources.app_card, before.revenue_sources.app_card),
      money('  App cash', week.revenue_sources.app_cash, before.revenue_sources.app_cash),
      money('  Walk-in', week.revenue_sources.walk_in, before.revenue_sources.walk_in),
      money('  Phone', week.revenue_sources.phone, before.revenue_sources.phone),
      count('Booked in Futty', week.app_bookings, before.app_bookings),
      count('Walk-in', week.counter_bookings.walk_in, before.counter_bookings.walk_in),
      count('Phone', week.counter_bookings.phone, before.counter_bookings.phone),
      ['How full', pct(o.pct), pct(before.occupancy.pct), pointsChange(o.pct, before.occupancy.pct)],
      count('No-shows', week.no_shows, before.no_shows),
    ]),
  ];

  // N3: shown only once the venue has enough ratings (venue_rating).
  if (week.rating) {
    lines.push('', `Rating: ${week.rating.average} of 5 from ${week.rating.count} ratings`);
  }

  // Decision 6 (Panos, 6 December): left out when nothing was booked all week.
  if (o.busiest && o.quietest) {
    lines.push(
      '',
      ...table([
        ['Busiest', `${longWeekday(o.busiest.day)}, ${o.busiest.pct}% full`],
        ['Quietest', `${longWeekday(o.quietest.day)}, ${o.quietest.pct}% full`],
      ]),
    );
  }

  lines.push(
    '',
    'How full, by day',
    ...table(o.by_day.map((d) => [weekday(d.day), pct(d.pct)])),
    '',
    'Money: Futty and Stripe fees are not part of your revenue.',
    'See more in Futty: Venue dashboard, Insights.',
    '',
    'Sent every Monday at 08:00, Cyprus time.',
    'To stop these emails, turn off Weekly email in Venue dashboard, Insights.',
  );

  const subject =
    o.pct === null
      ? `Your week at ${venueName}: ${week.bookings.made} bookings`
      : `Your week at ${venueName}: ${week.bookings.made} bookings, ${o.pct}% full`;
  return { subject, text: lines.join('\n') };
}

export async function sendVenueWeeklyReports(deps: Deps): Promise<Summary> {
  const now = deps.now ?? new Date();
  const week = reportedWeek(now);
  if (!week) return { result: 'not_monday' };
  if (cyprusHour(now) < SEND_FROM_HOUR) return { result: 'too_early' };

  const due = await rpc<DueVenue[]>(deps.db, 'venue_weekly_reports_due', { p_week_start: week });
  const summary = { result: 'done' as const, week, sent: 0, skipped: 0, failed: 0 };

  for (const venue of due ?? []) {
    const key = { p_venue_id: venue.venue_id, p_week_start: week };
    let claimed: boolean;
    try {
      claimed = await rpc<boolean>(deps.db, 'venue_report_claim', key);
    } catch (err) {
      console.error('notify-venue-weekly-report: claim failed', venue.venue_id, err);
      summary.failed += 1;
      continue;
    }
    if (!claimed) {
      // Another run took it: never sent twice.
      summary.skipped += 1;
      continue;
    }
    try {
      const kpis = await rpc<WeeklyKpis>(deps.db, 'venue_weekly_kpis_internal', key);
      const before = await rpc<WeeklyKpis>(deps.db, 'venue_weekly_kpis_internal', {
        p_venue_id: venue.venue_id,
        p_week_start: addDays(week, -7),
      });
      await deps.sendTo(venue.email, toEmail(venue.venue_name, kpis, before));
      summary.sent += 1;
    } catch (err) {
      // Not sent: give the week back so the next run tries again.
      console.error('notify-venue-weekly-report: not sent', venue.venue_id, err);
      summary.failed += 1;
      try {
        await rpc(deps.db, 'venue_report_release', key);
      } catch (releaseErr) {
        console.error('notify-venue-weekly-report: release failed', venue.venue_id, releaseErr);
      }
    }
  }
  return summary;
}
