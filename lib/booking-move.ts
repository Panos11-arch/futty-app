// Moving a booking, within its format or to another one (spec 13, "Moving
// bookings, refunds until kickoff and phone numbers", sections 3, 4 and 5). The server decides
// everything: whether a move is allowed (booking_move_check, booking_move,
// staff of the venue only), what the player sees (booking_move_notice) and
// whether a player gets a full refund for not making the new time. This file
// only calls it and words the player's notice; the venue dashboard's
// screens build on checkMove and moveBooking.
import { t } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import { supabase } from '@/lib/supabase';

/** booking_move_check's and booking_move's reasons, in the order the server
 *  checks them (supabase/migrations/*_pay_move_bookings.sql, and the format
 *  change's from *_pay_move_format.sql). */
export type MoveReason =
  | 'already_cancelled'
  | 'not_movable'
  | 'la_rouleta'
  | 'losers_pay'
  | 'league_game'
  | 'tournament_game'
  | 'booking_started'
  | 'awaiting_payment'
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
  | 'too_far_ahead'
  | 'slot_held'
  | 'format_not_on_pitches'
  | 'already_switched'
  /** Retest 14 December: the booker's card payment is only held; it is
   *  taken at payment_taken_at (booking_move_check) or the refusal's detail
   *  (booking_move), HH:MM in Cyprus time. */
  | 'payment_not_taken_yet'
  | 'not_paid_by_card'
  | 'no_price'
  | 'price_difference'
  | 'remove_players_first'
  | 'old_cancellation_policy';

/** A booking's time and pitches, as the server sends them. */
export type MoveSlot = {
  day: string;
  start_time: string;
  end_time: string | null;
  pitch_ids: string[];
  pitches: string | null;
};

/** A move to another format, as the server works it out from the venue's
 *  prices (booking_move_format_amounts). Integer cents; the app only shows
 *  them. Bigger: the booker is charged charge_cents (the pitch price
 *  difference plus the fee for each extra player). Smaller: refund_cents
 *  goes back to the booker's card. */
export type FormatChange = {
  direction: 'bigger' | 'smaller';
  from_format: string;
  to_format: string;
  from_capacity: number;
  to_capacity: number;
  old_price_cents: number;
  new_price_cents: number;
  price_difference_cents: number;
  extra_players: number;
  fee_per_player_cents: number;
  charge_cents: number;
  fee_cents: number;
  refund_cents: number;
  total_paid_cents: number;
  venue_gets_cents: number;
};

/** booking_move_check: ok, or why not, with the old and new slot, and the
 *  format change's amounts (null within the format). */
export type MoveCheck = {
  ok: boolean;
  reason: MoveReason | null;
  /** payment_not_taken_yet: when the booker's held card payment is taken,
   *  HH:MM in Cyprus time; otherwise null. */
  payment_taken_at?: string | null;
  booking_id: string;
  from: MoveSlot;
  to: MoveSlot;
  format_change?: FormatChange | null;
};

/** booking_move: the booking (same id) and its move. moved: it has moved
 *  (within the format, or to a smaller one). awaiting_payment: a bigger
 *  format waits for the booker to pay the difference by pay_by; the booking
 *  moves only once it is paid. */
export type MoveResult = {
  booking_id: string;
  move_id: string;
  status?: 'moved' | 'awaiting_payment';
  pay_by?: string | null;
  from: MoveSlot;
  to: MoveSlot;
  format_change?: FormatChange | null;
};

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

/** detail: the refusal's Postgres DETAIL, when it has one (payment_not_taken_yet's time). */
type Answer<T> = { data: T } | { reason: string; detail?: string };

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
 *  18:00)", naming only what changed, from the move's own data (retest 14
 *  December): the old day, the old time, the old pitch, or those that
 *  changed together, in that order: «(ήταν Σάβ 19 Δεκ, 18:00, Γήπεδο 1)».
 *  Nothing it can name: the line alone. */
export function moveNoticeLine(notice: MoveNotice): string {
  const was: string[] = [];
  if (notice.from_day !== notice.to_day) {
    was.push(
      formatDate(new Date(`${notice.from_day}T12:00:00Z`), {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'Asia/Nicosia',
      }).replace(',', ''),
    );
  }
  const time = notice.from_start_time.slice(0, 5);
  if (time !== notice.to_start_time.slice(0, 5)) was.push(time);
  if (notice.from_pitches && notice.from_pitches !== notice.to_pitches) was.push(notice.from_pitches);
  if (was.length === 0) return t('booking.detail.moved.noticePlain');
  return t('booking.detail.moved.notice', { was: was.join(', ') });
}

/** The dashboard asks first. Ids, the day, the time and the format staff
 *  picked (null: the target pitches' format) only: the server works out the
 *  rest, the amounts included. */
export async function checkMove(
  bookingId: string,
  day: string,
  start: string,
  pitchIds: string[],
  format: string | null = null,
): Promise<Answer<MoveCheck>> {
  const { data, error } = await supabase.rpc('booking_move_check', {
    p_booking_id: bookingId,
    p_day: day,
    p_start: start,
    p_pitch_ids: pitchIds,
    p_format: format,
  });
  return error ? { reason: error.message } : { data: data as MoveCheck };
}

/** Moves the booking (or, to a bigger format, asks the booker for the
 *  difference); a refusal comes back as the server's reason. */
export async function moveBooking(
  bookingId: string,
  day: string,
  start: string,
  pitchIds: string[],
  format: string | null = null,
): Promise<Answer<MoveResult>> {
  const { data, error } = await supabase.rpc('booking_move', {
    p_booking_id: bookingId,
    p_day: day,
    p_start: start,
    p_pitch_ids: pitchIds,
    p_format: format,
  });
  if (!error) return { data: data as MoveResult };
  return error.details ? { reason: error.message, detail: error.details } : { reason: error.message };
}
