// A booking's detail (P5b; spec 15 section 5, spec 13 "Booking screens").
// The screen wires booking_detail, cancellation_quote, cancel-booking,
// invites, the calendar, maps and share to BookingDetailView. Every amount
// is the server's; the app sends only ids, the scope and the quote it showed.
import { useStripe } from '@stripe/stripe-react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';

import { BookingDetailView } from '@/components/booking/booking-detail-view';
import { BookingOrders } from '@/components/booking/booking-orders';
import { LaRouletaBookingBlock } from '@/components/booking/la-rouleta-booking-block';
import { ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import { SquadNeed } from '@/components/booking/squad-need';
import { Sheet } from '@/components/ui';
import { ListRow } from '@/components/ui/list-row';
import { WeatherStrip } from '@/components/venue/weather-strip';
import { cancelBooking, getCancellationQuote, type CancellationQuote } from '@/lib/booking-actions';
import {
  addDetailToCalendar,
  answerVenuePlayer,
  calendarMessage,
  confirmCancellation,
  describeOutcome,
  fetchBookingDetail,
  fetchCancellationOutcome,
  type CancellationOutcome,
  removeVenuePlayer,
  shareText,
  spotsTaken,
  syncDetailInCalendar,
  type ConfirmResult,
  type DetailCancelScope,
  type QuoteResult,
} from '@/lib/booking-detail';
import { describeBookingErrorMessage } from '@/lib/booking-errors';
import {
  cancelVenuePlayerRequest,
  fetchPlayerRequest,
  requestVenuePlayer,
  type PlayerRequestState,
} from '@/lib/booking-player-request';
import { chooseNoOpponent, pullOutOfGipedo } from '@/lib/booking-gipedo';
import { cancelFree, payOtherHalf, playWholeFromHolds } from '@/lib/booking-opposition';
import { useLoad } from '@/lib/booking-search';
import { addBookingPlayer } from '@/lib/booking-shares';
import { useInviteMany } from '@/lib/use-invite-many';
import { switchPlayersPerSide, type SwitchChoices } from '@/lib/booking-switch';
import { isBookingInCalendar, removeBookingFromCalendar } from '@/lib/calendar';
import { describeFunctionError } from '@/lib/edge-functions';
import { appleMapsUrl, googleMapsUrl } from '@/lib/venue-page';
import { useRules } from '@/lib/use-rules';
import { useGameWeather } from '@/lib/use-weather';
import { haptic } from '@/lib/haptics';
import { shareBookingWithLink } from '@/lib/invite-links';
import { t } from '@/lib/i18n';
import { useBookingLaRouletaConfirmed } from '@/lib/match/use-match-la-rouleta';
import { useAuth } from '@/lib/auth';
import { captainedTeam, teamCancelClosed, useBookingLaRouleta } from '@/lib/la-rouleta-booking';
import { cancelLaRouletaTeamPost, createLaRouletaTeamPost } from '@/lib/la-rouleta-join';
import { settleShareInFlight, usePaymentConfirmation, useSharesInFlight } from '@/lib/payment-in-flight';
import { futtyAiHref, NEW_CHAT } from '@/lib/futty-ai';

// S22 (b): players in the booking open in one profile sheet.
export default function BookingDetailScreen() {
  return (
    <ProfileSheetHost>
      <BookingDetail />
    </ProfileSheetHost>
  );
}

function BookingDetail() {
  const openPlayer = useOpenPlayer();
  // Spec 13's rules for the numbers in this screen's text (P10): loads them
  // and re-renders when they arrive.
  useRules();
  // N2: request=1 comes from the 6-hour warning's request_venue_player action.
  const { id = '', request: requestParam } = useLocalSearchParams<{ id: string; request?: string }>();
  const load = useCallback(() => fetchBookingDetail(id), [id]);
  const { state, reload, refresh } = useLoad(id || null, load);
  const inviteMany = useInviteMany(id);
  // P4b: a confirmed La Rouleta opens its games and table.
  const rouletaConfirmed = useBookingLaRouletaConfirmed(id || null);
  // Panos, 11 December: a La Rouleta's teams, team invites and posts.
  const rouleta = useBookingLaRouleta(id || null);
  const reloadRouleta = rouleta.reload;
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const { handleNextAction, initPaymentSheet, presentPaymentSheet } = useStripe();
  const [notice, setNotice] = useState<string | null>(null);
  const [inCalendar, setInCalendar] = useState(() => (id ? isBookingInCalendar(id) : false));
  const [choosingMaps, setChoosingMaps] = useState(false);
  const detail = state.status === 'ready' ? state.data : null;
  // Phone test, 11 December: paid at Stripe, the webhook on its way. While
  // the server still says pending, "Confirming your payment…" in place of
  // Pay, asking again until it says held or paid (lib/payment-in-flight).
  const myShareId = detail?.me?.share_id ?? null;
  const myShareStatus = detail?.me?.status ?? null;
  const inFlight = useSharesInFlight();
  const waiting = myShareId !== null && myShareStatus === 'pending' && inFlight.has(myShareId);
  const confirmation = usePaymentConfirmation(waiting, refresh);
  useEffect(() => settleShareInFlight(myShareId, myShareStatus), [myShareId, myShareStatus]);

  // QA 24 November (T4): once cancelled, what happened to the caller's money,
  // from the server. Retest 14 December: just after cancelling it comes from
  // the cancel's own answer; the read below only replaces it with what it
  // found, so a failed or empty read never hides the refund line.
  const [outcome, setOutcome] = useState<CancellationOutcome | null>(null);
  const cancelled = detail?.booking.status === 'cancelled';
  useEffect(() => {
    if (!cancelled || !id) return;
    let live = true;
    void fetchCancellationOutcome(id).then((o) => {
      if (live && o) setOutcome(o);
    });
    return () => {
      live = false;
    };
  }, [cancelled, id]);
  // B1d: back from leaving or pulling out of a Losers pay game, show what changed.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) {
        reload();
        void reloadRouleta();
      }
      focusedOnce.current = true;
    }, [reload, reloadRouleta]),
  );
  // N2: the booker's request for venue players, read again each time the
  // booking loads (so it follows what the server confirmed).
  const [playerRequest, setPlayerRequest] = useState<PlayerRequestState | null>(null);
  const isBooker = detail?.is_booker === true;
  useEffect(() => {
    if (!detail || !isBooker) {
      setPlayerRequest(null);
      return;
    }
    let live = true;
    void fetchPlayerRequest(detail.booking.id).then((r) => {
      if (live) setPlayerRequest(r);
    });
    return () => {
      live = false;
    };
  }, [detail, isBooker]);

  // P11: the forecast for the game's hours.
  const weather = useGameWeather(
    detail?.venue.id,
    detail ? { day: detail.booking.booking_day, start: detail.booking.start_time, end: detail.booking.end_time } : null,
  );

  // Keep the calendar event in line with the booking (lib/calendar asks the
  // booking screens to): updated when it changes, removed once cancelled.
  useEffect(() => {
    if (!detail) return;
    void syncDetailInCalendar(detail)
      .then(() => setInCalendar(isBookingInCalendar(detail.booking.id)))
      .catch(() => {});
  }, [detail]);

  async function quote(scope: DetailCancelScope): Promise<QuoteResult> {
    const { data, error } = await getCancellationQuote(id, scope);
    if (error || !data) return { error: describeBookingErrorMessage(error?.message ?? t('ui.errors.generic')) };
    return { quote: data as CancellationQuote };
  }

  async function confirmCancel(confirmed: { scope: DetailCancelScope; quote: string | null }): Promise<ConfirmResult> {
    const result = await confirmCancellation(id, confirmed, {
      cancel: cancelBooking,
      quote,
      errorCode: describeFunctionError,
      handleNextAction,
      removeFromCalendar: removeBookingFromCalendar,
      me: userId,
    });
    if (result.status === 'error') {
      haptic.error();
    } else if (result.status === 'cancelled') {
      haptic.success();
      setNotice(result.notice ?? null);
      if (result.outcome) setOutcome(result.outcome);
      reload();
    }
    return result;
  }

  // Gipedo Pano (P8): the server does it all; the screen reloads after.
  async function gipedoAction(action: () => Promise<string | null>): Promise<string | null> {
    const error = await action();
    if (error) {
      haptic.error();
    } else {
      haptic.success();
      reload();
    }
    return error;
  }

  // P12: the server switches and tells every player; the screen reloads.
  async function switchFormat(to: 5 | 6, choices?: SwitchChoices): Promise<string | null> {
    const error = await switchPlayersPerSide(id, to, choices);
    if (error) {
      haptic.error();
      return error;
    }
    haptic.success();
    setNotice(t('booking.screens.switched', { size: to }));
    reload();
    return null;
  }

  // P6e: the booker answers a venue's offered player, or removes one; the
  // server tells the venue, and the screen reloads.
  async function venuePlayerAction(action: () => Promise<string | null>): Promise<string | null> {
    const error = await action();
    if (error) {
      haptic.error();
      return error;
    }
    haptic.success();
    reload();
    return null;
  }

  // N2: ask the venue for players, or cancel; then load the booking again.
  async function playerRequestAction(action: () => Promise<string | null>): Promise<string | null> {
    const error = await action();
    if (error) {
      haptic.error();
      return error;
    }
    haptic.success();
    reload();
    return null;
  }

  // B3 (Booking v2): the no-opponent choice. "Pay the whole pitch and play"
  // counts once Stripe's webhook says it's paid; the screen reloads.
  async function payWhole(): Promise<string | null> {
    // Losers pay (24 November): the holds pay for the whole pitch, no payment sheet.
    if (detail?.v2?.no_opponent?.losers_pay) {
      const error = await gipedoAction(() => playWholeFromHolds(id));
      if (!error) setNotice(t('booking.screens.goesAhead'));
      return error;
    }
    const outcome = await payOtherHalf(id, { init: (p) => initPaymentSheet(p), present: () => presentPaymentSheet() });
    if (outcome.status === 'error') return gipedoAction(async () => outcome.message);
    if (outcome.status === 'paid') {
      setNotice(t('booking.screens.paidGoesAhead'));
      return gipedoAction(async () => null);
    }
    return null;
  }

  async function invite(username: string): Promise<string | null> {
    const { error } = await addBookingPlayer(id, username);
    return error ? describeBookingErrorMessage(error.message) : null;
  }

  async function addToCalendar() {
    if (!detail) return;
    try {
      const result = await addDetailToCalendar(detail);
      setNotice(calendarMessage(result));
      setInCalendar(isBookingInCalendar(id));
    } catch {
      setNotice(calendarMessage('unavailable'));
    }
  }

  function share() {
    // S20A (c): the same text plus the sharer's game link.
    if (detail) void shareBookingWithLink(id, shareText(detail));
  }

  function directions() {
    if (!detail) return;
    // Android has no Apple Maps: straight to Google Maps.
    if (Platform.OS === 'ios') setChoosingMaps(true);
    else void Linking.openURL(googleMapsUrl(detail.venue));
  }

  return (
    <>
      <Stack.Screen options={{ title: t('booking.screens.title') }} />
      <BookingDetailView
        state={id ? state : { status: 'error', message: t('booking.screens.notFound') }}
        onRetry={reload}
        onRefresh={reload}
        onQuote={quote}
        onConfirmCancel={confirmCancel}
        onInvite={invite}
        inviteMany={inviteMany}
        onShare={share}
        onAddToCalendar={addToCalendar}
        inCalendar={inCalendar}
        onDirections={directions}
        onCallVenue={() => {
          if (detail?.venueCallUrl) void Linking.openURL(detail.venueCallUrl);
        }}
        onAskTina={detail ? () => router.push(futtyAiHref(NEW_CHAT, detail.venue.id, detail.booking.id)) : undefined}
        onPayShare={() => router.push({ pathname: '/booking-payment', params: { bookingId: id } })}
        paymentConfirming={waiting ? { phase: confirmation.phase, onRetry: confirmation.retry } : null}
        notice={notice}
        cancelledMoney={detail ? describeOutcome(outcome, detail.venue.name) : undefined}
        onGipedoPullOut={() => gipedoAction(() => pullOutOfGipedo(id))}
        onGipedoChoose={(choice) => gipedoAction(() => chooseNoOpponent(id, choice))}
        onSwitch={switchFormat}
        onAnswerVenuePlayer={(offerId, accept) => venuePlayerAction(() => answerVenuePlayer(offerId, accept))}
        onRemoveVenuePlayer={(offerId) => venuePlayerAction(() => removeVenuePlayer(offerId))}
        playerRequest={playerRequest}
        onRequestPlayer={(players) => playerRequestAction(() => requestVenuePlayer(id, players))}
        onCancelPlayerRequest={(requestId) => playerRequestAction(() => cancelVenuePlayerRequest(requestId))}
        openRequestSheet={requestParam === '1'}
        onInviteOpposition={() => router.push({ pathname: '/booking-after-pay', params: { bookingId: id } })}
        onFindOpponent={() => router.push({ pathname: '/find-opponent', params: { bookingId: id } })}
        onOpenPlayer={openPlayer}
        onBrowseTeams={() => router.push({ pathname: '/browse-teams', params: { bookingId: id } })}
        onPayWhole={payWhole}
        onCancelFree={() => gipedoAction(() => cancelFree(id))}
        onLosersPay={(action) => router.push({ pathname: '/losers-pay-leave', params: { bookingId: id, action } })}
        weather={<WeatherStrip weather={weather.weather} loading={weather.loading} />}
        orders={id ? <BookingOrders bookingId={id} kickoffAt={detail?.booking.kickoff_at ?? null} /> : null}
        laRouleta={
          rouletaConfirmed ? (
            <ListRow
              variant="pill"
              title={t('laRouleta.games.row')}
              leading={{ icon: 'trophy.fill' }}
              chevron
              onPress={() => router.push({ pathname: '/la-rouleta-games', params: { bookingId: id } })}
              testID="booking-la-rouleta-row"
            />
          ) : null
        }
        rouleta={
          rouleta.detail
            ? {
                teamCancelClosed: teamCancelClosed(rouleta.detail),
                isCaptain: captainedTeam(rouleta.detail, userId) !== null,
                teams: (
                  <LaRouletaBookingBlock
                    detail={rouleta.detail}
                    userId={userId}
                    onOpenInvites={() => router.push({ pathname: '/la-rouleta-join', params: { bookingId: id } })}
                    onOpenTeam={(teamId) => router.push({ pathname: '/team-profile', params: { teamId } })}
                    onFindPlayers={async (teamId) => {
                      const error = await createLaRouletaTeamPost(id, teamId);
                      await rouleta.reload();
                      return error;
                    }}
                    onStopPost={async (postId) => {
                      const error = await cancelLaRouletaTeamPost(postId);
                      await rouleta.reload();
                      return error;
                    }}
                  />
                ),
              }
            : undefined
        }
        squadNeed={
          // A Gipedo Pano booking's opposition post is made by the server.
          detail && !detail.gipedo ? (
            <SquadNeed
              booking={{
                id: detail.booking.id,
                venueId: detail.venue.id,
                kickoffAt: detail.booking.kickoff_at,
                format: detail.booking.format,
                // P6e: an accepted venue player takes a spot.
                openSpots: detail.booking.capacity - spotsTaken(detail),
                halfPitch: detail.v2?.kind === 'half',
              }}
            />
          ) : null
        }
      />
      <Sheet
        visible={choosingMaps}
        onClose={() => setChoosingMaps(false)}
        title={t('venuePage.directions')}
        primaryAction={{
          label: t('venuePage.openAppleMaps'),
          onPress: () => {
            setChoosingMaps(false);
            if (detail) void Linking.openURL(appleMapsUrl(detail.venue));
          },
        }}
        secondaryAction={{ label: t('venuePage.openGoogleMaps'), onPress: () => detail && void Linking.openURL(googleMapsUrl(detail.venue)) }}
      />
    </>
  );
}
