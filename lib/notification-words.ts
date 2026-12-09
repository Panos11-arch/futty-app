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
import { i18n, t } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';

type Stored = { type: string; title: string; body: string; data: Record<string, unknown> | null };
export type NotificationText = { title: string; body: string };

/** The value that chooses a plural word ({count}), per type. */
export const PLURAL_COUNT: Record<string, string> = { competition_not_premium: 'players_needed' };

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const PUSH = 'push';

const pushKey = (...parts: string[]) => [PUSH, ...parts].join('.');

export function hasValueWords(data: Record<string, unknown> | null | undefined): boolean {
  return !!data && data.words === 'values';
}

/** "Sat 5 Dec" / "Σάβ 5 Δεκ" for a Cyprus date; anything else as it is. */
function formatDay(value: string): string {
  const match = DAY.exec(value);
  if (!match) return value;
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // The date is already Cyprus's: read at noon UTC, only its weekday is needed.
  const weekday = new Date(Date.UTC(year, month - 1, date, 12)).getUTCDay();
  return t(pushKey('dates', 'day'), {
    weekday: t(pushKey('dates', 'weekdays', WEEKDAYS[weekday])),
    date: String(date),
    month: t(pushKey('dates', 'months', MONTHS[month - 1])),
  });
}

/** "Sat" / "Σάβ" for a Cyprus date; anything else as it is. */
function formatWeekday(value: string): string {
  const match = DAY.exec(value);
  if (!match) return value;
  const weekday = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)).getUTCDay();
  return t(pushKey('dates', 'weekdays', WEEKDAYS[weekday]));
}

/** A code's word in the app's language, or the code itself when it has none. */
function codeWord(name: string, value: unknown): string {
  if (value === null || value === undefined) return '';
  const key = pushKey('codes', name, String(value));
  return i18n.exists(key) ? t(key) : String(value);
}

function values(data: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(data)) {
    if (name.endsWith('_code')) {
      const base = name.slice(0, -'_code'.length);
      out[base] = codeWord(base, value);
    } else if (name.endsWith('_weekday') && typeof value === 'string') {
      out[name] = formatWeekday(value);
    } else if (name.endsWith('_cents')) {
      out[name.slice(0, -'_cents'.length)] = Number.isInteger(value) ? formatEuros(value as number) : String(value ?? '');
    } else if ((name === 'day' || name.endsWith('_day')) && typeof value === 'string') {
      out[name] = formatDay(value);
    } else {
      out[name] = value === null || value === undefined ? '' : String(value);
    }
  }
  return out;
}

function built(n: Stored): NotificationText | null {
  const data = n.data ?? {};
  const base = typeof data.variant === 'string' ? [n.type, data.variant] : [n.type];
  const title = pushKey(...base, 'title');
  const body = pushKey(...base, 'body');
  if (!i18n.exists(title)) return null;
  const hasBody = i18n.exists(body) || i18n.exists(pushKey(...base, 'body_other'));
  const params: Record<string, unknown> = values(data);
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
