import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { FEATURE_LOOK, type Feature } from '@/components/ui/feature-colours';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

export type CardProps = {
  children: ReactNode;
  onPress?: () => void;
  /** Needed when pressable: what the card opens. */
  accessibilityLabel?: string;
  /** Edge-to-edge content (a photo on top, rows) handles its own padding; it is clipped to the card's corners. */
  padded?: boolean;
  /** A chosen option: a green border. */
  selected?: boolean;
  /** night: a dark panel (featured event, league header). */
  tone?: 'surface' | 'night';
  /** A feature's card (spec 15 section 0.2.1): the hairline border in the
   *  feature's Line colour; the background stays surface. */
  feature?: Feature;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/** A surface with a hairline border, no shadow (the agreed screens). */
export function Card({
  children,
  onPress,
  accessibilityLabel,
  padded = true,
  selected = false,
  tone = 'surface',
  feature,
  style,
  testID,
}: CardProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const cardStyle = [
    styles.card,
    // Only with a feature, so a card without one keeps exactly its old style list.
    ...(feature ? [{ borderColor: colors[FEATURE_LOOK[feature].line] }] : []),
    tone === 'night' && styles.night,
    selected && styles.selected,
    padded ? styles.padded : styles.clipped,
    style,
  ];
  if (!onPress) {
    return (
      <View testID={testID} style={cardStyle}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={selected ? { selected } : undefined}
      onPress={onPress}
      style={({ pressed }) => [cardStyle, pressed && styles.pressed]}>
      {children}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: hairline * 2,
    borderColor: colors.border,
  },
  night: { backgroundColor: colors.night, borderColor: colors.night },
  selected: { borderColor: colors.green, borderWidth: 2, backgroundColor: colors.greenSoft },
  padded: { padding: space.lg },
  // Edge-to-edge content (rows, a photo) keeps the card's rounded corners.
  clipped: { overflow: 'hidden' },
  pressed: { opacity: 0.9 },
}));
