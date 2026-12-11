// R1 (Futty Redesign 2): the booking screens' small pieces. A fact pill
// (date, time, format, pitch, venue: small grey pills, translucent on the
// night hero) and a quick action (a 62pt circle with its label under it).
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { IconButton, Text, type IconButtonVariant, type IconSymbolName } from '@/components/ui';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

const LETTER = /\p{L}/u;

/** Tabular figures give a hyphen a wide fixed width ("5 - a - side"), so a
 *  pill keeps them only when its label has no letters: prices and times
 *  (Home polish, Panos, 11 December). */
export function hasLetters(label: string): boolean {
  return LETTER.test(label);
}

export function FactPill({
  label,
  onNight = false,
  wrap = false,
  accessibilityLabel,
  testID,
}: {
  label: string;
  /** On the night hero: a translucent pill with light text. */
  onNight?: boolean;
  /** Words that must never be cut (a status): wraps at large text instead of one line. */
  wrap?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View testID={testID} accessible accessibilityLabel={accessibilityLabel ?? label} style={[styles.pill, onNight && styles.night]}>
      <Text variant="callout" tone={onNight ? 'onNight' : 'ink'} tabular={!hasLetters(label)} numberOfLines={wrap ? undefined : 1}>
        {label}
      </Text>
    </View>
  );
}

/** A row of fact pills that wraps. */
export function FactRow({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.row}>{children}</View>;
}

export function QuickAction({
  icon,
  label,
  onPress,
  variant = 'surface',
  testID,
}: {
  icon: IconSymbolName;
  /** Shown under the circle and read as the button's name. */
  label: string;
  onPress: () => void;
  variant?: Exclude<IconButtonVariant, 'plain'>;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.action}>
      <IconButton icon={icon} accessibilityLabel={label} onPress={onPress} variant={variant} circle="quick" testID={testID} />
      <Text
        variant="caption"
        numberOfLines={1}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  pill: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  night: { backgroundColor: colors.onNightPill },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  action: { alignItems: 'center', gap: space.xs, flex: 1 },
}));
