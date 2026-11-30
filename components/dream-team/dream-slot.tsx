// S21, restyled like SofaScore (step "Pitches like SofaScore"): one spot on
// the pitch or the bench, as the same PlayerDisc as the Team of the Week. A
// footballer is his country's flag filling the circle with a plain
// silhouette, no rating, and his short name underneath ("F. Beckenbauer"),
// shrunk to fit, never cut. Without a country code, a plain circle, never a
// wrong flag. Empty: an outlined circle with the position (SUB on the bench).
// At least 44 points to tap, with a spoken label.
import { Pressable } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { PlayerDisc, playerDiscSize } from '@/components/ui/player-disc';
import { pitchDisc } from '@/constants/futty-theme';
import { type DreamFormat, type Footballer, type Position } from '@/lib/dream-teams';
import { shortName } from '@/lib/pitch';
import { makeStyles } from '@/lib/theme';

/** How far from a spot's centre a drop still lands on it. */
export const SLOT_WIDTH = 76;

/** A spot's width: its circle and the room for the name under it. */
export function slotWidth(format: DreamFormat): number {
  return Math.max(MIN_TOUCH, playerDiscSize(format) * pitchDisc.nameShare);
}

export type DreamSlotProps = {
  slot: string;
  /** Null on the bench. */
  position: Position | null;
  footballer: Footballer | undefined;
  /** Players per side: the circle's size. */
  format: DreamFormat;
  onPress?: () => void;
  /** Lifted while dragged. */
  dragging?: boolean;
};

const BENCH = 'SUB';

export function slotA11yLabel(position: Position | null, footballer: Footballer | undefined): string {
  const where = position ?? 'Bench';
  return footballer ? `${where}: ${footballer.name}` : `${where}: empty`;
}

export function DreamSlot({ slot, position, footballer, format, onPress, dragging = false }: DreamSlotProps) {
  const styles = useStyles();
  return (
    <Pressable
      testID={`dream-team-slot-${slot}`}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={slotA11yLabel(position, footballer)}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.slot, { width: slotWidth(format) }, (pressed || dragging) && styles.lifted]}>
      <PlayerDisc
        testID={`dream-team-disc-${slot}`}
        name={footballer ? shortName(footballer.name) : (position ?? BENCH)}
        players={format}
        silhouette
        flag={footballer?.countryCode ?? null}
        empty={!footballer}
        onNight
      />
    </Pressable>
  );
}

const useStyles = makeStyles(() => ({
  slot: { minHeight: MIN_TOUCH, alignItems: 'center' },
  lifted: { opacity: 0.8, transform: [{ scale: 1.08 }] },
}));
