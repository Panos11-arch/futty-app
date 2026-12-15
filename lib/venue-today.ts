// The venue dashboard's Today screens (P6c; docs/specs/13-payments-bookings.md
// "Venue dashboard" and "Weather, condition warnings and blocking pitches",
// spec 05 section 12). Every read and write goes to the P6a server functions
// with ids and choices only, and every amount shown is one the server
// returned. The app never computes an amount. The one amount it sends is a
// walk-in or phone booking's price, and only when staff changed the venue's
// price (spec 13: that money never goes through Futty or Stripe).
import { describeFunctionError } from '@/lib/edge-functions';
import { cancelBooking, getCancellationQuote, type CancellationPerson, type CancellationQuote } from '@/lib/booking-actions';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { greekDayLabel, relativeDayLabel, tCount } from '@/lib/i18n/format';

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
  const facts = [tCount('venueToday.requests.players', request.players)];
  if (request.players_added > 0) facts.push(tCount('venueToday.requests.added', request.players_added));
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

const PAYMENT_MODE_KEYS: Record<string, string> = {
  pay_all: 'venueToday.paymentModes.payAll',
  each_pays_own_spot: 'venueToday.paymentModes.eachPays',
  each_pays_responsible: 'venueToday.paymentModes.eachPays',
  gipedo_pano: 'venueToday.paymentModes.gipedoPano',
};

/** Whether the words files have this key (N4b-6a). */
function hasWords(key: string): boolean {
  return t(key, { defaultValue: '' }) !== '';
}

/** N4b-6a: a pitch format ('5-a-side') in the app's language, "5x5" in Greek
 *  (Dimitris, 8 December). A format the words files don't know shows as the
 *  server sent it. */
export function formatLabel(format: string): string {
  const size = /^(\d+)-a-side$/.exec(format)?.[1];
  return size && hasWords(`venueToday.formats.${size}`) ? t(`venueToday.formats.${size}`) : format;
}

/** '7 of 10 in': how many of an app game's spots are taken. Counted on
 *  joined: Greek says «Συμμετέχει 1» and «Συμμετέχουν 0 / 2» (Anghelo). */
export function joinedOf(joined: number, capacity: number): string {
  return tCount('venueToday.summary.joinedOf', joined, { joined, capacity });
}

/** '7 of 10 in · 1 unpaid · Each pays', with the server's counts. */
export function appClashSummary(clash: AppClash): string {
  const parts = [joinedOf(clash.joined, clash.capacity ?? 0)];
  if (clash.unpaid > 0) parts.push(tCount('venueToday.summary.unpaid', clash.unpaid));
  const mode = clash.payment_mode ? PAYMENT_MODE_KEYS[clash.payment_mode] : null;
  if (mode) parts.push(t(mode));
  return parts.join(' · ');
}

/** 'Phone · +35799000002 · Paid €45.00', with the server's amount. */
export function counterClashSummary(clash: CounterClash): string {
  const parts = [sourceLabel(clash.source)];
  if (clash.phone) parts.push(clash.phone);
  if (!clash.paid) parts.push(t('venueToday.summary.notPaid'));
  else {
    parts.push(
      clash.refund_cents > 0
        ? t('venueToday.summary.paidAmount', { amount: formatEuros(clash.refund_cents) })
        : t('venueToday.summary.free'),
    );
  }
  return parts.join(' · ');
}

export function clashTime(clash: BlockClash): string {
  return `${hhmm(clash.start_time)}–${hhmm(clash.end_time)}`;
}

export function clashTitle(clash: BlockClash): string {
  if (clash.kind === 'app') return clash.booker_name ?? t('venueToday.kinds.appBooking');
  return clash.contact_name ?? sourceLabel(clash.source);
}

/** 'Pitch 4 + Pitch 5', as the move notice names it. */
export function moveLabel(move: BlockMove): string {
  return move.pitch_names.join(' + ');
}

/** Spec 13's line before confirming, with the server's total; none at €0. */
export function blockFeeLine(list: BlockClashes): string | null {
  return list.venue_stripe_fee_cents > 0
    ? t('venueToday.clash.fee', { amount: formatEuros(list.venue_stripe_fee_cents) })
    : null;
}

/** Spec 13's line for a cancelled walk-in paid at the counter. */
export function counterRefundLine(refundCents: number): string | null {
  return refundCents > 0 ? t('venueToday.clash.counterRefund', { amount: formatEuros(refundCents) }) : null;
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

/** '2026-12-04' -> 'Fri 4 Dec' / «Παρ 4 Δεκ»: the short day, no year. */
export function dayInWords(day: string): string {
  const greek = greekDayLabel(day, { weekday: 'short', day: 'numeric', month: 'short' });
  if (greek) return greek;
  const date = dayToUtc(day);
  return t('venueToday.dayLabel', {
    weekday: t(`venueToday.days.${date.getUTCDay()}`),
    day: date.getUTCDate(),
    month: t(`venueToday.months.${date.getUTCMonth()}`),
  });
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

/** 'Walk-in' or 'Phone': how a walk-in or phone booking was made. */
export function sourceLabel(source: 'walk_in' | 'phone' | undefined): string {
  return t(source === 'phone' ? 'venueToday.kinds.phone' : 'venueToday.kinds.walkIn');
}

export function kindLabel(booking: BoardBooking): string {
  if (booking.kind === 'counter') return sourceLabel(booking.source);
  if (booking.kind === 'app') return t('venueToday.kinds.app');
  return t('venueToday.kinds.training');
}

export function bookingTitle(booking: BoardBooking): string {
  if (booking.kind === 'counter') return booking.contact_name ?? kindLabel(booking);
  if (booking.kind === 'app') return booking.booker_name ?? t('venueToday.kinds.appBooking');
  return booking.note ?? t('venueToday.kinds.training');
}

/** 'Paid cash' or 'Paid card' (the server's method), else 'Not paid'. */
export function paidMethodLabel(method: 'cash' | 'card' | null | undefined): string {
  if (method === 'cash') return t('venueToday.summary.paidCash');
  if (method === 'card') return t('venueToday.summary.paidCard');
  return t('venueToday.summary.notPaid');
}

/** One line under the title, with the server's amounts and counts. */
export function bookingSummary(booking: BoardBooking): string {
  if (booking.kind === 'counter') {
    const charged = booking.charged_cents ?? 0;
    if (charged === 0) return t('venueToday.summary.free');
    return [paidMethodLabel(booking.paid_method), formatEuros(charged)].join(' · ');
  }
  if (booking.kind === 'app') {
    const parts = [joinedOf(booking.joined ?? 0, booking.capacity ?? 0)];
    if (booking.unpaid) parts.push(tCount('venueToday.summary.unpaid', booking.unpaid));
    if (booking.cash_to_tick) parts.push(tCount('venueToday.summary.cashToTick', booking.cash_to_tick));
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
      return { label: t('venueToday.roster.inApp'), tone: 'success' };
    case 'cash':
      return { label: t('venueToday.roster.cash'), tone: 'warning' };
    case 'cash_paid':
      return { label: t('venueToday.roster.cashPaid'), tone: 'success' };
    case 'unpaid':
      return { label: t('venueToday.roster.unpaid'), tone: 'warning' };
    case 'covered':
      return { label: t('venueToday.roster.covered'), tone: 'inkMuted' };
  }
}

/** A venue player's state, in words for staff. */
export function venuePlayerStateLabel(state: VenuePlayerState): {
  label: string;
  tone: 'success' | 'warning' | 'inkMuted';
} {
  switch (state) {
    case 'offered':
      return { label: t('venueToday.venuePlayer.offered'), tone: 'warning' };
    case 'accepted':
      return { label: t('venueToday.venuePlayer.accepted'), tone: 'success' };
    case 'declined':
      return { label: t('venueToday.venuePlayer.declined'), tone: 'inkMuted' };
    case 'withdrawn':
      return { label: t('venueToday.venuePlayer.withdrawn'), tone: 'inkMuted' };
    case 'removed':
      return { label: t('venueToday.venuePlayer.removed'), tone: 'inkMuted' };
    case 'lapsed':
      return { label: t('venueToday.venuePlayer.lapsed'), tone: 'inkMuted' };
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
      return {
        label: t(method === 'venue' ? 'venueToday.attendance.tickedByVenue' : 'venueToday.attendance.checkedIn'),
        tone: 'success',
      };
    case 'not_yet':
      return { label: t('venueToday.attendance.notYet'), tone: 'inkMuted' };
    case 'missing':
      return { label: t('venueToday.attendance.missing'), tone: 'warning' };
    case 'no_show':
      return { label: t('venueToday.attendance.noShow'), tone: 'danger' };
    default:
      return null;
  }
}

/** P6e: '2 no-shows here' under a player on the roster; nothing for none. */
export function noShowsCaption(count: number): string | null {
  if (count <= 0) return null;
  return tCount('venueToday.attendance.noShows', count);
}

type Mark = { pitch_id: string | null; starts_at: string | null; ends_at: string | null };

/** 'All pitches · All day', 'Pitch 1 · 19:00–20:30'. */
export function markLabel(board: DayBoard, mark: Mark): string {
  const pitch = mark.pitch_id
    ? board.pitches.find((p) => p.id === mark.pitch_id)?.name ?? t('venueToday.marks.aPitch')
    : t('venueToday.marks.allPitches');
  const time =
    mark.starts_at && mark.ends_at ? `${hhmm(mark.starts_at)}–${hhmm(mark.ends_at)}` : t('venueToday.marks.allDay');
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

/** What cancelling does to each player's money, with the server's amounts:
 *  one sentence per person from the server's `people`, each person's lines
 *  already added up there (after a format change to a bigger size, the
 *  booker's share and the difference: spec 13 example J, €106.30). Nothing is
 *  added here. A server without `people` gives the share lines as they are. */
export function venueQuoteWords(quote: CancellationQuote, roster: AppRoster): string[] {
  const names = new Map(roster.players.map((p) => [p.profile_id, p.name]));
  const words = [t('venueToday.quote.intro')];
  const lines = quote.lines as QuoteLine[];
  const people: CancellationPerson[] = quote.people ?? lines.filter((l) => l.share_id !== null);
  for (const line of people) {
    const parts: string[] = [];
    if (line.action === 'refund') {
      // P1a: a booking under the 7 December policy: back to the card at once, no choice.
      if (line.paid_cents > 0) parts.push(t('venueToday.quote.toCard', { amount: formatEuros(line.paid_cents) }));
    } else if (line.refund_cents > 0) {
      parts.push(t('venueToday.quote.choice', { amount: formatEuros(line.refund_cents) }));
    } else if (line.action === 'release' && line.paid_cents > 0) {
      parts.push(t('venueToday.quote.holdReleased', { amount: formatEuros(line.paid_cents) }));
    }
    if (line.credit_used_cents > 0) {
      parts.push(t('venueToday.quote.creditBack', { amount: formatEuros(line.credit_used_cents) }));
    }
    if ((line.cash_back_cents ?? 0) > 0) {
      parts.push(t('venueToday.quote.cashBack', { amount: formatEuros(line.cash_back_cents!) }));
    }
    // Each part is a whole sentence of its own, after the player's name.
    words.push(
      t('venueToday.quote.line', {
        name: names.get(line.profile_id) ?? t('venueToday.sheet.aPlayer'),
        details: parts.length ? parts.join(' ') : t('venueToday.quote.nothingTaken'),
      }),
    );
  }
  for (const line of lines) {
    if (line.share_id === null && line.guarantee_id !== null && line.action === 'release' && quote.guarantee_hold_placed) {
      words.push(t('venueToday.quote.guaranteeReleased'));
    }
  }
  // The server's figure, as it is; nothing when the venue owes nothing.
  const stripeFee = quote.venue_stripe_fee_cents ?? 0;
  if (stripeFee > 0) {
    words.push(t('venueToday.quote.stripeFee', { amount: formatEuros(stripeFee) }));
  }
  return words;
}

// ---- Errors --------------------------------------------------------------
// N4b-6a: each refusal is a key under venueToday.errors; codes that read the
// same share one key.

const VENUE_PLAYER_SAME_AS: Record<string, string> = { counter_booking: 'not_an_app_booking' };
const VENUE_SAME_AS: Record<string, string> = {
  collection_started: 'already_collected',
  booking_cancelled: 'already_cancelled',
  too_late_to_cancel: 'game_started',
  invalid_block_time: 'invalid_time_range',
};

const REFUSAL_KEYS = {
  venue: (code: string) => `venueToday.errors.venue.${code}`,
  venuePlayer: (code: string) => `venueToday.errors.venuePlayer.${code}`,
  attendance: (code: string) => `venueToday.errors.attendance.${code}`,
  goodwill: (code: string) => `venueToday.errors.goodwill.${code}`,
};

/** A server code's words in one group, or null when the group has none. */
function refusalWords(group: keyof typeof REFUSAL_KEYS, code: string): string | null {
  if (!/^[a-z_]+$/.test(code)) return null;
  const key = REFUSAL_KEYS[group](code);
  return hasWords(key) ? t(key, { min: formatEuros(0) }) : null;
}

/** P6e: offer_venue_player's and withdraw_venue_player's refusals; anything
 *  else reads as the dashboard's other refusals do. */
export function describeVenuePlayerError(code: string): string {
  return refusalWords('venuePlayer', VENUE_PLAYER_SAME_AS[code] ?? code) ?? describeVenueError(code);
}

/** P6e: venue_mark_arrived's and venue_unmark_arrived's refusals; anything
 *  else reads as the dashboard's other refusals do. */
export function describeAttendanceError(code: string): string {
  return refusalWords('attendance', code) ?? describeVenueError(code);
}

/** The server's refusal, in words staff can act on. */
export function describeVenueError(code: string): string {
  return refusalWords('venue', VENUE_SAME_AS[code] ?? code) ?? t('ui.errors.tryAgain');
}

// ---- P1d: the venue's goodwill refund --------------------------------------
// Spec 13 "Venue cancellation policy" (Panos, 8 and 9 December): after the
// cutoff and until the booking is paid out, staff can give one player their
// part of the pitch back, once per share. The card part goes back to the
// card, the credit part to its credit, ticked cash is handed back; the venue
// gets that much less and Futty keeps the service fee. The server works out
// every amount and decides who can get one; this only reads and words it.

/** What one player would get back (venue_goodwill_refund_options). */
export type GoodwillOption = {
  share_id: string;
  profile_id: string;
  player_name: string;
  /** They cancelled late and got nothing back. */
  cancelled: boolean;
  card_back_cents: number;
  credit_back_cents: number;
  cash_back_cents: number;
  total_cents: number;
};

/** What refund_player_goodwill gave back. */
export type GoodwillRefund = {
  refund_id: string;
  share_id: string;
  card_back_cents: number;
  credit_back_cents: number;
  cash_back_cents: number;
  total_cents: number;
};

type GoodwillAmounts = Pick<GoodwillOption, 'card_back_cents' | 'credit_back_cents' | 'cash_back_cents'>;

/** refund_player_goodwill's refusals; codes the dashboard shares (a
 *  cancelled booking, one no longer there) read as its other refusals do. */
export function describeGoodwillError(code: string): string {
  return refusalWords('goodwill', code) ?? describeVenueError(code);
}

/** The booking's players staff can refund now: [] before the cutoff and once
 *  it is paid out. */
export async function fetchGoodwillOptions(bookingId: string): Promise<{ data: GoodwillOption[] } | { error: string }> {
  const { data, error } = await supabase.rpc('venue_goodwill_refund_options', { p_booking_id: bookingId });
  if (error || !Array.isArray(data)) return { error: describeGoodwillError(error?.message ?? '') };
  return { data: data as GoodwillOption[] };
}

/** Refunds one player: the share id only. The server's amounts, or its
 *  refusal in words. */
export async function refundPlayerGoodwill(shareId: string): Promise<{ refund: GoodwillRefund } | { error: string }> {
  const { data, error } = await supabase.rpc('refund_player_goodwill', { p_share_id: shareId });
  if (error || !data) return { error: describeGoodwillError(error?.message ?? '') };
  return { refund: data as GoodwillRefund };
}

/** Where it goes, as the server split it: '€1.00 to card', '€5.00 to
 *  credit', '€5.00 cash to hand back' (only the parts that aren't 0). */
export function goodwillSplitWords(amounts: GoodwillAmounts): string[] {
  const parts: string[] = [];
  if (amounts.card_back_cents > 0) parts.push(t('venueToday.goodwill.toCard', { amount: formatEuros(amounts.card_back_cents) }));
  if (amounts.credit_back_cents > 0) {
    parts.push(t('venueToday.goodwill.toCredit', { amount: formatEuros(amounts.credit_back_cents) }));
  }
  if (amounts.cash_back_cents > 0) {
    parts.push(t('venueToday.goodwill.cashToHandBack', { amount: formatEuros(amounts.cash_back_cents) }));
  }
  return parts;
}

/** The confirm's money lines. Only the card part comes off the payout: credit
 *  money reached the venue when the credit was bought (spending it and giving
 *  it back move no payout money, spec 13 "Credit sits with the venue"), so the
 *  credit part goes back to the player's credit at the venue; ticked cash is
 *  already in the venue's till, so it is handed back. Futty keeps the service
 *  fee. */
export function goodwillConfirmWords(amounts: GoodwillAmounts): string[] {
  const lines: string[] = [];
  if (amounts.card_back_cents > 0) {
    lines.push(t('venueToday.goodwill.payoutLess', { amount: formatEuros(amounts.card_back_cents) }));
  }
  if (amounts.credit_back_cents > 0) {
    lines.push(t('venueToday.goodwill.creditBack', { amount: formatEuros(amounts.credit_back_cents) }));
  }
  if (amounts.cash_back_cents > 0) {
    lines.push(t('venueToday.goodwill.handBackCash', { amount: formatEuros(amounts.cash_back_cents) }));
  }
  lines.push(t('venueToday.goodwill.feeKept'));
  return lines;
}
