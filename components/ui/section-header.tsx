import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { FEATURE_LOOK, type Feature } from '@/components/ui/feature-colours';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTheme } from '@/lib/theme';

export type SectionHeaderProps = {
  title: string;
  /** A small surface pill at the end: "See all", "All games" (Futty Redesign 2). */
  action?: { label: string; onPress: () => void; testID?: string };
  /** A small count pill at the end ("2"); hidden when zero. */
  count?: number | string;
  countTone?: StatusTone;
  /** A section in its feature's colour (spec 15 section 0.2.1): with an icon,
   *  a small circle in the feature's Soft with the icon in its colour sits
   *  before the title. Both are needed; without them nothing is drawn. */
  feature?: Feature;
  icon?: IconSymbolName;
};

export function SectionHeader({ title, action, count, countTone = 'neutral', feature, icon }: SectionHeaderProps) {
  const { colors } = useTheme();
  const showCount = count !== undefined && count !== 0 && count !== '';
  const look = feature && icon ? FEATURE_LOOK[feature] : null;
  return (
    <View style={styles.row}>
      {look && icon ? (
        <View
          testID="section-header-icon"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.circle, { backgroundColor: colors[look.soft] }]}>
          <IconSymbol name={icon} size={ICON.small} color={colors[look.ink]} />
        </View>
      ) : null}
      <Text variant="headline" accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {showCount ? <StatusPill label={String(count)} tone={countTone} size="sm" /> : null}
      {action ? (
        <Button label={action.label} variant="secondary" size="sm" onPress={action.onPress} testID={action.testID} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  title: { flex: 1 },
  // Decoration only, the small pill's height: the title says what it is.
  circle: {
    width: controlSize.pill.sm,
    height: controlSize.pill.sm,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
