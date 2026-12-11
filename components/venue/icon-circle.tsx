// The 44pt circle in front of a row: an icon on a light tone (R5b). Its own
// file, with no components/ui index import, so the menu rows (R5c) can draw it
// without loading data code such as the Supabase client. venue-parts.tsx
// re-exports it. Tokens only.
import { View } from 'react-native';

import { FEATURE_LOOK, type Feature } from '@/components/ui/feature-colours';
import { ICON } from '@/components/ui/foundation';
import type { IconSymbolName } from '@/components/ui/icon-mapping';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { controlSize, radius, type ColorName } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

/** The venue screens' features. */
type CircleFeature = Extract<Feature, 'pitches' | 'matches' | 'events'>;

/**
 * pitches, matches and events: a Futty Night feature colour on its Soft
 * circle (docs/specs/15-design.md section 0.2.1, Panos 11 December; the
 * tokens from components/ui/feature-colours.ts), for a feature's small icon
 * only; the card around it stays neutral.
 */
export type CircleTone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info' | 'night' | CircleFeature;

const STATUS_LOOK: Record<Exclude<CircleTone, CircleFeature>, { fill: ColorName; ink: ColorName }> = {
  neutral: { fill: 'fill', ink: 'ink' },
  positive: { fill: 'greenSoft', ink: 'positive' },
  warning: { fill: 'warningLight', ink: 'warning' },
  danger: { fill: 'dangerLight', ink: 'danger' },
  info: { fill: 'infoLight', ink: 'info' },
  night: { fill: 'night', ink: 'green' },
};

function circleLook(tone: CircleTone): { fill: ColorName; ink: ColorName } {
  if (tone === 'pitches' || tone === 'matches' || tone === 'events') return { fill: FEATURE_LOOK[tone].soft, ink: FEATURE_LOOK[tone].ink };
  return STATUS_LOOK[tone];
}

/** The 44pt circle in front of a row: an icon on a light tone. */
export function IconCircle({ icon, tone = 'neutral', testID }: { icon: IconSymbolName; tone?: CircleTone; testID?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = circleLook(tone);
  return (
    <View
      testID={testID}
      style={[styles.iconCircle, { backgroundColor: colors[look.fill] }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <IconSymbol name={icon} size={ICON.regular} color={colors[look.ink]} />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  iconCircle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
