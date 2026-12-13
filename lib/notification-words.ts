// N4c-1a: a notification's words in the app's language.
//
// A converted writer stores the notification's type and values with the
// marker "words": "values" in data, and still stores today's English in
// title and body (option (b), for app builds already on phones). With the
// marker, the inbox builds the words from push.<type> in lib/i18n (the same
// words the server's pushes use: supabase/functions/_shared/notification-text.ts,
// checked by tests/notification-words/cross-check.test.ts). Without it, or
// when the type or variant has no words, the stored text is shown (decision 12).
//
// Values: a name ending in _cents is integer cents, shown as euros under the
// name without _cents (amount_cents → {amount}); "day" or a name ending in
// _day is a Cyprus date (YYYY-MM-DD), shown as "Sat 5 Dec" / "Σάβ 5 Δεκ";
// anything else as it is, and a null as nothing.
// N4c-1b: a name ending in _code is a code, shown under the name without
// _code as the word push.codes.<name>.<code>, or as the code itself when it
// has no word; a name ending in _weekday is a Cyprus date shown as its short
// weekday ("Sat" / "Σάβ"). Words with a title and no body (futty_games)
// give an empty body, as the writer stores it.
// N4c-1c: a name ending in _clause is a code for a part of a sentence, shown
// under the name without _clause as push.clauses.<name>.<code>, with its
// plural chosen by <name>_count ({count}); a null clause is nothing, and a
// clause with no word is the code itself. A name ending in _tenths is an
// integer number of tenths, shown under the name without _tenths with one
// decimal and the language's separator (75 → "7.5" / "7,5").
// N4c-1d: three more Cyprus date styles (YYYY-MM-DD), each word for word as
// to_char writes it in English, never padded in Greek: _fullday is
// 'FMDay DD Mon' ("Saturday 05 Dec" / «Σάββατο 5 Δεκ»), _padday is
// 'Dy DD Mon' ("Sat 05 Dec" / «Σάβ 5 Δεκ»), _longdate is 'FMDay FMDD FMMonth'
// ("Saturday 5 December" / «Σάββατο 5 Δεκεμβρίου»); the day number of the
// first two has push.dates.day_digits digits (2 in English, 1 in Greek). A name ending in
// _minutes is a duration, shown under the name without _minutes as
// rule_duration_words writes it (120 → "2 hours", 90 → "90 minutes").
// N4c-FMT: a game format is shown as {format} through push.formats, exactly
// as gameFormatLabel shows ui.formats ('5-a-side', '5' or 5 → "5-a-side" /
// «5x5», anything else as stored), only for the types in FORMAT_VALUE and only
// from the value name their writer stores. push.formats, not ui.formats, so the
// server (which has only the push group) builds the same words.
// N4c-1e: a clause's words may hold the notification's other values
// (outcome_clause: 'refund_card' with card_cents → "You get {card} back to
// your card."): clauses are built last, from every other value.
// Android bug hunt 12 Dec (bug 11): a name ending in _clock is an instant,
// shown under the name without _clock as HH:MM in Cyprus time, or for an EFEK
// notification (efek: true) in UK time with "UK time" / «ώρα Αγγλίας»
// (time_clock → {time}), through lib/calendar/event-time.ts. Read after the
// plain values, so it wins over the time old app builds read.
import { formatEventTime } from '@/lib/calendar/event-time';
import { i18n, t } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';

type Stored = { type: string; title: string; body: string; data: Record<string, unknown> | null };
export type NotificationText = { title: string; body: string };

/** The value that chooses a plural word ({count}), per type. */
export const PLURAL_COUNT: Record<string, string> = {
  competition_not_premium: 'players_needed',
  match_score_mismatch: 'tries_left',
  la_rouleta_needs_teams: 'teams_needed',
  saved_search_match: 'minutes',
  top_up_charged: 'players_joined',
  cancellation_fee_failed: 'players',
  venue_player_requested: 'players', // N4c-1f
};

/** N4c-FMT: the value that holds a game format ({format}), per type, as its writer names it. */
export const FORMAT_VALUE: Record<string, string> = {
  squad_post: 'format_code',
  team_of_the_week: 'format_code',
  premium_offers: 'format_code',
  saved_search_match: 'format',
  match_payment_due: 'format',
  venue_new_booking: 'format', // N4c-1f
  venue_booking_cancelled: 'format', // N4c-1f
};

/** Spec 13 moving bookings (13 December): the values a type's words can't do
 *  without. A row missing one (null too) shows its stored text, so a writer
 *  that stores other value names never shows half a sentence. A name ending in
 *  _cents must be integer cents. The same in supabase/functions/_shared/notification-text.ts. */
export const REQUIRED_VALUES: Record<string, string[]> = {
  booking_moved: ['game_padday', 'time', 'pitches'],
  booking_move_pay_difference: ['amount_cents', 'pay_by_time'],
};

/** Whether data has every value its type's words need. */
function hasRequiredValues(type: string, data: Record<string, unknown>): boolean {
  return (REQUIRED_VALUES[type] ?? []).every((name) =>
    name.endsWith('_cents') ? Number.isInteger(data[name]) : data[name] !== null && data[name] !== undefined,
  );
}

/** The game formats with words, as gameFormatLabel has them. */
const FORMAT_SIZES = new Set(['5', '6', '7', '9', '11']);
const FORMAT = /^(\d+)(?:-a-side)?$/;

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const PUSH = 'push';

const pushKey = (...parts: string[]) => [PUSH, ...parts].join('.');

export function hasValueWords(data: Record<string, unknown> | null | undefined): boolean {
  return !!data && data.words === 'values';
}

/** A short weekday from the shared helper (12 December), as every screen's:
 *  "Sat" / «Σάβ» for the weekday of a Cyprus date read at noon UTC. */
function shortWeekday(year: number, month: number, date: number): string {
  return formatDate(new Date(Date.UTC(year, month - 1, date, 12)), { timeZone: 'UTC', weekday: 'short' });
}

/** "Sat 5 Dec" / "Σάβ 5 Δεκ" for a Cyprus date; anything else as it is. */
function formatDay(value: string): string {
  const match = DAY.exec(value);
  if (!match) return value;
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // The date is already Cyprus's: read at noon UTC, only its weekday is needed.
  return t(pushKey('dates', 'day'), {
    weekday: shortWeekday(year, month, date),
    date: String(date),
    month: t(pushKey('dates', 'months', MONTHS[month - 1])),
  });
}

type DateStyle = 'fullday' | 'padday' | 'longdate';

/** N4c-1d: a Cyprus date in one of the to_char styles; anything else as it is. */
function formatDateStyle(value: string, style: DateStyle): string {
  const match = DAY.exec(value);
  if (!match) return value;
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const weekday = new Date(Date.UTC(year, month - 1, date, 12)).getUTCDay();
  const weekdays = style === 'padday' ? 'weekdays' : 'weekdays_long';
  const months = style === 'longdate' ? 'months_long' : 'months';
  return t(pushKey('dates', style), {
    weekday: style === 'padday' ? shortWeekday(year, month, date) : t(pushKey('dates', weekdays, WEEKDAYS[weekday])),
    date: style === 'longdate' ? String(date) : String(date).padStart(Number(t(pushKey('dates', 'day_digits'))), '0'),
    month: t(pushKey('dates', months, MONTHS[month - 1])),
  });
}

/** N4c-1d: minutes as rule_duration_words writes them ("2 hours", "90 minutes"); anything else as it is. */
function formatDuration(value: unknown): string {
  if (!Number.isInteger(value)) return String(value ?? '');
  const minutes = value as number;
  if (minutes > 0 && minutes % 60 === 0) return t(pushKey('durations', 'hours'), { count: minutes / 60 });
  return t(pushKey('durations', 'minutes'), { count: minutes });
}

/** "Sat" / "Σάβ" for a Cyprus date; anything else as it is. */
function formatWeekday(value: string): string {
  const match = DAY.exec(value);
  if (!match) return value;
  return shortWeekday(Number(match[1]), Number(match[2]), Number(match[3]));
}

/** N4c-FMT: "5-a-side" / «5x5» from '5-a-side', '5' or 5; anything else as stored, a null as nothing. */
function formatWord(value: unknown): string {
  if (value === null || value === undefined) return '';
  const size = FORMAT.exec(String(value))?.[1];
  return size && FORMAT_SIZES.has(size) ? t(pushKey('formats', size)) : String(value);
}

/** A code's word in the app's language, or the code itself when it has none. */
function codeWord(name: string, value: unknown): string {
  if (value === null || value === undefined) return '';
  const key = pushKey('codes', name, String(value));
  return i18n.exists(key) ? t(key) : String(value);
}

/** A clause's words, its plural chosen by <name>_count; the code itself when it has none.
 *  N4c-1e: the clause's {placeholders} are the notification's other values ({amount}). */
function clauseWord(name: string, value: unknown, data: Record<string, unknown>, params: Record<string, string>): string {
  if (value === null || value === undefined) return '';
  const key = pushKey('clauses', name, String(value));
  if (!i18n.exists(key) && !i18n.exists([key, 'other'].join('_'))) return String(value);
  const count = data[`${name}_count`];
  return count === null || count === undefined ? t(key, params) : t(key, { ...params, count: Number(count) });
}

/** Tenths as a number with one decimal, in the language's style (75 → "7.5" / "7,5"). */
function formatTenths(value: unknown): string {
  if (!Number.isInteger(value)) return String(value ?? '');
  const tenths = value as number;
  const whole = String(Math.trunc(Math.abs(tenths) / 10));
  return `${tenths < 0 ? '-' : ''}${whole}${t(pushKey('numbers', 'decimal'))}${Math.abs(tenths) % 10}`;
}

function values(data: Record<string, unknown>, formatValue?: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(data)) {
    if (name === formatValue || name.endsWith('_clause') || name.endsWith('_clock')) continue;
    if (name.endsWith('_tenths')) {
      out[name.slice(0, -'_tenths'.length)] = formatTenths(value);
    } else if (name.endsWith('_code')) {
      const base = name.slice(0, -'_code'.length);
      out[base] = codeWord(base, value);
    } else if (name.endsWith('_weekday') && typeof value === 'string') {
      out[name] = formatWeekday(value);
    } else if (/_(fullday|padday|longdate)$/.test(name) && typeof value === 'string') {
      out[name] = formatDateStyle(value, name.slice(name.lastIndexOf('_') + 1) as DateStyle);
    } else if (name.endsWith('_minutes')) {
      out[name.slice(0, -'_minutes'.length)] = formatDuration(value);
    } else if (name.endsWith('_cents')) {
      out[name.slice(0, -'_cents'.length)] = Number.isInteger(value) ? formatEuros(value as number) : String(value ?? '');
    } else if ((name === 'day' || name.endsWith('_day')) && typeof value === 'string') {
      out[name] = formatDay(value);
    } else {
      out[name] = value === null || value === undefined ? '' : String(value);
    }
  }
  // Bug hunt 12 Dec (bug 11): after the plain values, so time_clock wins over time.
  for (const [name, value] of Object.entries(data)) {
    if (!name.endsWith('_clock')) continue;
    const at = typeof value === 'string' ? new Date(value) : null;
    out[name.slice(0, -'_clock'.length)] =
      at && !Number.isNaN(at.getTime()) ? formatEventTime(at, { efek: data.efek === true }) : String(value ?? '');
  }
  // Last, so its writer's value is the format whatever else data holds.
  if (formatValue !== undefined) out.format = formatWord(data[formatValue]);
  // N4c-1e: clauses after every other value, so a clause can hold them.
  const others = { ...out };
  for (const [name, value] of Object.entries(data)) {
    if (!name.endsWith('_clause')) continue;
    const base = name.slice(0, -'_clause'.length);
    out[base] = clauseWord(base, value, data, others);
  }
  return out;
}

function built(n: Stored): NotificationText | null {
  const data = n.data ?? {};
  const base = typeof data.variant === 'string' ? [n.type, data.variant] : [n.type];
  const title = pushKey(...base, 'title');
  const body = pushKey(...base, 'body');
  if (!i18n.exists(title) || !hasRequiredValues(n.type, data)) return null;
  const hasBody = i18n.exists(body) || i18n.exists(pushKey(...base, 'body_other'));
  const params: Record<string, unknown> = values(data, FORMAT_VALUE[n.type]);
  const countName = PLURAL_COUNT[n.type];
  if (countName !== undefined) params.count = Number(data[countName]);
  return { title: t(title, params), body: hasBody ? t(body, params) : '' };
}

/** What a notification says, in the app's language now. */
export function notificationText(n: Stored): NotificationText {
  const stored = { title: n.title, body: n.body };
  if (!hasValueWords(n.data)) return stored;
  return built(n) ?? stored;
}
