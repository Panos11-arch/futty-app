// Moving a booking within its format (spec 13, "Moving bookings, refunds
// until kickoff and phone numbers", sections 3 and 5). The server decides
// everything: whether a move is allowed (booking_move_check, booking_move,
// staff of the venue only), what the player sees (booking_move_notice) and
// whether a player gets a full refund for not making the new time. This file
// only calls it and words the player's notice; the venue dashboard's
// screens build on checkMove and moveBooking.
import { t } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import { supabase } from '@/lib/supabase';

/** booking_move_check's and booking_move's reasons, in the order the server
 *  checks them (supabase/migrations/*_pay_move_bookings.sql). */
export type MoveReason =
  | 'already_cancelled'
  | 'not_movable'
  | 'la_rouleta'
  | 'losers_pay'
  | 'league_game'
  | 'tournament_game'
  | 'booking_started'
  | 'invalid_time_range'
  | 'slot_not_on_grid'
  | 'outside_opening_hours'
  | 'slot_in_past'
  | 'invalid_pitches'
  | 'same_slot'
  | 'same_format_only'
  | 'venue_closed'
  | 'slot_blocked'
  | 'slot_taken'
  | 'duplicate_booking'
  | 'too_far_ahead';

/** A booking's time and pitches, as the server sends them. */
export type MoveSlot = {
  day: string;
  start_time: string;
  end_time: string | null;
  pitch_ids: string[];
  pitches: string | null;
};

/** booking_move_check: ok, or why not, with the old and new slot. */
export type MoveCheck = {
  ok: boolean;
  reason: MoveReason | null;
  booking_id: string;
  from: MoveSlot;
  to: MoveSlot;
};

/** booking_move: the booking (same id) and its move. */
export type MoveResult = { booking_id: string; move_id: string; from: MoveSlot; to: MoveSlot };

/** booking_move_notice: shown on the player's booking until kickoff. */
export type MoveNotice = {
  moved_at: string;
  from_day: string;
  from_start_time: string;
  from_end_time: string;
  from_pitches: string | null;
  to_day: string;
  to_start_time: string;
  to_pitches: string | null;
  /** The caller may cancel for a full refund, as if the venue cancelled. */
  full_refund: boolean;
  /** Which cancel that is: their spot, or on a half pitch their side. */
  full_refund_scope: 'my_spot' | 'whole_team' | null;
};

type Answer<T> = { data: T } | { reason: string };

/** The server's notice, or null for anything that isn't one. A scope the
 *  app doesn't know offers no full refund. */
export function parseMoveNotice(value: unknown): MoveNotice | null {
  const v = value as Partial<MoveNotice> | null;
  if (!v || typeof v.from_day !== 'string' || typeof v.from_start_time !== 'string' || typeof v.to_day !== 'string') {
    return null;
  }
  const scope = v.full_refund_scope === 'my_spot' || v.full_refund_scope === 'whole_team' ? v.full_refund_scope : null;
  return { ...(v as MoveNotice), full_refund: v.full_refund === true && scope !== null, full_refund_scope: scope };
}

export async function fetchMoveNotice(bookingId: string): Promise<MoveNotice | null> {
  const { data, error } = await supabase.rpc('booking_move_notice', { p_booking_id: bookingId });
  return error ? null : parseMoveNotice(data);
}

/** «Μετακινήθηκε από το γήπεδο (ήταν 18:00)» / "Moved by the venue (was
 *  18:00)". When the day changed too, the old day comes first, so the old
 *  time can't be read as today's. */
export function moveNoticeLine(notice: MoveNotice): string {
  const time = notice.from_start_time.slice(0, 5);
  if (notice.from_day === notice.to_day) return t('booking.detail.moved.notice', { time });
  const day = formatDate(new Date(`${notice.from_day}T12:00:00Z`), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Nicosia',
  }).replace(',', '');
  return t('booking.detail.moved.notice', { time: t('cancel.dayTime', { day, time }) });
}

/** The dashboard asks first. Ids, the day and the time only: the server
 *  works out the rest. */
export async function checkMove(bookingId: string, day: string, start: string, pitchIds: string[]): Promise<Answer<MoveCheck>> {
  const { data, error } = await supabase.rpc('booking_move_check', {
    p_booking_id: bookingId,
    p_day: day,
    p_start: start,
    p_pitch_ids: pitchIds,
  });
  return error ? { reason: error.message } : { data: data as MoveCheck };
}

/** Moves the booking; a refusal comes back as the server's reason. */
export async function moveBooking(bookingId: string, day: string, start: string, pitchIds: string[]): Promise<Answer<MoveResult>> {
  const { data, error } = await supabase.rpc('booking_move', {
    p_booking_id: bookingId,
    p_day: day,
    p_start: start,
    p_pitch_ids: pitchIds,
  });
  return error ? { reason: error.message } : { data: data as MoveResult };
}
