import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card } from '@/components/ui/card';
import { DISABLED_OPACITY } from '@/components/ui/foundation';
import { FuttyLogo } from '@/components/ui/futty-logo';
import type { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { SkeletonText } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { IconCircle } from '@/components/venue/venue-parts';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { isPremiumPlayer, personalPremiumPriceLabel } from '@/lib/premium';
import { usePremiumStorePrice } from '@/lib/use-premium-store-price';
import { useRules } from '@/lib/use-rules';
import { useProfile } from '@/lib/use-profile';

type PlanRow = {
  plan: 'personal';
  icon: React.ComponentProps<typeof IconSymbol>['name'];
  title: string;
  priceLabel: string;
  active: boolean;
  disabledNote?: string;
};

/** Premium in one place, with its current status — tapping the row opens
 *  the full activation page (app/premium-plan.tsx, item 11) rather than doing
 *  anything inline here. Team Premium is dropped (Panos, 7 December). */
export default function GoPremiumScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const profile = useProfile();
  // The Premium price label is a rule (P10); blank until the rules are loaded.
  const rulesState = useRules().state;
  const rules = rulesState.status === 'ready' ? rulesState.rules : null;
  // The store's live price once it loads, as on the plan sheet (F6).
  const storePrice = usePremiumStorePrice(rules?.premium_price_label);

  if (profile.status === 'loading') {
    return (
      <SafeAreaView style={styles.screen} edges={['top']}>
        <View style={styles.content}>
          <Card testID="premium-skeleton">
            <SkeletonText lines={4} />
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  const rows: PlanRow[] = [
    {
      plan: 'personal',
      icon: 'star.fill',
      title: t('premium.personal.title'),
      priceLabel: personalPremiumPriceLabel(rules, storePrice),
      active: isPremiumPlayer(profile) === true,
    },
  ];

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.logo}>
          <FuttyLogo size={space.xxl * 2} />
        </View>
        {/* R5c part 2 (image 25, look only): one pill row per plan, a light
            green circle in front, Active / Off as a pill. */}
        <View style={styles.rows}>
          {rows.map((row) => (
            <View key={row.plan} testID={`plan-${row.plan}`} style={row.disabledNote ? styles.disabled : undefined}>
              <ListRow
                variant="pill"
                title={row.title}
                accessibilityLabel={t('premium.personal.rowLabel', {
                  title: row.title,
                  price: row.disabledNote ?? row.priceLabel,
                  status: row.active ? t('premium.personal.active') : t('premium.personal.off'),
                })}
                subtitle={row.disabledNote ?? row.priceLabel}
                leading={{ circle: <IconCircle icon={row.icon} tone="positive" testID={`plan-${row.plan}-circle`} /> }}
                trailing={
                  <StatusPill
                    testID={`plan-${row.plan}-status`}
                    label={row.active ? t('premium.personal.active') : t('premium.personal.off')}
                    tone={row.active ? 'positive' : 'neutral'}
                  />
                }
                chevron={!row.disabledNote}
                onPress={
                  row.disabledNote
                    ? undefined
                    : () =>
                        router.push({
                          pathname: '/premium-plan',
                          params: { plan: row.plan },
                        })
                }
              />
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.md, padding: space.lg },
  logo: { alignItems: 'center', paddingVertical: space.sm },
  disabled: { opacity: DISABLED_OPACITY },
  rows: { gap: space.sm },
}));
