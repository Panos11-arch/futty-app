// The Premium screen's plans (P1; image 22-premium-plans): Basic, Premium
// and Premium Plus, labels only, the current plan marked, and one button for
// the plan picked: Upgrade (buy a higher plan) or Manage (the store's
// subscription settings, for the current or a lower plan). Restore purchases
// at the top. Prices are the store's own (F6); the plans come from
// premiumPlans (lib/premium.ts), which leaves Premium Plus out until the
// store returns it. R5c part 2 (image 25, look only): a light screen with
// white plan cards; the picked plan is the one night card.
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, IconButton, IconSymbol, SkeletonBlock, Text } from '@/components/ui';
import { DISABLED_OPACITY, ICON, MIN_TOUCH, slopTo44 } from '@/components/ui/foundation';
import { controlSize, hairline, radius, space, typeSpec } from '@/constants/futty-theme';
import { t, useTranslation } from '@/lib/i18n';
import { defaultPlan, planAction, type PremiumPlanCard, type PremiumTier } from '@/lib/premium';
import { makeStyles, useTheme } from '@/lib/theme';

export type PlansViewProps = {
  plans: PremiumPlanCard[];
  /** The player's plan from the server; null while it loads. */
  tier: PremiumTier | null;
  busy: boolean;
  error: string | null;
  /** Purchases work on iOS only (no Google Play billing yet). */
  purchasable: boolean;
  /** The store is connected. */
  connected: boolean;
  /** The store's prices are still on their way: paid plans show a
   *  placeholder for their price instead of a label. */
  pricesLoading?: boolean;
  onUpgrade: (sku: string) => void;
  onManage: () => void;
  onRestore: () => void;
  onClose: () => void;
};

export function PlansView(props: PlansViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { plans, tier } = props;
  const [picked, setPicked] = useState<PremiumTier | null>(null);
  // Picked again when the player's plan or the store's plans change.
  useEffect(() => setPicked(null), [tier, plans.length]);

  const selected = tier ? (picked ?? defaultPlan(plans, tier)) : null;
  const plan = plans.find((p) => p.id === selected) ?? null;
  const action = tier && selected ? planAction(selected, tier) : null;

  return (
    <SafeAreaView testID="premium-plans-screen" style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <IconButton icon="xmark" variant="surface" accessibilityLabel={t('ui.close')} onPress={props.onClose} />
        {props.purchasable ? (
          <Pressable
            testID="premium-restore"
            accessibilityRole="button"
            accessibilityLabel={t('premium.plans.restore')}
            accessibilityState={{ disabled: props.busy || !props.connected }}
            disabled={props.busy || !props.connected}
            hitSlop={slopTo44(controlSize.pill.sm)}
            onPress={props.onRestore}
            style={[styles.restore, (props.busy || !props.connected) && styles.inactive]}>
            <Text variant="callout">{t('premium.plans.restore')}</Text>
          </Pressable>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="display" accessibilityRole="header">
          {t('premium.plans.choose')}
        </Text>
        {tier === null ? (
          <View testID="premium-plans-loading" style={styles.cards}>
            {plans.map((p) => (
              <SkeletonBlock key={p.id} width="100%" height={MIN_TOUCH * 3} />
            ))}
          </View>
        ) : (
          <View style={styles.cards}>
            {plans.map((p) => (
              <PlanCard
                key={p.id}
                plan={p}
                selected={p.id === selected}
                priceLoading={Boolean(props.pricesLoading && p.sku)}
                onPress={() => setPicked(p.id)}
              />
            ))}
          </View>
        )}
        {props.error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
            {props.error}
          </Text>
        ) : null}
      </ScrollView>

      {/* Bug hunt bug 3: no purchases on Android yet. The perks stay; this
          line stands where the buy button would be. */}
      {!props.purchasable ? (
        <View style={styles.footer}>
          <Text testID="premium-android-soon" variant="callout" tone="inkMuted" style={styles.soon}>
            {t('premium.plans.androidSoon')}
          </Text>
        </View>
      ) : null}

      {props.purchasable && action && plan ? (
        <View style={styles.footer}>
          <Button
            testID="premium-action"
            label={action === 'upgrade' ? t('premium.plans.upgrade') : t('premium.plans.manage')}
            size="lg"
            fullWidth
            loading={props.busy && action === 'upgrade'}
            disabled={action === 'upgrade' && (!props.connected || props.busy)}
            onPress={() => {
              if (action === 'manage') props.onManage();
              else if (plan.sku && props.connected && !props.busy) props.onUpgrade(plan.sku);
            }}
          />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/** A plan: a white card, or the one night card when picked, with its radio
 *  at the top right (R5c part 2, image 25). */
function PlanCard({
  plan,
  selected,
  priceLoading,
  onPress,
}: {
  plan: PremiumPlanCard;
  selected: boolean;
  priceLoading: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const ink = selected ? 'onNight' : 'ink';
  return (
    <Pressable
      testID={`premium-plan-${plan.id}`}
      accessibilityRole="radio"
      accessibilityLabel={priceLoading ? planLabel({ ...plan, price: '' }) : planLabel(plan)}
      accessibilityState={{ selected, checked: selected }}
      onPress={onPress}
      style={[styles.card, selected && styles.cardSelected]}>
      <View style={styles.titleRow}>
        <View style={styles.title}>
          <Text variant="title" tone={ink}>
            {plan.title}
          </Text>
          {plan.current ? (
            <View testID={`premium-plan-${plan.id}-current`} style={[styles.tag, selected && styles.tagOnNight]}>
              <Text variant="caption" tone={selected ? 'greenInk' : 'onNight'}>
                {t('premium.plans.current')}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={[styles.radio, selected && styles.radioSelected]}>
          {selected ? <View testID={`premium-plan-${plan.id}-radio-dot`} style={styles.radioDot} /> : null}
        </View>
      </View>
      {priceLoading ? (
        <View testID={`premium-plan-${plan.id}-price-loading`} style={styles.priceLoading}>
          <SkeletonBlock width="40%" height={typeSpec.headline.line} rounded="chip" />
        </View>
      ) : (
        <Text variant="headline" tone={ink} tabular testID={plan.id === 'premium' ? 'premium-price' : undefined}>
          {plan.price}
        </Text>
      )}
      {plan.perks.map((perk) => (
        <View key={perk} style={styles.perk}>
          <View testID={`perk-check-${perk}`} style={styles.check}>
            <IconSymbol name="checkmark" size={space.md} color={colors.greenInk} />
          </View>
          <Text variant="body" tone={selected ? 'onNight' : 'inkMuted'} style={styles.flex}>
            {perk}
          </Text>
        </View>
      ))}
    </Pressable>
  );
}

/** A plan for VoiceOver: its name, its price when there is one, and
 *  "Current" on the player's own plan. */
function planLabel(plan: PremiumPlanCard): string {
  if (!plan.price) return plan.current ? t('premium.plans.cardNoPriceCurrentLabel', { title: plan.title }) : plan.title;
  const values = { title: plan.title, price: plan.price };
  return plan.current ? t('premium.plans.cardCurrentLabel', values) : t('premium.plans.cardLabel', values);
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
  },
  restore: {
    minHeight: controlSize.pill.sm,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  inactive: { opacity: DISABLED_OPACITY },
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl },
  cards: { gap: space.md },
  card: { padding: space.lg, gap: space.sm, borderRadius: radius.card, backgroundColor: colors.surface },
  cardSelected: { backgroundColor: colors.night },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  title: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  tag: { paddingHorizontal: space.sm, paddingVertical: space.xs / 2, borderRadius: radius.pill, backgroundColor: colors.night },
  tagOnNight: { backgroundColor: colors.green },
  radio: {
    width: ICON.regular,
    height: ICON.regular,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: { borderColor: colors.green, borderWidth: 2 },
  radioDot: { width: space.md, height: space.md, borderRadius: radius.pill, backgroundColor: colors.green },
  perk: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  soon: { textAlign: 'center' },
  check: {
    width: ICON.small,
    height: ICON.small,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1 },
  priceLoading: { minHeight: typeSpec.headline.line, justifyContent: 'center' },
  footer: { paddingHorizontal: space.lg, paddingBottom: space.lg },
}));
