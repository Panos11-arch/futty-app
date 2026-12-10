// R7b: Add credit, opened with a venue (?venueId=) from the venue page or a
// Payments row, or without one (the venue picker). See
// components/booking/add-credit.tsx for the rules.
import { usePaymentSheet } from '@stripe/stripe-react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AddCredit, type CreditSheet } from '@/components/booking/add-credit';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

export default function AddCreditScreen() {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const { t } = useTranslation();
  const { venueId } = useLocalSearchParams<{ venueId?: string }>();
  const { initPaymentSheet, presentPaymentSheet } = usePaymentSheet();
  const sheet: CreditSheet = useMemo(
    () => ({ init: (p) => initPaymentSheet(p), present: () => presentPaymentSheet() }),
    [initPaymentSheet, presentPaymentSheet],
  );

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen
        options={{
          title: t('payments.titles.addCredit'),
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: type.headline.fontFamily, color: colors.ink },
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <AddCredit
        venueId={typeof venueId === 'string' && venueId ? venueId : null}
        sheet={sheet}
        onPayOwed={() => router.push('/account/payments/owed')}
        onDone={() => router.back()}
      />
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
}));
