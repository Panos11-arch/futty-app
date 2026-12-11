// Anything owed (debt, a failed guarantee, an unpaid spot, unticked cash), as
// one compact card in Book's words (contract 6). Loading or an error shows
// nothing: Home is never blocked by it. Checks again on return, e.g. from
// "Pay what I owe". Moved from app/(tabs)/index.tsx in S3; R2 restyled it
// (Futty Redesign 2, 04 Home), the words and the amount are unchanged.
// Phone test, 11 December: a share Stripe already has (its webhook on its
// way; lib/payment-in-flight) is never offered as owed. With nothing else
// owed, the card says the payment is being confirmed, with no Pay, and asks
// the server again until the share leaves my_owed.
import { router } from 'expo-router';
import { View } from 'react-native';

import { PaymentConfirming } from '@/components/booking/payment-confirming';
import { useReloadOn } from '@/components/home/refresh';
import { TintCircle } from '@/components/home/tint-circle';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { usePaymentConfirmation, useSharesInFlight } from '@/lib/payment-in-flight';
import { makeStyles } from '@/lib/theme';
import {
  debtBlockMessage,
  type Owed,
  owedBannerMessage,
  owedToName,
  splitInFlight,
  useOwed,
  useReloadOnReturn,
} from '@/lib/use-owed';

const openPayOwed = () => router.push('/account/payments/owed');

/** Who the banner's money is owed to, picked from my_owed's own fields: the
 *  one venue (or Futty) every debt is owed to, else none; without a debt,
 *  the venue of the payment the sentence is about. */
function owedBannerTitle(owed: Owed): string | undefined {
  if (debtBlockMessage(owed)) {
    const names = new Set(owed.debts.map(owedToName));
    return names.size > 1 ? undefined : [...names][0];
  }
  return owed.payments[0]?.venue_name;
}

export function OwedBanner({ refreshSignal }: { refreshSignal: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const owed = useOwed();
  useReloadOnReturn(owed.reload);
  useReloadOn(refreshSignal, owed.reload);
  const sharesInFlight = useSharesInFlight();
  const split = owed.state.status === 'ready' ? splitInFlight(owed.state.data, sharesInFlight) : null;
  const confirmation = usePaymentConfirmation((split?.inFlight.length ?? 0) > 0, owed.refresh);

  if (!split) return null;
  const message = owedBannerMessage(split.owed);
  if (!message) {
    const first = split.inFlight[0];
    if (!first) return null;
    return (
      <Card testID="owed-banner-confirming" style={styles.card}>
        <View style={styles.text}>
          <Text variant="headline">{first.venue_name}</Text>
          <PaymentConfirming phase={confirmation.phase} onRetry={confirmation.retry} />
        </View>
      </Card>
    );
  }
  const title = owedBannerTitle(split.owed);

  return (
    <Card testID="owed-banner" style={styles.card}>
      <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.row}>
        <TintCircle icon="exclamationmark.circle.fill" tone="danger" />
        <View style={styles.text}>
          {title ? <Text variant="headline">{title}</Text> : null}
          <Text variant="callout" tone="danger">
            {message}
          </Text>
        </View>
      </View>
      <Button label={t('home.owed.pay')} size="sm" onPress={openPayOwed} testID="owed-banner-pay" />
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  card: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  text: { flex: 1, gap: 2 },
}));
