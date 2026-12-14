// Checkout for a new booking (Booking v2), used by the payment screen and
// the venue page's payment sheet (S5): the server's quote and free pitches
// for the slot, and Pay. Every amount is the server's (booking_quote_v2,
// venue_free_pitches); the app only sends the player's choices.
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import type { CheckoutPayChoice, HeldChoice } from '@/components/booking/checkout-view';
import { payForSlot, type PaymentSheet } from '@/lib/booking-checkout';
import { afterBooking } from '@/lib/booking-navigation';
import { useLoad, type Slot } from '@/lib/booking-search';
import { fetchCheckoutData, fetchFreePitches } from '@/lib/booking-v2';
import { haptic } from '@/lib/haptics';
import { useReloadOnReturn } from '@/lib/use-owed';

export type SlotCheckoutOptions = {
  /** Retest 14 December: a player without a mobile. The caller opens the ask
   *  itself, with the choice it interrupted, to continue that booking once
   *  the mobile is saved; no error line then. Without it, the ask opens over
   *  the screen as before. */
  onPhoneAsk?: (choice: CheckoutPayChoice) => void;
};

export function useSlotCheckout(slot: Slot | null, sheet: PaymentSheet, options: SlotCheckoutOptions = {}) {
  const key = slot ? JSON.stringify(slot) : null;
  const loadQuote = useCallback(() => fetchCheckoutData(slot!), [slot]);
  const quote = useLoad(key, loadQuote);
  const loadPitches = useCallback(() => fetchFreePitches(slot!), [slot]);
  const pitches = useLoad(key, loadPitches);
  // Back from "Pay what I owe": price it again, only if the debt blocked it.
  useReloadOnReturn(quote.reload, quote.state.status === 'ready' && quote.state.data.quote.in_debt);
  const { onPhoneAsk } = options;
  const [bookingId, setBookingId] = useState<string | null>(null);
  // The choice sent with the Pay that created the held booking, and its
  // pitch: the checkout starts from it when it's opened again (the venue
  // page's sheet remounts it), and Pay resumes the booking with it.
  const [heldChoice, setHeldChoice] = useState<HeldChoice | null>(null);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Where the error line goes when tapped ("See My bookings"), if anywhere.
  const [errorLink, setErrorLink] = useState<'my-bookings' | null>(null);

  // Another slot (the time changed on the venue page): a booking held for
  // the old one isn't this checkout's; the next Pay books the new slot.
  useEffect(() => {
    setBookingId(null);
    setHeldChoice(null);
    setError(null);
    setErrorLink(null);
  }, [key]);

  async function pay(choice: CheckoutPayChoice) {
    if (!slot) return;
    const { mode, kind, pitchIds, losersPay, pay: payOptions } = choice;
    setPaying(true);
    setError(null);
    setErrorLink(null);
    // The demo venue (spec 13 "Demo venue"): Pay at venue, never Stripe.
    const demo = quote.state.status === 'ready' && quote.state.data.quote.demo === true;
    const outcome = await payForSlot(
      {
        slot,
        mode,
        kind,
        pitchIds,
        losersPay,
        pay: payOptions,
        bookingId,
        ...(demo ? { demo: true } : {}),
        ...(onPhoneAsk ? { askPhone: () => onPhoneAsk(choice) } : {}),
      },
      sheet,
    );
    setPaying(false);
    setBookingId(outcome.bookingId);
    if (!outcome.bookingId) setHeldChoice(null);
    else if (!bookingId) {
      const free = pitches.state.status === 'ready' ? pitches.state.data : [];
      const key = pitchIds.join(',');
      setHeldChoice({ ...choice, pitch: free.find((p) => p.pitch_ids.join(',') === key) ?? null });
    }
    if (outcome.status === 'paid') {
      // B3: on to the screen after paying (invite friends, the opposition, publish).
      haptic.success();
      afterBooking(outcome.bookingId, router);
    } else if (outcome.status === 'error' && outcome.phoneAsked && onPhoneAsk) {
      // The ask is open, from the page; its own words say what's needed.
    } else if (outcome.status === 'error') {
      haptic.error();
      setError(outcome.message);
      setErrorLink(outcome.link ?? null);
      // "Pitch 2 is no longer free. Pick another.": the list without it.
      // "Your hold ran out. Choose again.": the choices are unlocked (no
      // booking held, so no held choice) and its pitch may be free again.
      if (outcome.pitchTaken || outcome.holdRanOut) pitches.reload();
    }
  }

  const retry = () => {
    quote.reload();
    pitches.reload();
  };

  return {
    quote: quote.state,
    pitches: pitches.state,
    retry,
    pay,
    paying,
    error,
    errorLink,
    bookingHeld: bookingId !== null,
    heldChoice: bookingId !== null ? heldChoice : null,
  };
}
