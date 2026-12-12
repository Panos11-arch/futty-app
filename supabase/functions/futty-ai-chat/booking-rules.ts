// Android re-check, 12 December (N5): opened from a booking, Tina knows what
// cancelling THAT booking costs and gives back, as the server works it out
// for the player: booking_cancellation_moments(p_booking_id), read as the
// player (the same moments the booking and pay screens show). On a whole
// pitch paid for everyone that is €5.00 kept and €59.50 back, never the
// €0.50 per-player fee. Nothing here is a new rule or amount; the times are
// Cyprus time.
import type { Db } from '../_shared/db.ts';
import { CYPRUS_TIME_ZONE } from '../_shared/cyprus-time.ts';
import { euros } from '../_shared/rules.ts';

/** The fields of booking_cancellation_moments this reads. */
export type BookingMoments = {
  free_until: string | null;
  fee_until: string;
  fee_cents: number;
  card_back_cents: number;
  credit_back_cents: number;
};

function isMoments(value: unknown): value is BookingMoments {
  const m = value as Partial<BookingMoments> | null;
  return !!m && typeof m.fee_until === 'string' && Number.isInteger(m.fee_cents) &&
    Number.isInteger(m.card_back_cents) && Number.isInteger(m.credit_back_cents) &&
    (m.free_until === null || m.free_until === undefined || typeof m.free_until === 'string');
}

/** "Sun 13 Dec, 06:00" in Cyprus time (built from parts, so it reads the
 *  same whatever the runtime's ICU punctuation). */
function cyprusWhen(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CYPRUS_TIME_ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')} ${part('month')}, ${part('hour')}:${part('minute')}`;
}

/** The system block for a chat opened from one of the player's bookings. */
export function bookingRulesBlock(m: BookingMoments): string {
  const back = [
    m.card_back_cents > 0 ? `${euros(m.card_back_cents)} goes back to their card` : null,
    m.credit_back_cents > 0 ? `${euros(m.credit_back_cents)} goes back to their venue credit` : null,
  ].filter(Boolean).join(' and ');
  const lines = [
    m.free_until ? `- Until ${cyprusWhen(m.free_until)} (Cyprus time): free cancellation, everything back.` : null,
    `- Until ${cyprusWhen(m.fee_until)} (Cyprus time): the cancellation fee for this booking is ${euros(m.fee_cents)}${back ? `, and ${back}` : ''}.`,
    `- After ${cyprusWhen(m.fee_until)}: no refund.`,
  ].filter(Boolean);
  return `The player opened this chat from one of their bookings. What cancelling this booking means for them, as the server works it out:
${lines.join('\n')}
When the player asks what cancelling this booking costs or gives back, give exactly these amounts: they are this booking's own (already counting every player it covers), not the per-player fee.`;
}

/** The block for this booking, or null when the server gives no moments for
 *  the player (not theirs, cancelled, over): Tina then answers in general. */
export async function bookingRules(userDb: Db, bookingId: string): Promise<string | null> {
  try {
    const { data, error } = await userDb.rpc('booking_cancellation_moments', { p_booking_id: bookingId });
    if (error || !isMoments(data)) return null;
    return bookingRulesBlock(data);
  } catch {
    return null;
  }
}
