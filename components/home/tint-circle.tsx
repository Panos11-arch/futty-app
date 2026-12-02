// Futty Redesign 2: the round icon at the start of a card. night: a dark
// circle with a green icon; the status tones use their light backgrounds.
// Decoration only: the card's words say what it is.
import { View } from 'react-native';

import { ICON } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { controlSize, radius, type ColorName } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

export type TintTone = 'night' | 'positive' | 'warning' | 'danger';

const LOOK: Record<TintTone, { fill: ColorName; ink: ColorName }> = {
  night: { fill: 'night', ink: 'green' },
  positive: { fill: 'greenSoft', ink: 'positive' },
  warning: { fill: 'warningLight', ink: 'warning' },
  danger: { fill: 'dangerLight', ink: 'danger' },
};

export function TintCircle({ icon, tone }: { icon: IconSymbolName; tone: TintTone }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = LOOK[tone];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.circle, { backgroundColor: colors[look.fill] }]}>
      <IconSymbol name={icon} size={ICON.regular} color={colors[look.ink]} />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  circle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
