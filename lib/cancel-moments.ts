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
import { formatDate, relativeDayLabel } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';

/** What the server returns for a player's moments (the fields this needs). */
export type MomentsData = {
  /** Null when there's no free time (booked inside the cutoff, taken at once, or over). */
  free_until: string | null;
  /** Refunds stop after this instant; exactly at it is still the fee window. */
  fee_until: string;
  fee_cents: number;
  card_back_cents: number;
  credit_back_cents: number;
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
export type BackLines = 'money' | 'cash' | 'none';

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

/** "18:42" today in Cyprus; "Tomorrow, 06:00"; "Sat 12 Dec, 06:00" later. */
export function momentLabel(iso: string, now: Date): string {
  const at = new Date(iso);
  const time = formatDate(at, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Nicosia' });
  const day = cyprusDateKey(at);
  const today = cyprusDateKey(now);
  if (day === today) return time;
  const dayWords =
    relativeDayLabel(day, today) ??
    formatDate(at, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Nicosia' }).replace(',', '');
  return t('cancel.dayTime', { day: dayWords, time });
}

function backDetails(m: MomentsData, back: BackLines): string[] {
  if (back === 'none') return [];
  if (back === 'cash') return [t('cancel.cashBack', { fee: formatEuros(m.fee_cents) })];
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
  { back = 'money', feePerPlayer = false }: { back?: BackLines; feePerPlayer?: boolean } = {},
): TimelineRow[] {
  const nowMs = now.getTime();
  const feeEnds = Date.parse(m.fee_until);
  const freeEnds = m.free_until ? Date.parse(m.free_until) : null;
  const inFree = freeEnds !== null && nowMs < freeEnds;
  const feeWindow = freeEnds === null || freeEnds < feeEnds;
  const inFee = !inFree && feeWindow && nowMs <= feeEnds;

  const rows: TimelineRow[] = [];
  if (inFree && m.free_until) {
    rows.push({
      key: 'free',
      title: t('cancel.freeUntil', { time: momentLabel(m.free_until, now) }),
      details: [],
      current: true,
      left: t('cancel.left', { time: durationWords(freeEnds! - nowMs) }),
    });
  }
  if (feeWindow && nowMs <= feeEnds) {
    rows.push({
      key: 'fee',
      title: t(feePerPlayer ? 'cancel.feePerPlayerUntil' : 'cancel.feeUntil', {
        fee: formatEuros(m.fee_cents),
        time: momentLabel(m.fee_until, now),
      }),
      details: backDetails(m, back),
      current: inFee,
      left: inFee ? t('cancel.left', { time: durationWords(feeEnds - nowMs) }) : null,
    });
  }
  rows.push({
    key: 'none',
    title: t('cancel.noRefundAfter', { time: momentLabel(m.fee_until, now) }),
    details: [],
    current: !inFree && !inFee,
    left: null,
  });
  rows.push({ key: 'kickoff', title: t('cancel.kickoff', { time: momentLabel(kickoffAt, now) }), details: [], current: false, left: null });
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
    },
  };
}
