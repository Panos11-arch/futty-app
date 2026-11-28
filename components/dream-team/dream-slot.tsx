// S21: one spot on the pitch or the bench. Empty: a grey silhouette circle
// with a dark position label (SofaScore's "Create your team"). Filled: the
// shirt in the player's country colours and the surname. At least 44 points
// to tap, with a spoken label.
import { Pressable, View } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { type Footballer, type Position, surname } from '@/lib/dream-teams';
import { Shirt } from './shirt';
import { makeStyles, useTheme } from '@/lib/theme';

/** The circle and the shirt: 44 points, the touch minimum. */
export const SPOT_SIZE = MIN_TOUCH;
/** Room for a surname under the spot. */
export const SLOT_WIDTH = 76;

export type DreamSlotProps = {
  slot: string;
  /** Null on the bench. */
  position: Position | null;
  footballer: Footballer | undefined;
  onPress?: () => void;
  /** Lifted while dragged. */
  dragging?: boolean;
};

const BENCH = 'SUB';

export function slotA11yLabel(position: Position | null, footballer: Footballer | undefined): string {
  const where = position ?? 'Bench';
  return footballer ? `${where}: ${footballer.name}` : `${where}: empty`;
}

export function DreamSlot({ slot, position, footballer, onPress, dragging = false }: DreamSlotProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const label = footballer ? surname(footballer.name) : (position ?? BENCH);
  return (
    <Pressable
      testID={`dream-team-slot-${slot}`}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={slotA11yLabel(position, footballer)}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.slot, (pressed || dragging) && styles.lifted]}>
      {footballer ? (
        <Shirt colours={footballer.shirtColours} size={SPOT_SIZE} />
      ) : (
        <View style={styles.silhouette}>
          <IconSymbol name="person.fill" size={space.xl} color={colors.muted} />
        </View>
      )}
      <View style={styles.label}>
        <Text variant="caption" tone="onNight" numberOfLines={1} style={styles.labelText}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}


const useStyles = makeStyles(({ colors }) => ({
  slot: { width: SLOT_WIDTH, minHeight: MIN_TOUCH, alignItems: 'center', gap: space.xs },
  lifted: { opacity: 0.8, transform: [{ scale: 1.08 }] },
  silhouette: {
    width: SPOT_SIZE,
    height: SPOT_SIZE,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  label: {
    maxWidth: SLOT_WIDTH,
    paddingHorizontal: space.xs,
    borderRadius: radius.chip,
    backgroundColor: colors.night,
  },
  labelText: { textAlign: 'center' },
}));
