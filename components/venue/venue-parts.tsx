// R5b (Futty Redesign 2): the small pieces the venue page and the venue owner
// screens share. One night hero panel (radius 28) with translucent fact
// pills; small grey fact pills on white; circle actions with their label
// under them; a white section card; a row's leading circle. Every fact pill
// wraps its words instead of cutting them, so names, times, pitches and
// amounts stay whole at 200% text. Tokens only.
import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { IconButton, IconSymbol, Text, type IconSymbolName } from '@/components/ui';
import { initials } from '@/components/ui/avatar';
import { ICON } from '@/components/ui/foundation';
import { controlSize, radius, space, type ColorName } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

/** The screen's one night panel (radius 28). */
export function NightHero({ children, testID, style }: { children: ReactNode; testID?: string; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={[styles.hero, style]}>
      {children}
    </View>
  );
}

/**
 * A fact as a small pill: grey on white, translucent white on the night hero.
 * Its words wrap inside it rather than being cut.
 */
export function FactPill({
  label,
  onNight = false,
  tone,
  accessibilityLabel,
  testID,
}: {
  label: string;
  onNight?: boolean;
  /** A coloured pill on white: the token's light background with its text colour. */
  tone?: 'positive' | 'warning' | 'danger' | 'info';
  accessibilityLabel?: string;
  testID?: string;
}) {
  const styles = useStyles();
  const toned = tone ? styles[tone] : null;
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={accessibilityLabel ?? label}
      style={[styles.fact, onNight && styles.factNight, toned]}>
      <Text variant="callout" tone={onNight ? 'onNight' : (tone ?? 'ink')} tabular>
        {label}
      </Text>
    </View>
  );
}

/** Fact pills in a row that wraps onto more lines. */
export function FactRow({ children, testID }: { children: ReactNode; testID?: string }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.factRow}>
      {children}
    </View>
  );
}

/** A venue's circle: its initials (no venue has a logo yet). */
export function VenueCircle({ name, testID }: { name: string; testID?: string }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.venueCircle} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text variant="headline" tone="greenInk">
        {initials(name)}
      </Text>
    </View>
  );
}

/** A circle action (62pt) with its label under it; the label wraps, never cut. */
export function CircleAction({
  icon,
  label,
  onPress,
  variant = 'surface',
  testID,
}: {
  icon: IconSymbolName;
  label: string;
  onPress: () => void;
  variant?: 'surface' | 'night' | 'green';
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.action}>
      <IconButton icon={icon} accessibilityLabel={label} onPress={onPress} variant={variant} circle="quick" testID={testID} />
      <Text variant="caption" style={styles.center} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {label}
      </Text>
    </View>
  );
}

export type CircleTone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info' | 'night';

const CIRCLE_FILL: Record<CircleTone, ColorName> = {
  neutral: 'fill',
  positive: 'greenSoft',
  warning: 'warningLight',
  danger: 'dangerLight',
  info: 'infoLight',
  night: 'night',
};
const CIRCLE_INK: Record<CircleTone, ColorName> = {
  neutral: 'ink',
  positive: 'positive',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  night: 'green',
};

/** The 44pt circle in front of a row: an icon on a light tone. */
export function IconCircle({ icon, tone = 'neutral', testID }: { icon: IconSymbolName; tone?: CircleTone; testID?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      style={[styles.iconCircle, { backgroundColor: colors[CIRCLE_FILL[tone]] }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <IconSymbol name={icon} size={ICON.regular} color={colors[CIRCLE_INK[tone]]} />
    </View>
  );
}

/** A white card (radius 24, padding 16) holding one section, its title first. */
export function SectionCard({
  title,
  action,
  children,
  testID,
}: {
  title?: string;
  /** Beside the title: a small pill ("See all"). */
  action?: ReactNode;
  children: ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.card}>
      {title ? (
        <View style={styles.cardHeader}>
          <Text variant="headline" accessibilityRole="header" style={styles.grow}>
            {title}
          </Text>
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** A light warning or danger card with an icon circle: clashes, weather, setup. */
export function NoticeCard({
  tone,
  icon,
  children,
  testID,
}: {
  tone: 'warning' | 'danger' | 'info';
  icon: IconSymbolName;
  children: ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View testID={testID} style={[styles.notice, { backgroundColor: colors[`${tone}Light`] }]}>
      <View style={styles.noticeIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <IconSymbol name={icon} size={ICON.regular} color={colors[tone]} />
      </View>
      <View style={[styles.grow, styles.noticeBody]}>{children}</View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  hero: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.lg, gap: space.md },
  fact: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    maxWidth: '100%',
  },
  factNight: { backgroundColor: colors.onNightPill },
  positive: { backgroundColor: colors.greenSoft },
  warning: { backgroundColor: colors.warningLight },
  danger: { backgroundColor: colors.dangerLight },
  info: { backgroundColor: colors.infoLight },
  factRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  venueCircle: {
    width: controlSize.circle.fab,
    height: controlSize.circle.fab,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  action: { flex: 1, alignItems: 'center', gap: space.xs },
  center: { textAlign: 'center' },
  iconCircle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space.lg, gap: space.md },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
  noticeBody: { gap: space.sm },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, borderRadius: radius.card, padding: space.lg },
  noticeIcon: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
