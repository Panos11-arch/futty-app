// Booking a La Rouleta quick tournament (P4a; spec 13 "La Rouleta quick
// tournaments"), from the venue page's Book tab at the chosen format and
// time. Wires LaRouletaView to the server: the quote, then on Continue the
// booking (once: a retry reuses it), public or not, the invites, and the
// captain's card saved for the hold 7 days before kickoff (a SetupIntent;
// nothing is charged now). Then on to the booking.
import { usePaymentSheet } from '@stripe/stripe-react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef } from 'react';

import { LaRouletaView, type LaRouletaChoice, type LaRouletaRefusal } from '@/components/booking/la-rouleta-view';
import { payShare } from '@/lib/booking-checkout';
import { afterPayment } from '@/lib/booking-navigation';
import { searchTeams } from '@/lib/booking-opposition';
import { useLoad } from '@/lib/booking-search';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import {
  bookLaRouleta,
  fetchLaRouletaQuote,
  inviteLaRouletaTeams,
  makeLaRouletaPublic,
  type Booked,
} from '@/lib/la-rouleta';
import { useRules } from '@/lib/use-rules';

type Params = { venueId: string; day: string; start: string; format: string };

const card = { method: 'card' as const, acceptNonRefundable: false, useCredit: false };

export default function LaRouletaScreen() {
  const { t } = useTranslation();
  const { venueId = '', day = '', start = '', format = '' } = useLocalSearchParams<Params>();
  const key = venueId && day && start && format ? `${venueId}:${day}:${start}:${format}` : null;
  const load = useCallback(() => fetchLaRouletaQuote(venueId, day, start, format), [venueId, day, start, format]);
  const { state, reload } = useLoad(key, load);
  const { initPaymentSheet, presentPaymentSheet } = usePaymentSheet();
  // LR-FIX: loads the rules the hold line reads (rouleta_hold_lead_days).
  useRules();
  // Booked once: a retry (the sheet closed, a card declined) saves the card
  // for the same booking.
  const booked = useRef<Booked | null>(null);

  async function onContinue(choice: LaRouletaChoice): Promise<LaRouletaRefusal> {
    if (!booked.current) {
      const result = await bookLaRouleta({ venueId, day, start, format, teamId: choice.teamId, pitchIds: choice.pitchIds });
      if ('error' in result) {
        haptic.error();
        if (result.code === 'pitch_not_free' || result.code === 'invalid_pitch_choice') reload();
        return { message: result.error, code: result.code };
      }
      booked.current = result.booked;
      // The booker's own choices; a failure here leaves the booking as it is.
      if (choice.isPublic) await makeLaRouletaPublic(result.booked.booking_id);
      await inviteLaRouletaTeams(result.booked.booking_id, choice.inviteTeamIds);
    }
    const mine = booked.current;
    const outcome = await payShare(mine.share_id, card, {
      init: (p) => initPaymentSheet(p),
      present: () => presentPaymentSheet(),
    });
    if (outcome.status === 'error') {
      haptic.error();
      return { message: outcome.message, code: outcome.code };
    }
    if (outcome.status === 'cancelled') return null;
    haptic.success();
    afterPayment(mine.booking_id, router);
    return null;
  }

  return (
    <>
      <Stack.Screen options={{ title: t('laRouleta.title') }} />
      <LaRouletaView
        state={key ? state : { status: 'error', message: t('ui.errors.tryAgain') }}
        onRetry={reload}
        searchTeams={(query) => searchTeams(query)}
        onContinue={onContinue}
        onGoPremium={() => router.push({ pathname: '/premium-plan', params: { plan: 'personal' } })}
        onBack={() => router.back()}
      />
    </>
  );
}
