// The venue dashboard's side of moving a booking, within its format or to
// another one (spec 13, "Moving bookings, refunds until kickoff and phone
// numbers", sections 3 and 4).
// The server decides every move (booking_move_check, booking_move in
// lib/booking-move.ts, staff of the venue only). This file only:
// - words the server's reasons (MoveReason) in English and Greek;
// - reads the booking's move history (booking_moves, readable by the venue's
//   staff through its RLS): who, when, from and to, newest first by seq,
//   since moves made in one transaction share moved_at;
// - fetches the booker's phone for «Κάλεσε τον διοργανωτή» from
//   venue_booking_phones each time the sheet opens, never stored;
// - works out where a drag on the day calendar lands, and the pitches (and
//   combinations) and formats the Move sheet offers;
// - asks the server about each slot under the finger once, keeping only the
//   latest answer;
// - words a format change's amounts exactly as the server sends them (never
//   working one out), and reads the format changes still waiting for the
//   booker to pay (booking_format_moves, readable by the venue's staff):
//   «Αναμονή πληρωμής» on the booking, its target slot held.
import type { FormatChange, MoveCheck, MoveReason, MoveResult } from '@/lib/booking-move';
import { t } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import { momentLabel } from '@/lib/cancel-moments';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import {
  fetchRoster,
  formatLabel,
  hhmm,
  SLOT_STARTS,
  type BoardBooking,
  type BoardPitch,
  type DayBoard,
} from '@/lib/venue-today';

/** Every reason booking_move_check and booking_move give. */
export const MOVE_REASONS: readonly MoveReason[] = [
  'already_cancelled',
  'not_movable',
  'la_rouleta',
  'losers_pay',
  'league_game',
  'tournament_game',
  'booking_started',
  'awaiting_payment',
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
  'slot_held',
  'format_not_on_pitches',
  'already_switched',
  'payment_not_taken_yet',
  'not_paid_by_card',
  'no_price',
  'price_difference',
  'remove_players_first',
  'old_cancellation_policy',
];

/** The server's reason in words; staff refusals and anything else plainly.
 *  time: payment_not_taken_yet's (booking_move_check's payment_taken_at or
 *  booking_move's detail), HH:MM in Cyprus time, shown as the server sent
 *  it. Without one, the plain line (my call): never an empty time. */
export function moveReasonWords(reason: string | null, time: string | null = null): string {
  if (reason === 'payment_not_taken_yet') {
    return time ? t('venueToday.move.reasons.payment_not_taken_yet', { time }) : t('venueToday.move.reasons.other');
  }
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

/** format: the one staff picked; null or missing: the server takes the
 *  target pitches' format. */
export type MoveTarget = { day: string; start: string; pitchIds: string[]; format?: string | null };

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

/** The half hour a dragged booking's top lands on (bug hunt 15 December,
 *  venue 5): its own row plus `moved` points (the whole distance the finger
 *  went since it touched, the 400 ms hold included), to the nearest row,
 *  kept on the grid. The block keeps where it was grabbed, so this is where
 *  its top is under the finger. */
export function dropRow(originRow: number, rowHeight: number, moved: number, lastRow: number): number {
  return Math.min(Math.max(originRow + Math.round(moved / rowHeight), 0), lastRow);
}

/** The day board with a saved move shown at once (bug hunt 15 December,
 *  venue 6), from booking_move's answer only: its new time, pitches and
 *  (after a format change) format; to another day, it leaves this one.
 *  Null when the answer shows nothing to change yet (a bigger format waits
 *  for the booker; no end time; a booking not on this board): the day is
 *  read again either way. */
export function applyMove(board: DayBoard, result: MoveResult): DayBoard | null {
  if (result.status === 'awaiting_payment' || !result.to.end_time) return null;
  if (!board.bookings.some((b) => b.id === result.booking_id)) return null;
  const { to } = result;
  if (to.day !== board.day) return { ...board, bookings: board.bookings.filter((b) => b.id !== result.booking_id) };
  return {
    ...board,
    bookings: board.bookings.map((b) =>
      b.id === result.booking_id
        ? {
            ...b,
            start_time: to.start_time,
            end_time: to.end_time as string,
            pitch_ids: to.pitch_ids,
            format: result.format_change?.to_format ?? b.format,
          }
        : b,
    ),
  };
}

export type MoveCombination = { pitch_ids: string[]; format: string };
export type MovePitchChoice = { key: string; pitchIds: string[]; label: string };

function onBoard(c: MoveCombination, pitches: BoardPitch[]): boolean {
  return c.pitch_ids.length > 1 && c.pitch_ids.every((id) => pitches.some((p) => p.id === id));
}

/** The Move sheet's pitch choices: each open pitch that takes the format,
 *  then the venue's combinations for it. The server checks the rest. */
export function movePitchChoices(pitches: BoardPitch[], combinations: MoveCombination[], format: string | null): MovePitchChoice[] {
  const single = pitches
    .filter((p) => p.is_open && format !== null && p.formats.includes(format))
    .map((p) => ({ key: p.id, pitchIds: [p.id], label: p.name }));
  const combos = combinations
    .filter((c) => c.format === format && onBoard(c, pitches))
    .map((c) => ({ key: c.pitch_ids.join('+'), pitchIds: c.pitch_ids, label: pitchNames(c.pitch_ids, pitches) }));
  return [...single, ...combos];
}

function players(format: string): number {
  return Number(/^(\d+)/.exec(format)?.[1] ?? Number.POSITIVE_INFINITY);
}

/** The formats the Move sheet offers (spec 13 section 4): every one an open
 *  pitch or a combination of the venue takes, smallest first. Whether the
 *  booking may change format is the server's to say. */
export function moveFormatChoices(pitches: BoardPitch[], combinations: MoveCombination[]): string[] {
  const formats = new Set<string>();
  pitches.filter((p) => p.is_open).forEach((p) => p.formats.forEach((f) => formats.add(f)));
  combinations.filter((c) => onBoard(c, pitches)).forEach((c) => formats.add(c.format));
  return [...formats].sort((a, b) => players(a) - players(b) || a.localeCompare(b));
}

/** The venue's combinations, each with its format (pitch_combinations' RLS). */
export async function fetchMoveCombinations(venueId: string): Promise<MoveCombination[]> {
  const { data, error } = await supabase.from('pitch_combinations').select('pitch_ids, format').eq('venue_id', venueId);
  return error || !Array.isArray(data) ? [] : (data as MoveCombination[]);
}

// ---- A format change's amounts, in words ---------------------------------------

export type FormatChangeWords = {
  from: string;
  to: string;
  /** «Ο διοργανωτής θα χρεωθεί 41,80 €» or «Επιστροφή 40,00 € στον διοργανωτή». */
  main: string;
  lines: string[];
  /** Bigger: the booking moves only once the booker pays. */
  note: string | null;
};

/** The server's amounts (booking_move_check's format_change) in words, each
 *  number as it was sent: the app adds, takes away and multiplies nothing.
 *  "4 more people × €0.45" shows the server's two numbers side by side. */
export function formatChangeWords(change: FormatChange): FormatChangeWords {
  const from = formatLabel(change.from_format);
  const to = formatLabel(change.to_format);
  const total = t('venueToday.move.formatChange.totalPaid', { amount: formatEuros(change.total_paid_cents) });
  const venue = t('venueToday.move.formatChange.venueGets', { amount: formatEuros(change.venue_gets_cents) });
  if (change.direction === 'bigger') {
    return {
      from,
      to,
      main: t('venueToday.move.formatChange.charge', { amount: formatEuros(change.charge_cents) }),
      lines: [
        t('venueToday.move.formatChange.priceDifference', { amount: formatEuros(change.price_difference_cents) }),
        t('venueToday.move.formatChange.extraPeople', {
          count: change.extra_players,
          fee: formatEuros(change.fee_per_player_cents),
        }),
        total,
        venue,
      ],
      note: t('venueToday.move.formatChange.movesWhenPaid'),
    };
  }
  return {
    from,
    to,
    main: t('venueToday.move.formatChange.refund', { amount: formatEuros(change.refund_cents) }),
    lines: [t('venueToday.move.formatChange.feeStays'), total, venue],
    note: null,
  };
}

// ---- Format changes waiting for the booker -----------------------------------

/** An open format change (booking_format_moves; never its Stripe ids):
 *  charging (the card is being charged) or awaiting_booker (the booker has
 *  until pay_by to pay in the app). Its target is held meanwhile. */
export type FormatWait = {
  id: string;
  booking_id: string;
  direction: 'bigger' | 'smaller';
  to_day: string;
  to_start_time: string;
  to_end_time: string;
  to_pitch_ids: string[];
  to_format: string;
  amount_cents: number;
  status: 'charging' | 'awaiting_booker';
  pay_by: string;
};

const WAIT_COLUMNS = 'id, booking_id, direction, to_day, to_start_time, to_end_time, to_pitch_ids, to_format, amount_cents, status, pay_by';
const OPEN = ['charging', 'awaiting_booker'];

/** The open format changes that hold a slot on day, or belong to one of the
 *  day's bookings (whose target may be another day). */
export async function fetchFormatWaits(day: string, bookingIds: string[]): Promise<{ data: FormatWait[] } | { error: string }> {
  const query = supabase.from('booking_format_moves').select(WAIT_COLUMNS).in('status', OPEN);
  const { data, error } =
    bookingIds.length > 0
      ? await query.or(`to_day.eq.${day},booking_id.in.(${bookingIds.join(',')})`)
      : await query.eq('to_day', day);
  if (error || !Array.isArray(data)) return { error: error?.message ?? 'no_data' };
  return { data: data as FormatWait[] };
}

function minutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

/** The change holding this pitch's half hour from start on the board's day,
 *  or null. Another venue's pitches never match. */
export function heldOn(waits: FormatWait[], board: DayBoard, pitchId: string, start: string): FormatWait | null {
  const from = minutes(start);
  return (
    waits.find(
      (w) =>
        w.to_day === board.day &&
        w.to_pitch_ids.includes(pitchId) &&
        board.pitches.some((p) => p.id === pitchId) &&
        minutes(w.to_start_time) < from + 30 &&
        from < minutes(w.to_end_time),
    ) ?? null
  );
}

/** The booking's own open change, or null. */
export function waitFor(waits: FormatWait[], bookingId: string): FormatWait | null {
  return waits.find((w) => w.booking_id === bookingId) ?? null;
}

export type WaitWords = { title: string; payBy: string; amount: string; to: string; format: string };

/** «Αναμονή πληρωμής», «Πληρωμή έως 18:15» (Cyprus time), the server's
 *  amount and where the booking goes once it is paid. */
export function waitWords(wait: FormatWait, pitches: BoardPitch[], now: Date): WaitWords {
  return {
    title: t('venueToday.move.awaiting'),
    payBy: t('venueToday.move.payBy', { time: momentLabel(wait.pay_by, now) }),
    amount: formatEuros(wait.amount_cents),
    to: slotWords(wait.to_day, wait.to_start_time, wait.to_pitch_ids, pitches),
    format: formatLabel(wait.to_format),
  };
}

// ---- Asking the server ------------------------------------------------------

export type CheckAnswer =
  | { status: 'ok'; check: MoveCheck }
  | { status: 'refused'; reason: string; check: MoveCheck | null };

type CheckFn = (
  bookingId: string,
  day: string,
  start: string,
  pitchIds: string[],
  format: string | null,
) => Promise<{ data: MoveCheck } | { reason: string; detail?: string }>;

/** One booking's checks while it is dragged or picked: each slot is asked
 *  once; an answer to an older question than the latest comes back null. */
export function createMoveChecker(bookingId: string, check: CheckFn) {
  const answers = new Map<string, CheckAnswer>();
  let latest = 0;
  return {
    async ask(target: MoveTarget): Promise<CheckAnswer | null> {
      const id = ++latest;
      const format = target.format ?? null;
      const key = `${target.day}|${target.start}|${target.pitchIds.join(',')}|${format ?? ''}`;
      let answer = answers.get(key);
      if (!answer) {
        const result = await check(bookingId, target.day, target.start, target.pitchIds, format);
        if ('data' in result) {
          answer = result.data.ok
            ? { status: 'ok', check: result.data }
            : { status: 'refused', reason: moveReasonWords(result.data.reason, result.data.payment_taken_at ?? null), check: result.data };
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
