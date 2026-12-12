// N4b-0: dates, times, decimals and plurals in the app's language. Every
// screen formats through these, never through a fixed 'en-GB', so a Greek
// phone gets Greek and English stays exactly as it was (N4b decision 1).
//
// Dates (decision B, Panos, 7 December): Intl with the app's language, in
// whatever time zone the caller passes (Cyprus for instants; UTC for a day
// stored as UTC noon). Only Today, Tomorrow and Yesterday are words in
// en.json and el.json. Using Intl for both languages is my call: English
// keeps its exact code path, and Greek gets the right case ("5 Δεκεμβρίου",
// "Δεκέμβριος 2026") for free. Greek names come from the phone's own Intl
// data, which can differ from Node's in Jest; if a phone shows "Σαβ." for
// "Σάβ", the fallback is name lists in the words files for Greek only.
//
// Money is in lib/money/format.ts (decision A).
import { currentLanguage, t } from '@/lib/i18n';

/** The locale Intl formats in: 'el-GR' on a Greek phone, 'en-GB' otherwise. */
export function appLocale(): 'en-GB' | 'el-GR' {
  return currentLanguage() === 'el' ? 'el-GR' : 'en-GB';
}

const cache = new Map<string, Intl.DateTimeFormat>();

/**
 * An Intl.DateTimeFormat in the app's language, cached per language and
 * options. Use it in place of a module-level `new Intl.DateTimeFormat('en-GB',
 * …)`, which would keep the language the app started in.
 */
export function dateFormat(requested: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const locale = appLocale();
  // Decision B: 24-hour. en-GB already is; el-GR would say "12:00 μ.μ.", so
  // Greek gets h23 unless the caller chose a clock. English is untouched.
  const options =
    locale === 'el-GR' && requested.hour && requested.hour12 === undefined && requested.hourCycle === undefined
      ? { ...requested, hourCycle: 'h23' as const }
      : requested;
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = cache.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    cache.set(key, format);
  }
  return format;
}

/** Greek's acute accent (tonos), as Unicode decomposes it. */
const TONOS = /\u0301/g;

/** A Greek weekday without its accent: «Σάβ» → «Σαβ», «Πέμ» → «Πεμ», as the
 *  calendar's «Σα», «Πε» (bug hunt 1a, bug 32). A dialytika stays. */
export function plainGreekWeekday(weekday: string): string {
  return weekday.normalize('NFD').replace(TONOS, '').normalize('NFC');
}

/** `date.toLocaleDateString('en-GB', options)`, in the app's language. In
 *  Greek a short weekday has no accent, so every screen writes it as the
 *  calendar does (bug 32); full names («Σάββατο») and English are untouched. */
export function formatDate(date: Date, options: Intl.DateTimeFormatOptions): string {
  const format = dateFormat(options);
  if (options.weekday !== 'short' || appLocale() !== 'el-GR' || typeof format.formatToParts !== 'function') return format.format(date);
  return format
    .formatToParts(date)
    .map((part) => (part.type === 'weekday' ? plainGreekWeekday(part.value) : part.value))
    .join('');
}

/**
 * For code that names days from its own English lists ("Sep", not Intl's
 * "Sept"): English keeps that text word for word, so this is null; a Greek
 * phone gets Intl's Greek for the day `day` ("YYYY-MM-DD", read as a calendar
 * date).
 */
export function greekDayLabel(day: string, options: Omit<Intl.DateTimeFormatOptions, 'timeZone'>): string | null {
  if (currentLanguage() !== 'el') return null;
  const [y, m, d] = day.split('-').map(Number);
  return formatDate(new Date(Date.UTC(y, m - 1, d, 12)), { ...options, timeZone: 'UTC' });
}

const DAY_MS = 86_400_000;
const dayNumber = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
};

/** 'Today', 'Tomorrow' or 'Yesterday' for a day ("YYYY-MM-DD") against
 *  today (a Cyprus day, same form); null on any other day. */
export function relativeDayLabel(day: string, today: string): string | null {
  const diff = dayNumber(day) - dayNumber(today);
  if (diff === 0) return t('dates.today');
  if (diff === 1) return t('dates.tomorrow');
  if (diff === -1) return t('dates.yesterday');
  return null;
}

/**
 * A number that isn't money with `digits` decimals: exactly toFixed() in
 * English ("4.8"), with a decimal comma in Greek ("4,8"). The comma in Greek
 * was approved by Panos (7 December). Not for scores or times.
 */
export function formatDecimal(value: number, digits: number): string {
  const text = value.toFixed(digits);
  return currentLanguage() === 'el' ? text.replace('.', ',') : text;
}

/** A plural word: i18next's key_one / key_other forms (Greek has its own),
 *  never a plural built in code. */
export function tCount(key: string, count: number, values: Record<string, unknown> = {}): string {
  return t(key, { ...values, count });
}
