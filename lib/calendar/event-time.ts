// Android bug hunt 12 Dec (bug 11, Panos): EFEK tournaments (efek: true) are
// played in the UK, so every date and time on them shows in UK time
// (Europe/London), labelled «ώρα Αγγλίας» / "UK time". Every other screen
// stays in Cyprus time with no label, as before. Only how a time is shown
// changes: the server's rules and deadlines stay in Cyprus time (CLAUDE.md
// rule 3); this file never turns a time into a rule.
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { t } from '@/lib/i18n';

export const UK_TIME_ZONE = 'Europe/London';

export type EventTimeOptions = { efek: boolean };

/** The zone an event's times are shown in. */
export function eventTimeZone(efek: boolean): string {
  return efek ? UK_TIME_ZONE : CYPRUS_TIME_ZONE;
}

/** Digits only (en-GB), so the cached formatters never depend on the language. */
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(zone, f);
  }
  return f;
}

export type EventParts = {
  /** "2026-12-12": the day in the event's zone. */
  dayKey: string;
  year: string;
  month: string;
  day: string;
  /** English short weekday ("Sat"); name days with the app's helpers. */
  weekday: string;
  hour: string;
  minute: string;
};

/** An instant's day and time where the event is shown (UK for EFEK, Cyprus otherwise). */
export function eventParts(instant: string | Date, { efek }: EventTimeOptions): EventParts {
  const p: Record<string, string> = {};
  for (const part of formatter(eventTimeZone(efek)).formatToParts(typeof instant === 'string' ? new Date(instant) : instant)) {
    p[part.type] = part.value;
  }
  return { dayKey: `${p.year}-${p.month}-${p.day}`, year: p.year, month: p.month, day: p.day, weekday: p.weekday, hour: p.hour, minute: p.minute };
}

/** Text that holds an EFEK time, with «ώρα Αγγλίας» / "UK time"; anything else as it is. */
export function withEventTimeLabel(text: string, efek: boolean): string {
  return efek ? t('dates.ukTime', { time: text }) : text;
}

/** "19:00 UK time" for EFEK, "21:00" (Cyprus) otherwise. */
export function formatEventTime(instant: string | Date, options: EventTimeOptions): string {
  const p = eventParts(instant, options);
  return withEventTimeLabel(`${p.hour}:${p.minute}`, options.efek);
}
