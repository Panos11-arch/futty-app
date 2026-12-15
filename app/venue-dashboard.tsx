// The venue dashboard's Today screen (P6c; docs/specs/13-payments-bookings.md
// "Venue dashboard", "Cash at the venue", "Weather, condition warnings and
// blocking pitches"; spec 05 section 12; spec 15 "Venue dashboard"). Phone
// first, every common action in two taps or fewer:
// - a day calendar per pitch (venue_day_board): bookings, walk-ins, blocks
//   and condition flags; tap a booking for its roster (cash tick, run
//   collection, check-in code, cancel), tap a free slot to add a walk-in,
//   tap a blocked slot to remove its block; past slots (Cyprus time) take
//   no tap;
// - Block and Flag conditions for the day or a time range;
// - the bad-forecast nudge (P11): booked games whose forecast meets an
//   app_rules threshold at least weather_nudge_hours before kickoff, each
//   with one tap to flag conditions for it;
// - the 6 v 6 on 5-a-side pitches setting;
// - Venue setup (P6e): one tap each to opening hours, closures, prices and
//   pitches, and to photos, amenities and the food and drink menu;
// - below, unchanged from before P6c: adding a house player and recurring
//   training slots (restyled in P6e);
// - at the top, one tap to each other section (P6d): Money, Bookings,
//   Customers, Debts, Credits and Payouts (Payouts also keeps P4d's row,
//   with what it is for).
// The app never computes an amount: it sends ids and choices, and shows the
// amounts the server returns.
//
// R5b (Futty Redesign 2): one night hero with the venue's circle and name,
// the day between two circle arrows, the date and the day's counts (pitches
// and bookings on the board) as translucent pills; the sections as chips;
// the setup list as pill rows with an icon circle.
//
// N3b: a Reviews card (the venue's public reviews, with Reply, Edit and
// Delete) above Venue setup, so it never moves the day board while it loads.
//
// Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
// section 3 (13 December): a booking dragged on the calendar, or Move on its
// sheet, opens the Move sheet (booking_move_check, booking_move); after a
// move the day is read again. The page holds its scroll while a booking is
// dragged. Bug hunt 15 December (venue 6): the day took 10 s to come back on
// staging, and the block stayed in its old place meanwhile; now the save's
// own answer (booking_move: the new day, time and pitches) shows it at its
// new place at once, then the day is read again and the server's wins.
//
// Section 4: the Move sheet can change the format. A move to a bigger format
// waits for the booker to pay (awaiting_payment): the day's open format
// changes (booking_format_moves) are read with the board and again on each
// minute of the clock while one is open (my call: no timer of its own);
// the booking says «Αναμονή πληρωμής» and its target shows as held. When one
// is gone (paid, or its time ran out), the day is read again.
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Banner,
  Button,
  Chip,
  EmptyState,
  IconButton,
  ListRow,
  SectionHeader,
  SegmentedControl,
  SkeletonBlock,
  Text,
} from '@/components/ui';
import { BlockSheet } from '@/components/venue/block-sheet';
import { ClashSheet } from '@/components/venue/clash-sheet';
import { BookingSheet, type BookingSheetActions, type RosterLoad } from '@/components/venue/booking-sheet';
import { CancellationPolicyRow } from '@/components/venue/cancellation-policy-row';
import { CashHandBackSection } from '@/components/venue/cash-hand-back-section';
import { DayCalendar } from '@/components/venue/day-calendar';
import { DayMarks } from '@/components/venue/day-marks';
import { MarkSheet, type MarkMode } from '@/components/venue/mark-sheet';
import { MoveSheet } from '@/components/venue/move-sheet';
import { NeedPlayersSection } from '@/components/venue/need-players-section';
import { OfferRedeemSection } from '@/components/venue/offer-redeem-section';
import { OrdersRow } from '@/components/venue/orders-row';
import { PlayerRequestsSection } from '@/components/venue/player-requests-section';
import { SetupChecklist } from '@/components/venue/setup-checklist';
import { TrainingSlotsSection } from '@/components/venue/training-slots-section';
import { WalkInSheet } from '@/components/venue/walk-in-sheet';
import { WeatherNudgesList } from '@/components/venue/weather-nudges';
import { InsightsCard } from '@/components/venue/insights-card';
import { VenueReviewsCard } from '@/components/venue/venue-reviews-card';
import { FactPill, FactRow, IconCircle, NightHero, VenueCircle } from '@/components/venue/venue-parts';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import type { CancellationQuote } from '@/lib/booking-actions';
import { checkMove, moveBooking as moveBookingTo } from '@/lib/booking-move';
import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { supabase } from '@/lib/supabase';
import { useProfile } from '@/lib/use-profile';
import {
  applyMove,
  createMoveChecker,
  fetchBookerPhone,
  fetchCounterPhone,
  fetchFormatWaits,
  fetchMoveCombinations,
  waitFor,
  type FormatWait,
  type MoveTarget,
} from '@/lib/venue-move';
import { isVenueStaff } from '@/lib/venue-staff';
import { useWeatherNudges } from '@/lib/use-weather';
import type { WeatherNudge } from '@/lib/weather';
import {
  addCounterBooking,
  addDays,
  bookingSummary,
  bookingTitle,
  cancelCounterBooking,
  canStartGame,
  clearConditions,
  confirmBlock,
  confirmVenueCancel,
  cyprusNow,
  cyprusToday,
  dayDatePill,
  dayTitle,
  describeAttendanceError,
  describeVenueError,
  describeVenuePlayerError,
  fetchBlockClashes,
  fetchDayBoard,
  fetchOpenPlayerRequests,
  fetchRoster,
  fetchSlotPrice,
  fetchVenueQuote,
  flagConditions,
  halfHourAfter,
  hhmm,
  kindLabel,
  markArrived,
  markCashReceived,
  markCounterPaid,
  markLabel,
  moveBooking,
  offerVenuePlayer,
  removeBlock,
  requestCollection,
  setAllows6v6,
  setOffersVenuePlayers,
  slotIsPast,
  startBlock,
  unassignedBookings,
  unmarkArrived,
  withdrawVenuePlayer,
  type BlockClashes,
  type BlockInput,
  type OpenPlayerRequest,
  type BoardBlock,
  type BoardBooking,
  type BoardFlag,
  type BoardPitch,
  type DayBoard,
  type Roster,
  type Slot,
} from '@/lib/venue-today';

// The dashboard's other sections, one tap each (P6d). The dashboard itself is Today.
const SECTIONS = [
  { label: 'venueToday.dashboard.sections.money', pathname: '/venue-money' },
  { label: 'venueToday.dashboard.sections.bookings', pathname: '/venue-bookings' },
  { label: 'venueToday.dashboard.sections.customers', pathname: '/venue-customers' },
  { label: 'venueToday.dashboard.sections.debts', pathname: '/venue-debts' },
  { label: 'venueToday.dashboard.sections.credits', pathname: '/venue-credits' },
  { label: 'venueToday.dashboard.sections.payouts', pathname: '/venue-payouts' },
] as const;

// Venue setup (P6e): one tap to each setup screen, one more to open what to change.
const SETUP = [
  // S23a: labels only, as on 23-venue-dashboard-today.jpg; only Prices keeps its line.
  { label: 'venueToday.dashboard.setup.hours', icon: 'clock.fill', pathname: '/venue-hours' },
  { label: 'venueToday.dashboard.setup.closures', icon: 'calendar', pathname: '/venue-closures' },
  {
    label: 'venueToday.dashboard.setup.prices',
    subtitle: 'venueToday.dashboard.setup.pricesSubtitle',
    icon: 'creditcard.fill',
    pathname: '/venue-prices',
  },
  // 9D, Futty Night (spec 15 section 0.2.1): the pitches feature colour.
  { label: 'venueToday.dashboard.setup.pitches', icon: 'sportscourt.fill', tone: 'pitches', pathname: '/venue-pitches' },
  { label: 'venueToday.dashboard.setup.photos', icon: 'photo', pathname: '/venue-photos' },
  { label: 'venueToday.dashboard.setup.amenities', icon: 'checkmark.circle.fill', pathname: '/venue-amenities' },
  { label: 'venueToday.dashboard.setup.contact', icon: 'phone.fill', pathname: '/venue-contact' },
  { label: 'venueToday.dashboard.setup.food', icon: 'cup.and.saucer.fill', pathname: '/venue-menu' },
] as const;

type DashboardVenue = {
  id: string;
  name: string;
  base_pitches: number | null;
  allows_6v6_on_5s: boolean;
  /** N2: "We offer players", off until staff turn it on. */
  offers_venue_players: boolean;
};

type BoardState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; board: DayBoard };

type Result = PromiseLike<{ error: { message: string } | null }>;

/** Null when the server accepted it, or its refusal in words. */
async function refusalOf(result: Result): Promise<string | null> {
  const { error } = await result;
  return error ? describeVenueError(error.message) : null;
}

function useDayBoard(venueId: string | null, day: string) {
  const [state, setState] = useState<BoardState>({ status: 'loading' });
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    if (!venueId) return;
    const id = ++requestId.current;
    const { data, error } = await fetchDayBoard(venueId, day);
    if (id !== requestId.current) return;
    setState(error || !data ? { status: 'error', message: describeVenueError(error?.message ?? '') } : { status: 'ready', board: data as DayBoard });
  }, [venueId, day]);

  useEffect(() => {
    setState({ status: 'loading' });
    reload();
  }, [reload]);

  /** Shows a board the server just answered with, until the next read; a
   *  read already on its way is dropped, as older than this. */
  const show = useCallback((board: DayBoard) => {
    requestId.current += 1;
    setState({ status: 'ready', board });
  }, []);

  return { state, reload, show };
}

/** Today's date and the time now in Cyprus, refreshed every minute so past
 *  slots stop taking taps while the dashboard stays open. tick counts the
 *  minutes. */
function useCyprusClock() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
  return { today: cyprusToday(), now: cyprusNow(), tick };
}

/** Spec 13 section 4: the format changes waiting for the booker to pay that
 *  hold a slot on the board's day or belong to one of its bookings. Read
 *  with the board, and on each clock tick while one is open; when one is
 *  gone (paid or run out) the day is read again. A failed read keeps what
 *  is shown. */
function useFormatWaits(board: BoardState, tick: number, reloadBoard: () => void): FormatWait[] {
  const [waits, setWaits] = useState<FormatWait[]>([]);
  const ready = board.status === 'ready' ? board.board : null;
  const shown = useRef<{ day: string; waits: FormatWait[] }>({ day: '', waits: [] });
  const requestId = useRef(0);

  const read = useCallback(async () => {
    if (!ready) return;
    const id = ++requestId.current;
    const result = await fetchFormatWaits(ready.day, ready.bookings.map((b) => b.id));
    if (id !== requestId.current || !('data' in result)) return;
    const was = shown.current;
    const gone = was.day === ready.day && was.waits.some((w) => !result.data.some((now) => now.id === w.id));
    shown.current = { day: ready.day, waits: result.data };
    setWaits(result.data);
    if (gone) reloadBoard();
  }, [ready, reloadBoard]);

  useEffect(() => {
    void read();
  }, [read]);
  useEffect(() => {
    if (shown.current.waits.length > 0) void read();
    // Only the clock's tick asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  return ready && shown.current.day === ready.day ? waits : [];
}

export default function VenueDashboardScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { user } = useAuth();
  const profile = useProfile();
  const clock = useCyprusClock();
  const today = clock.today;

  const [venues, setVenues] = useState<DashboardVenue[] | null>(null);
  const [venueId, setVenueId] = useState<string | null>(null);
  const [day, setDay] = useState(today);
  const datePill = dayDatePill(day, today);
  const { state: board, reload: reloadBoard, show: showBoard } = useDayBoard(venueId, day);
  const waits = useFormatWaits(board, clock.tick, reloadBoard);

  const [opened, setOpened] = useState<BoardBooking | null>(null);
  // N2: the sheet was opened from Player requests, so its name field starts open.
  const [offeringFromRequest, setOfferingFromRequest] = useState(false);
  /** P1d: a goodwill refund can add cash to hand back; read the list again. */
  const [cashKey, setCashKey] = useState(0);
  // S22 (b): the booking the sheet shows, kept while it slides away so its
  // onDismissed can fire; a new key on each open starts the sheet afresh.
  const [sheet, setSheet] = useState<{ booking: BoardBooking; key: number } | null>(null);
  const [roster, setRoster] = useState<RosterLoad>({ status: 'loading' });
  const [walkIn, setWalkIn] = useState<{ pitch: BoardPitch; start: string } | null>(null);
  const [blockOpened, setBlockOpened] = useState<BoardBlock | null>(null);
  const [mark, setMark] = useState<{
    mode: MarkMode;
    key: number;
    /** Opened from a slot: that pitch and half hour. */
    slot?: { pitch: BoardPitch; start: string };
  } | null>(null);
  /** Doc 28: what a block would clash with, before it's saved. */
  const [clash, setClash] = useState<{ key: number; input: BlockInput; clashes: BlockClashes } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Spec 13 (13 December): the Move sheet, from a drop (that slot) or from
  // Move on a booking (null: its own slot). A new key starts it afresh.
  const [moving, setMoving] = useState<{ booking: BoardBooking; initial: MoveTarget | null; key: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [movedKey, setMovedKey] = useState(0);
  // One checker per booking while this day's board is shown: each slot is
  // asked once; a new board (after any change) asks again.
  const checkers = useRef(new Map<string, ReturnType<typeof createMoveChecker>>());
  useEffect(() => {
    checkers.current.clear();
  }, [board]);
  function checkerFor(booking: BoardBooking) {
    let checker = checkers.current.get(booking.id);
    if (!checker) {
      checker = createMoveChecker(booking.id, checkMove);
      checkers.current.set(booking.id, checker);
    }
    return checker;
  }
  const me = profile.status === 'ready' ? { id: profile.profile.id, name: profile.profile.full_name } : null;

  useEffect(() => {
    if (!user) return;
    supabase
      .from('venues')
      .select('id, name, base_pitches, allows_6v6_on_5s, offers_venue_players')
      .eq('owner_profile_id', user.id)
      .then(({ data }) => {
        setVenues(data ?? []);
        if (data && data.length > 0) setVenueId(data[0].id);
      });
  }, [user]);

  const venue = venues?.find((v) => v.id === venueId) ?? null;
  // P11: booked games with a bad forecast, while kickoff is far enough away.
  const { nudges, reload: reloadNudges } = useWeatherNudges(venueId);

  // Only the latest booking opened may fill the sheet: a slow answer for an
  // earlier one is dropped.
  const rosterRequest = useRef(0);
  const loadRoster = useCallback(async (bookingId: string) => {
    const id = ++rosterRequest.current;
    setRoster({ status: 'loading' });
    const { data, error } = await fetchRoster(bookingId);
    if (id !== rosterRequest.current) return;
    setRoster(
      error || !data ? { status: 'error', message: describeVenueError(error?.message ?? '') } : { status: 'ready', roster: data as Roster },
    );
  }, []);

  function openBooking(booking: BoardBooking, fromRequest = false) {
    setOfferingFromRequest(fromRequest);
    setOpened(booking);
    setSheet((was) => ({ booking, key: (was?.key ?? 0) + 1 }));
    loadRoster(booking.id);
  }

  // N2: the teams' open requests for venue players.
  const [requests, setRequests] = useState<OpenPlayerRequest[]>([]);
  const requestsCall = useRef(0);
  const loadRequests = useCallback(async () => {
    const call = ++requestsCall.current;
    if (!venueId) {
      setRequests([]);
      return;
    }
    const { data, error } = await fetchOpenPlayerRequests(venueId);
    if (call !== requestsCall.current) return;
    setRequests(error || !Array.isArray(data) ? [] : (data as OpenPlayerRequest[]));
  }, [venueId]);
  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  // "Offer a player" on a request: go to its day, then open its booking once
  // that day's board has it.
  const [offerFor, setOfferFor] = useState<string | null>(null);
  function offerForRequest(request: OpenPlayerRequest) {
    setDay(request.booking_day);
    setOfferFor(request.booking_id);
  }
  useEffect(() => {
    if (!offerFor || board.status !== 'ready') return;
    const booking = board.board.bookings.find((b) => b.id === offerFor);
    if (!booking) return;
    setOfferFor(null);
    openBooking(booking, true);
    // openBooking is the same function each render in effect; only these matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offerFor, board]);

  /** A write from the booking sheet: on success, reload the roster and the day. */
  async function bookingWrite(result: Result): Promise<string | null> {
    const refusal = await refusalOf(result);
    if (!refusal && opened) {
      loadRoster(opened.id);
      reloadBoard();
    }
    return refusal;
  }

  const actions: BookingSheetActions = {
    tickCash: (shareId) => bookingWrite(markCashReceived(shareId)),
    runCollection: (bookingId) => bookingWrite(requestCollection(bookingId)),
    markCounterPaid: (bookingId, method) => bookingWrite(markCounterPaid(bookingId, method)),
    cancelCounter: (bookingId) => bookingWrite(cancelCounterBooking(bookingId)),
    venueQuote: async (bookingId) => {
      const { data, error } = await fetchVenueQuote(bookingId);
      return error || !data ? { error: describeVenueError(error?.message ?? '') } : { quote: data as CancellationQuote };
    },
    venueCancel: async (bookingId, quote) => {
      const result = await confirmVenueCancel(bookingId, quote);
      if (result.status === 'cancelled') reloadBoard();
      return result;
    },
    // P6e: offer or withdraw a venue player, in the offer's own words.
    offerPlayer: (bookingId, name) => venuePlayerWrite(offerVenuePlayer(bookingId, name)),
    withdrawPlayer: (offerId) => venuePlayerWrite(withdrawVenuePlayer(offerId)),
    // P6e no-shows: tick a player as arrived, or undo staff's own tick.
    markArrived: (matchId, profileId) => attendanceWrite(markArrived(matchId, profileId)),
    unmarkArrived: (matchId, profileId) => attendanceWrite(unmarkArrived(matchId, profileId)),
  };

  /** Attendance changes only the roster, not the day board. */
  async function attendanceWrite(result: Result): Promise<string | null> {
    const { error } = await result;
    if (error) return describeAttendanceError(error.message);
    if (opened) loadRoster(opened.id);
    return null;
  }

  async function venuePlayerWrite(result: Result): Promise<string | null> {
    const { error } = await result;
    if (error) return describeVenuePlayerError(error.message);
    if (opened) {
      loadRoster(opened.id);
      reloadBoard();
    }
    // N2: an offer may have answered a request.
    void loadRequests();
    return null;
  }

  async function loadPrice(slot: Slot): Promise<{ cents: number | null } | { error: string }> {
    const { data, error } = await fetchSlotPrice(slot);
    return error ? { error: describeVenueError(error.message) } : { cents: typeof data === 'number' ? data : null };
  }

  async function markWrite(key: string, result: Result) {
    setBusy(key);
    setNotice(null);
    const refusal = await refusalOf(result);
    setBusy(null);
    if (refusal) setNotice(refusal);
    else reloadBoard();
  }

  /** P11 nudge: one tap flags conditions for that game's time on its own
   *  pitch(es), so only players in that game are told. */
  async function flagNudge(slot: WeatherNudge) {
    if (!venue) return;
    // Never venue-wide from here: that would warn players in other games.
    if (slot.pitch_ids.length === 0) {
      setNotice(t('venueToday.dashboard.noPitchForNudge'));
      return;
    }
    setBusy(slot.booking_id);
    setNotice(null);
    const pitches = slot.pitch_ids;
    let refusal: string | null = null;
    for (const pitchId of pitches) {
      refusal = await refusalOf(
        flagConditions({ venueId: venue.id, day: slot.day, start: slot.start, end: slot.end, pitchId, note: null }),
      );
      if (refusal) break;
    }
    setBusy(null);
    if (refusal) setNotice(refusal);
    reloadNudges();
    reloadBoard();
  }

  async function sheetWrite(result: Result): Promise<string | null> {
    const refusal = await refusalOf(result);
    if (!refusal) reloadBoard();
    return refusal;
  }

  /** Block on the Block sheet (doc 28 prompt 1): the server lists the clashes
   *  first. With none it's saved straight away; otherwise the clash sheet
   *  opens and nothing is saved until staff confirm there. */
  async function block(input: BlockInput): Promise<string | null> {
    const result = await startBlock(input);
    if (result.status === 'error') return result.message;
    if (result.status === 'saved') reloadBoard();
    else setClash({ key: Date.now(), input, clashes: result.clashes });
    return null;
  }

  async function reloadClashes(input: BlockInput): Promise<{ clashes: BlockClashes } | { error: string }> {
    const { data, error } = await fetchBlockClashes(input);
    return error || !data ? { error: describeVenueError(error?.message ?? '') } : { clashes: data as BlockClashes };
  }

  async function change6v6(allowed: boolean) {
    if (!venue || venue.allows_6v6_on_5s === allowed) return;
    setBusy('6v6');
    setNotice(null);
    const refusal = await refusalOf(setAllows6v6(venue.id, allowed));
    setBusy(null);
    if (refusal) setNotice(refusal);
    else setVenues((list) => list?.map((v) => (v.id === venue.id ? { ...v, allows_6v6_on_5s: allowed } : v)) ?? null);
  }

  // N2: "We offer players".
  async function changeOffersPlayers(on: boolean) {
    if (!venue || venue.offers_venue_players === on) return;
    setBusy('offers');
    setNotice(null);
    const refusal = await refusalOf(setOffersVenuePlayers(venue.id, on));
    setBusy(null);
    if (refusal) setNotice(refusal);
    else setVenues((list) => list?.map((v) => (v.id === venue.id ? { ...v, offers_venue_players: on } : v)) ?? null);
  }

  if (profile.status === 'loading') {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <View style={styles.content}>
          <SkeletonBlock width="100%" height={space.xxl * 8} />
        </View>
      </SafeAreaView>
    );
  }

  if (!isVenueStaff(profile)) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <EmptyState icon="lock.fill" message={t('venueToday.dashboard.notOwner')} />
      </SafeAreaView>
    );
  }

  const ready = board.status === 'ready' ? board.board : null;

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} scrollEnabled={!dragging}>
        {!venues ? <SkeletonBlock width="100%" height={space.xxl * 2} /> : null}
        {venues && venues.length === 0 ? (
          <EmptyState
            icon="building.columns.fill"
            message={t('venueToday.dashboard.noVenue')}
          />
        ) : null}

        {venues && venues.length > 1 ? (
          <View style={styles.wrapRow}>
            {venues.map((v) => (
              <Chip key={v.id} label={v.name} selected={v.id === venueId} onPress={() => setVenueId(v.id)} />
            ))}
          </View>
        ) : null}

        {venue ? (
          <>
            {/* S5A: until the venue is set up. */}
            <SetupChecklist
              venueId={venue.id}
              onOpen={(pathname) => router.push({ pathname, params: { venueId: venue.id } })}
            />
            <View style={styles.wrapRow} testID="dashboard-sections">
              {SECTIONS.map((section) => (
                <Chip
                  key={section.pathname}
                  label={t(section.label)}
                  onPress={() => router.push({ pathname: section.pathname, params: { venueId: venue.id } })}
                />
              ))}
            </View>

            {/* N1: this week so far against last week; Open shows the Insights screen. */}
            <InsightsCard
              key={venue.id}
              venueId={venue.id}
              onOpen={() => router.push({ pathname: '/venue-insights', params: { venueId: venue.id } })}
            />

            <NightHero testID="dashboard-hero">
              <View style={styles.heroVenue}>
                <VenueCircle name={venue.name} />
                <Text variant="headline" tone="onNight" style={styles.grow}>
                  {venue.name}
                </Text>
              </View>
              <View style={styles.dayRow}>
                <IconButton
                  icon="chevron.left"
                  variant="surface"
                  accessibilityLabel={t('venueToday.dashboard.previousDayLabel')}
                  onPress={() => setDay((d) => addDays(d, -1))}
                />
                <View style={styles.dayTitle}>
                  <Text variant="title" tone="onNight" accessibilityRole="header">
                    {dayTitle(day, today)}
                  </Text>
                </View>
                <IconButton
                  icon="chevron.right"
                  variant="surface"
                  accessibilityLabel={t('venueToday.dashboard.nextDayLabel')}
                  testID="venue-dashboard-next-day"
                  onPress={() => setDay((d) => addDays(d, 1))}
                />
              </View>
              <FactRow testID="dashboard-hero-facts">
                {datePill ? <FactPill onNight label={datePill} /> : null}
                {ready ? <FactPill onNight label={tCount('venueToday.dashboard.pitches', ready.pitches.length)} /> : null}
                {ready ? <FactPill onNight label={tCount('venueToday.dashboard.bookings', ready.bookings.length)} /> : null}
              </FactRow>
              {day !== today ? (
                <View style={styles.wrapRow}>
                  <Chip label={t('venueToday.dashboard.backToToday')} onDark onPress={() => setDay(today)} />
                </View>
              ) : null}
            </NightHero>

            <View style={styles.actions} testID="venue-dashboard-actions">
              <Button
                label={t('venueToday.dashboard.block')}
                variant="secondary"
                testID="venue-dashboard-block"
                onPress={() => setMark({ mode: 'block', key: Date.now() })}
              />
              <Button
                label={t('venueToday.mark.flagTitle')}
                variant="secondary"
                onPress={() => setMark({ mode: 'flag', key: Date.now() })}
              />
            </View>

            {notice ? <Banner tone="danger" message={notice} /> : null}

            <WeatherNudgesList nudges={nudges} today={today} busy={busy} onFlag={flagNudge} />

            <PlayerRequestsSection requests={requests} today={today} onOffer={offerForRequest} />

            {/* P1b: ticked cash players the venue owes cash back, until handed back. */}
            <CashHandBackSection key={`cash-${venue.id}-${cashKey}`} venueId={venue.id} />

            {board.status === 'loading' ? <SkeletonBlock width="100%" height={space.xxl * 10} /> : null}
            {board.status === 'error' ? (
              <Banner tone="danger" message={board.message} action={{ label: t('ui.tryAgain'), onPress: reloadBoard }} />
            ) : null}
            {ready ? (
              <>
                <DayMarks
                  board={ready}
                  busy={busy}
                  onRemoveBlock={(b: BoardBlock) => markWrite(b.id, removeBlock(b.id))}
                  onClearFlag={(f: BoardFlag) => markWrite(f.id, clearConditions(f.id))}
                />
                <DayCalendar
                  board={ready}
                  clock={clock}
                  onOpenBooking={openBooking}
                  onAddAt={(pitch, start) => setWalkIn({ pitch, start })}
                  onFlagAt={(pitch, start) => setMark({ mode: 'flag', key: Date.now(), slot: { pitch, start } })}
                  onBlockAt={setBlockOpened}
                  onMoveDrop={(booking, target) => setMoving({ booking, initial: target, key: Date.now() })}
                  checkMove={(booking, target) => checkerFor(booking).ask(target)}
                  onDragChange={setDragging}
                  waits={waits}
                />
                {unassignedBookings(ready).length > 0 ? (
                  <View style={styles.section}>
                    <SectionHeader title={t('venueToday.dashboard.noPitchAssigned')} />
                    {unassignedBookings(ready).map((b) => (
                      <ListRow
                        variant="pill"
                        key={b.id}
                        title={`${hhmm(b.start_time)}–${hhmm(b.end_time)} · ${bookingTitle(b)}`}
                        subtitle={[kindLabel(b), bookingSummary(b)].filter(Boolean).join(' · ')}
                        chevron
                        onPress={() => openBooking(b)}
                      />
                    ))}
                  </View>
                ) : null}
              </>
            ) : null}

            {/* P3b: today's food and drink orders, with how many are new. */}
            <OrdersRow
              key={`orders-${venue.id}`}
              venueId={venue.id}
              onOpen={() => router.push({ pathname: '/venue-orders', params: { venueId: venue.id } })}
            />

            <ListRow
              variant="pill"
              title={t('venueToday.dashboard.sections.payouts')}
              subtitle={t('venueToday.dashboard.payoutsSubtitle')}
              leading={{ icon: 'creditcard.fill' }}
              chevron
              onPress={() => router.push({ pathname: '/venue-payouts', params: { venueId: venue.id } })}
            />

            <View style={styles.section}>
              <SectionHeader title={t('venueToday.dashboard.sixVsSix')} />
              <SegmentedControl
                accessibilityLabel={t('venueToday.dashboard.sixVsSix')}
                options={[
                  { value: 'off', label: t('venueToday.dashboard.notAllowed') },
                  { value: 'on', label: t('venueToday.dashboard.allowed') },
                ]}
                value={venue.allows_6v6_on_5s ? 'on' : 'off'}
                onChange={(value) => change6v6(value === 'on')}
              />
            </View>

            {/* N2: next to the 6 v 6 control, as the venue has no settings screen (Panos to confirm). */}
            <View style={styles.section}>
              <SectionHeader title={t('venueToday.sheet.venuePlayers')} />
              <ListRow
                variant="pill"
                testID="offers-players-row"
                title={t('venueToday.dashboard.weOfferPlayers')}
                trailing={
                  <Switch
                    testID="offers-players-switch"
                    accessibilityLabel={t('venueToday.dashboard.weOfferPlayers')}
                    value={venue.offers_venue_players === true}
                    disabled={busy === 'offers'}
                    onValueChange={(on) => void changeOffersPlayers(on)}
                  />
                }
              />
            </View>

            {/* N3b: the venue's reviews; staff reply, edit or delete their reply. */}
            <VenueReviewsCard key={`reviews-${venue.id}`} venueId={venue.id} />

            <View style={styles.section} testID="venue-setup">
              <SectionHeader title={t('venueToday.dashboard.setup.title')} />
              {SETUP.map((row) => (
                <ListRow
                  variant="pill"
                  key={row.pathname}
                  title={t(row.label)}
                  subtitle={'subtitle' in row ? t(row.subtitle) : undefined}
                  leading={
                    'tone' in row
                      ? { circle: <IconCircle icon={row.icon} tone={row.tone} testID={`venue-setup-${row.pathname.replace('/venue-', '')}-icon`} /> }
                      : { icon: row.icon }
                  }
                  chevron
                  onPress={() => router.push({ pathname: row.pathname, params: { venueId: venue.id } })}
                />
              ))}
              {/* P1b: when refunds stop before kickoff (the venue's own cutoff). */}
              <CancellationPolicyRow
                key={`policy-${venue.id}`}
                venueId={venue.id}
                onOpen={() => router.push({ pathname: '/venue-cancellation', params: { venueId: venue.id } })}
              />
            </View>

            {ready ? <NeedPlayersSection bookings={ready.bookings} /> : null}

            <View style={styles.divider}>
              <OfferRedeemSection venueId={venue.id} />
            </View>

            {user ? (
              <View style={styles.divider}>
                <TrainingSlotsSection venue={venue} userId={user.id} today={today} onChanged={reloadBoard} />
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <BookingSheet
        key={sheet?.key ?? 'none'}
        venueId={venue?.id ?? ''}
        visible={opened !== null}
        onClose={() => {
          rosterRequest.current += 1;
          setOpened(null);
        }}
        onOpenCustomer={(who) =>
          venue && router.push({ pathname: '/venue-customer', params: { venueId: venue.id, kind: who.kind, id: who.id } })
        }
        booking={opened ?? sheet?.booking ?? null}
        state={roster}
        onRetry={() => opened && loadRoster(opened.id)}
        actions={actions}
        playerRequest={requests.find((r) => r.booking_id === (opened ?? sheet?.booking)?.id) ?? null}
        initialOffering={offeringFromRequest}
        onGoodwillRefunded={() => setCashKey((k) => k + 1)}
        pitches={ready?.pitches}
        move={
          ready
            ? {
                onMove: (booking) => setMoving({ booking, initial: null, key: Date.now() }),
                pitches: ready.pitches,
                me,
                reloadKey: movedKey,
                wait: waitFor(waits, (opened ?? sheet?.booking)?.id ?? ''),
              }
            : undefined
        }
      />
      {venue && ready && moving ? (
        <MoveSheet
          key={moving.key}
          visible
          onClose={() => setMoving(null)}
          booking={moving.booking}
          day={day}
          today={today}
          now={clock.now}
          pitches={ready.pitches}
          initial={moving.initial}
          check={checkMove}
          move={moveBookingTo}
          loadPhone={() =>
            moving.booking.kind === 'counter' ? fetchCounterPhone(moving.booking.id) : fetchBookerPhone(venue.id, moving.booking.id)
          }
          loadCombinations={() => fetchMoveCombinations(venue.id)}
          onMoved={(result) => {
            setMoving(null);
            setMovedKey((k) => k + 1);
            const moved = applyMove(ready, result);
            if (moved) showBoard(moved);
            reloadBoard();
            AccessibilityInfo.announceForAccessibility(
              t(result.status === 'awaiting_payment' ? 'venueToday.move.awaitingSaved' : 'venueToday.move.moved'),
            );
          }}
        />
      ) : null}
      {venue && walkIn ? (
        <WalkInSheet
          key={`${walkIn.pitch.id}-${walkIn.start}`}
          visible
          onClose={() => setWalkIn(null)}
          venueId={venue.id}
          day={day}
          pitch={walkIn.pitch}
          start={walkIn.start}
          loadPrice={loadPrice}
          onAdd={(input) => sheetWrite(addCounterBooking(input))}
        />
      ) : null}
      {ready && blockOpened ? (
        <BlockSheet
          key={blockOpened.id}
          visible
          block={blockOpened}
          label={markLabel(ready, blockOpened)}
          onClose={() => setBlockOpened(null)}
          onRemove={(b) => sheetWrite(removeBlock(b.id))}
        />
      ) : null}
      {clash ? (
        <ClashSheet
          key={clash.key}
          visible
          label={
            ready
              ? markLabel(ready, { pitch_id: clash.input.pitchId, starts_at: clash.input.start, ends_at: clash.input.end })
              : ''
          }
          clashes={clash.clashes}
          onReload={() => reloadClashes(clash.input)}
          onMove={(bookingId, pitchIds) => refusalOf(moveBooking(bookingId, pitchIds))}
          onConfirm={(quote) => confirmBlock(clash.input, quote)}
          onChanged={reloadBoard}
          onClose={() => setClash(null)}
        />
      ) : null}
      {venue && user && mark ? (
        <MarkSheet
          key={mark.key}
          visible
          mode={mark.mode}
          pitches={ready?.pitches ?? []}
          initial={
            mark.slot
              ? { pitchId: mark.slot.pitch.id, start: mark.slot.start, end: halfHourAfter(mark.slot.start) }
              : undefined
          }
          onAddWalkIn={
            mark.mode === 'flag' &&
            mark.slot &&
            mark.slot.pitch.is_open &&
            canStartGame(mark.slot.start) &&
            !slotIsPast(mark.slot.start, day, clock.today, clock.now)
              ? () => {
                  const slot = mark.slot!;
                  setMark(null);
                  setWalkIn(slot);
                }
              : undefined
          }
          onClose={() => setMark(null)}
          onBlock={(input) => block({ venueId: venue.id, day, ...input })}
          onFlag={async (input) => {
            const refusal = await sheetWrite(flagConditions({ venueId: venue.id, day, ...input }));
            if (!refusal) reloadNudges();
            return refusal;
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dayTitle: { flex: 1, alignItems: 'center' },
  heroVenue: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
  // Retest 14 December (B6): the second button goes under the first when both don't fit.
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  section: { gap: space.sm, marginTop: space.xl },
  divider: { marginTop: space.xl },
}));
