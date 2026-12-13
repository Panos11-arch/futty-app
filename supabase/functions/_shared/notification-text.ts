// N4c-1a: a notification's words in the receiver's language.
//
// A converted writer stores the notification's type and values plus the
// marker "words": "values" in data, and still stores today's English in
// title and body (option (b): for app builds already on phones, WhatsApp and
// anything else reading them). With the marker, the words are built here from
// the push group of the words files (notification-words.ts, generated from
// lib/i18n/en.json and el.json); without it, or when the type or variant has
// no words, the stored text is used as it is (decision 12).
//
// The app builds the inbox's words the same way (lib/notification-words.ts);
// tests/notification-words/cross-check.test.ts checks both give the same.
// Pure TypeScript, no Deno APIs, so that test can load this file.
//
// Values: a name ending in _cents is integer cents, shown as euros under the
// name without _cents (amount_cents → {amount}); "day" or a name ending in
// _day is a Cyprus date (YYYY-MM-DD), shown as "Sat 5 Dec" / "Σάβ 5 Δεκ";
// anything else is shown as it is, and a null as nothing (as SQL format()).
// N4c-1b: a name ending in _code is a code, shown under the name without
// _code as the word push.codes.<name>.<code> (position_code: 'Goalkeeper' →
// {position}), or as the code itself when it has no word; a name ending in
// _weekday is a Cyprus date shown as its short weekday ("Sat" / "Σάβ").
// Words with a title and no body (futty_games) give an empty body, as the
// writer stores it.
// N4c-1c: a name ending in _clause is a code for a part of a sentence, shown
// under the name without _clause as clauses.<name>.<code>, with its plural
// chosen by <name>_count ({count}); a null clause is nothing, and a clause
// with no word is the code itself (players_clause: 'in', players_count: 6 →
// {players} "6 in"). A name ending in _tenths is an integer number of tenths,
// shown under the name without _tenths with one decimal and the language's
// separator (rating_tenths: 75 → {rating} "7.5" / "7,5").
// N4c-1d: three more Cyprus date styles (YYYY-MM-DD), each word for word as
// Postgres's to_char writes it in English, never padded in Greek: a name
// ending in _fullday is 'FMDay DD Mon' ("Saturday 05 Dec" / «Σάββατο 5 Δεκ»),
// _padday is 'Dy DD Mon' ("Sat 05 Dec" / «Σάβ 5 Δεκ») and _longdate is
// 'FMDay FMDD FMMonth' ("Saturday 5 December" / «Σάββατο 5 Δεκεμβρίου»); the
// day number of the first two has push.dates.day_digits digits (2 in English,
// as to_char's DD; 1 in Greek). A
// name ending in _minutes is a duration, shown under the name without
// _minutes as rule_duration_words writes it: whole hours (over 0) in hours,
// anything else in minutes (window_minutes: 120 → {window} "2 hours").
// N4c-FMT: a game format is shown as {format} through push.formats, exactly
// as the app's gameFormatLabel shows ui.formats: '5-a-side', '5' or 5 become
// "5-a-side" / «5x5», and anything else is shown as stored. Only for the
// types in FORMAT_VALUE, and only from the value name their writer stores, so
// a "format" value anywhere else is read as before.
// N4c-1e: a clause's words may hold the notification's other values
// (outcome_clause: 'refund_card' with card_cents → "You get {card} back to
// your card."): clauses are built last, from every other value.
// Android bug hunt 12 Dec (bug 11): a name ending in _clock is an instant
// (ISO), shown under the name without _clock as HH:MM in Cyprus time, or,
// when the notification's efek value is true (an EFEK tournament, played in
// the UK), in UK time with "UK time" / «ώρα Αγγλίας» (time_clock → {time}).
// It is read after the other values, so it wins over the plain time the old
// app builds read; anything that isn't an instant is shown as it is.
import { formatEurosFor } from './money-format.ts';
import { NOTIFICATION_WORDS } from './notification-words.ts';

export type Language = 'en' | 'el';
export type StoredNotification = { type: string; title: string; body: string; data: Record<string, unknown> | null };
export type NotificationText = { title: string; body: string };

/** The marker a converted writer puts in data. */
export const VALUE_WORDS_MARKER = 'values';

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
 *  without. A row missing one (null too) is sent with its stored text, so a
 *  writer that stores other value names never sends half a sentence. A name
 *  ending in _cents must be integer cents. The same in lib/notification-words.ts. */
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

const CLOCK_ZONES = { cyprus: 'Asia/Nicosia', uk: 'Europe/London' } as const;
const clockFormats = new Map<string, Intl.DateTimeFormat>();

/** Bug hunt 12 Dec (bug 11): "19:00 UK time" for EFEK, "21:00" (Cyprus) otherwise. */
function formatClock(value: unknown, efek: boolean, language: Language): string {
  if (typeof value !== 'string') return String(value ?? '');
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  const zone = efek ? CLOCK_ZONES.uk : CLOCK_ZONES.cyprus;
  let format = clockFormats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    clockFormats.set(zone, format);
  }
  const time = format.format(at);
  return efek ? pushWords(language, 'dates.uk_time', { time }) : time;
}

/** profiles.language: 'el' is Greek; none (or anything else) is English. */
export function wordsLanguage(language: unknown): Language {
  return language === 'el' ? 'el' : 'en';
}

export function hasValueWords(data: Record<string, unknown> | null | undefined): boolean {
  return !!data && data.words === VALUE_WORDS_MARKER;
}

function fill(template: string, params: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? '');
}

/** A push word with its {placeholders} filled. */
export function pushWords(language: unknown, key: string, params: Record<string, string> = {}): string {
  const words = NOTIFICATION_WORDS[wordsLanguage(language)];
  const template = words[key];
  if (template === undefined) throw new Error(`no push word ${key}`);
  return fill(template, params);
}

/** "Sat 5 Dec" / "Σάβ 5 Δεκ" for a Cyprus date; anything else as it is. */
function formatDay(value: string, language: Language): string {
  const match = DAY.exec(value);
  if (!match) return value;
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // The date is already Cyprus's: read at noon UTC, only its weekday is needed.
  const weekday = new Date(Date.UTC(year, month - 1, date, 12)).getUTCDay();
  return pushWords(language, 'dates.day', {
    weekday: pushWords(language, `dates.weekdays.${WEEKDAYS[weekday]}`),
    date: String(date),
    month: pushWords(language, `dates.months.${MONTHS[month - 1]}`),
  });
}

type DateStyle = 'fullday' | 'padday' | 'longdate';

/** N4c-1d: a Cyprus date in one of the to_char styles; anything else as it is. */
function formatDateStyle(value: string, style: DateStyle, language: Language): string {
  const match = DAY.exec(value);
  if (!match) return value;
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const weekday = new Date(Date.UTC(year, month - 1, date, 12)).getUTCDay();
  const weekdays = style === 'padday' ? 'weekdays' : 'weekdays_long';
  const months = style === 'longdate' ? 'months_long' : 'months';
  return pushWords(language, `dates.${style}`, {
    weekday: pushWords(language, `dates.${weekdays}.${WEEKDAYS[weekday]}`),
    date: style === 'longdate' ? String(date) : String(date).padStart(Number(pushWords(language, 'dates.day_digits')), '0'),
    month: pushWords(language, `dates.${months}.${MONTHS[month - 1]}`),
  });
}

/** N4c-1d: minutes as rule_duration_words writes them ("2 hours", "90 minutes"); anything else as it is. */
function formatDuration(value: unknown, language: Language): string {
  if (!Number.isInteger(value)) return String(value ?? '');
  const minutes = value as number;
  const [key, count] = minutes > 0 && minutes % 60 === 0 ? ['durations.hours', minutes / 60] : ['durations.minutes', minutes];
  return fill(pluralWord(NOTIFICATION_WORDS[language], key, count, language) ?? '', { count: String(count) });
}

/** "Sat" / "Σάβ" for a Cyprus date; anything else as it is. */
function formatWeekday(value: string, language: Language): string {
  const match = DAY.exec(value);
  if (!match) return value;
  const weekday = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)).getUTCDay();
  return pushWords(language, `dates.weekdays.${WEEKDAYS[weekday]}`);
}

/** A code's word in the language, or the code itself when it has none. */
function codeWord(name: string, value: unknown, language: Language): string {
  if (value === null || value === undefined) return '';
  return NOTIFICATION_WORDS[language][`codes.${name}.${String(value)}`] ?? String(value);
}

/** N4c-FMT: "5-a-side" / «5x5» from '5-a-side', '5' or 5; anything else as stored, a null as nothing. */
function formatWord(value: unknown, language: Language): string {
  if (value === null || value === undefined) return '';
  const size = FORMAT.exec(String(value))?.[1];
  return size && FORMAT_SIZES.has(size) ? pushWords(language, `formats.${size}`) : String(value);
}

/** A word with plural forms chosen by count, or its single form. */
function pluralWord(words: Record<string, string>, key: string, count: unknown, language: Language): string | undefined {
  if (words[key] !== undefined) return words[key];
  if (words[`${key}_other`] === undefined) return undefined;
  const form = new Intl.PluralRules(language).select(Number(count));
  return words[`${key}_${form}`] ?? words[`${key}_other`];
}

/** A clause's words, its plural chosen by <name>_count; the code itself when it has none.
 *  N4c-1e: the clause's {placeholders} are the notification's other values ({amount}). */
function clauseWord(
  name: string,
  value: unknown,
  data: Record<string, unknown>,
  language: Language,
  others: Record<string, string>,
): string {
  if (value === null || value === undefined) return '';
  const count = data[`${name}_count`];
  const template = pluralWord(NOTIFICATION_WORDS[language], `clauses.${name}.${String(value)}`, count, language);
  if (template === undefined) return String(value);
  return fill(template, { ...others, count: count === null || count === undefined ? '' : String(count) });
}

/** Tenths as a number with one decimal, in the language's style (75 → "7.5" / "7,5"). */
function formatTenths(value: unknown, language: Language): string {
  if (!Number.isInteger(value)) return String(value ?? '');
  const tenths = value as number;
  const whole = String(Math.trunc(Math.abs(tenths) / 10));
  return `${tenths < 0 ? '-' : ''}${whole}${pushWords(language, 'numbers.decimal')}${Math.abs(tenths) % 10}`;
}

function params(data: Record<string, unknown>, language: Language, formatValue?: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(data)) {
    if (name === formatValue || name.endsWith('_clause') || name.endsWith('_clock')) continue;
    if (name.endsWith('_tenths')) {
      out[name.slice(0, -'_tenths'.length)] = formatTenths(value, language);
    } else if (name.endsWith('_code')) {
      const base = name.slice(0, -'_code'.length);
      out[base] = codeWord(base, value, language);
    } else if (name.endsWith('_weekday') && typeof value === 'string') {
      out[name] = formatWeekday(value, language);
    } else if (/_(fullday|padday|longdate)$/.test(name) && typeof value === 'string') {
      out[name] = formatDateStyle(value, name.slice(name.lastIndexOf('_') + 1) as DateStyle, language);
    } else if (name.endsWith('_minutes')) {
      out[name.slice(0, -'_minutes'.length)] = formatDuration(value, language);
    } else if (name.endsWith('_cents')) {
      out[name.slice(0, -'_cents'.length)] = Number.isInteger(value) ? formatEurosFor(value as number, language) : String(value ?? '');
    } else if ((name === 'day' || name.endsWith('_day')) && typeof value === 'string') {
      out[name] = formatDay(value, language);
    } else {
      out[name] = value === null || value === undefined ? '' : String(value);
    }
  }
  // Bug hunt 12 Dec (bug 11): after the plain values, so time_clock wins over time.
  for (const [name, value] of Object.entries(data)) {
    if (name.endsWith('_clock')) out[name.slice(0, -'_clock'.length)] = formatClock(value, data.efek === true, language);
  }
  // Last, so its writer's value is the format whatever else data holds.
  if (formatValue !== undefined) out.format = formatWord(data[formatValue], language);
  // N4c-1e: clauses after every other value, so a clause can hold them.
  const others = { ...out };
  for (const [name, value] of Object.entries(data)) {
    if (!name.endsWith('_clause')) continue;
    const base = name.slice(0, -'_clause'.length);
    out[base] = clauseWord(base, value, data, language, others);
  }
  return out;
}

/** The words for a converted notification, or null when there are none. */
function built(n: StoredNotification, language: Language): NotificationText | null {
  const data = n.data ?? {};
  if (!hasRequiredValues(n.type, data)) return null;
  const words = NOTIFICATION_WORDS[language];
  const base = typeof data.variant === 'string' ? `${n.type}.${data.variant}` : n.type;
  const values = params(data, language, FORMAT_VALUE[n.type]);
  const countName = PLURAL_COUNT[n.type];
  if (countName !== undefined) values.count = values[countName] ?? '';

  const title = words[`${base}.title`];
  const body = pluralWord(words, `${base}.body`, values.count, language);
  if (title === undefined) return null;
  return { title: fill(title, values), body: body === undefined ? '' : fill(body, values) };
}

/** What a notification says to a player whose profiles.language is `language`. */
export function notificationText(n: StoredNotification, language: unknown): NotificationText {
  const stored = { title: n.title, body: n.body };
  if (!hasValueWords(n.data)) return stored;
  return built(n, wordsLanguage(language)) ?? stored;
}
