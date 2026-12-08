// Anything owed (debt, a failed guarantee, an unpaid spot, unticked cash), as
// one compact card in Book's words (contract 6). Loading or an error shows
// nothing: Home is never blocked by it. Checks again on return, e.g. from
// "Pay what I owe". Moved from app/(tabs)/index.tsx in S3; R2 restyled it
// (Futty Redesign 2, 04 Home), the words and the amount are unchanged.
import { router } from 'expo-router';
import { View } from 'react-native';

import { useReloadOn } from '@/components/home/refresh';
import { TintCircle } from '@/components/home/tint-circle';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { debtBlockMessage, type Owed, owedBannerMessage, owedToName, useOwed, useReloadOnReturn } from '@/lib/use-owed';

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

  if (owed.state.status !== 'ready') return null;
  const message = owedBannerMessage(owed.state.data);
  if (!message) return null;
  const title = owedBannerTitle(owed.state.data);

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
