// S20C: the offer card's state and actions, shared by the /opponent-offer
// screen (push taps) and Home's pop-up. Accepting and declining go to
// answer_opponent_offer; once both captains have accepted and side B's
// captain accepted last, he pays (or holds) through the existing payShare
// path, exactly as the opposition invite screen does. A reopened agreed
// offer goes to Pay my share (booking-payment), with its pay-by line. `nav`
// replaces the card with the next screen (Home's pop-up closes, then pushes).
import { useCallback, useState } from 'react';

import { payShare, type PaymentSheet } from '@/lib/booking-checkout';
import { afterBooking, type BookingNavigator } from '@/lib/booking-navigation';
import { useLoad } from '@/lib/booking-search';
import { haptic } from '@/lib/haptics';
import { answerOpponentOffer, fetchOpponentOffer, type PayMode } from '@/lib/match/opponent';

const card = { method: 'card' as const, acceptNonRefundable: false, useCredit: false };

export function useOpponentOffer(offerId: string | null, sheet: PaymentSheet, nav: BookingNavigator, onDone: () => void) {
  const load = useCallback(() => fetchOpponentOffer(offerId ?? ''), [offerId]);
  const { state, reload } = useLoad(offerId, load);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  // Side B's share once he's in: a retry pays the same share again.
  const [share, setShare] = useState<{ shareId: string; bookingId: string } | null>(null);

  const pay = useCallback(
    async (mine: { shareId: string; bookingId: string }) => {
      const outcome = await payShare(mine.shareId, card, sheet);
      if (outcome.status === 'paid') {
        haptic.success();
        afterBooking(mine.bookingId, nav);
      } else if (outcome.status === 'error') {
        haptic.error();
        setError(outcome.message);
      }
    },
    [sheet, nav],
  );

  const answer = useCallback(
    async (accept: boolean, mode?: PayMode) => {
      if (!offerId || state.status !== 'ready') return;
      const offer = state.data;
      setBusy(true);
      setError(null);
      const sideB = offer.my_side === 'b';
      const result = await answerOpponentOffer(offerId, {
        accept,
        mode: accept && sideB ? mode : undefined,
        losersPay: accept && sideB && offer.losers_pay,
      });
      if ('error' in result) {
        setBusy(false);
        haptic.error();
        setError(result.error);
        return;
      }
      haptic.success();
      const { answer: a } = result;
      if (a.status === 'declined') {
        setBusy(false);
        onDone();
        return;
      }
      if (a.status === 'waiting') {
        setBusy(false);
        setWaiting(true);
        return;
      }
      // Agreed. Side B's captain accepted last: his share is here to pay now.
      if (a.share_id) {
        const mine = { shareId: a.share_id, bookingId: a.booking_id ?? offer.booking_id };
        setShare(mine);
        await pay(mine);
        setBusy(false);
        return;
      }
      setBusy(false);
      reload();
    },
    [offerId, state, pay, onDone, reload],
  );

  const payNow = useCallback(async () => {
    if (share) {
      setBusy(true);
      setError(null);
      await pay(share);
      setBusy(false);
      return;
    }
    if (state.status !== 'ready') return;
    nav.replace({ pathname: '/booking-payment', params: { bookingId: state.data.booking_id } });
  }, [share, pay, state, nav]);

  return {
    state,
    reload,
    busy,
    error,
    waiting,
    decline: () => answer(false),
    accept: (mode?: PayMode) => answer(true, mode),
    payNow,
  };
}
