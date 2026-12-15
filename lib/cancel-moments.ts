// The three cancellation moments (spec 13 "Venue cancellation policy",
// decided by Panos, 7 December, "What players see"): "Free cancel until
// 18:42", "€0.50 fee until 06:00" with "€5.95 back to your card", "No refund
// after 06:00", then kickoff. The server works out every time and amount
// (booking_cancellation_moments, and the checkout quote's
// cancellation_moments); this file only picks which moments still apply,
// which one is now, and puts them into words in Cyprus time. It never adds
// or works out an amount; the only arithmetic is the time left.
//
// The one exception is the venue's own "What players see" (exampleMoments):
// an example game, labelled as one, whose times follow the cutoff the venue
// is choosing. It shows no amount back, since that would need a price.
import { cyprusWallTime } from '@/lib/calendar/cyprus-time';
import { cyprusDateKey } from '@/lib/days';
import { t } from '@/lib/i18n';
import { formatDate, relativeDayLabel, tCount } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';
import { minutesWords } from '@/lib/rules';

/** What the server returns for a player's moments (the fields this needs). */
export type MomentsData = {
  /** Null when there's no free time (booked inside the cutoff, taken at once, or over). */
  free_until: string | null;
  /** Refunds stop after this instant; exactly at it is still the fee window. */
  fee_until: string;
  fee_cents: number;
  card_back_cents: number;
  credit_back_cents: number;
  /** The booking's (or the venue's) cutoff. 0 is "until kickoff" (spec 13,
   *  "Moving bookings, refunds until kickoff and phone numbers", section 2):
   *  the fee line then says so in place of a cutoff time. */
  refund_cutoff_hours?: number;
};

export type TimelineRow = {
  key: 'free' | 'fee' | 'none' | 'kickoff';
  title: string;
  /** Under the title: where the money goes in the fee window. */
  details: string[];
  /** The window that applies now. */
  current: boolean;
  /** "1 h left" on the current window, when it ends. */
  left: string | null;
};

/** What the fee window says comes back: the server's card and credit amounts,
 *  the cash rule (paying the pitch in cash), or nothing (the venue example). */
/** 'cashPaid': a cash share whose card fee is already paid (the cash may
 *  have been handed in since): at most the fee kept, the rest handed back. */
export type BackLines = 'money' | 'cash' | 'cashPaid' | 'none';

const MINUTE = 60_000;

/** "45 min", "1 h 30 min", "1 d 4 h". Rounded up, so it never reads "0 min"
 *  while there's still time. */
export function durationWords(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / MINUTE));
  if (minutes < 60) return t('cancel.duration.minutes', { m: minutes });
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (hours < 24) {
    return restMinutes ? t('cancel.duration.hoursMinutes', { h: hours, m: restMinutes }) : t('cancel.duration.hours', { h: hours });
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours ? t('cancel.duration.daysHours', { d: days, h: restHours }) : t('cancel.duration.days', { d: days });
}

/** Bug hunt 1a, bug 32: the time left in words, with the verb agreeing:
 *  "1 hour left" / «απομένει 1 ώρα», "2 hours left" / «απομένουν 2 ώρες»,
 *  «απομένουν 1 ώρα 30 λεπτά». Rounded up to the minute, as durationWords. */
export function leftLabel(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / MINUTE));
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  const rest = minutes % 60;
  // Days and hours once it's a day or more away, as durationWords.
  const parts: [string, number][] =
    days > 0
      ? [['cancel.days', days], ['cancel.hours', hours]]
      : [['cancel.hours', hours], ['cancel.minutes', rest]];
  const shown = parts.filter(([, n]) => n > 0);
  const time = shown.map(([key, n]) => tCount(key, n)).join(' ');
  // One unit of one: singular; anything else reads as plural.
  return tCount('cancel.left', shown.length === 1 ? shown[0][1] : 2, { time });
}

/** "18:42" today in Cyprus; "Tomorrow, 06:00"; "Sat 12 Dec, 06:00" later.
 *  inSentence: inside a sentence, "until tomorrow, 06:00" (bug hunt 15
 *  December, bug 3: «έως Αύριο» had a capital mid-sentence). */
export function momentLabel(iso: string, now: Date, { inSentence = false }: { inSentence?: boolean } = {}): string {
  const at = new Date(iso);
  const time = formatDate(at, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Nicosia' });
  const day = cyprusDateKey(at);
  const today = cyprusDateKey(now);
  if (day === today) return time;
  const dayWords =
    relativeDayLabel(day, today, { inSentence }) ??
    formatDate(at, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Nicosia' }).replace(',', '');
  return t('cancel.dayTime', { day: dayWords, time });
}

/** Every timeline title has its moment mid-sentence. */
const IN_SENTENCE = { inSentence: true };

function backDetails(m: MomentsData, back: BackLines): string[] {
  if (back === 'none') return [];
  // Bug hunt 15 December, bug 3 (spec 13 example 14): the cash isn't paid
  // yet, so the fee here is what was paid by card (checkoutMoments), all of
  // it kept; nothing comes back.
  if (back === 'cashPaid') return [t('cancel.cashPaidBack', { fee: formatEuros(m.fee_cents) })];
  if (back === 'cash') {
    return [m.fee_cents > 0 ? t('cancel.cashBack', { fee: formatEuros(m.fee_cents) }) : t('cancel.cashNothing')];
  }
  const lines: string[] = [];
  if (m.card_back_cents > 0) lines.push(t('cancel.cardBack', { amount: formatEuros(m.card_back_cents) }));
  if (m.credit_back_cents > 0) lines.push(t('cancel.creditBack', { amount: formatEuros(m.credit_back_cents) }));
  return lines;
}

/** The moments that still apply at `now`, in order, with kickoff last. A free
 *  hour that's over (or never was) and a fee window that's closed (or empty,
 *  when the free hour runs to the cutoff) are left out. */
export function cancelTimeline(
  m: MomentsData,
  kickoffAt: string,
  now: Date,
  {
    back = 'money',
    feePerPlayer = false,
    freeMinutes,
  }: {
    back?: BackLines;
    feePerPlayer?: boolean;
    /** Bug 8: before paying (checkout), the free time is counted from the
     *  payment, not from when the quote was made: the rule's minutes
     *  (app_rules, the quote's cancellation terms) instead of a clock time
     *  that would drift. Not when the free time runs to the cutoff, a fixed
     *  time. */
    freeMinutes?: number;
  } = {},
): TimelineRow[] {
  const nowMs = now.getTime();
  const feeEnds = Date.parse(m.fee_until);
  const freeEnds = m.free_until ? Date.parse(m.free_until) : null;
  const inFree = freeEnds !== null && nowMs < freeEnds;
  const feeWindow = freeEnds === null || freeEnds < feeEnds;
  const inFee = !inFree && feeWindow && nowMs <= feeEnds;
  const untilKickoff = m.refund_cutoff_hours === 0;

  const rows: TimelineRow[] = [];
  if (inFree && m.free_until) {
    const fromPayment = freeMinutes !== undefined && freeMinutes > 0 && freeEnds! < feeEnds;
    rows.push({
      key: 'free',
      title: fromPayment
        ? t('cancel.freeFor', { time: minutesWords(freeMinutes) })
        : t('cancel.freeUntil', { time: momentLabel(m.free_until, now, IN_SENTENCE) }),
      details: [],
      current: true,
      left: fromPayment ? null : leftLabel(freeEnds! - nowMs),
    });
  }
  if (feeWindow && nowMs <= feeEnds) {
    rows.push({
      key: 'fee',
      title: untilKickoff
        ? t('cancel.untilKickoff.fee', { fee: formatEuros(m.fee_cents) })
        : t(feePerPlayer ? 'cancel.feePerPlayerUntil' : 'cancel.feeUntil', {
            fee: formatEuros(m.fee_cents),
            time: momentLabel(m.fee_until, now, IN_SENTENCE),
          }),
      details: backDetails(m, back),
      current: inFee,
      left: inFee ? leftLabel(feeEnds - nowMs) : null,
    });
  }
  // Until kickoff, "No refund after" would only repeat the kickoff: it shows
  // once the game has started.
  if (!untilKickoff || nowMs > feeEnds) {
    rows.push({
      key: 'none',
      title: t('cancel.noRefundAfter', { time: momentLabel(m.fee_until, now, IN_SENTENCE) }),
      details: [],
      current: !inFree && !inFee,
      left: null,
    });
  }
  rows.push({ key: 'kickoff', title: t('cancel.kickoff', { time: momentLabel(kickoffAt, now, IN_SENTENCE) }), details: [], current: false, left: null });
  return rows;
}

// ---- The venue's example ---------------------------------------------------

/** The example game on the venue's cancellation screen: paid now, kickoff in
 *  two Cyprus days at 18:00, so all three moments show for any cutoff the
 *  venue can choose. Only an illustration, labelled as an example. */
const EXAMPLE_DAYS_AHEAD = 2;
const EXAMPLE_KICKOFF = '18:00';

function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The moments for the example game under a cutoff of `hours`, from the
 *  venue's own free minutes and fee (cancellation_terms). */
export function exampleMoments(
  terms: { fee_cents: number; free_minutes: number },
  hours: number,
  now: Date,
): { moments: MomentsData; kickoffAt: string } {
  const kickoff = cyprusWallTime(addDays(cyprusDateKey(now), EXAMPLE_DAYS_AHEAD), EXAMPLE_KICKOFF);
  const feeUntil = kickoff.getTime() - hours * 3_600_000;
  const freeUntil = Math.min(now.getTime() + terms.free_minutes * MINUTE, feeUntil);
  return {
    kickoffAt: kickoff.toISOString(),
    moments: {
      free_until: freeUntil > now.getTime() ? new Date(freeUntil).toISOString() : null,
      fee_until: new Date(feeUntil).toISOString(),
      fee_cents: terms.fee_cents,
      card_back_cents: 0,
      credit_back_cents: 0,
      refund_cutoff_hours: hours,
    },
  };
}
