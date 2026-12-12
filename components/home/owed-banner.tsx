// Anything owed (debt, a failed guarantee, an unpaid spot, unticked cash), as
// one compact card in Book's words (contract 6). Loading or an error shows
// nothing: Home is never blocked by it. Checks again on return, e.g. from
// "Pay what I owe". Moved from app/(tabs)/index.tsx in S3; R2 restyled it
// (Futty Redesign 2, 04 Home), the words and the amount are unchanged.
// Phone test, 11 December: a share Stripe already has (its webhook on its
// way; lib/payment-in-flight) is never offered as owed. With nothing else
// owed, the card says the payment is being confirmed, with no Pay, and asks
// the server again until the share leaves my_owed.
// Re-check N2 (Panos, 12 December): an unpaid booking or share shows the
// server's deadline and the time left; when it lapses the card says the
// booking (or spot) expired, with no Pay, until Home is read again.
import { router } from 'expo-router';
import { View } from 'react-native';

import { PaymentConfirming } from '@/components/booking/payment-confirming';
import { useReloadOn } from '@/components/home/refresh';
import { TintCircle } from '@/components/home/tint-circle';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { deadlineLine } from '@/lib/booking-pay-window';
import { useNow } from '@/lib/booking-search';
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

/** The deadline of the payment the banner is about: only when no debt
 *  takes the banner, and only a payment_due with the server's pay_by. */
function bannerDeadline(owed: Owed): { payBy: string; kind: 'booking' | 'spot' } | null {
  if (debtBlockMessage(owed)) return null;
  const first = owed.payments[0];
  if (first?.kind !== 'payment_due' || !first.pay_by) return null;
  return { payBy: first.pay_by, kind: first.is_booker === false ? 'spot' : 'booking' };
}

export function OwedBanner({ refreshSignal, now: nowOverride }: { refreshSignal: number; now?: Date }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const owed = useOwed();
  useReloadOnReturn(owed.reload);
  useReloadOn(refreshSignal, owed.reload);
  const sharesInFlight = useSharesInFlight();
  const split = owed.state.status === 'ready' ? splitInFlight(owed.state.data, sharesInFlight) : null;
  const confirmation = usePaymentConfirmation((split?.inFlight.length ?? 0) > 0, owed.refresh);
  const deadline = split ? bannerDeadline(split.owed) : null;
  const clock = useNow(deadline ? 1000 : 30_000);
  const now = nowOverride ?? clock;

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
  const line = deadline ? deadlineLine(deadline.payBy, now, deadline.kind) : null;

  return (
    <Card testID="owed-banner" style={styles.card}>
      <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.row}>
        <TintCircle icon="exclamationmark.circle.fill" tone="danger" />
        <View style={styles.text}>
          {title ? <Text variant="headline">{title}</Text> : null}
          <Text variant="callout" tone="danger">
            {line?.expired ? line.text : message}
          </Text>
          {line && !line.expired ? (
            <Text testID="owed-banner-deadline" variant="caption" tone="danger" tabular>
              {line.text}
            </Text>
          ) : null}
        </View>
      </View>
      {line?.expired ? null : <Button label={t('home.owed.pay')} size="sm" onPress={openPayOwed} testID="owed-banner-pay" />}
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  card: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  text: { flex: 1, gap: 2 },
}));
