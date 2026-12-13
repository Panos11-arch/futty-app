// The venue dashboard's side of moving a booking within its format (spec 13,
// "Moving bookings, refunds until kickoff and phone numbers", section 3).
// The server decides every move (booking_move_check, booking_move in
// lib/booking-move.ts, staff of the venue only). This file only:
// - words the server's reasons (MoveReason) in English and Greek;
// - reads the booking's move history (booking_moves, readable by the venue's
//   staff through its RLS): who, when, from and to, newest first by seq,
//   since moves made in one transaction share moved_at;
// - fetches the booker's phone for «Κάλεσε τον διοργανωτή» from
//   venue_booking_phones each time the sheet opens, never stored;
// - works out where a drag on the day calendar lands, and the pitches (and
//   combinations) the Move sheet offers;
// - asks the server about each slot under the finger once, keeping only the
//   latest answer.
import type { MoveCheck, MoveReason } from '@/lib/booking-move';
import { t } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import { momentLabel } from '@/lib/cancel-moments';
import { supabase } from '@/lib/supabase';
import { fetchRoster, hhmm, SLOT_STARTS, type BoardBooking, type BoardPitch, type DayBoard } from '@/lib/venue-today';

/** Every reason booking_move_check and booking_move give. */
export const MOVE_REASONS: readonly MoveReason[] = [
  'already_cancelled',
  'not_movable',
  'la_rouleta',
  'losers_pay',
  'league_game',
  'tournament_game',
  'booking_started',
  'invalid_time_range',
  'slot_not_on_grid',
  'outside_opening_hours',
  'slot_in_past',
  'invalid_pitches',
  'same_slot',
  'same_format_only',
  'venue_closed',
  'slot_blocked',
  'slot_taken',
  'duplicate_booking',
  'too_far_ahead',
];

/** The server's reason in words; staff refusals and anything else plainly. */
export function moveReasonWords(reason: string | null): string {
  if (reason && (MOVE_REASONS as readonly string[]).includes(reason)) return t(`venueToday.move.reasons.${reason}`);
  if (reason === 'not_venue_staff' || reason === 'not_authenticated') return t('venueToday.move.reasons.not_venue_staff');
  return t('venueToday.move.reasons.other');
}

// ---- History ----------------------------------------------------------------

export type MoveHistoryRow = {
  id: string;
  seq: number;
  moved_by: string;
  moved_at: string;
  from_day: string;
  from_start_time: string;
  from_end_time: string;
  from_pitch_ids: string[];
  to_day: string;
  to_start_time: string;
  to_end_time: string;
  to_pitch_ids: string[];
};

const HISTORY_COLUMNS =
  'id, seq, moved_by, moved_at, from_day, from_start_time, from_end_time, from_pitch_ids, to_day, to_start_time, to_end_time, to_pitch_ids';

export async function fetchMoveHistory(bookingId: string): Promise<{ data: MoveHistoryRow[] } | { error: string }> {
  const { data, error } = await supabase
    .from('booking_moves')
    .select(HISTORY_COLUMNS)
    .eq('booking_id', bookingId)
    .order('seq', { ascending: false });
  if (error || !Array.isArray(data)) return { error: error?.message ?? 'no_data' };
  return { data: [...(data as MoveHistoryRow[])].sort((a, b) => Number(b.seq) - Number(a.seq)) };
}

/** "Sun 20 Dec" in Cyprus. */
function shortDay(day: string): string {
  return formatDate(new Date(`${day}T12:00:00Z`), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Nicosia',
  }).replace(',', '');
}

/** "Pitch 1", or "Pitch 1 + Pitch 2" for a combination: names, not a sentence. */
function pitchNames(ids: string[], pitches: BoardPitch[]): string {
  return ids.map((id) => pitches.find((p) => p.id === id)?.name ?? '').filter(Boolean).join(' + ');
}

function slotWords(day: string, start: string, ids: string[], pitches: BoardPitch[]): string {
  return t('venueToday.move.slot', { day: shortDay(day), time: hhmm(start), pitch: pitchNames(ids, pitches) });
}

export type MoveHistoryLine = { key: string; change: string; by: string };

/** Each move as "Sun 20 Dec, 18:00, Pitch 1 → Sun 20 Dec, 19:00, Pitch 2"
 *  and "Moved by Eleni, 10:00". Staff are only the venue's owner today
 *  (is_venue_staff), so the mover is the viewer; a move by anyone else (the
 *  venue changed owner) says "Venue staff" (my call: their name isn't
 *  readable without a server change). */
export function moveHistoryLines(
  rows: MoveHistoryRow[],
  pitches: BoardPitch[],
  me: { id: string; name: string | null } | null,
  now: Date,
): MoveHistoryLine[] {
  return rows.map((row) => ({
    key: row.id,
    change: t('venueToday.move.historyLine', {
      from: slotWords(row.from_day, row.from_start_time, row.from_pitch_ids, pitches),
      to: slotWords(row.to_day, row.to_start_time, row.to_pitch_ids, pitches),
    }),
    by: t('venueToday.move.historyBy', {
      name: me && row.moved_by === me.id && me.name ? me.name : t('venueToday.move.staff'),
      when: momentLabel(row.moved_at, now),
    }),
  }));
}

// ---- The booker's phone -----------------------------------------------------

type PhoneRow = { booking_id: string; profile_id: string; name: string | null; phone: string | null; is_minor: boolean; is_booker: boolean };

/** The booker's name and number, fetched when the sheet opens and kept only
 *  while it is open. A minor's number too while the server gives it (spec
 *  13 section 1: a Call button for every player). */
export async function fetchBookerPhone(venueId: string, bookingId: string): Promise<{ name: string | null; phone: string } | null> {
  const { data, error } = await supabase.rpc('venue_booking_phones', { p_venue_id: venueId, p_booking_id: bookingId });
  if (error || !Array.isArray(data)) return null;
  const booker = (data as PhoneRow[]).find((r) => r.is_booker && r.booking_id === bookingId && r.phone);
  return booker?.phone ? { name: booker.name, phone: booker.phone } : null;
}

/** A walk-in or phone booking: the contact staff took at the counter, from
 *  its roster (venue_booking_roster), read when the sheet opens. */
export async function fetchCounterPhone(bookingId: string): Promise<{ name: string | null; phone: string } | null> {
  const { data, error } = await fetchRoster(bookingId);
  const roster = data as { kind?: string; contact?: { name: string | null; phone: string | null } } | null;
  if (error || roster?.kind !== 'counter' || !roster.contact?.phone) return null;
  return { name: roster.contact.name, phone: roster.contact.phone };
}

// ---- Where a move goes --------------------------------------------------------

export type MoveTarget = { day: string; start: string; pitchIds: string[] };

/** The slot under the finger: the column's pitch and the row's half hour on
 *  the board's day. A combination keeps its pitches and changes only its
 *  time (my call; the Move sheet changes the combination). Null off the
 *  grid, or where the booking already is. */
export function dropTarget(board: DayBoard, booking: BoardBooking, column: number, row: number): MoveTarget | null {
  const pitch = board.pitches[column];
  const start = SLOT_STARTS[row];
  if (!pitch || !start || column < 0 || row < 0) return null;
  const pitchIds = booking.pitch_ids.length > 1 ? booking.pitch_ids : [pitch.id];
  const same =
    hhmm(booking.start_time) === start &&
    pitchIds.length === booking.pitch_ids.length &&
    pitchIds.every((id) => booking.pitch_ids.includes(id));
  return same ? null : { day: board.day, start, pitchIds };
}

export type MoveCombination = { pitch_ids: string[] };
export type MovePitchChoice = { key: string; pitchIds: string[]; label: string };

/** The Move sheet's pitch choices: each open pitch that takes the format,
 *  then the venue's combinations for it. The server checks the rest. */
export function movePitchChoices(pitches: BoardPitch[], combinations: MoveCombination[], format: string | null): MovePitchChoice[] {
  const single = pitches
    .filter((p) => p.is_open && format !== null && p.formats.includes(format))
    .map((p) => ({ key: p.id, pitchIds: [p.id], label: p.name }));
  const combos = combinations
    .filter((c) => c.pitch_ids.length > 1 && c.pitch_ids.every((id) => pitches.some((p) => p.id === id)))
    .map((c) => ({ key: c.pitch_ids.join('+'), pitchIds: c.pitch_ids, label: pitchNames(c.pitch_ids, pitches) }));
  return [...single, ...combos];
}

/** The venue's combinations for one format (pitch_combinations' RLS). */
export async function fetchMoveCombinations(venueId: string, format: string | null): Promise<MoveCombination[]> {
  if (!format) return [];
  const { data, error } = await supabase.from('pitch_combinations').select('pitch_ids').eq('venue_id', venueId).eq('format', format);
  return error || !Array.isArray(data) ? [] : (data as MoveCombination[]);
}

// ---- Asking the server ------------------------------------------------------

export type CheckAnswer =
  | { status: 'ok'; check: MoveCheck }
  | { status: 'refused'; reason: string; check: MoveCheck | null };

type CheckFn = (bookingId: string, day: string, start: string, pitchIds: string[]) => Promise<{ data: MoveCheck } | { reason: string }>;

/** One booking's checks while it is dragged or picked: each slot is asked
 *  once; an answer to an older question than the latest comes back null. */
export function createMoveChecker(bookingId: string, check: CheckFn) {
  const answers = new Map<string, CheckAnswer>();
  let latest = 0;
  return {
    async ask(target: MoveTarget): Promise<CheckAnswer | null> {
      const id = ++latest;
      const key = `${target.day}|${target.start}|${target.pitchIds.join(',')}`;
      let answer = answers.get(key);
      if (!answer) {
        const result = await check(bookingId, target.day, target.start, target.pitchIds);
        if ('data' in result) {
          answer = result.data.ok
            ? { status: 'ok', check: result.data }
            : { status: 'refused', reason: moveReasonWords(result.data.reason), check: result.data };
          answers.set(key, answer);
        } else {
          // A raised error (offline, signed out) isn't kept: the next ask tries again.
          answer = { status: 'refused', reason: moveReasonWords(result.reason), check: null };
        }
      }
      return id === latest ? answer : null;
    },
  };
}
