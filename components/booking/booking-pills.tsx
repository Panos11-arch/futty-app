// R1 (Futty Redesign 2): the booking screens' small pieces. A fact pill
// (date, time, format, pitch, venue: small grey pills, translucent on the
// night hero) and a quick action (a 62pt circle with its label under it).
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { IconButton, StatusPill, Text, type IconButtonVariant, type IconSymbolName, type Status } from '@/components/ui';
import { radius, space } from '@/constants/futty-theme';
import { t } from '@/lib/i18n';
import { formatSize, gameFormatLabel } from '@/lib/i18n/game-format';
import { makeStyles } from '@/lib/theme';

import { WholeWords } from '@/components/booking/whole-words';

const LETTER = /\p{L}/u;

/** The format pill: «5x5», or «5x5 · 6x6» only when the game is played at
 *  another size than its format (6 v 6 on a 5-a-side pitch). Bug hunt 1a,
 *  bug 23: it said «5x5 · 5x5». Here since re-check 23, so Pay my share
 *  shows the same single pill as the booking screen. */
export function formatFact(format: string, playersPerSide: number | null | undefined): string {
  const label = gameFormatLabel(format);
  if (!playersPerSide || formatSize(format) === playersPerSide) return label;
  return t('booking.detail.formatFact', { format: label, size: playersPerSide });
}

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
          label wraps, centred under its circle. 15 December, bugs 5 and 19:
          only between words. Re-check New 2: one size for the whole label
          (and, in a LabelRow, for the whole row), never word by word. */}
      <WholeWords testID={testID ? `${testID}-label` : 'quick-action-label'} label={label} />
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
}));
