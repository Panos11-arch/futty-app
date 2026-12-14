// La Rouleta's "every player needs Premium" banner, on the booking and join
// screens. Go Premium where Premium can be bought (iOS); on Android, where
// it can't yet, «Το Premium έρχεται σύντομα στο Android» stands in place of
// the button, as on the Premium screen (Android retest, 14 December, item 5).
import { StyleSheet, View } from 'react-native';

import { Banner, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { laRouletaErrorLine, PREMIUM_REQUIRED } from '@/lib/la-rouleta';

export type LaRouletaPremiumBannerProps = {
  /** Premium can be bought on this phone (lib/premium premiumStoreAvailable). */
  onSale: boolean;
  onGoPremium: () => void;
  /** The "coming soon" line's testID. */
  soonTestID: string;
};

export function LaRouletaPremiumBanner({ onSale, onGoPremium, soonTestID }: LaRouletaPremiumBannerProps) {
  const { t } = useTranslation();
  if (onSale) {
    return (
      <Banner
        tone="warning"
        message={laRouletaErrorLine(PREMIUM_REQUIRED)}
        action={{ label: t('laRouleta.goPremium'), onPress: onGoPremium }}
      />
    );
  }
  return (
    <View style={styles.stack}>
      <Banner tone="warning" message={laRouletaErrorLine(PREMIUM_REQUIRED)} />
      <Text testID={soonTestID} variant="callout" tone="inkMuted">
        {t('premium.plans.androidSoon')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
});
