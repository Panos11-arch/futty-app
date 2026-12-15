// Booking detail (spec 15 section 5; spec 13 "Booking screens" and
// "Cancellations and refunds"). Everything is booking_detail's and
// cancellation_quote's, shown as it is: names and paid state for everyone,
// amounts only for the booker (or your own), the server's next cutoff as a
// countdown, and a cancel that shows exactly what happens to the money
// before a second tap confirms it.
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import {
  Banner,
  Button,
  EmptyState,
  IconSymbol,
  ListRow,
  SectionHeader,
  Sheet,
  SkeletonBlock,
  SkeletonText,
  StatusPill,
  Text,
} from '@/components/ui';
import { ICON } from '@/components/ui/foundation';
import { FactPill, FactRow, formatFact, NightStatusPill, QuickAction } from '@/components/booking/booking-pills';
import { LabelRow, WholeWords } from '@/components/booking/whole-words';
import { AskTinaButton } from '@/components/futty-ai/tina-avatar';
import { GipedoPanel } from '@/components/booking/gipedo-panel';
import { InviteMany, type InviteManyProps } from '@/components/booking/invite-many';
import { InviteUsername } from '@/components/booking/invite-username';
import { YourPaymentsRow } from '@/components/booking/booking-payments-view';
import { suggestionScrollProps, useSuggestionScroll } from '@/components/booking/suggestion-scroll';
import { NoOpponentPanel } from '@/components/booking/no-opponent-panel';
import { PaymentConfirming } from '@/components/booking/payment-confirming';
import { RequestPlayerSheet } from '@/components/booking/request-player-sheet';
import { TeamNameLink } from '@/components/match/name-links';
import { SwitchFormat } from '@/components/booking/switch-format';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import type { CancellationQuote } from '@/lib/booking-actions';
import { CancelTimeline } from '@/components/booking/cancel-timeline';
import { moveNoticeLine } from '@/lib/booking-move';
import { cancelTimeline } from '@/lib/cancel-moments';
import { t as translate, useTranslation } from '@/lib/i18n';
import {
  acceptedVenuePlayers,
  cancelMySpotBack,
  cancelOptions,
  countdownLabel,
  momentsApply,
  cutoffPassed,
  describeQuote,
  noticeUnderCancelledTitle,
  openVenueOffers,
  paymentDeadlineLabel,
  rosterRow,
  spotsTaken,
  venueNotTakingPlayers,
  type BookingDetailData,
  type ConfirmResult,
  type DetailCancelScope,
  type QuoteResult,
} from '@/lib/booking-detail';
import { rosterBySide, sideRow } from '@/lib/booking-opposition';
import { playerRequestOpen, type PlayerRequestState } from '@/lib/booking-player-request';
import { slotLabel, useNow, type LoadState, type RosterEntry } from '@/lib/booking-search';
import type { SwitchChoices } from '@/lib/booking-switch';
import { formatEuros } from '@/lib/money/format';
import type { PaymentConfirming as PaymentConfirmingState } from '@/lib/payment-in-flight';
import { keyboardScrollProps, useKeyboardInset } from '@/lib/keyboard';
import { bookingMenuRoute, useBookingMenu } from '@/lib/venue-orders';

export type { ConfirmResult, DetailCancelScope, QuoteResult };

/** Bookings made before P4a have no quote: the old rules apply. Panos to
 *  confirm this wording. N4b-4b: in the app's language. */
export function oldRulesWords(): string {
  return translate('booking.detail.oldRules');
}

export type BookingDetailViewProps = {
  state: LoadState<BookingDetailData>;
  onRetry: () => void;
  /** The server's cutoff has passed: load the booking again for the next one. */
  onRefresh: () => void;
  /** cancellation_quote for this scope. Nothing changes yet. */
  onQuote: (scope: DetailCancelScope) => Promise<QuoteResult>;
  /** The second tap: cancels exactly the quote shown (null for a booking made before P4a). */
  onConfirmCancel: (confirmed: { scope: DetailCancelScope; quote: string | null }) => Promise<ConfirmResult>;
  /** Sends an invite; resolves to an error message, or null when sent. */
  onInvite: (username: string) => Promise<string | null>;
  onShare: () => void;
  onAddToCalendar: () => void;
  inCalendar: boolean;
  onDirections: () => void;
  /** Call the venue (spec 13, phone numbers): shown when the venue has a
   *  phone (detail.venueCallUrl). */
  onCallVenue?: () => void;
  /** Re-check N5: Ask Tina about this booking (she gets its own fee and refund). */
  onAskTina?: () => void;
  onPayShare: () => void;
  /** Stripe's sheet succeeded for the caller's share but the server still
   *  says pending (the webhook is on its way): one processing line in
   *  place of Pay (lib/payment-in-flight). */
  paymentConfirming?: PaymentConfirmingState | null;
  /** A message from the screen (calendar, cancellation done). */
  notice: string | null;
  /** A cancelled booking: what happened to the caller's money, in words,
   *  from the server (my_cancellation_outcome; QA 24 November, T4). */
  cancelledMoney?: string[];
  /** Gipedo Pano (P8): pull out, and the no-opponent choice. Each resolves
   *  to an error message, or null when it went through. */
  onGipedoPullOut?: () => Promise<string | null>;
  onGipedoChoose?: (choice: 'play_normal' | 'cancel') => Promise<string | null>;
  /** The booker's Need players / Need opposition panel. */
  squadNeed?: ReactNode;
  /** P12: switches 5 v 5 / 6 v 6; resolves to an error message, or null
   *  once switched. */
  onSwitch?: (to: 5 | 6, choices?: SwitchChoices) => Promise<string | null>;
  /** The weather strip for the game's hours (P11). Shown while the game is
   *  still to come; nothing renders until one is passed in. */
  weather?: ReactNode;
  /** P4b: a confirmed La Rouleta's "Games and table" row (the screen gives
   *  it only then). Shown under the weather unless the booking is cancelled. */
  laRouleta?: ReactNode;
  /** A La Rouleta's booking page (Panos, 11 December, decisions 4 to 6): its
   *  teams with their players (and team invites, and each captain's Find
   *  players) in place of "who's playing", no ordinary invites or Need
   *  players, and once confirmed no whole-team cancel, with one line. */
  rouleta?: { teams: ReactNode; teamCancelClosed: boolean; isCaptain: boolean };
  /** P3b: the player's food and drink orders on this booking (BookingOrders);
   *  shown on a cancelled booking too, with what came back. */
  orders?: ReactNode;
  /** P6e: the booker accepts or declines a venue's offered player, or
   *  removes an accepted one. Each resolves to an error message, or null. */
  onAnswerVenuePlayer?: (offerId: string, accept: boolean) => Promise<string | null>;
  onRemoveVenuePlayer?: (offerId: string) => Promise<string | null>;
  /** N2: the booker's request for venue players (booking_venue_player_request);
   *  null or left out: not the booker, so nothing shows. */
  playerRequest?: PlayerRequestState | null;
  /** N2: asks for that many players; resolves to an error message, or null. */
  onRequestPlayer?: (players: number) => Promise<string | null>;
  /** N2: cancels the open request; resolves to an error message, or null. */
  onCancelPlayerRequest?: (requestId: string) => Promise<string | null>;
  /** N2: open the Request a player sheet at once (the 6-hour warning's
   *  request_venue_player action), when the booker can ask. */
  openRequestSheet?: boolean;
  /** B3 (Booking v2, a half pitch): side A's captain opens Invite opposition. */
  onInviteOpposition?: () => void;
  /** S20C: Find me an opponent and Browse teams for this booking (side A's captain). */
  onFindOpponent?: () => void;
  onBrowseTeams?: () => void;
  /** S22 (b): a roster player or a side's captain opens their profile. */
  onOpenPlayer?: (profileId: string) => void;
  /** B3: the no-opponent choice. Each resolves to an error message, or null. */
  onPayWhole?: () => Promise<string | null>;
  onCancelFree?: () => Promise<string | null>;
  /** B1d (Losers pay, decided 23 and 24 November): a player leaves, or a
   *  captain pulls his side out, on its own screen with the server's amounts. */
  onLosersPay?: (action: 'leave' | 'pull_out') => void;
  /** S20A (b): Invite all friends and Invite a team (left out: not shown). */
  inviteMany?: Omit<InviteManyProps, 'testIDPrefix'>;
  /** For tests; the screen uses the clock. */
  now?: Date;
};

const PILL_FOR_BOOKING: Record<string, 'confirmed' | 'pending'> = {
  confirmed: 'confirmed',
  pending_payment: 'pending',
};

/** The format pill (components/booking/booking-pills). */
export { formatFact };

export function BookingDetailView(props: BookingDetailViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { state } = props;
  if (state.status === 'loading') {
    return (
      <View style={styles.screen}>
        <View style={styles.content}>
          <SkeletonText lines={2} variant="headline" />
          <SkeletonBlock width="100%" height={200} rounded="pill" />
          <SkeletonBlock width="100%" height={200} />
        </View>
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={styles.screen}>
        <EmptyState
          icon="exclamationmark.circle.fill"
          message={state.message}
          action={{ label: t('ui.tryAgain'), onPress: props.onRetry }}
        />
      </View>
    );
  }
  return <BookingDetailReady {...props} detail={state.data} />;
}

type Asking =
  | { scope: DetailCancelScope; step: 'loading' }
  | { scope: DetailCancelScope; step: 'quote'; quote: CancellationQuote | null; changed: boolean }
  | { scope: DetailCancelScope; step: 'error'; message: string };

function BookingDetailReady({
  detail,
  onRefresh,
  onQuote,
  onConfirmCancel,
  onInvite,
  onShare,
  onAddToCalendar,
  inCalendar,
  onDirections,
  onCallVenue,
  onAskTina,
  onPayShare,
  paymentConfirming = null,
  notice,
  cancelledMoney,
  squadNeed,
  onGipedoPullOut,
  onGipedoChoose,
  onSwitch,
  weather,
  laRouleta,
  rouleta,
  orders,
  onAnswerVenuePlayer,
  onRemoveVenuePlayer,
  playerRequest,
  onRequestPlayer,
  onCancelPlayerRequest,
  openRequestSheet,
  onInviteOpposition,
  onFindOpponent,
  onBrowseTeams,
  onOpenPlayer,
  onPayWhole,
  onCancelFree,
  onLosersPay,
  inviteMany,
  now: nowOverride,
}: Omit<BookingDetailViewProps, 'state' | 'onRetry'> & { detail: BookingDetailData }) {
  const keyboardInset = useKeyboardInset();
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  // R5a (Panos, 3 December): Invite a player scrolls to the top so its
  // suggestions are above the keyboard; dragging the names keeps it.
  const boxes = useSuggestionScroll();
  const [inviteListOpen, setInviteListOpen] = useState(false);
  const clock = useNow(15_000);
  const now = nowOverride ?? clock;
  const { booking, venue, me, roster, is_booker: isBooker } = detail;

  const cancelled = booking.status === 'cancelled';
  const underTitle = noticeUnderCancelledTitle(notice);
  const meActive = me !== null && me.status !== 'cancelled' && me.status !== 'refunded';
  const started = now.getTime() >= Date.parse(booking.kickoff_at);
  const live = !cancelled && !started;
  const legacy = booking.payment_mode === null;
  const canCancel = cancelOptions(detail);
  // Spec 13, in-app orders: the venue's Menu, by the server's game-day check.
  const bookingMenu = useBookingMenu(booking, venue.id, now);

  // The server picks the next cutoff; ask once each time one passes.
  const refreshedFor = useRef<string | null>(null);
  const passed = live && cutoffPassed(detail.next_cutoff, now);
  useEffect(() => {
    if (!passed || !detail.next_cutoff) return;
    if (refreshedFor.current === detail.next_cutoff.at) return;
    refreshedFor.current = detail.next_cutoff.at;
    onRefresh();
  }, [passed, detail.next_cutoff, onRefresh]);
  // P1b: a booking under the 7 December policy shows its three moments in a
  // "Cancelling" card (the server's, in Cyprus time) in place of the countdown.
  const moments = live && detail.moments && momentsApply(detail) ? detail.moments : null;
  const timeline = moments ? cancelTimeline(moments, booking.kickoff_at, now) : null;
  // The button stays "Cancel my spot"; what you get back now goes under it.
  const mySpotBack = timeline ? cancelMySpotBack(detail.cancelPreview) : null;
  const countdown = live && !timeline ? countdownLabel(detail, now) : null;
  const deadline = live ? paymentDeadlineLabel(detail) : null;

  // ---- Cancel: quote first, confirm second -----------------------------
  const [asking, setAsking] = useState<Asking | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  // Bumped each time the sheet opens or closes, so a quote that arrives after
  // the player closed the sheet doesn't open it again.
  const askRef = useRef(0);

  async function startCancel(scope: DetailCancelScope) {
    const ask = ++askRef.current;
    setConfirmError(null);
    if (legacy) {
      setAsking({ scope, step: 'quote', quote: null, changed: false });
      return;
    }
    setAsking({ scope, step: 'loading' });
    const result = await onQuote(scope);
    if (askRef.current !== ask) return;
    setAsking('quote' in result ? { scope, step: 'quote', quote: result.quote, changed: false } : { scope, step: 'error', message: result.error });
  }

  function closeSheet() {
    if (confirming) return;
    askRef.current += 1;
    setAsking(null);
  }

  async function confirm() {
    if (!asking || asking.step !== 'quote' || confirming) return;
    setConfirming(true);
    setConfirmError(null);
    const result = await onConfirmCancel({ scope: asking.scope, quote: asking.quote?.quote ?? null });
    setConfirming(false);
    if (result.status === 'cancelled') setAsking(null);
    else if (result.status === 'changed') setAsking({ scope: asking.scope, step: 'quote', quote: result.quote, changed: true });
    else setConfirmError(result.message);
  }

  // ---- Invite ------------------------------------------------------------
  const [username, setUsername] = useState('');
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [invited, setInvited] = useState<string | null>(null);

  /** What's in the box, or a suggestion's username (its Invite pill). */
  async function invite(chosen?: string) {
    const name = (chosen ?? username).trim();
    if (!name || inviting) return;
    setInviting(true);
    setInviteError(null);
    setInvited(null);
    const error = await onInvite(name);
    setInviting(false);
    if (error) setInviteError(error);
    else {
      setInvited(name);
      setUsername('');
    }
  }

  // ---- Venue players (P6e) ---------------------------------------------
  const [venueBusy, setVenueBusy] = useState<string | null>(null);
  const [venueError, setVenueError] = useState<{ id: string; message: string } | null>(null);
  const offers = isBooker ? openVenueOffers(detail) : [];
  const venuePlayers = acceptedVenuePlayers(detail);

  async function venueAction(id: string, key: string, work: (() => Promise<string | null>) | undefined) {
    if (!work || venueBusy) return;
    setVenueBusy(key);
    setVenueError(null);
    const error = await work();
    setVenueBusy(null);
    if (error) setVenueError({ id, message: error });
  }

  // ---- Request a player (N2) -------------------------------------------
  const openRequest = playerRequestOpen(playerRequest ?? null);
  const canRequest = live && playerRequest?.can_request === true && !!onRequestPlayer;
  const [requestSheet, setRequestSheet] = useState(false);
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  // The 6-hour warning opens the sheet once, only when he can ask.
  const openedFromNotice = useRef(false);
  useEffect(() => {
    if (openRequestSheet && canRequest && !openedFromNotice.current) {
      openedFromNotice.current = true;
      setRequestSheet(true);
    }
  }, [openRequestSheet, canRequest]);

  async function cancelRequest(requestId: string) {
    if (!onCancelPlayerRequest || requestBusy) return;
    setRequestBusy(true);
    setRequestError(null);
    const error = await onCancelPlayerRequest(requestId);
    setRequestBusy(false);
    if (error) setRequestError(error);
  }

  const bookingPill = PILL_FOR_BOOKING[booking.status];
  const pending = meActive && me.status === 'pending';
  const gipedo = detail.gipedo ?? null;
  // B3: a Booking v2 booking's pitch, sides and no-opponent choice.
  const v2 = detail.v2 ?? null;
  // Bug hunt 1a, bug 9: cancelling a team's side (half pitch, Gipedo Pano,
  // La Rouleta) is "Cancel team"; the booker's own booking is "Cancel booking".
  const teamCancel = Boolean(gipedo) || Boolean(rouleta) || v2?.kind === 'half';
  const wholeLabel = teamCancel ? t('booking.detail.cancelTeam') : t('booking.detail.cancelBooking');
  const sheetTitle =
    asking?.scope === 'whole_team'
      ? teamCancel
        ? t('booking.detail.cancelTeamQuestion')
        : t('booking.detail.cancelBookingQuestion')
      : t('booking.detail.cancelSpotQuestion');
  const confirmLabel = asking?.scope === 'whole_team' ? wholeLabel : t('cancel.mySpot.button');
  const keepLabel = asking?.scope === 'whole_team' ? t('booking.detail.keepBooking') : t('booking.detail.keepSpot');
  const losersPay = v2?.losers_pay === true;
  const groups = v2?.kind === 'half' ? rosterBySide(roster, v2.roster_sides) : null;
  const rosterRows = (entries: RosterEntry[]) =>
    entries.map((entry) => {
      const row = rosterRow(entry, isBooker, Boolean(gipedo), pending && paymentConfirming !== null);
      return (
        <ListRow
          variant="pill"
          key={entry.share_id}
          testID={`roster-${entry.share_id}`}
          title={row.title}
          subtitle={row.subtitle}
          leading={{ avatar: { name: entry.name ?? entry.username ?? row.title } }}
          onPress={onOpenPlayer ? () => onOpenPlayer(entry.profile_id) : undefined}
          trailing={
            <View style={styles.trailing}>
              {row.amount ? (
                <Text variant="callout" tabular>
                  {row.amount}
                </Text>
              ) : null}
              <StatusPill status={row.pill} />
            </View>
          }
        />
      );
    });
  const payLabel = t(gipedo?.my_side ? 'booking.detail.hold' : 'booking.detail.pay', { amount: formatEuros(me?.amount_cents ?? 0) });

  // R1: "Find me an opponent" sits next to "Invite opposition", under the one
  // condition Invite opposition always had (live, side A's captain, the
  // opposition open: the server's booking_v2_detail). Browse teams is a small
  // pill under them.
  const opponentOpen = live && v2?.kind === 'half' && v2.captain_of === 'a' && v2.opposition?.open === true;
  const showOpponent = opponentOpen && Boolean(onFindOpponent || onInviteOpposition);
  const showSquadNeed = isBooker && live && !rouleta && detail.venueTakingPlayers !== false && Boolean(squadNeed);
  // Once a La Rouleta is confirmed its captains can't cancel the whole team
  // (the server refuses: team_cancel_closed).
  const wholeTeamOpen = canCancel.wholeTeam && !rouleta?.teamCancelClosed;
  // Spec 13, "Moving bookings ...", section 3: the venue moved the booking;
  // a player who isn't the booker can cancel for a full refund, in place of
  // the usual cancel for that scope (the server's booking_move_notice).
  const moved = live ? (detail.moveNotice ?? null) : null;
  const fullRefund = moved?.full_refund ? moved.full_refund_scope : null;
  const teamCancelLine = live && Boolean(rouleta?.teamCancelClosed && rouleta.isCaptain);
  const [day, time] = slotLabel(booking.booking_day, booking.start_time, booking.end_time).split(' · ');

  return (
    <View style={styles.screen}>
      <ScrollView
        ref={boxes.scrollRef}
        testID="booking-detail-page"
        contentContainerStyle={styles.content}
        style={{ marginBottom: keyboardInset }}
        {...suggestionScrollProps(inviteListOpen)}
        {...keyboardScrollProps}>
        {/* The one night hero (Futty Redesign 2, 01 Booking). */}
        <View style={styles.hero}>
          {bookingPill ? (
            // The status as a testID for the Maestro tests.
            <View testID={`booking-detail-status-${booking.status}`} style={styles.heroTop}>
              <NightStatusPill status={bookingPill} />
            </View>
          ) : null}
          <Text variant="display" tone="onNight" accessibilityRole="header">
            {venue.name}
          </Text>
          <FactRow>
            <FactPill onNight wrap label={day} />
            {time ? <FactPill onNight wrap label={time} /> : null}
            <FactPill onNight wrap testID="booking-detail-format" label={formatFact(booking.format, booking.players_per_side)} />
            {v2?.pitch_label ? <FactPill onNight wrap testID="booking-detail-pitch" label={v2.pitch_label} /> : null}
          </FactRow>
          {countdown ? (
            <View style={styles.countdown}>
              <View style={styles.countdownIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <IconSymbol name="clock.fill" size={ICON.small} color={colors.green} />
              </View>
              <Text variant="callout" tone="onNight" style={styles.grow}>
                {countdown}
              </Text>
            </View>
          ) : null}
        </View>

        {cancelled ? (
          // QA 24 November (T4, S5): one banner. Just after cancelling it
          // carries the screen's notice too, said once (QA 27 November): the
          // title only, or the title and any charge sentence. Then what
          // happened to the money.
          <View testID="booking-detail-cancelled" style={styles.list}>
            {notice ? (
              <View testID="booking-detail-notice">
                {underTitle ? (
                  <Banner tone="info" title={t('booking.detail.cancelledTitle')} message={underTitle} />
                ) : (
                  <Banner tone="info" message={t('booking.detail.cancelled')} />
                )}
              </View>
            ) : (
              <Banner tone="info" message={t('booking.detail.cancelled')} />
            )}
            {cancelledMoney && cancelledMoney.length > 0 ? (
              <View testID="booking-detail-cancelled-money" style={styles.list}>
                {cancelledMoney.map((line) => (
                  <Text key={line} variant="body" tabular>
                    {line}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
        {!cancelled && !meActive && !isBooker ? <Banner tone="info" message={t('booking.detail.noLongerIn')} /> : null}
        {moved ? (
          <View testID="booking-detail-moved">
            <Banner tone="info" message={moveNoticeLine(moved)} />
          </View>
        ) : null}
        {!cancelled && notice ? (
          <View testID="booking-detail-notice">
            <Banner tone="info" message={notice} />
          </View>
        ) : null}

        {deadline ? <Banner tone="warning" message={deadline} /> : null}

        {live && weather ? <View testID="booking-weather">{weather}</View> : null}

        {!cancelled && laRouleta ? <View testID="booking-la-rouleta">{laRouleta}</View> : null}

        {bookingMenu ? (
          <View style={styles.list}>
            <Button
              testID="booking-detail-menu"
              label={t('venueOrders.card.menu')}
              variant="secondary"
              icon="cup.and.saucer.fill"
              onPress={() => router.push(bookingMenuRoute(bookingMenu, booking.id))}
            />
            {bookingMenu.mode === 'readOnly' ? (
              <Text variant="caption" tone="inkMuted">
                {t('venueOrders.booking.opensOnDay')}
              </Text>
            ) : null}
          </View>
        ) : null}

        {orders ?? null}

        {/* Quick actions: only the ones this screen has (no Find opponent
            circle: it's the green pill in Fill the game). */}
        {/* Re-check 15 December, New 2: one label size for the whole row. */}
        <LabelRow style={styles.quick}>
          {/* Bug 33: nothing to share once cancelled. */}
          {!cancelled ? (
            <QuickAction testID="booking-detail-share" icon="square.and.arrow.up" label={t('ui.icons.share')} onPress={onShare} />
          ) : null}
          {!cancelled ? (
            <QuickAction
              testID="booking-detail-calendar"
              icon="clock.fill"
              label={inCalendar ? t('booking.detail.updateCalendar') : t('booking.detail.addCalendar')}
              onPress={onAddToCalendar}
            />
          ) : null}
          <QuickAction
            testID="booking-detail-directions"
            icon="arrow.triangle.turn.up.right.diamond.fill"
            label={t('venuePage.directions')}
            onPress={onDirections}
          />
          {onCallVenue && detail.venueCallUrl ? (
            <QuickAction testID="booking-detail-call" icon="phone.fill" label={t('venuePage.call')} onPress={onCallVenue} />
          ) : null}
          {!cancelled && onAskTina ? (
            <View style={styles.tinaAction}>
              <AskTinaButton testID="booking-detail-ask-tina" accessibilityLabel={t('ai.ask')} onPress={onAskTina} />
              {/* Bug hunt 15 December, bug 19: between words only. */}
              <WholeWords testID="booking-detail-ask-tina-label" label={t('ai.ask')} />
            </View>
          ) : null}
        </LabelRow>

        {/* R6: what the viewer paid for this booking, when they have a line on it. */}
        <YourPaymentsRow bookingId={booking.id} />

        {gipedo && (gipedo.my_side || gipedo.choice_due || gipedo.settlement) ? (
          <GipedoPanel
            gipedo={gipedo}
            live={live}
            onPullOut={onGipedoPullOut ?? (async () => null)}
            onChoose={onGipedoChoose ?? (async () => null)}
          />
        ) : null}

        {live && v2?.no_opponent?.due && onPayWhole && onCancelFree ? (
          <NoOpponentPanel testID="booking-detail-no-opponent" info={v2.no_opponent} onPayWhole={onPayWhole} onCancelFree={onCancelFree} />
        ) : null}

        {pending && paymentConfirming ? (
          <PaymentConfirming {...paymentConfirming} />
        ) : pending ? (
          <Button label={payLabel} onPress={onPayShare} size="lg" fullWidth />
        ) : null}

        {offers.map((offer) => (
          <View key={offer.id} testID={`venue-offer-${offer.id}`} style={styles.section}>
            <Banner
              tone="info"
              title={t('booking.detail.playerOffered')}
              message={t('booking.detail.playsFree', { name: offer.name })}
            />
            <View style={styles.row}>
              <Button
                label={t('booking.detail.accept', { name: offer.name })}
                loading={venueBusy === `accept-${offer.id}`}
                disabled={venueBusy !== null}
                onPress={() => venueAction(offer.id!, `accept-${offer.id}`, onAnswerVenuePlayer && (() => onAnswerVenuePlayer(offer.id!, true)))}
              />
              <Button
                label={t('booking.detail.decline', { name: offer.name })}
                variant="secondary"
                loading={venueBusy === `decline-${offer.id}`}
                disabled={venueBusy !== null}
                onPress={() => venueAction(offer.id!, `decline-${offer.id}`, onAnswerVenuePlayer && (() => onAnswerVenuePlayer(offer.id!, false)))}
              />
            </View>
            {venueError && venueError.id === offer.id ? <Banner tone="danger" message={venueError.message} /> : null}
          </View>
        ))}

        {v2?.kind === 'half' && v2.sides.length > 0 ? (
          <View style={styles.card} testID="booking-detail-sides">
            <SectionHeader title={t('booking.detail.sides')} />
            <View style={styles.list}>
              {v2.sides.map((side) => {
                // S22 (b): the captain opens their profile; the team (if
                // any) is its own link below, so neither hides in the other.
                const row = sideRow(side, { withTeam: false });
                return (
                  <View key={side.side} testID={`booking-detail-side-${side.side}`}>
                    <ListRow
                      variant="pill"
                      testID={`booking-detail-side-${side.side}-captain`}
                      title={row.title}
                      subtitle={row.subtitle}
                      leading={{ avatar: { name: side.captain.name ?? row.title } }}
                      trailing={row.pill ? <StatusPill status={row.pill} /> : undefined}
                      onPress={onOpenPlayer ? () => onOpenPlayer(side.captain.id) : undefined}
                    />
                    {side.team ? (
                      <View style={styles.sideTeam}>
                        <TeamNameLink
                          teamId={side.team.id}
                          name={side.team.name}
                          variant="callout"
                          testID={`booking-detail-side-${side.side}-team`}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        {!cancelled && rouleta ? (
          <View style={styles.card} testID="booking-detail-rouleta-teams">
            {rouleta.teams}
          </View>
        ) : null}

        {/* QA 24 November, T4: a cancelled game lists nobody as paying. */}
        {!cancelled && !rouleta ? (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <SectionHeader title={t('booking.detail.whosPlaying')} />
              <FactPill wrap label={t('booking.detail.spotsTaken', { taken: spotsTaken(detail), capacity: booking.capacity })} />
            </View>
            {/* N2: one slot, so asking and cancelling swap in place. */}
            {live && (canRequest || openRequest) ? (
              <View style={styles.row} testID="player-request-slot">
                {openRequest ? (
                  <>
                    <View testID="player-requested">
                      <FactPill wrap label={t('booking.detail.playerRequested')} />
                    </View>
                    <Button
                      testID="cancel-player-request"
                      label={t('bookSearch.posts.cancel')}
                      variant="secondary"
                      size="sm"
                      accessibilityLabel={t('booking.detail.cancelRequest')}
                      loading={requestBusy}
                      disabled={requestBusy}
                      onPress={() => void cancelRequest(openRequest.id)}
                    />
                  </>
                ) : (
                  <Button
                    testID="request-player"
                    label={t('booking.detail.askVenue')}
                    variant="secondary"
                    size="sm"
                    icon="person.fill"
                    onPress={() => {
                      setRequestError(null);
                      setRequestSheet(true);
                    }}
                  />
                )}
              </View>
            ) : null}
            {requestError ? <Banner tone="danger" message={requestError} /> : null}
            <View style={styles.list}>
              {groups ? (
                <>
                  <View testID="booking-detail-roster-a" style={styles.list}>
                    <FactPill wrap label={t('booking.detail.sideA')} />
                    {rosterRows(groups.a)}
                  </View>
                  {groups.b.length > 0 ? (
                    <View testID="booking-detail-roster-b" style={styles.list}>
                      <FactPill wrap label={t('booking.detail.sideB')} />
                      {rosterRows(groups.b)}
                    </View>
                  ) : null}
                </>
              ) : (
                rosterRows(roster)
              )}
              {venuePlayers.map((player) => (
                <View key={player.id ?? player.name} testID={`venue-player-${player.id ?? player.name}`}>
                  <ListRow
                    variant="pill"
                    title={player.name}
                    subtitle={t('booking.detail.venuePlayer')}
                    leading={{ avatar: { name: player.name } }}
                    trailing={
                      isBooker && live && player.can_remove && player.id ? (
                        <Button
                          label={t('booking.detail.remove', { name: player.name })}
                          variant="plain"
                          size="sm"
                          loading={venueBusy === `remove-${player.id}`}
                          disabled={venueBusy !== null}
                          onPress={() =>
                            venueAction(player.id!, `remove-${player.id}`, onRemoveVenuePlayer && (() => onRemoveVenuePlayer(player.id!)))
                          }
                        />
                      ) : undefined
                    }
                  />
                  {/* N2: spec 13's line, once he is named (Anghelo, 6 December). */}
                  <Text variant="callout" tone="inkMuted" style={styles.venuePlayerLine}>
                    {t('booking.detail.playsFree', { name: player.name })}
                  </Text>
                  {player.id && venueError && venueError.id === player.id ? <Banner tone="danger" message={venueError.message} /> : null}
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {isBooker && live && detail.venueTakingPlayers === false ? (
          <View style={styles.card}>
            <Text variant="body" tone="inkMuted">
              {venueNotTakingPlayers()}
            </Text>
          </View>
        ) : null}

        {isBooker && live && !rouleta && detail.venueTakingPlayers !== false ? (
          <View style={styles.card} testID="booking-detail-invite" onLayout={boxes.place('invite')}>
            <SectionHeader title={t('booking.detail.inviteTitle')} />
            <View testID="booking-detail-invite-wrap" onLayout={boxes.place('invite-box')}>
              <InviteUsername
                onShowBox={() => boxes.showBox('invite', 'invite-box')}
                onLeaveBox={boxes.leaveBox}
                onListOpenChange={setInviteListOpen}
                value={username}
                onChangeText={(text) => {
                  setUsername(text);
                  setInviteError(null);
                }}
                onInvite={(name) => void invite(name)}
                inviting={inviting}
                error={inviteError ?? undefined}
                helper={invited ? t('addPlayer.sent', { name: invited }) : undefined}
                onInviteTeam={inviteMany && inviteMany.teams.length > 0 ? inviteMany.onInviteTeam : undefined}
              />
            </View>
            {inviteMany ? <InviteMany testIDPrefix="booking-detail" {...inviteMany} /> : null}
          </View>
        ) : null}

        {showSquadNeed || showOpponent ? (
          <View style={styles.card} testID="booking-detail-fill">
            <SectionHeader title={t('booking.detail.fillGame')} />
            {showSquadNeed ? squadNeed : null}
            {showOpponent ? (
              // S20C: side A's captain only, while the opposition is open.
              <View style={styles.pairRow}>
                {onFindOpponent ? (
                  <Button
                    testID="booking-detail-find-opponent"
                    label={t('bookSearch.findMatch.findOpponent')}
                    icon="magnifyingglass"
                    onPress={onFindOpponent}
                  />
                ) : null}
                {onInviteOpposition ? (
                  <Button
                    testID="booking-detail-invite-opposition"
                    label={t('booking.detail.inviteOpposition')}
                    variant="secondary"
                    onPress={onInviteOpposition}
                  />
                ) : null}
              </View>
            ) : null}
            {showOpponent && onBrowseTeams ? (
              <View style={styles.row}>
                <Button testID="booking-detail-browse-teams" label={t('stats.opponent.browse.title')} variant="secondary" size="sm" onPress={onBrowseTeams} />
              </View>
            ) : null}
          </View>
        ) : null}

        {onSwitch ? (
          <SwitchFormat
            info={detail.switch}
            isBooker={isBooker}
            live={live}
            inGame={meActive}
            playersPerSide={booking.players_per_side}
            venueName={venue.name}
            onSwitch={onSwitch}
          />
        ) : null}

        {live && losersPay && onLosersPay ? (
          // A Losers pay game has its own ways out (the usual cancellation doesn't apply).
          <View style={styles.exits}>
            {v2?.captain_of ? (
              <Button
                testID="booking-detail-losers-pull-out"
                label={t('booking.detail.pullTeamOut')}
                variant="destructive"
                fullWidth
                onPress={() => onLosersPay('pull_out')}
              />
            ) : me && ['pending', 'authorized', 'covered'].includes(me.status) ? (
              <Button
                testID="booking-detail-losers-leave"
                label={t('booking.detail.leaveGame')}
                variant="destructive"
                fullWidth
                onPress={() => onLosersPay('leave')}
              />
            ) : null}
          </View>
        ) : null}

        {timeline ? <CancelTimeline testID="booking-detail-cancelling" title={t('cancel.title')} rows={timeline} /> : null}

        {live && !losersPay && (canCancel.mySpot || wholeTeamOpen || teamCancelLine || fullRefund) ? (
          <View testID="booking-detail-exits" style={styles.exits}>
            {fullRefund ? (
              <Button
                testID="booking-detail-cancel-full-refund"
                label={t('booking.detail.moved.cantMake')}
                variant="destructive"
                fullWidth
                onPress={() => startCancel(fullRefund)}
              />
            ) : null}
            {canCancel.mySpot && fullRefund !== 'my_spot' ? (
              <View style={styles.mySpot}>
                <Button
                  testID="booking-detail-cancel-my-spot"
                  label={t('cancel.mySpot.button')}
                  accessibilityHint={mySpotBack ?? undefined}
                  variant="destructive"
                  fullWidth
                  onPress={() => startCancel('my_spot')}
                />
                {mySpotBack ? (
                  <Text testID="booking-detail-cancel-my-spot-back" variant="callout" tone="muted" style={styles.mySpotBack}>
                    {mySpotBack}
                  </Text>
                ) : null}
              </View>
            ) : null}
            {wholeTeamOpen && fullRefund !== 'whole_team' ? (
              <Button
                testID="booking-detail-cancel-whole-team"
                label={wholeLabel}
                variant="destructive"
                fullWidth
                onPress={() => startCancel('whole_team')}
              />
            ) : null}
            {teamCancelLine ? (
              <Text testID="booking-detail-team-cancel-closed" variant="callout" tone="muted">
                {t('laRouleta.teamCancelClosed')}
              </Text>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <Sheet
        visible={asking !== null}
        onClose={closeSheet}
        title={sheetTitle}
        secondaryAction={{ label: keepLabel, disabled: confirming, testID: 'cancel-keep' }}>
        {asking?.step === 'loading' ? <SkeletonText lines={3} variant="body" /> : null}
        {asking?.step === 'error' ? <Banner tone="danger" message={asking.message} /> : null}
        {asking?.step === 'quote' && asking.changed ? (
          <Banner tone="warning" message={t('booking.detail.moneyChanged')} />
        ) : null}
        {asking?.step === 'quote' && asking.quote ? (
          <View testID="cancel-quote" style={styles.quoteLines}>
            {describeQuote(asking.quote, venue.name).map((line, i) => (
              <Text key={line} testID={`cancel-quote-line-${i}`} variant="body">
                {line}
              </Text>
            ))}
          </View>
        ) : null}
        {asking?.step === 'quote' && !asking.quote ? (
          <Text variant="body">{oldRulesWords()}</Text>
        ) : null}
        {confirmError ? (
          <View testID="cancel-error">
            <Banner tone="danger" message={confirmError} />
          </View>
        ) : null}
        {/* Bug 9: the destructive action in the danger style, not the sheet's
            green primary button. */}
        {asking?.step === 'quote' ? (
          <Button testID="cancel-confirm" label={confirmLabel} variant="destructive" onPress={confirm} loading={confirming} fullWidth />
        ) : null}
      </Sheet>
      {onRequestPlayer && playerRequest ? (
        <RequestPlayerSheet
          visible={requestSheet}
          maxPlayers={playerRequest.max_players}
          onClose={() => setRequestSheet(false)}
          onRequest={onRequestPlayer}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  section: { gap: space.md },
  list: { gap: space.xs },
  // The one night hero panel (radius 28).
  hero: {
    backgroundColor: colors.night,
    borderRadius: radius.hero,
    padding: space.lg,
    gap: space.md,
  },
  heroTop: { flexDirection: 'row' },
  countdown: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  countdownIcon: {
    width: controlSize.pill.sm,
    height: controlSize.pill.sm,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grow: { flex: 1 },
  quick: { flexDirection: 'row', justifyContent: 'space-around', gap: space.sm },
  tinaAction: { alignItems: 'center', gap: space.xs, flex: 1 },
  // Cards: surface, radius 24, no heavy border.
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space.lg, gap: space.md },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' },
  pairRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sideTeam: { paddingHorizontal: space.lg, alignItems: 'flex-start' },
  trailing: { alignItems: 'flex-end', gap: space.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  venuePlayerLine: { paddingHorizontal: space.lg, paddingTop: space.xs },
  // The ways out: stacked, each button as wide as the page (11 December:
  // side by side they wrapped into two centred rows of different widths).
  exits: { flexDirection: 'column', gap: space.md },
  mySpot: { gap: space.xs },
  mySpotBack: { textAlign: 'center' },
  // The quote's lines share one View (for its testID), spaced as the sheet
  // spaces its content (components/ui/sheet.tsx, content).
  quoteLines: { gap: space.md },
}));
