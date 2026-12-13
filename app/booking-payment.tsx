import { usePaymentSheet } from '@stripe/stripe-react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { CheckoutView } from '@/components/booking/checkout-view';
import { MoveDifferenceView } from '@/components/booking/move-difference-view';
import { PayShareView } from '@/components/booking/pay-share-view';
import { WeatherStrip } from '@/components/venue/weather-strip';
import { payShare, type PaymentSheet, type PayOptions } from '@/lib/booking-checkout';
import { afterPayment } from '@/lib/booking-navigation';
import { fetchPayShareData, useLoad, type Slot } from '@/lib/booking-search';
import { isAlreadyPaid, settleShareInFlight, usePaymentConfirmation, useSharesInFlight } from '@/lib/payment-in-flight';
import { useReloadOnReturn } from '@/lib/use-owed';
import { useRules } from '@/lib/use-rules';
import { useSlotCheckout } from '@/lib/use-slot-checkout';
import { useGameWeather } from '@/lib/use-weather';
import { fetchSharePayment, type SharePaymentState } from '@/lib/booking-pay-window';
import { payMoveDifference } from '@/lib/booking-move-difference';
import { haptic } from '@/lib/haptics';
import { t } from '@/lib/i18n';

const openPayOwed = () => router.push('/account/payments/owed');

type Params = {
  bookingId?: string;
  venueId?: string;
  venueName?: string;
  day?: string;
  start?: string;
  end?: string;
  format?: string;
  playersPerSide?: string;
};

/** Checkout for a new booking (from Book), or Pay my share for a booking
 *  that already exists (bookingId: notifications, transactions). */
export default function BookingPaymentScreen() {
  // Spec 13's rules for the numbers in this screen's text (P10): loads them
  // and re-renders when they arrive.
  useRules();
  const params = useLocalSearchParams<Params>();
  const { initPaymentSheet, presentPaymentSheet } = usePaymentSheet();
  const sheet: PaymentSheet = useMemo(
    () => ({ init: (p) => initPaymentSheet(p), present: () => presentPaymentSheet() }),
    [initPaymentSheet, presentPaymentSheet],
  );

  if (params.bookingId) {
    return <PayMyShare bookingId={params.bookingId} sheet={sheet} />;
  }
  if (!params.venueId || !params.day || !params.start || !params.end || !params.format) {
    return <PayMyShare bookingId="" sheet={sheet} />;
  }
  const slot: Slot = {
    venueId: params.venueId,
    day: params.day,
    start: params.start,
    end: params.end,
    format: params.format,
    playersPerSide: params.playersPerSide === '6' ? 6 : 5,
  };
  return <Checkout slot={slot} venueName={params.venueName ?? ''} sheet={sheet} />;
}

/** Paid: on to this booking's detail (roster, invite, cancel). */
function paid(bookingId: string | null) {
  haptic.success();
  afterPayment(bookingId, router);
}

function failed() {
  haptic.error();
}

function Checkout({ slot, venueName, sheet }: { slot: Slot; venueName: string; sheet: PaymentSheet }) {
  // Booking v2 (B2): every amount from booking_quote_v2 (credit from
  // booking_quote), and the free pitches from venue_free_pitches.
  const checkout = useSlotCheckout(slot, sheet);
  // P11: the forecast for the game's hours.
  const weather = useGameWeather(slot.venueId, { day: slot.day, start: slot.start, end: slot.end });

  return (
    <>
      <Stack.Screen options={{ title: t('booking.screens.checkout') }} />
      <CheckoutView
        venueName={venueName}
        quote={checkout.quote}
        pitches={checkout.pitches}
        onRetry={checkout.retry}
        onPay={checkout.pay}
        paying={checkout.paying}
        error={checkout.error}
        onErrorPress={checkout.errorLink === 'my-bookings' ? () => router.push('/my-bookings') : undefined}
        bookingHeld={checkout.bookingHeld}
        heldChoice={checkout.heldChoice}
        onPayOwed={openPayOwed}
        weather={<WeatherStrip weather={weather.weather} loading={weather.loading} />}
      />
    </>
  );
}

function PayMyShare({ bookingId, sheet }: { bookingId: string; sheet: PaymentSheet }) {
  const load = useCallback(() => fetchPayShareData(bookingId), [bookingId]);
  const data = useLoad(bookingId || null, load);
  useReloadOnReturn(data.reload, data.state.status === 'ready' && data.state.data.blocked);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // S20A (b): an invited card player's 15 minutes.
  const shareId = data.state.status === 'ready' ? (data.state.data.detail.me?.share_id ?? null) : null;
  const shareStatus = data.state.status === 'ready' ? (data.state.data.detail.me?.status ?? null) : null;
  // Paid at Stripe, the webhook on its way (lib/payment-in-flight): ask the
  // server again until it says held or paid, then forget it.
  const inFlight = useSharesInFlight();
  const waiting = shareId !== null && shareStatus === 'pending' && inFlight.has(shareId);
  const confirmation = usePaymentConfirmation(waiting, data.refresh);
  useEffect(() => settleShareInFlight(shareId, shareStatus), [shareId, shareStatus]);
  // Re-check N2: the share's deadline and whether it ran out, from
  // my_share_payment, read again whenever the booking is (after a failed
  // Pay too). The last deadline seen is kept, so a window that ran out
  // while the screen was open still says so.
  const [payment, setPayment] = useState<SharePaymentState | null>(null);
  const [lastPayBy, setLastPayBy] = useState<string | null>(null);
  const loaded = data.state.status === 'ready' ? data.state.data : null;
  useEffect(() => {
    let live = true;
    if (bookingId && loaded) {
      void fetchSharePayment(bookingId).then((state) => {
        if (!live) return;
        setPayment(state);
        if (state?.pay_by) setLastPayBy(state.pay_by);
      });
    }
    return () => {
      live = false;
    };
  }, [bookingId, loaded]);
  const isBooker = loaded?.detail.is_booker === true;

  async function pay(options: PayOptions) {
    if (data.state.status !== 'ready' || !data.state.data.detail.me) return;
    setPaying(true);
    setError(null);
    const outcome = await payShare(data.state.data.detail.me.share_id, options, sheet, {
      demo: data.state.data.demo,
      bookingId,
      expiry: isBooker ? 'booking' : 'spot',
    });
    setPaying(false);
    if (outcome.status === 'paid') paid(bookingId);
    // Stripe already has it (another phone, or before a restart): not an
    // error. Back to the booking, read again, which shows it being confirmed.
    else if (isAlreadyPaid(outcome)) afterPayment(bookingId, router);
    else if (outcome.status === 'error') {
      failed();
      // The expiry is the screen's own headline, not an error line.
      setError(outcome.expired ? null : outcome.message);
      data.reload();
    } else data.refresh();
  }

  // Spec 13 moving bookings: the booker pays the difference for a move to a
  // bigger format (3-D Secure, or the card said no), before its deadline.
  // The booking moves when the webhook says it's paid.
  async function payDifference() {
    setPaying(true);
    setError(null);
    const outcome = await payMoveDifference(bookingId, sheet);
    setPaying(false);
    if (outcome.status === 'paid') paid(bookingId);
    else if (outcome.status === 'error') {
      failed();
      setError(outcome.expired ? null : outcome.message);
      data.reload();
    }
  }

  const difference = isBooker ? (payment?.move_difference ?? null) : null;
  if (difference && loaded && payment?.status !== 'pending') {
    return (
      <>
        <Stack.Screen options={{ title: t('payWindow.moveDifference.title') }} />
        <MoveDifferenceView
          difference={difference}
          venueName={loaded.detail.venue.name}
          booking={loaded.detail.booking}
          onPay={payDifference}
          paying={paying}
          error={error}
        />
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: t('booking.screens.payMyShare') }} />
      <PayShareView
        data={bookingId ? data.state : { status: 'error', message: t('booking.screens.notFound') }}
        onRetry={data.reload}
        onPay={pay}
        paying={paying}
        error={error}
        onPayOwed={openPayOwed}
        payBy={payment?.status === 'pending' ? (payment.pay_by ?? null) : null}
        expired={payment?.expired === true || (payment?.status === 'cancelled' && lastPayBy !== null && Date.now() >= Date.parse(lastPayBy))}
        expiryKind={isBooker ? 'booking' : 'spot'}
        confirming={waiting ? { phase: confirmation.phase, onRetry: confirmation.retry } : null}
      />
    </>
  );
}
