// Android re-check, 12 December (N1, N2, N3): the 15-minute payment window
// (spec 13, "When money is held and taken" rule 5, and "Every player who
// accepts has 15 minutes"). The deadline is always the server's: my_owed's
// pay_by on a payment_due item, or my_share_payment's for one booking. This
// file only puts it into words, in Cyprus time, with the time left; the only
// arithmetic is the time left. When it lapses the screens say the booking
// (or the spot) expired, with the window's length from app_rules.
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { t } from '@/lib/i18n';
import { formatDate, tCount } from '@/lib/i18n/format';
import { minutesWords, ruleText } from '@/lib/rules';
import type { MoveDifferenceState } from '@/lib/booking-move-difference';
import { supabase } from '@/lib/supabase';

/** What my_share_payment returns: the caller's own share in a booking. */
export type SharePaymentState = {
  share_id: string;
  status: string;
  /** When it must be paid; null when not pending or it has no deadline. */
  pay_by: string | null;
  /** Cancelled because its payment window ran out unpaid. */
  expired: boolean;
  /** Spec 13 moving bookings: the booker's difference for a move to a
   *  bigger format, while it waits or once it expired; null otherwise. */
  move_difference?: MoveDifferenceState | null;
};

/** The caller's share as the server sees it now, or null (no share, or the
 *  server couldn't be read: the caller then goes on as before). */
export async function fetchSharePayment(bookingId: string): Promise<SharePaymentState | null> {
  try {
    const { data, error } = await supabase.rpc('my_share_payment', { p_booking_id: bookingId });
    if (error || !data) return null;
    return data as SharePaymentState;
  } catch {
    return null;
  }
}

/** Milliseconds until the deadline (never below 0). */
export function msLeft(payBy: string, now: Date): number {
  return Math.max(0, new Date(payBy).getTime() - now.getTime());
}

/** True once the server's deadline has passed on this clock. */
export function isPastDeadline(payBy: string | null | undefined, now: Date): boolean {
  return !!payBy && msLeft(payBy, now) === 0;
}

/** "Pay by 16:05", in Cyprus time. */
export function payByLabel(payBy: string): string {
  const time = formatDate(new Date(payBy), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: CYPRUS_TIME_ZONE });
  return t('payWindow.payBy', { time });
}

/** "12:34 left": minutes and seconds, rounded up so it never reads 00:00
 *  while there's still time. */
export function countdownLabel(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return t('payWindow.left', { time: `${mm}:${ss}` });
}

/** "Pay by 16:05 · 12:34 left", or the expiry line once it has passed. */
export function deadlineLine(payBy: string, now: Date, kind: ExpiryKind): { text: string; expired: boolean } {
  const left = msLeft(payBy, now);
  if (left === 0) return { text: expiredLine(kind), expired: true };
  return { text: `${payByLabel(payBy)} · ${countdownLabel(left)}`, expired: false };
}

/** The booker's own booking, or a player's spot in someone else's. */
export type ExpiryKind = 'booking' | 'spot';

/** "Your booking expired because it wasn't paid within 15 minutes" (the
 *  window from app_rules; without them, the same line with no number). */
export function expiredLine(kind: ExpiryKind): string {
  const [key, noNumber] =
    kind === 'booking'
      ? ['payWindow.expiredBooking', 'payWindow.expiredBookingNoNumber']
      : ['payWindow.expiredSpot', 'payWindow.expiredSpotNoNumber'];
  return ruleText((r) => t(key, { minutes: minutesWords(r.payment_window_minutes) }), t(noNumber));
}

/** "You have 1 payment to finish": the top of Debt and credit when nothing
 *  is owed but a payment is still to finish. */
export function toFinishLine(count: number): string {
  return tCount('payWindow.toFinish', count);
}
