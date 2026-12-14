// A venue's page (S5; docs/specs/15-design.md section 0.6, images
// 03-venue-book-tab and 04-payment-sheet): venue info and payment on one
// page. Home | Book | Facilities; coming from Book a pitch (tab=book, or the
// time chosen there) it opens on Book. Continue opens Booking v2's payment
// sheet over the page: the same checkout, its rules and its server amounts
// (useSlotCheckout). A venue that isn't live is hidden from players
// (spec 13): the server answers not found to everyone but its owner.
//
// S17: Home shows the venue on a map (a tap: Directions) and the weather
// there this hour; Book, the forecast for the chosen time. Both come from
// venue-weather, at the venue's own coordinates.
//
// P3b: a Menu button first among the round buttons, and on Book, for a
// player with a booking here today, "Food and drinks for your game". Both
// open the menu to order from for that game; Menu opens it read-only for
// everyone else.
import { usePaymentSheet } from '@stripe/stripe-react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Share } from 'react-native';

import { CheckoutView, dayTimeLabel, type CheckoutPayChoice } from '@/components/booking/checkout-view';
import { ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import { Sheet } from '@/components/ui';
import { OrderFoodCard } from '@/components/venue/order-food-card';
import { VenuePageView } from '@/components/venue/venue-page-view';
import { WeatherStrip } from '@/components/venue/weather-strip';
import { askForPhone } from '@/lib/account-phone';
import { useAuth } from '@/lib/auth';
import { holdBookingResume, takeBookingResume } from '@/lib/booking-resume';
import { useTranslation } from '@/lib/i18n';
import { timeToMin } from '@/lib/booking';
import type { PaymentSheet } from '@/lib/booking-checkout';
import { initialKindFor, peekBookingPreselect } from '@/lib/booking-preselect';
import { fetchSearchOptions, useLoad } from '@/lib/booking-search';
import { useCreditOptions, venueCreditRow } from '@/lib/credit-purchase';
import { futtyAiHref, NEW_CHAT } from '@/lib/futty-ai';
import { fetchLaRouletaQuote } from '@/lib/la-rouleta';
import { teamHref } from '@/lib/messages';
import { useDebtBlock, useReloadOnReturn } from '@/lib/use-owed';
import { useRules } from '@/lib/use-rules';
import { useSlotCheckout } from '@/lib/use-slot-checkout';
import { useVenuePage } from '@/lib/use-venue-page';
import { useVenueFormats, useVenueSlots } from '@/lib/use-venue-slots';
import { useGameWeather } from '@/lib/use-weather';
import { venueSlot, type BookSelection } from '@/lib/venue-book';
import { fetchTodayGamesHere, type TodayGame } from '@/lib/venue-orders';
import { fetchVenueHighlights } from '@/lib/venue-highlights';
import { fetchVenueReviews, reportReview, REVIEWS_ON_HOME } from '@/lib/venue-reviews';
import { useVenueCoordinates } from '@/lib/venue-location';
import { nowWindow } from '@/lib/weather';
import { appleMapsUrl, googleMapsUrl, venueShareMessage, venueStartTab, type VenueTab } from '@/lib/venue-page';

type Params = {
  id: string;
  tab?: string;
  day?: string;
  start?: string;
  end?: string;
  format?: string;
  playersPerSide?: string;
};

const openPayOwed = () => router.push('/account/payments/owed');

/** The game length from Book a pitch's start and end; none without them. */
function lengthOf(start?: string, end?: string): number | undefined {
  if (!start || !end) return undefined;
  const minutes = timeToMin(end) - timeToMin(start);
  return minutes > 0 ? minutes : undefined;
}

// S22 (b): a top player opens in one profile sheet for the page.
export default function VenueScreen() {
  return (
    <ProfileSheetHost>
      <VenuePage />
    </ProfileSheetHost>
  );
}

function VenuePage() {
  const { t } = useTranslation();
  const openPlayer = useOpenPlayer();
  // Spec 13's rules for the numbers in the payment sheet's text (P10).
  useRules();
  const params = useLocalSearchParams<Params>();
  const { id } = params;
  const [tab, setTab] = useState<VenueTab>(() => venueStartTab(params));
  const { state, reload } = useVenuePage(id);
  // R7b: "Your credit here" and Add credit, for a signed-in player.
  const { user } = useAuth();
  const creditOptions = useCreditOptions(id ?? null, !!user && !!id);
  useReloadOnReturn(() => {
    if (user) void creditOptions.reload();
  });
  const creditRow = venueCreditRow(creditOptions.state.status === 'ready' ? creditOptions.state.data : null);
  const venue = state.status === 'ready' ? state.data.venue : null;

  // P3b: the player's games at this venue today, for the menu card.
  const [todayGames, setTodayGames] = useState<TodayGame[]>([]);
  useEffect(() => {
    if (!user || !id) return;
    let live = true;
    void fetchTodayGamesHere(user.id, id, new Date()).then((games) => {
      if (live) setTodayGames(games);
    });
    return () => {
      live = false;
    };
  }, [user, id]);
  const openMenu = (bookingId?: string) =>
    router.push({ pathname: '/venue/menu', params: bookingId ? { venueId: id, bookingId } : { venueId: id } });
  const hasMenu = state.status === 'ready' && (state.data.menu ?? []).length > 0;
  const [choosingMaps, setChoosingMaps] = useState(false);

  // Home: top players and recent results.
  const loadHighlights = useCallback(() => fetchVenueHighlights(id), [id]);
  const highlights = useLoad(id ? `highlights:${id}` : null, loadHighlights);
  // Home (N3b): the venue's newest reviews.
  const loadReviews = useCallback(() => fetchVenueReviews(id ?? '', null, REVIEWS_ON_HOME), [id]);
  const reviews = useLoad(id ? `venue-reviews:${id}` : null, loadReviews);

  // Home (S17): the venue on a map, and the weather there this hour. Asked
  // only while Home is open, for the hour the page was opened in.
  const coordinates = useVenueCoordinates(id);
  const [thisHour] = useState(() => nowWindow(new Date()));
  const todayWeather = useGameWeather(id, tab === 'home' ? thisHour : null);

  // Book: the account's window, the venue's formats, the day's free times.
  const options = useLoad('options', fetchSearchOptions);
  const formats = useVenueFormats(id ?? null);
  const debt = useDebtBlock();
  const [chosen, setChosen] = useState<Partial<BookSelection>>(() => ({
    day: params.day,
    start: params.start?.slice(0, 5) ?? null,
    minutes: lengthOf(params.start, params.end),
    format: params.format ?? null,
    playersPerSide: params.playersPerSide === '6' ? 6 : 5,
  }));
  const [pitchKey, setPitchKey] = useState<string | null>(null);
  const today = options.state.status === 'ready' ? options.state.data.today : null;
  // The server's default length (booking_search_options), else an hour.
  const defaultLength = (options.state.status === 'ready' && options.state.data.default_game_length) || 60;
  const firstFormat = formats.status === 'ready' ? (formats.formats[0] ?? null) : null;
  const selection: BookSelection = {
    day: chosen.day ?? today ?? '',
    start: chosen.start ?? null,
    minutes: chosen.minutes ?? defaultLength,
    format: chosen.format ?? firstFormat,
    playersPerSide: chosen.playersPerSide ?? 5,
  };
  const slots = useVenueSlots(id ?? null, selection.day || null, selection.format, selection.minutes, selection.playersPerSide);
  const slotKey = JSON.stringify(selection);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the selection's contents are the key
  const slot = useMemo(() => (id && selection.day ? venueSlot(id, selection) : null), [id, slotKey]);
  const weather = useGameWeather(id, slot ? { day: slot.day, start: slot.start, end: slot.end } : null);
  // P4a: whether a La Rouleta is possible at the chosen day, time and format
  // (the server's quote; bug, 11 December). Asked once per time chosen.
  const rouletaKey =
    id && selection.day && selection.start && selection.format
      ? [id, selection.day, selection.start, selection.format].join('|')
      : null;
  const loadRouleta = useCallback(
    () => fetchLaRouletaQuote(id ?? '', selection.day, selection.start ?? '', selection.format ?? ''),
    [id, selection.day, selection.start, selection.format],
  );
  const rouleta = useLoad(rouletaKey, loadRouleta);

  // The payment sheet: Booking v2's checkout for the chosen slot.
  const { initPaymentSheet, presentPaymentSheet } = usePaymentSheet();
  const stripe: PaymentSheet = useMemo(
    () => ({ init: (p) => initPaymentSheet(p), present: () => presentPaymentSheet() }),
    [initPaymentSheet, presentPaymentSheet],
  );
  // S20, Team vs team (from a friend chat through Book a pitch): the
  // checkout starts on half pitch, where the server offers it.
  const [initialKind] = useState(() => initialKindFor(peekBookingPreselect()));
  // The payment sheet: open or not, and the pitch it was opened on. The pitch
  // is kept while the sheet slides away (Panos, 6 December): clearing it on
  // close made the checkout show "This pitch was just taken" mid-close, and
  // the sheet stayed on screen with that line and wouldn't close.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetPitch, setSheetPitch] = useState<string | null>(null);
  // Android retest, 14 December (item 1): a player without a mobile is asked
  // for it on Pay. The page holds the booking's choices (lib/booking-resume),
  // closes the sheet, then opens the ask once the sheet has gone (a Modal
  // can't have a screen over it). Once the mobile is saved and the page is
  // back in view (mounted again or not), the same booking goes on: Book, the
  // same day, time, format and pitch, the sheet open on the same choice.
  const [startChoice, setStartChoice] = useState<CheckoutPayChoice | null>(null);
  const askAfterSheet = useRef(false);
  const closeSheet = () => {
    setSheetOpen(false);
    setStartChoice(null);
  };
  const checkout = useSlotCheckout(slot, stripe, {
    onPhoneAsk: (choice) => {
      if (!id) return;
      holdBookingResume({ venueId: id, selection, pitchKey: sheetPitch, choice });
      askAfterSheet.current = true;
      setSheetOpen(false);
    },
  });
  const onSheetDismissed = () => {
    if (!askAfterSheet.current) return;
    askAfterSheet.current = false;
    askForPhone();
  };
  useFocusEffect(
    useCallback(() => {
      const resume = id ? takeBookingResume(id) : null;
      if (!resume) return;
      setTab('book');
      setChosen(resume.selection);
      setPitchKey(resume.pitchKey);
      setSheetPitch(resume.pitchKey);
      setStartChoice(resume.choice);
      setSheetOpen(true);
    }, [id]),
  );

  // Android retest, 14 December (item 3): the La Rouleta row's quote is asked
  // again when a booking is held here or let go (the player's own hold takes
  // a pitch, as la_rouleta_quote counts it) and on return to the page, so the
  // row and La Rouleta's screen give the server's same answer.
  const refreshRouleta = rouleta.refresh;
  useReloadOnReturn(refreshRouleta);
  const heldBefore = useRef(checkout.bookingHeld);
  useEffect(() => {
    if (heldBefore.current === checkout.bookingHeld) return;
    heldBefore.current = checkout.bookingHeld;
    refreshRouleta();
  }, [checkout.bookingHeld, refreshRouleta]);

  const openDirections = () => {
    if (!venue) return;
    // Android has no Apple Maps: straight to Google Maps.
    if (Platform.OS === 'ios') setChoosingMaps(true);
    else Linking.openURL(googleMapsUrl(venue));
  };

  return (
    <>
      <Stack.Screen options={{ title: venue?.name ?? t('venuePage.venue'), headerShown: false }} />
      <VenuePageView
        state={state}
        tab={tab}
        onTabChange={setTab}
        onRetry={reload}
        onBack={() => router.back()}
        onShare={() => {
          if (venue) void Share.share({ message: venueShareMessage(venue) }).catch(() => {});
        }}
        onHelp={() => router.push(futtyAiHref(NEW_CHAT, id))}
        onDirections={openDirections}
        onMenu={hasMenu || todayGames.length > 0 ? () => openMenu(todayGames[0]?.bookingId) : undefined}
        onOpenUrl={(url) => void Linking.openURL(url).catch(() => {})}
        home={{
          highlights: highlights.state,
          onRetry: highlights.reload,
          reviews: {
            state: reviews.state,
            onRetry: reviews.reload,
            onReport: user ? (kind, reviewId, reason) => reportReview(user.id, kind, reviewId, reason) : undefined,
          },
          onPlayer: openPlayer,
          onTeam: (teamId) => router.push(teamHref(teamId)),
          coordinates,
          weather: todayWeather,
          onMap: openDirections,
          credit: creditRow
            ? {
                ...creditRow,
                onAdd: () => router.push({ pathname: '/account/payments/add-credit', params: { venueId: id } }),
              }
            : null,
        }}
        book={{
          orderCard: <OrderFoodCard games={todayGames} onMenu={openMenu} />,
          options: options.state,
          formats,
          slots: slots.state,
          pitches: slot ? checkout.pitches : null,
          selection,
          onSelect: (next) => {
            setChosen(next);
            setPitchKey(null);
            setStartChoice(null);
          },
          pitchKey,
          // A booking already held keeps its pitch until the time changes.
          onPitch: (key) => {
            if (!checkout.bookingHeld) setPitchKey(key);
          },
          onContinue: (key) => {
            setSheetPitch(key);
            setSheetOpen(true);
          },
          onRetry: () => {
            options.reload();
            slots.reload();
            checkout.retry();
          },
          weather: <WeatherStrip weather={weather.weather} loading={weather.loading} />,
          debtMessage: debt.message,
          onPayOwed: openPayOwed,
          // P4a: a La Rouleta at the chosen format and time, where possible.
          laRouleta: rouletaKey ? rouleta.state : null,
          onLaRouleta: () => {
            if (!selection.start || !selection.format) return;
            router.push({
              pathname: '/la-rouleta',
              params: { venueId: id, day: selection.day, start: selection.start, format: selection.format },
            });
          },
        }}
      />
      {slot ? (
        <Sheet
          visible={sheetOpen}
          onClose={closeSheet}
          title={dayTimeLabel(slot.day, slot.start)}
          // Its choices scroll, so only the handle and title close it on a
          // swipe (Panos, 11 December: scrolling back up closed the sheet).
          closeOnSwipe="handle"
          onDismissed={onSheetDismissed}>
          <CheckoutView
            variant="sheet"
            pitchKey={sheetPitch}
            initialKind={initialKind}
            startChoice={startChoice}
            venueName={venue?.name ?? ''}
            quote={checkout.quote}
            pitches={checkout.pitches}
            onRetry={checkout.retry}
            onPay={checkout.pay}
            paying={checkout.paying}
            error={checkout.error}
            onErrorPress={
              checkout.errorLink === 'my-bookings'
                ? () => {
                    // The sheet closes first so My bookings isn't behind it.
                    closeSheet();
                    router.push('/my-bookings');
                  }
                : undefined
            }
            bookingHeld={checkout.bookingHeld}
            heldChoice={checkout.heldChoice}
            onPayOwed={() => {
              closeSheet();
              openPayOwed();
            }}
            onHelp={() => {
              // The sheet closes first so the chat isn't behind it; the pitch stays chosen.
              closeSheet();
              router.push(futtyAiHref(NEW_CHAT, id));
            }}
          />
        </Sheet>
      ) : null}
      <Sheet
        visible={choosingMaps}
        onClose={() => setChoosingMaps(false)}
        title={t('venuePage.directions')}
        primaryAction={{
          label: t('venuePage.openAppleMaps'),
          onPress: () => {
            setChoosingMaps(false);
            if (venue) Linking.openURL(appleMapsUrl(venue));
          },
        }}
        secondaryAction={{ label: t('venuePage.openGoogleMaps'), onPress: () => venue && Linking.openURL(googleMapsUrl(venue)) }}
      />
    </>
  );
}
