// The Booking v2 payment sheet's big choices (04-payment-sheet: whole or
// half pitch, the ways to pay) and its pitch rows (03-venue-book-tab). Every
// price is the server's, passed in as words already.
//
// R5a (Futty Redesign 2): each way to pay and each pitch is a card row with
// a circle in front; the selected one is filled (as a selected chip: the
// selected fill with a small green check circle), never just recoloured.
import { Pressable, View } from 'react-native';

import { IconSymbol, Text } from '@/components/ui';
import { DISABLED_OPACITY, MIN_TOUCH } from '@/components/ui/foundation';
import { hairline, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

/** The circle in front of a row: a ring, or a green circle with a check. */
const CIRCLE = 24;
const CHECK_ICON = 14;

type ChoiceProps = {
  selected: boolean;
  /** Locked once a booking is held: shown, but not changeable. */
  locked?: boolean;
  onPress: () => void;
  testID: string;
};

function Circle({ selected, testID }: { selected: boolean; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View
      testID={`${testID}-circle`}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.circle, selected && styles.circleOn]}>
      {selected ? (
        <View testID={`${testID}-check`}>
          <IconSymbol name="checkmark" size={CHECK_ICON} color={colors.greenInk} />
        </View>
      ) : null}
    </View>
  );
}

/** The words on a row: ink, or the selected ink on the filled row. */
function useInk(selected: boolean) {
  const styles = useStyles();
  return selected ? styles.onSelected : undefined;
}

export type ChoiceCardProps = ChoiceProps & {
  title: string;
  line: string;
  /** The server's price, already in euros. */
  price?: string;
};

/** One of two big choices side by side: a title, its price, one line. */
export function ChoiceCard({ title, line, price, selected, locked = false, onPress, testID }: ChoiceCardProps) {
  const styles = useStyles();
  const ink = useInk(selected);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ selected, disabled: locked && !selected }}
      onPress={() => {
        if (!locked) onPress();
      }}
      style={[styles.card, selected && styles.selected, locked && !selected && styles.locked]}>
      <View style={styles.head}>
        <Circle selected={selected} testID={testID} />
        <Text variant="headline" style={[styles.grow, ink]}>
          {title}
        </Text>
      </View>
      {price ? (
        <Text variant="body" tabular style={ink}>
          {price}
        </Text>
      ) : null}
      <Text variant="callout" tone="inkMuted" style={ink}>
        {line}
      </Text>
    </Pressable>
  );
}

export type WayRowProps = ChoiceCardProps;

/** A way to pay: a card row, the circle in front, the title and the
 *  server's price, and its one line underneath. */
export function WayRow({ title, line, price, selected, locked = false, onPress, testID }: WayRowProps) {
  const styles = useStyles();
  const ink = useInk(selected);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={price ? `${title}, ${price}` : title}
      accessibilityState={{ selected, disabled: locked && !selected }}
      onPress={() => {
        if (!locked) onPress();
      }}
      style={[styles.row, selected && styles.selected, locked && !selected && styles.locked]}>
      <Circle selected={selected} testID={testID} />
      <View style={styles.rowText}>
        <View style={styles.titleLine}>
          <Text variant="headline" style={[styles.grow, ink]}>
            {title}
          </Text>
          {price ? (
            <Text variant="headline" tabular style={ink}>
              {price}
            </Text>
          ) : null}
        </View>
        <Text variant="callout" tone="inkMuted" style={ink}>
          {line}
        </Text>
      </View>
    </Pressable>
  );
}

export type PitchRowProps = ChoiceProps & {
  label: string;
  details: string;
  price: string;
};

/** A free pitch: its venue name, indoor or outdoor and surface, the server's price. */
export function PitchRow({ label, details, price, selected, locked = false, onPress, testID }: PitchRowProps) {
  const styles = useStyles();
  const ink = useInk(selected);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled: locked && !selected }}
      onPress={() => {
        if (!locked) onPress();
      }}
      style={[styles.row, selected && styles.selected, locked && !selected && styles.locked]}>
      <Circle selected={selected} testID={testID} />
      <View style={styles.rowText}>
        <Text variant="headline" style={ink}>
          {label}
        </Text>
        {details ? (
          <Text variant="callout" tone="inkMuted" style={ink}>
            {details}
          </Text>
        ) : null}
      </View>
      <Text variant="headline" tabular style={ink}>
        {price}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  card: {
    flex: 1,
    minHeight: MIN_TOUCH,
    padding: space.lg,
    gap: space.xs,
    borderRadius: radius.card,
    borderWidth: hairline,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  row: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.card,
    borderWidth: hairline,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rowText: { flex: 1, gap: space.xs },
  titleLine: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  grow: { flex: 1 },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleOn: { backgroundColor: colors.green, borderColor: colors.green },
  selected: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  onSelected: { color: colors.onSelected },
  locked: { opacity: DISABLED_OPACITY },
}));
