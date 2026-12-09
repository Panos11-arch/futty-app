// N1: the venue dashboard's Insights. Every number comes from
// venue_weekly_kpis (supabase/migrations/20261206194053_pay_venue_weekly_report.sql),
// shown as it came; this file only picks the weeks, words and change pills.
// A week runs Monday to Sunday, Cyprus time (decision 2).
import { t } from '@/lib/i18n';
import { formatDate, greekDayLabel, tCount } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { addDays, cyprusToday, describeVenueError, weekdayIndex } from '@/lib/venue-today';

export type DayOccupancy = { day: string; booked_h: number; open_h: number; pct: number | null };
export type HourOccupancy = { isodow: number; hour: number; booked_h: number; open_h: number; pct: number | null };
export type PitchOccupancy = { pitch_id: string; name: string; booked_h: number; open_h: number; pct: number | null };
/** Decision 6 (Panos, 6 December): the fullest or emptiest open day; null when nothing was booked. */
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
    by_pitch: PitchOccupancy[];
    by_day: DayOccupancy[];
    by_hour: HourOccupancy[];
    busiest: DayPick;
    quietest: DayPick;
  };
  /** The all-time rating, as the venue page shows it; null below the minimum (N3). */
  rating: { average: number; count: number } | null;
};

/** N4b-6b: not_found reads as a venue screen's own (venueToday.screen);
 *  anything else as the dashboard's other refusals ("Something went wrong.
 *  Try again."). */
export function insightsError(message: string): string {
  return message.includes('not_found') ? t('venueToday.screen.notLinked') : describeVenueError('');
}

export async function fetchWeeklyKpis(venueId: string, weekStart: string): Promise<WeeklyKpis> {
  const { data, error } = await supabase.rpc('venue_weekly_kpis', { p_venue_id: venueId, p_week_start: weekStart });
  if (error || !data) throw new Error(insightsError(error?.message ?? ''));
  return data as WeeklyKpis;
}

/** The Monday of a Cyprus date's week. */
export function weekStartOf(day: string): string {
  return addDays(day, -weekdayIndex(day));
}

/** This week's Monday, then the n weeks before it, newest first. */
export function weekStarts(n: number, today: string = cyprusToday()): string[] {
  const monday = weekStartOf(today);
  return Array.from({ length: n + 1 }, (_, i) => addDays(monday, -7 * i));
}

/** The dashboard card: this week so far and last week. */
export async function fetchThisWeek(venueId: string, today?: string) {
  const [thisWeek, lastWeek] = weekStarts(1, today);
  const [now, before] = await Promise.all([fetchWeeklyKpis(venueId, thisWeek), fetchWeeklyKpis(venueId, lastWeek)]);
  return { now, before };
}

/** The Insights screen: the last 4 weeks that are over, newest first (the
 *  week before last week is the second). */
export async function fetchLastWeeks(venueId: string, today?: string): Promise<WeeklyKpis[]> {
  const [, ...weeks] = weekStarts(4, today);
  return Promise.all(weeks.map((w) => fetchWeeklyKpis(venueId, w)));
}

/** Nothing happened in these weeks: no booking, no money, no hour booked. */
export function isEmpty(weeks: WeeklyKpis[]): boolean {
  return weeks.every(
    (w) =>
      w.bookings.made === 0 &&
      w.bookings.played === 0 &&
      w.bookings.cancelled === 0 &&
      w.revenue_cents === 0 &&
      w.occupancy.booked_h === 0,
  );
}

// ---- Words -----------------------------------------------------------------------------

const dayNumber = (day: string) => Number(day.slice(8, 10));
const at = (day: string) => new Date(`${day}T00:00:00Z`);
/** "19 January", "19 Ιανουαρίου": Greek says the month after a day in the genitive. */
const dayAndMonth = (day: string) => formatDate(at(day), { timeZone: 'UTC', day: 'numeric', month: 'long' });
const monthOf = (day: string) => day.slice(0, 7);

/** "13 to 19 January", or "30 December to 5 January" across two months. */
export function weekLabel(weekStart: string, weekEnd: string): string {
  return monthOf(weekStart) === monthOf(weekEnd)
    ? t('venueMoney.insights.weekSameMonth', { fromDay: dayNumber(weekStart), toDate: dayAndMonth(weekEnd) })
    : t('venueMoney.insights.weekTwoMonths', { fromDate: dayAndMonth(weekStart), toDate: dayAndMonth(weekEnd) });
}

/** A Monday, so index 0 (Monday) to 6 (Sunday) can be named by formatDate. */
const A_MONDAY = '2024-01-01';
/** "Mon" to "Sun" for 0 (Monday) to 6: the day board's short names. Greek
 *  comes from formatDate (Anghelo, review of #426); English keeps its own
 *  list, word for word (lib/i18n/format.ts: Intl's English differs). */
export const shortDay = (index: number) =>
  greekDayLabel(addDays(A_MONDAY, index), { weekday: 'short' }) ?? t(`venueToday.days.${(index + 1) % 7}`);
/** "Monday" to "Sunday" for 0 (Monday) to 6; Greek from formatDate too (Dimitris, 9 December). */
const longDay = (index: number) =>
  greekDayLabel(addDays(A_MONDAY, index), { weekday: 'long' }) ?? t(`venueMoney.insights.days.${index}`);

export const percent = (pct: number | null) => (pct === null ? '–' : `${pct}%`);
export const euros = (cents: number) => formatEuros(cents);

/** "Friday" for a Cyprus date. */
export const dayName = (day: string) => longDay(weekdayIndex(day));

const pad = (n: number) => String(n).padStart(2, '0');
export const hourLabel = (hour: number) => `${pad(hour)}:00`;

/** One label for the "How full, by day" chart: each day and its % full. */
export function byDayLabel(days: DayOccupancy[]): string {
  const parts = days.map((d) => `${dayName(d.day)} ${d.pct === null ? t('venueMoney.insights.closed') : percent(d.pct)}`);
  return t('venueMoney.insights.byDaySpoken', { days: parts.join(', ') });
}

/** One label for the "By hour" grid: each open day, then each of its hours and its % full. */
export function byHourLabel(cells: HourOccupancy[]): string {
  if (cells.length === 0) return t('venueMoney.insights.byHourNone');
  const days = [...new Set(cells.map((c) => c.isodow))].sort((a, b) => a - b);
  const parts = days.map((isodow) => {
    const hours = cells
      .filter((c) => c.isodow === isodow)
      .sort((a, b) => a.hour - b.hour)
      .map((c) => `${hourLabel(c.hour)} ${percent(c.pct)}`);
    return `${longDay(isodow - 1)}: ${hours.join(', ')}`;
  });
  return t('venueMoney.insights.byHourSpoken', { days: parts.join('; ') });
}

// ---- Change pills (my call: counts as a difference, money as a percentage,
// how full in points; the week before with no money shows none) -------------

export type ChangeTone = 'positive' | 'danger' | 'neutral';
export type Change = { label: string; tone: ChangeTone } | null;
/** Which way is good: more bookings is good, more cancellations isn't. */
export type Better = 'up' | 'down' | 'either';

const signed = (n: number, unit = '') => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}${unit}`;

function tone(diff: number, better: Better): ChangeTone {
  if (diff === 0 || better === 'either') return 'neutral';
  return (diff > 0) === (better === 'up') ? 'positive' : 'danger';
}

export function countChange(now: number, before: number, better: Better = 'up'): Change {
  const diff = now - before;
  return { label: signed(diff), tone: tone(diff, better) };
}

export function moneyChange(now: number, before: number): Change {
  if (before <= 0) return null;
  const diff = Math.round(((now - before) * 100) / before);
  return { label: signed(diff, '%'), tone: tone(diff, 'up') };
}

export function pointsChange(now: number | null, before: number | null): Change {
  if (now === null || before === null) return null;
  const diff = now - before;
  return { label: t('venueMoney.insights.points', { value: signed(diff) }), tone: tone(diff, 'up') };
}

/** A change pill read aloud: "up 4", "down 7%", "up 3 points", "no change".
 *  Read from the pill's own label: its sign, its number, and whether it is
 *  a percentage or points (any other words after the number). */
export function spokenChange(change: Change): string {
  if (!change) return t('venueMoney.insights.notShown');
  const match = /^([+−]?)(\d+)(.*)$/.exec(change.label);
  if (!match || match[1] === '' || Number(match[2]) === 0) return t('venueMoney.insights.noChange');
  const [, sign, digits, unit] = match;
  const n = Number(digits);
  const value = unit === '%' ? `${n}%` : unit === '' ? String(n) : tCount('venueMoney.insights.pointsSpoken', n);
  return t(sign === '+' ? 'venueMoney.insights.up' : 'venueMoney.insights.down', { value });
}
