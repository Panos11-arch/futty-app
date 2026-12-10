// S20C: "You've been matched" (image 06), opened by the opponent_matched and
// opponent_pay_now pushes and their notification rows (lib/push-tap.tsx).
// Home shows the same card as a pop-up (components/match/opponent).
import { usePaymentSheet } from '@stripe/stripe-react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { OpponentOfferCard } from '@/components/match/opponent/opponent-offer-card';
import { space } from '@/constants/futty-theme';
import type { PaymentSheet } from '@/lib/booking-checkout';
import { useNow } from '@/lib/booking-search';
import { useOpponentOffer } from '@/lib/match/use-opponent-offer';
import { t } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { useRules } from '@/lib/use-rules';

export default function OpponentOfferScreen() {
  useRules();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { offerId = '' } = useLocalSearchParams<{ offerId: string }>();
  const { initPaymentSheet, presentPaymentSheet } = usePaymentSheet();
  const sheet: PaymentSheet = useMemo(
    () => ({ init: (p) => initPaymentSheet(p), present: () => presentPaymentSheet() }),
    [initPaymentSheet, presentPaymentSheet],
  );
  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);
  const offer = useOpponentOffer(offerId || null, sheet, router, close);
  const now = useNow().getTime();

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.screen} testID="opponent-offer-screen">
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl }]}>
          <OpponentOfferCard
            state={offerId ? offer.state : { status: 'error', message: t('booking.screens.offerClosed') }}
            now={now}
            busy={offer.busy}
            error={offer.error}
            waiting={offer.waiting}
            onRetry={offer.reload}
            onDecline={offer.decline}
            onAccept={offer.accept}
            onPay={offer.payNow}
            onOpenTeam={(teamId) => router.push({ pathname: '/team-profile', params: { teamId } })}
            onClose={close}
          />
        </ScrollView>
      </View>
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.scrim },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.lg },
}));
