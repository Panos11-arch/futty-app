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
//
// N4c-2a: written in the venue's email language (decision 4, Panos,
// 8 December: set next to the contact email, Greek by default), returned by
// venue_weekly_reports_due. Every word comes from the email group of
// lib/i18n/en.json and el.json (_shared/email-words.ts, generated); money and
// dates as the app writes them (decisions A and B): "€6.45" / "6,45 €",
// "Monday 7 January" / «Δευτέρα 7 Ιανουαρίου». English is today's email,
// word for word.
import { CYPRUS_TIME_ZONE, cyprusToday } from '../_shared/cyprus-time.ts';
import { type Db, rpc } from '../_shared/db.ts';
import { dateParts, decimalFor, emailWords, type Language, weekdayWord } from '../_shared/email-text.ts';
import { formatEurosFor } from '../_shared/money-format.ts';
import { wordsLanguage } from '../_shared/notification-text.ts';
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

/** email_language: 'el' or 'en' (SQL's check); anything else is written in English. */
export type DueVenue = { venue_id: string; venue_name: string; email: string; email_language: string };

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

const signed = (n: number, unit = '') => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}${unit}`;

/** A count's change: the difference. */
export const countChange = (now: number, before: number) => signed(now - before);

/** Money's change: the percentage, whole; none when the week before had none. */
export function moneyChange(now: number, before: number): string {
  if (before <= 0) return NONE;
  return signed(Math.round(((now - before) * 100) / before), '%');
}

/** How full's change: the difference in points ("+3 pts" / "+3 μον."). */
export function pointsChange(now: number | null, before: number | null, language: Language = 'en'): string {
  if (now === null || before === null) return NONE;
  return emailWords(language, 'venueWeekly.points', { value: signed(now - before) });
}

const pct = (value: number | null) => (value === null ? NONE : `${value}%`);

/** Left-aligned columns, two spaces apart. */
function table(rows: string[][]): string[] {
  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => row[col].length)));
  return rows.map((row) => row.map((cell, col) => cell.padEnd(widths[col] + 2)).join('').trimEnd());
}

// ---- The email's layout (Panos, 7 December: sections with real columns) ----
//
// The same numbers in two forms: an HTML email with one table per section
// (Bookings, Money, How they booked, How full), which mail apps show, and
// the plain text version under it with the same sections, for apps that
// show text only. Inline styles only: mail apps drop <style> blocks.

/** A row of a four-column section: label, last week, week before, change. */
type Row = { label: string; now: string; then: string; change: string; sub?: boolean; strong?: boolean };

type Section = { title: string; rows: Row[] };

/** The column heads: last week, the week before, the change. */
type Heads = [string, string, string];

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const INK = '#111827';
const MUTED = '#6b7280';
const LINE = '#e5e7eb';

const cell = (content: string, align: 'left' | 'right' | 'center', extra = '') =>
  `<td align="${align}" style="padding:8px 0 8px ${align === 'left' ? '0' : '12px'};border-top:1px solid ${LINE};${extra}">${content}</td>`;

function htmlSection(section: Section, heads: Heads): string {
  // Fixed widths, so the columns line up from one section to the next.
  const head = ([[heads[0], '22%'], [heads[1], '24%'], [heads[2], '18%']] as const)
    .map(([h, w]) => `<th align="right" width="${w}" style="padding:0 0 6px 12px;font-weight:600;font-size:12px;color:${MUTED};white-space:nowrap">${escapeHtml(h)}</th>`)
    .join('');
  const rows = section.rows
    .map((r) => {
      const label = r.sub
        ? cell(escapeHtml(r.label), 'left', `padding-left:12px;color:${MUTED}`)
        : cell(escapeHtml(r.label), 'left', r.strong ? 'font-weight:600' : '');
      const num = (v: string, extra = '') =>
        cell(escapeHtml(v), 'right', `white-space:nowrap;font-variant-numeric:tabular-nums;${r.strong ? 'font-weight:600;' : ''}${extra}`);
      return `<tr>${label}${num(r.now)}${num(r.then, `color:${MUTED}`)}${num(r.change, `color:${MUTED}`)}</tr>`;
    })
    .join('');
  return (
    `<h2 style="margin:28px 0 8px;font-size:16px;color:${INK}">${escapeHtml(section.title)}</h2>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:15px;color:${INK}">` +
    `<tr><th></th>${head}</tr>${rows}</table>`
  );
}

function textSection(section: Section, heads: Heads): string[] {
  return [
    section.title,
    ...table([
      ['', ...heads],
      ...section.rows.map((r) => [`${r.sub ? '  ' : ''}${r.label}`, r.now, r.then, r.change]),
    ]),
  ];
}

export function toEmail(venueName: string, week: WeeklyKpis, before: WeeklyKpis, language: Language = 'en'): Email {
  const w = (key: string, params: Record<string, string | number> = {}) => emailWords(language, `venueWeekly.${key}`, params);
  const euros = (cents: number) => formatEurosFor(cents, language);
  const weekday = (day: string) => weekdayWord(day, language, 'short');
  const heads: Heads = [w('lastWeek'), w('weekBefore'), w('change')];
  const count = (label: string, now: number, then: number): Row => ({
    label,
    now: String(now),
    then: String(then),
    change: countChange(now, then),
  });
  const money = (label: string, now: number, then: number, sub = false): Row => ({
    label,
    now: euros(now),
    then: euros(then),
    change: moneyChange(now, then),
    sub,
    strong: !sub,
  });
  const o = week.occupancy;
  const s = week.revenue_sources;
  const b = before.revenue_sources;

  const sections: Section[] = [
    {
      title: w('sections.bookings'),
      rows: [
        count(w('rows.made'), week.bookings.made, before.bookings.made),
        count(w('rows.played'), week.bookings.played, before.bookings.played),
        count(w('rows.cancelled'), week.bookings.cancelled, before.bookings.cancelled),
        count(w('rows.noShows'), week.no_shows, before.no_shows),
      ],
    },
    {
      title: w('sections.money'),
      rows: [
        money(w('rows.total'), week.revenue_cents, before.revenue_cents),
        money(w('rows.appCard'), s.app_card, b.app_card, true),
        money(w('rows.appCash'), s.app_cash, b.app_cash, true),
        money(w('rows.walkIn'), s.walk_in, b.walk_in, true),
        money(w('rows.phone'), s.phone, b.phone, true),
      ],
    },
    {
      title: w('sections.howBooked'),
      rows: [
        count(w('rows.app'), week.app_bookings, before.app_bookings),
        count(w('rows.walkIn'), week.counter_bookings.walk_in, before.counter_bookings.walk_in),
        count(w('rows.phone'), week.counter_bookings.phone, before.counter_bookings.phone),
      ],
    },
    {
      title: w('sections.howFull'),
      rows: [
        {
          label: w('rows.wholeWeek'),
          now: pct(o.pct),
          then: pct(before.occupancy.pct),
          change: pointsChange(o.pct, before.occupancy.pct, language),
        },
      ],
    },
  ];

  const start = dateParts(week.week_start, language);
  const end = dateParts(week.week_end, language);
  const dates = w('dates', {
    startDate: start.date,
    startMonth: start.month,
    endDate: end.date,
    endMonth: end.month,
    year: end.year,
  });
  // Decision 6 (Panos, 6 December): left out when nothing was booked all week.
  const picks: [string, string][] = o.busiest && o.quietest
    ? [
      [w('busiest'), w('dayFull', { weekday: weekdayWord(o.busiest.day, language, 'long'), pct: o.busiest.pct })],
      [w('quietest'), w('dayFull', { weekday: weekdayWord(o.quietest.day, language, 'long'), pct: o.quietest.pct })],
    ]
    : [];
  // N3: shown only once the venue has enough ratings (venue_rating).
  const ratingParams = week.rating
    ? { average: decimalFor(week.rating.average, language), count: week.rating.count }
    : null;
  const rating = ratingParams ? w('ratingLine', ratingParams) : null;
  const footerText = [w('feesNote'), w('seeMore'), w('schedule'), w('stop')];
  const footer = footerText.map(escapeHtml);
  const title = w('title', { venue: venueName });

  // ---- Plain text ----
  const lines = [title, dates];
  for (const section of sections) lines.push('', ...textSection(section, heads));
  if (picks.length) lines.push('', ...table(picks));
  lines.push('', w('byDay'), ...table(o.by_day.map((d) => [weekday(d.day), pct(d.pct)])));
  if (rating) lines.push('', rating);
  lines.push('', footerText[0], footerText[1], '', footerText[2], footerText[3]);

  // ---- HTML ----
  const days = o.by_day;
  const byDay =
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:12px;font-size:14px;color:${INK}">` +
    `<tr>${days.map((d) => `<td align="center" style="padding:0 0 4px;font-size:12px;color:${MUTED}">${escapeHtml(weekday(d.day))}</td>`).join('')}</tr>` +
    `<tr>${days.map((d) => cell(pct(d.pct), 'center', 'padding-left:0;font-variant-numeric:tabular-nums')).join('')}</tr></table>`;
  const pickRows = picks
    .map(([label, value]) => `<tr>${cell(escapeHtml(label), 'left', `color:${MUTED};width:90px`)}${cell(escapeHtml(value), 'left', 'padding-left:12px')}</tr>`)
    .join('');
  const html = [
    `<div style="margin:0 auto;max-width:560px;padding:16px;font-family:${FONT};color:${INK};line-height:1.4">`,
    `<h1 style="margin:0 0 4px;font-size:22px">${escapeHtml(title)}</h1>`,
    `<p style="margin:0;color:${MUTED};font-size:14px">${escapeHtml(dates)}</p>`,
    ...sections.map((section) => htmlSection(section, heads)),
    pickRows
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:12px;font-size:15px">${pickRows}</table>`
      : '',
    byDay,
    ratingParams
      ? `<h2 style="margin:28px 0 8px;font-size:16px">${escapeHtml(w('rating'))}</h2><p style="margin:0;font-size:15px">${escapeHtml(w('ratingValue', ratingParams))}</p>`
      : '',
    `<p style="margin:32px 0 0;color:${MUTED};font-size:13px">${footer[0]}<br>${footer[1]}</p>`,
    `<p style="margin:12px 0 0;color:${MUTED};font-size:13px">${footer[2]}<br>${footer[3]}</p>`,
    '</div>',
  ].join('');

  const subject =
    o.pct === null
      ? w('subject', { venue: venueName, count: week.bookings.made })
      : w('subjectFull', { venue: venueName, count: week.bookings.made, pct: o.pct });
  return { subject, text: lines.join('\n'), html };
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
      await deps.sendTo(venue.email, toEmail(venue.venue_name, kpis, before, wordsLanguage(venue.email_language)));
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
