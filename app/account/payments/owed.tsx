import { usePaymentSheet } from '@stripe/stripe-react-native';
import { router, Stack } from 'expo-router';
import { useCallback, useMemo } from 'react';

import { OwedView } from '@/components/booking/owed-view';
import type { PaymentSheet } from '@/lib/booking-checkout';
import { useCredit, useOwed, usePayOwed, type OwedItem } from '@/lib/use-owed';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

/** "Pay what I owe" (P5c): debts, payments to finish and credit, from
 *  my_owed and my_credit. Paying sends only an id; the server charges
 *  exactly what's owed, and the webhook clears it once Stripe confirms. */
export default function OwedScreen() {
  const { colors, type } = useTheme();
  const { t } = useTranslation();
  const owed = useOwed();
  const credit = useCredit();
  const { initPaymentSheet, presentPaymentSheet } = usePaymentSheet();
  const sheet: PaymentSheet = useMemo(
    () => ({ init: (p) => initPaymentSheet(p), present: () => presentPaymentSheet() }),
    [initPaymentSheet, presentPaymentSheet],
  );
  const openPayShare = useCallback(
    (bookingId: string) => router.push({ pathname: '/booking-payment', params: { bookingId } }),
    [],
  );
  const { pay, payingKey, message } = usePayOwed({ sheet, openPayShare, reload: owed.reload });

  async function onPay(item: OwedItem) {
    const result = await pay(item);
    if (result.status === 'paid') {
      haptic.success();
    } else if (result.status === 'error') {
      haptic.error();
    }
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: t('payments.titles.owed'),
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: type.headline.fontFamily, color: colors.ink },
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <OwedView
        owed={owed.state}
        credit={credit.state}
        onRetryOwed={owed.reload}
        onRetryCredit={credit.reload}
        onPay={onPay}
        payingKey={payingKey}
        message={message}
      />
    </>
  );
}
