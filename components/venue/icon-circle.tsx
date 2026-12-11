// The 44pt circle in front of a row: an icon on a light tone (R5b). Its own
// file, with no components/ui index import, so the menu rows (R5c) can draw it
// without loading data code such as the Supabase client. venue-parts.tsx
// re-exports it. Tokens only.
import { View } from 'react-native';

import { ICON } from '@/components/ui/foundation';
import type { IconSymbolName } from '@/components/ui/icon-mapping';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { controlSize, radius, type ColorName } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

/**
 * pitches, matches and events: a Futty Night feature colour on its Soft
 * circle (docs/specs/15-design.md section 0.2.1, Panos 11 December), for a
 * feature's small icon only; the card around it stays neutral.
 */
export type CircleTone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info' | 'night' | 'pitches' | 'matches' | 'events';

const CIRCLE_FILL: Record<CircleTone, ColorName> = {
  neutral: 'fill',
  positive: 'greenSoft',
  warning: 'warningLight',
  danger: 'dangerLight',
  info: 'infoLight',
  night: 'night',
  pitches: 'featurePitchesSoft',
  matches: 'featureMatchesSoft',
  events: 'featureEventsSoft',
};
const CIRCLE_INK: Record<CircleTone, ColorName> = {
  neutral: 'ink',
  positive: 'positive',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  night: 'green',
  pitches: 'featurePitches',
  matches: 'featureMatches',
  events: 'featureEvents',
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

const useStyles = makeStyles(() => ({
  iconCircle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
