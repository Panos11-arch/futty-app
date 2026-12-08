// The venue dashboard's Today screens (P6c; docs/specs/13-payments-bookings.md
// "Venue dashboard" and "Weather, condition warnings and blocking pitches",
// spec 05 section 12). Every read and write goes to the P6a server functions
// with ids and choices only, and every amount shown is one the server
// returned. The app never computes an amount. The one amount it sends is a
// walk-in or phone booking's price, and only when staff changed the venue's
// price (spec 13: that money never goes through Futty or Stripe).
import { describeFunctionError } from '@/lib/edge-functions';
import { cancelBooking, getCancellationQuote, type CancellationQuote } from '@/lib/booking-actions';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { greekDayLabel, relativeDayLabel } from '@/lib/i18n/format';

// ---- What the server returns -------------------------------------------

export type BoardPitch = { id: string; name: string; size: string | null; formats: string[]; is_open: boolean };

/** One booking on venue_day_board. 'app' is a player's booking, 'counter' a
 *  walk-in or phone booking, 'owner_block' the venue's own training slot. */
export type BoardBooking = {
  id: string;
  kind: string;
  status: string;
  start_time: string;
  end_time: string;
  format: string | null;
  capacity: number | null;
  note: string | null;
  pitch_ids: string[];
  // An app booking:
  booker_name?: string | null;
  payment_mode?: string | null;
  joined?: number;
  unpaid?: number;
  cash_to_tick?: number;
  // A walk-in or phone booking:
  source?: 'walk_in' | 'phone';
  contact_name?: string | null;
  venue_price_cents?: number | null;
  charged_cents?: number;
  paid_method?: 'cash' | 'card' | null;
};

/** A pitch (or every pitch, pitch_id null) closed to new bookings for the
 *  day (starts_at null) or a time range. */
export type BoardBlock = {
  id: string;
  pitch_id: string | null;
  starts_at: string | null;
  ends_at: string | null;
  reason: string | null;
};

/** "Conditions may be unsuitable", for a day or a time range. */
export type BoardFlag = {
  id: string;
  pitch_id: string | null;
  starts_at: string | null;
  ends_at: string | null;
  note: string | null;
};

export type DayBoard = {
  venue_id: string;
  day: string;
  pitches: BoardPitch[];
  bookings: BoardBooking[];
  blocks: BoardBlock[];
  flags: BoardFlag[];
};

export type RosterState = 'in_app' | 'cash' | 'cash_paid' | 'unpaid' | 'covered';

export type RosterPlayer = {
  share_id: string;
  profile_id: string;
  name: string | null;
  is_booker: boolean;
  payment_method: string | null;
  state: RosterState;
  amount_cents: number;
  pitch_cents: number;
  fee_cents: number;
  cash_cents: number;
  checked_in: boolean;
  /** P6e no-shows: the server's attendance (null with no match, or a void one). */
  attendance: Attendance | null;
  /** How they checked in, if they did. */
  check_in_method: CheckInMethod | null;
  /** Staff can tick them as arrived now (the server's own checks). */
  can_mark_arrived: boolean;
  /** Staff can undo their own tick now: never a QR or captain check-in, nor once they voted. */
  can_unmark_arrived: boolean;
  /** Their final no-shows at this venue. */
  no_show_count: number;
};

/** P6e (spec 13 "No-shows"): not_yet until 1 hour after the end, missing
 *  until the result deadline, then a final no_show. */
export type Attendance = 'checked_in' | 'not_yet' | 'missing' | 'no_show';

export type CheckInMethod = 'qr' | 'captain' | 'venue';

type RosterBase = {
  booking_id: string;
  status: string;
  booking_day: string;
  start_time: string;
  end_time: string;
  format: string | null;
  capacity: number | null;
  note: string | null;
};

/** A player the venue offered (P6e, spec 13 "Venue-offered players"). An
 *  offer still unanswered at kickoff reads as lapsed (the server says so). */
export type VenuePlayerState = 'offered' | 'accepted' | 'declined' | 'withdrawn' | 'removed' | 'lapsed';

export type RosterVenuePlayer = {
  id: string;
  name: string;
  state: VenuePlayerState;
  offered_at: string;
  answered_at: string | null;
  can_withdraw: boolean;
};

export type AppRoster = RosterBase & {
  kind: 'app';
  payment_mode: string | null;
  booker_name: string | null;
  match_id: string | null;
  collection_started: boolean;
  can_run_collection: boolean;
  /** P6e: every player the venue offered to this game. */
  venue_players: RosterVenuePlayer[];
  /** P6e: whether staff can offer one now (the server's own checks). */
  can_offer_player: boolean;
  players: RosterPlayer[];
};

export type CounterRoster = RosterBase & {
  kind: 'counter';
  source: 'walk_in' | 'phone';
  contact: { id: string; name: string; phone: string | null };
  venue_price_cents: number | null;
  charged_cents: number;
  paid_method: 'cash' | 'card' | null;
  paid_at: string | null;
  cancelled_at: string | null;
  players: [];
};

/** The venue's own training slot (or anything else with no players). */
export type OtherRoster = RosterBase & { kind: 'owner_block'; players: [] };

export type Roster = AppRoster | CounterRoster | OtherRoster;

// ---- Reads -------------------------------------------------------------

export function fetchDayBoard(venueId: string, day: string) {
  return supabase.rpc('venue_day_board', { p_venue_id: venueId, p_day: day });
}

export function fetchRoster(bookingId: string) {
  return supabase.rpc('venue_booking_roster', { p_booking_id: bookingId });
}

export type Slot = { venueId: string; day: string; start: string; end: string; format: string };

/** The venue's price for a slot, to prefill a walk-in (null: no price set). */
export function fetchSlotPrice(slot: Slot) {
  return supabase.rpc('slot_price_cents', {
    p_venue_id: slot.venueId,
    p_day: slot.day,
    p_start: slot.start,
    p_end: slot.end,
    p_format: slot.format,
  });
}

/** What happens to every player's money if the venue cancels. Nothing changes. */
export function fetchVenueQuote(bookingId: string) {
  return getCancellationQuote(bookingId, 'venue');
}

// ---- Writes ------------------------------------------------------------

/** Staff tick an app player's cash as paid (the server records the share's
 *  pitch part once). */
export function markCashReceived(shareId: string) {
  return supabase.rpc('mark_cash_received', { p_share_id: shareId });
}

/** Runs collection now instead of 2 hours after the game. */
export function requestCollection(bookingId: string) {
  return supabase.rpc('request_collection', { p_booking_id: bookingId });
}

/** P6e: offers a player by name to a short app game. He plays free: the
 *  team's top-up covers his spot, so nothing about money is sent. */
export function offerVenuePlayer(bookingId: string, name: string) {
  return supabase.rpc('offer_venue_player', { p_booking_id: bookingId, p_name: name.trim() });
}

/** P6e: withdraws an offered or accepted player; the booker is told. */
export function withdrawVenuePlayer(offerId: string) {
  return supabase.rpc('withdraw_venue_player', { p_offer_id: offerId });
}

/** N2: "We offer players", off until staff turn it on. Teams can ask the
 *  venue for a player only while it's on. */
export function setOffersVenuePlayers(venueId: string, on: boolean) {
  return supabase.rpc('set_venue_offers_players', { p_venue_id: venueId, p_on: on });
}

/** N2: a team's open request for venue players (venue_open_player_requests). */
export type OpenPlayerRequest = {
  id: string;
  booking_id: string;
  booking_day: string;
  start_time: string;
  end_time: string;
  /** The team's name, or the booker's. */
  requested_by: string;
  players: number;
  players_added: number;
};

/** N2: the venue's open requests, games not yet started, soonest first. */
export function fetchOpenPlayerRequests(venueId: string) {
  return supabase.rpc('venue_open_player_requests', { p_venue_id: venueId });
}

/** N2: a request's facts, one per pill: how many, and how many added so far. */
export function playerRequestFacts(request: Pick<OpenPlayerRequest, 'players' | 'players_added'>): string[] {
  const facts = [request.players === 1 ? '1 player' : `${request.players} players`];
  if (request.players_added > 0) facts.push(`${request.players_added} added`);
  return facts;
}

/** P6e no-shows: staff tick a player who came but didn't scan. Counts as a
 *  check-in like any other; no money moves. */
export function markArrived(matchId: string, profileId: string) {
  return supabase.rpc('venue_mark_arrived', { p_match_id: matchId, p_profile_id: profileId });
}

/** P6e no-shows: staff undo their own tick (never a QR or captain check-in). */
export function unmarkArrived(matchId: string, profileId: string) {
  return supabase.rpc('venue_unmark_arrived', { p_match_id: matchId, p_profile_id: profileId });
}

export type CounterBookingInput = Slot & {
  source: 'walk_in' | 'phone';
  contactName: string;
  contactPhone: string;
  pitchId: string | null;
  /** Null unless staff changed the venue's price: the server fills it in. */
  chargedCents: number | null;
  /** Paid now at the counter, or null to mark it paid later. */
  paidMethod: 'cash' | 'card' | null;
};

export function addCounterBooking(input: CounterBookingInput) {
  return supabase.rpc('add_counter_booking', {
    p_venue_id: input.venueId,
    p_day: input.day,
    p_start: input.start,
    p_end: input.end,
    p_format: input.format,
    p_source: input.source,
    p_contact_name: input.contactName,
    p_contact_phone: blankToNull(input.contactPhone),
    p_pitch_id: input.pitchId,
    p_charged_cents: input.chargedCents,
    p_paid_method: input.paidMethod,
  });
}

export function markCounterPaid(bookingId: string, method: 'cash' | 'card') {
  return supabase.rpc('mark_counter_paid', { p_booking_id: bookingId, p_method: method });
}

export function cancelCounterBooking(bookingId: string) {
  return supabase.rpc('cancel_counter_booking', { p_booking_id: bookingId });
}

/** A day (start and end null) or a time range, on one pitch or all (null). */
export type MarkInput = {
  venueId: string;
  day: string;
  start: string | null;
  end: string | null;
  pitchId: string | null;
};

/** "Conditions may be unsuitable": the server tells every player still in
 *  each game it covers. */
export function flagConditions(input: MarkInput & { note: string | null }) {
  return supabase.rpc('flag_conditions', {
    p_venue_id: input.venueId,
    p_day: input.day,
    p_start: input.start,
    p_end: input.end,
    p_pitch_id: input.pitchId,
    p_note: blankToNull(input.note),
  });
}

export function clearConditions(flagId: string) {
  return supabase.rpc('clear_conditions', { p_flag_id: flagId });
}

export function setAllows6v6(venueId: string, allowed: boolean) {
  return supabase.rpc('set_venue_allows_6v6', { p_venue_id: venueId, p_allowed: allowed });
}

// ---- Blocking, with its clashes (doc 28 prompt 1; spec 13 "Blocking
// pitches", decided 18 November) -------------------------------------------
// Before a block is saved, staff see every booking it clashes with
// (venue_block_clashes), may move an app booking to a free pitch
// (venue_move_booking), and confirm: venue_add_block cancels whatever still
// clashes (the venue cancel; walk-ins as the dashboard's own cancel) and
// saves the block, in one transaction, refusing if the list changed since
// staff saw it. Every list, amount and quote is the server's.

/** A free pitch, or combination, of the same size an app booking can move to. */
export type BlockMove = { pitch_ids: string[]; pitch_names: string[] };

type ClashBase = {
  id: string;
  start_time: string;
  end_time: string;
  format: string | null;
  /** Kicked off: it stays on, and saving the block doesn't touch it. */
  started: boolean;
  pitch_ids: string[];
  pitch_names: string[];
};

export type AppClash = ClashBase & {
  kind: 'app';
  booker_name: string | null;
  status: string;
  payment_mode: string | null;
  capacity: number | null;
  /** Still in, as everywhere on the dashboard. */
  joined: number;
  unpaid: number;
  /** Made before P4a: no venue cancel, so staff move or cancel it first. */
  legacy: boolean;
  quote: string | null;
  venue_stripe_fee_cents: number;
  moves: BlockMove[];
};

export type CounterClash = ClashBase & {
  kind: 'counter';
  source: 'walk_in' | 'phone';
  contact_name: string | null;
  phone: string | null;
  paid: boolean;
  /** What they paid at the counter (0 unless paid). */
  refund_cents: number;
};

export type BlockClash = AppClash | CounterClash;

export type BlockClashes = {
  clashes: BlockClash[];
  /** Stripe's fees the venue would owe for every app booking cancelled. */
  venue_stripe_fee_cents: number;
  /** One hash over the whole list: venue_add_block refuses another. */
  quote: string;
};

/** A walk-in or phone booking saving the block cancelled: staff phone them. */
export type CallContact = {
  booking_id: string;
  source: 'walk_in' | 'phone';
  contact_name: string | null;
  phone: string | null;
  start_time: string;
  refund_cents: number;
};

export type BlockSaved = { block_id: string; cancelled: number; call_them: CallContact[] };

export type BlockInput = MarkInput & { reason: string | null };

/** What blocking this range would clash with. Nothing changes. */
export function fetchBlockClashes(input: MarkInput) {
  return supabase.rpc('venue_block_clashes', {
    p_venue_id: input.venueId,
    p_pitch_id: input.pitchId,
    p_day: input.day,
    p_start: input.start,
    p_end: input.end,
  });
}

/** Moves an app booking to one of the server's moves, at the same time. */
export function moveBooking(bookingId: string, pitchIds: string[]) {
  return supabase.rpc('venue_move_booking', { p_booking_id: bookingId, p_pitch_ids: pitchIds });
}

/** Saves the block, cancelling what still clashes, only if the list is still
 *  the one whose quote staff saw. Removing a block stays removeBlock. */
export function addBlock(input: BlockInput, expectedQuote: string) {
  return supabase.rpc('venue_add_block', {
    p_venue_id: input.venueId,
    p_pitch_id: input.pitchId,
    p_day: input.day,
    p_start: input.start,
    p_end: input.end,
    p_reason: blankToNull(input.reason),
    p_expected_quote: expectedQuote,
  });
}

type Rpc = PromiseLike<{ data: unknown; error: { message: string } | null }>;

export type BlockStart =
  | { status: 'saved'; saved: BlockSaved }
  | { status: 'clashes'; clashes: BlockClashes }
  | { status: 'error'; message: string };

/** The Block button: lists the clashes. With none, the block is saved
 *  straight away (staff already confirmed on the Block sheet); otherwise the
 *  list comes back for the clash sheet. */
export async function startBlock(input: BlockInput): Promise<BlockStart> {
  const list = await (fetchBlockClashes(input) as Rpc);
  if (list.error || !list.data) return { status: 'error', message: describeVenueError(list.error?.message ?? '') };
  const clashes = list.data as BlockClashes;
  if (clashes.clashes.length > 0) return { status: 'clashes', clashes };
  const result = await confirmBlock(input, clashes.quote);
  // Something landed in the slot meanwhile: show it.
  return result.status === 'changed' ? { status: 'clashes', clashes: result.clashes } : result;
}

export type BlockConfirm =
  | { status: 'saved'; saved: BlockSaved }
  | { status: 'changed'; clashes: BlockClashes; message: string }
  | { status: 'error'; message: string };

/** Confirm on the clash sheet: saves with the quote shown. If the list
 *  changed meanwhile, the new one comes back to be shown and confirmed again. */
export async function confirmBlock(input: BlockInput, quote: string): Promise<BlockConfirm> {
  const { data, error } = await (addBlock(input, quote) as Rpc);
  if (!error && data) return { status: 'saved', saved: data as BlockSaved };
  const code = error?.message ?? '';
  if (code !== 'clashes_changed') return { status: 'error', message: describeVenueError(code) };
  const again = await (fetchBlockClashes(input) as Rpc);
  if (again.error || !again.data) return { status: 'error', message: describeVenueError(again.error?.message ?? '') };
  return { status: 'changed', clashes: again.data as BlockClashes, message: describeVenueError(code) };
}

const PAYMENT_MODE_WORDS: Record<string, string> = {
  pay_all: 'Booker pays all',
  each_pays_own_spot: 'Each pays',
  each_pays_responsible: 'Each pays',
  gipedo_pano: 'Gipedo Pano',
};

/** '7 of 10 in · 1 unpaid · Each pays', with the server's counts. */
export function appClashSummary(clash: AppClash): string {
  const parts = [`${clash.joined} of ${clash.capacity ?? 0} in`];
  if (clash.unpaid > 0) parts.push(`${clash.unpaid} unpaid`);
  const mode = clash.payment_mode ? PAYMENT_MODE_WORDS[clash.payment_mode] : null;
  if (mode) parts.push(mode);
  return parts.join(' · ');
}

/** 'Phone · +35799000002 · Paid €45.00', with the server's amount. */
export function counterClashSummary(clash: CounterClash): string {
  const parts = [clash.source === 'phone' ? 'Phone' : 'Walk-in'];
  if (clash.phone) parts.push(clash.phone);
  if (!clash.paid) parts.push('Not paid');
  else parts.push(clash.refund_cents > 0 ? `Paid ${formatEuros(clash.refund_cents)}` : 'Free');
  return parts.join(' · ');
}

export function clashTime(clash: BlockClash): string {
  return `${hhmm(clash.start_time)}–${hhmm(clash.end_time)}`;
}

export function clashTitle(clash: BlockClash): string {
  if (clash.kind === 'app') return clash.booker_name ?? 'App booking';
  return clash.contact_name ?? (clash.source === 'phone' ? 'Phone' : 'Walk-in');
}

/** 'Pitch 4 + Pitch 5', as the move notice names it. */
export function moveLabel(move: BlockMove): string {
  return move.pitch_names.join(' + ');
}

/** Spec 13's line before confirming, with the server's total; none at €0. */
export function blockFeeLine(list: BlockClashes): string | null {
  return list.venue_stripe_fee_cents > 0
    ? `Stripe's fees on these payments: ${formatEuros(list.venue_stripe_fee_cents)}`
    : null;
}

/** Spec 13's line for a cancelled walk-in paid at the counter. */
export function counterRefundLine(refundCents: number): string | null {
  return refundCents > 0 ? `They paid ${formatEuros(refundCents)} at the counter — refund it.` : null;
}

/** How many bookings saving would cancel: every clash not yet started. */
export function clashesToCancel(list: BlockClashes): number {
  return list.clashes.filter((c) => !c.started).length;
}

/** An older app booking still clashing: venue_add_block refuses it. */
export function blocksOnLegacy(list: BlockClashes): boolean {
  return list.clashes.some((c) => c.kind === 'app' && c.legacy && !c.started);
}

/** Reopens the slot to new bookings; existing bookings are never touched
 *  (spec 13, decided 14 November). */
export function removeBlock(blockId: string) {
  return supabase.from('venue_blocks').delete().eq('id', blockId);
}

export type VenueCancelResult =
  | { status: 'cancelled' }
  | { status: 'changed'; quote: CancellationQuote }
  | { status: 'error'; message: string };

/** The second tap: cancels exactly the quote shown. If what would happen has
 *  changed since, the new quote comes back to be shown and confirmed again. */
export async function confirmVenueCancel(
  bookingId: string,
  quote: string,
  deps: { quote: (bookingId: string) => PromiseLike<{ data: unknown; error: { message: string } | null }> } = {
    quote: fetchVenueQuote,
  },
): Promise<VenueCancelResult> {
  const { error } = await cancelBooking(bookingId, { scope: 'venue', quote });
  if (!error) return { status: 'cancelled' };
  const code = await describeFunctionError(error);
  if (code !== 'quote_changed') return { status: 'error', message: describeVenueError(code) };
  const again = await deps.quote(bookingId);
  if (again.error || !again.data) {
    return { status: 'error', message: describeVenueError(again.error?.message ?? '') };
  }
  return { status: 'changed', quote: again.data as CancellationQuote };
}

function blankToNull(text: string | null): string | null {
  return text && text.trim() ? text.trim() : null;
}

// ---- Days, in Cyprus time ----------------------------------------------

const cyprusDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Nicosia',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today's date in Cyprus (YYYY-MM-DD), whatever the phone's time zone. */
export function cyprusToday(now: Date = new Date()): string {
  const parts: Record<string, string> = {};
  for (const part of cyprusDate.formatToParts(now)) parts[part.type] = part.value;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const cyprusClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Nicosia',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** The time now in Cyprus (HH:MM), whatever the phone's time zone. */
export function cyprusNow(now: Date = new Date()): string {
  const parts: Record<string, string> = {};
  for (const part of cyprusClock.formatToParts(now)) parts[part.type] = part.value;
  return `${parts.hour}:${parts.minute}`;
}

/** A half hour on the calendar is past once it has ended (Cyprus time):
 *  every slot of an earlier day, none of a later one. The server takes a
 *  walk-in until its game has ended, so a half hour still running isn't. */
export function slotIsPast(start: string, day: string, today: string, now: string): boolean {
  if (day !== today) return day < today;
  return halfHourAfter(start) <= now;
}

function dayToUtc(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(day: string, n: number): string {
  const date = dayToUtc(day);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/** 0 for Monday to 6 for Sunday, for a Cyprus date (YYYY-MM-DD). */
export function weekdayIndex(day: string): number {
  return (dayToUtc(day).getUTCDay() + 6) % 7;
}

/** A weekly series: the first date on that weekday (0 = Monday) from today
 *  (a Cyprus date, today included), then every 7 days, `weeks` dates in all. */
export function weekdayDates(index: number, weeks: number, today: string): string[] {
  const first = addDays(today, (index - weekdayIndex(today) + 7) % 7);
  return Array.from({ length: weeks }, (_, i) => addDays(first, i * 7));
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayInWords(day: string): string {
  const greek = greekDayLabel(day, { weekday: 'short', day: 'numeric', month: 'short' });
  if (greek) return greek;
  const date = dayToUtc(day);
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

export function dayTitle(day: string, today: string): string {
  return relativeDayLabel(day, today) ?? dayInWords(day);
}

/** The hero's date pill ("Sat 5 Dec"), never the raw YYYY-MM-DD; null when
 *  the title already shows the date. */
export function dayDatePill(day: string, today: string): string | null {
  const words = dayInWords(day);
  return dayTitle(day, today) === words ? null : words;
}

// ---- Labels ------------------------------------------------------------

/** '18:00:00' -> '18:00'. */
export function hhmm(time: string): string {
  return time.slice(0, 5);
}

export function kindLabel(booking: BoardBooking): string {
  if (booking.kind === 'counter') return booking.source === 'phone' ? 'Phone' : 'Walk-in';
  if (booking.kind === 'app') return 'App';
  return 'Training';
}

export function bookingTitle(booking: BoardBooking): string {
  if (booking.kind === 'counter') return booking.contact_name ?? kindLabel(booking);
  if (booking.kind === 'app') return booking.booker_name ?? 'App booking';
  return booking.note ?? 'Training';
}

/** One line under the title, with the server's amounts and counts. */
export function bookingSummary(booking: BoardBooking): string {
  if (booking.kind === 'counter') {
    const charged = booking.charged_cents ?? 0;
    if (charged === 0) return 'Free';
    return `${booking.paid_method ? `Paid ${booking.paid_method}` : 'Not paid'} · ${formatEuros(charged)}`;
  }
  if (booking.kind === 'app') {
    const parts = [`${booking.joined ?? 0} of ${booking.capacity ?? 0} in`];
    if (booking.unpaid) parts.push(`${booking.unpaid} unpaid`);
    if (booking.cash_to_tick) parts.push(`${booking.cash_to_tick} cash to tick`);
    return parts.join(' · ');
  }
  return '';
}

/** Each player's payment choice and state (spec 13 "Cash at the venue"). */
export function rosterStateLabel(state: RosterState): {
  label: string;
  tone: 'success' | 'warning' | 'inkMuted';
} {
  switch (state) {
    case 'in_app':
      return { label: 'Paid in app', tone: 'success' };
    case 'cash':
      return { label: 'Cash, not yet paid', tone: 'warning' };
    case 'cash_paid':
      return { label: 'Cash, paid', tone: 'success' };
    case 'unpaid':
      return { label: 'Unpaid', tone: 'warning' };
    case 'covered':
      return { label: 'Paid by the booker', tone: 'inkMuted' };
  }
}

/** A venue player's state, in words for staff. */
export function venuePlayerStateLabel(state: VenuePlayerState): {
  label: string;
  tone: 'success' | 'warning' | 'inkMuted';
} {
  switch (state) {
    case 'offered':
      return { label: 'Offered, waiting for the booker', tone: 'warning' };
    case 'accepted':
      return { label: 'Accepted', tone: 'success' };
    case 'declined':
      return { label: 'Declined by the booker', tone: 'inkMuted' };
    case 'withdrawn':
      return { label: 'Withdrawn', tone: 'inkMuted' };
    case 'removed':
      return { label: 'Removed by the booker', tone: 'inkMuted' };
    case 'lapsed':
      return { label: 'Not answered before kickoff', tone: 'inkMuted' };
  }
}

/** P6e: a player's attendance, in words for staff (spec 13 "No-shows"). Null
 *  when the server sends none: no match yet, or a void one. */
export function attendanceLabel(
  attendance: Attendance | null,
  method: CheckInMethod | null,
): { label: string; tone: 'success' | 'warning' | 'danger' | 'inkMuted' } | null {
  switch (attendance) {
    case 'checked_in':
      return { label: method === 'venue' ? 'Ticked by venue' : 'Checked in', tone: 'success' };
    case 'not_yet':
      return { label: 'Not checked in yet', tone: 'inkMuted' };
    case 'missing':
      return { label: "Didn't check in", tone: 'warning' };
    case 'no_show':
      return { label: 'No-show', tone: 'danger' };
    default:
      return null;
  }
}

/** P6e: '2 no-shows here' under a player on the roster; nothing for none. */
export function noShowsCaption(count: number): string | null {
  if (count <= 0) return null;
  return `${count} no-show${count === 1 ? '' : 's'} here`;
}

type Mark = { pitch_id: string | null; starts_at: string | null; ends_at: string | null };

/** 'All pitches · All day', 'Pitch 1 · 19:00–20:30'. */
export function markLabel(board: DayBoard, mark: Mark): string {
  const pitch = mark.pitch_id
    ? board.pitches.find((p) => p.id === mark.pitch_id)?.name ?? 'A pitch'
    : 'All pitches';
  const time = mark.starts_at && mark.ends_at ? `${hhmm(mark.starts_at)}–${hhmm(mark.ends_at)}` : 'All day';
  return `${pitch} · ${time}`;
}

// ---- The calendar ------------------------------------------------------

const GRID_START = 7 * 60;
const GRID_END = 24 * 60;
const SLOT_MINUTES = 30;

/** Every half hour the calendar shows, 07:00 to 23:30, as the Book flow offers. */
export const SLOT_STARTS: string[] = Array.from({ length: (GRID_END - GRID_START) / SLOT_MINUTES }, (_, i) =>
  toHhmm(GRID_START + i * SLOT_MINUTES),
);

function toHhmm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** '18:30' -> '19:00': the end of the half-hour slot that starts then. */
export function halfHourAfter(start: string): string {
  return toHhmm(toMinutes(start) + SLOT_MINUTES);
}

/** Game lengths, as the Book flow offers them (spec 13 "Booking screens"). */
export const GAME_LENGTHS = [60, 90, 120];

/** When a game of that length starting then ends, or null when it wouldn't
 *  end by midnight (spec 13 "Booking screens": a start time is offered only
 *  if the game ends by midnight). */
export function gameEnd(start: string, minutes: number): string | null {
  const end = toMinutes(start) + minutes;
  return end > GRID_END ? null : toHhmm(end);
}

/** Whether any game can start then and still end by midnight. */
export function canStartGame(start: string): boolean {
  return gameEnd(start, GAME_LENGTHS[0]) !== null;
}

function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

function covers(mark: Mark, pitchId: string, start: number, end: number): boolean {
  if (mark.pitch_id !== null && mark.pitch_id !== pitchId) return false;
  if (!mark.starts_at || !mark.ends_at) return true;
  return toMinutes(mark.starts_at) < end && start < toMinutes(mark.ends_at);
}

export type CalendarCell = {
  start: string;
  free: boolean;
  blocked: BoardBlock | null;
  flagged: BoardFlag | null;
};

/** `earlier`: it starts before the calendar's first row (07:00), so it's
 *  drawn from 07:00 and says so, never hidden. */
export type PlacedBooking = { booking: BoardBooking; row: number; span: number; flagged: boolean; earlier: boolean };

/** One pitch's day: its bookings placed by half-hour row, and each half hour
 *  with whether it's free, blocked or flagged. */
export function pitchColumn(board: DayBoard, pitchId: string): { bookings: PlacedBooking[]; cells: CalendarCell[] } {
  const onPitch = board.bookings.filter((b) => b.pitch_ids.includes(pitchId));
  const bookings = onPitch.map((booking) => {
    const from = toMinutes(booking.start_time);
    const to = toMinutes(booking.end_time);
    const start = Math.max(from, GRID_START);
    const end = Math.min(to, GRID_END);
    return {
      booking,
      row: (start - GRID_START) / SLOT_MINUTES,
      span: Math.max(1, Math.ceil((end - start) / SLOT_MINUTES)),
      flagged: board.flags.some((f) => covers(f, pitchId, from, to)),
      earlier: from < GRID_START,
    };
  });
  const cells = SLOT_STARTS.map((start) => {
    const from = toMinutes(start);
    const to = from + SLOT_MINUTES;
    return {
      start,
      free: !onPitch.some((b) => toMinutes(b.start_time) < to && from < toMinutes(b.end_time)),
      blocked: board.blocks.find((b) => covers(b, pitchId, from, to)) ?? null,
      flagged: board.flags.find((f) => covers(f, pitchId, from, to)) ?? null,
    };
  });
  return { bookings, cells };
}

/** Bookings that hold no named pitch (made before the pitch model). */
export function unassignedBookings(board: DayBoard): BoardBooking[] {
  return board.bookings.filter((b) => b.pitch_ids.length === 0);
}

// ---- The venue's cancel quote, in words ----------------------------------

type QuoteLine = CancellationQuote['lines'][number] & { cash_back_cents?: number };

/** Whether cancelling gives anyone something back: a card refund, credit
 *  that paid for a share, or cash to hand back. When nobody has paid, the
 *  confirm button just says "Cancel booking". */
export function quoteMovesMoney(quote: CancellationQuote): boolean {
  return (quote.lines as QuoteLine[]).some(
    (l) => l.refund_cents > 0 || l.credit_used_cents > 0 || (l.cash_back_cents ?? 0) > 0,
  );
}

/** What cancelling does to each player's money, with the server's amounts. */
export function venueQuoteWords(quote: CancellationQuote, roster: AppRoster): string[] {
  const names = new Map(roster.players.map((p) => [p.profile_id, p.name]));
  const words = ['Booking cancelled and pitches released. Every player is told.'];
  for (const line of quote.lines as QuoteLine[]) {
    if (line.share_id === null) {
      if (line.guarantee_id !== null && line.action === 'release' && quote.guarantee_hold_placed) {
        words.push("The booker's guarantee hold is released.");
      }
      continue;
    }
    const parts: string[] = [];
    if (line.action === 'refund') {
      // P1a: a booking under the 7 December policy: back to the card at once, no choice.
      if (line.paid_cents > 0) parts.push(`${formatEuros(line.paid_cents)} back to their card.`);
    } else if (line.refund_cents > 0) {
      parts.push(`${formatEuros(line.refund_cents)} back, by card refund or as credit at your venue, their choice.`);
    } else if (line.action === 'release' && line.paid_cents > 0) {
      parts.push(`their ${formatEuros(line.paid_cents)} hold is released.`);
    }
    if (line.credit_used_cents > 0) {
      parts.push(`${formatEuros(line.credit_used_cents)} goes back to their credit at your venue.`);
    }
    if ((line.cash_back_cents ?? 0) > 0) parts.push(`Hand back ${formatEuros(line.cash_back_cents!)} cash.`);
    words.push(`${names.get(line.profile_id) ?? 'A player'}: ${parts.length ? parts.join(' ') : 'nothing was taken.'}`);
  }
  // The server's figure, as it is; nothing when the venue owes nothing.
  const stripeFee = quote.venue_stripe_fee_cents ?? 0;
  if (stripeFee > 0) {
    words.push(`Stripe's fees on these payments: ${formatEuros(stripeFee)}. This comes off your next payout.`);
  }
  return words;
}

// ---- Errors --------------------------------------------------------------

/** P6e: offer_venue_player's and withdraw_venue_player's refusals; anything
 *  else reads as the dashboard's other refusals do. */
export function describeVenuePlayerError(code: string): string {
  switch (code) {
    case 'name_required':
      return 'Enter the player’s name.';
    case 'name_too_long':
      return 'That name is too long. Use a shorter one.';
    case 'no_empty_spot':
      return 'Every spot in this game is taken or already offered.';
    case 'not_each_pays':
      return 'Offer a player only when each pays their own share.';
    case 'booking_not_confirmed':
      return 'The booker hasn’t paid, so no player can be offered.';
    case 'counter_booking':
    case 'not_an_app_booking':
      return 'You can offer a player only to an app booking.';
    case 'booking_started':
      return 'This game has already started.';
    case 'offer_closed':
      return 'No answer before kickoff, so this offer has closed.';
    case 'offer_not_open':
      return 'This offer was already answered or withdrawn.';
    case 'offer_not_found':
      return 'This offer is no longer there.';
    default:
      return describeVenueError(code);
  }
}

/** P6e: venue_mark_arrived's and venue_unmark_arrived's refusals; anything
 *  else reads as the dashboard's other refusals do. */
export function describeAttendanceError(code: string): string {
  switch (code) {
    case 'check_in_used':
      return "They've already voted or rated, so this can't be undone.";
    case 'check_in_closed':
      return 'Check-in for this game is closed.';
    case 'not_in_match':
      return "This player doesn't hold a spot in this game.";
    case 'not_checked_in':
      return "This player isn't checked in.";
    case 'not_venue_check_in':
      return 'Checked in by them or their captain. Can’t undo here.';
    case 'match_not_found':
      return 'This game is no longer there.';
    default:
      return describeVenueError(code);
  }
}

/** The server's refusal, in words staff can act on. */
export function describeVenueError(code: string): string {
  switch (code) {
    case 'slot_blocked':
      return 'Pitch blocked then. Remove the block or pick another time.';
    case 'slot_full':
      return 'That pitch is taken then. Pick another time or pitch.';
    case 'outside_opening_hours':
      return "That's outside your opening hours.";
    case 'venue_closed':
      return "You're closed that day.";
    case 'slot_ended':
      return 'That game has already ended.';
    case 'price_required':
      return 'No price for that slot. Enter what you charged.';
    case 'name_required':
      return 'Enter the customer’s name.';
    case 'invalid_amount':
      return 'Enter a price of €0.00 or more.';
    case 'not_venue_staff':
      return "You're not staff at this venue.";
    case 'match_not_over':
      return 'Collection can run once the game has ended.';
    case 'already_collected':
    case 'collection_started':
      return 'Collection has already run for this game.';
    case 'already_cancelled':
    case 'booking_cancelled':
      return 'This booking is already cancelled.';
    case 'too_late_to_cancel':
    case 'game_started':
      return 'This game has started, so it can’t be cancelled.';
    case 'invalid_time_range':
      return 'Pick an end time after the start time.';
    case 'already_paid':
      return 'This booking is already marked paid.';
    case 'not_cash':
      return "This player isn't paying cash.";
    case 'share_not_active':
      return 'This player is no longer in the game.';
    case 'day_in_past':
      return 'That day has passed.';
    case 'flag_not_found':
      return 'That flag is already gone.';
    // Blocking with clashes (doc 28 prompt 1).
    case 'clashes_changed':
      return 'The games changed. Check the list again.';
    case 'legacy_booking':
      return 'Move or cancel the older booking first.';
    case 'pitch_blocked':
      return 'That pitch is blocked then. Pick another.';
    case 'invalid_pitches':
      return "That pitch can't take this game. Pick another.";
    case 'invalid_block_time':
      return 'Pick an end time after the start time.';
    case 'not_found':
      return 'This booking is no longer there.';
    default:
      return 'Something went wrong. Try again.';
  }
}
