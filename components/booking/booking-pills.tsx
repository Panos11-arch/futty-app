// R1 (Futty Redesign 2): the booking screens' small pieces. A fact pill
// (date, time, format, pitch, venue: small grey pills, translucent on the
// night hero) and a quick action (a 62pt circle with its label under it).
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { IconButton, StatusPill, Text, type IconButtonVariant, type IconSymbolName, type Status } from '@/components/ui';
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
/** A status on the night hero (bug hunt 1a, bug 28): the status pill's own
 *  tint is see-through, so on black «Επιβεβαιώθηκε» was dark green on black.
 *  It sits on the card colour, so it keeps the readable colours it has on a
 *  card (light green, dark green text; the dark theme's own pair). */
export function NightStatusPill({ status, testID }: { status: Status; testID?: string }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.nightStatus}>
      <StatusPill status={status} />
    </View>
  );
}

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
      {/* Bug hunt 1a, bug 24: «Προσθήκη στο ημ..» was cut at one line; the
          label wraps between words, centred under its circle. */}
      <Text
        variant="caption"
        style={styles.actionLabel}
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
  nightStatus: { alignSelf: 'flex-start', borderRadius: radius.pill, backgroundColor: colors.surface },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  action: { alignItems: 'center', gap: space.xs, flex: 1 },
  actionLabel: { textAlign: 'center' },
}));
