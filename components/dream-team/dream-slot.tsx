// S21, restyled like SofaScore (step "Pitches like SofaScore"): one spot on
// the pitch or the bench, as the same PlayerDisc as the Team of the Week. A
// footballer is his country's round flag alone (no silhouette, no rating),
// with his short name in bold underneath ("F. Beckenbauer"), shrunk to fit,
// never cut. On the pitch the board says how wide the name may be and what
// it shows (pitch-layout slotName: the surname, or whole words on two lines,
// where the line is crowded). Without a nationality the space is kept and nothing is drawn.
// Empty: an outlined circle with the position (SUB on the bench).
// At least 44 points to tap, with a spoken label.
import { memo } from 'react';
import { Pressable } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { PlayerDisc, playerDiscSize } from '@/components/ui/player-disc';
import { pitchDisc } from '@/constants/futty-theme';
import { benchCode, type DreamFormat, type Footballer, type Position, positionCode, positionName } from '@/lib/dream-teams';
import { t, useTranslation } from '@/lib/i18n';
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
  onPress?: (slot: string, position: Position | null) => void;
  /** Lifted while dragged. */
  dragging?: boolean;
  /** On the pitch: the footballer's name as it fits its share of the line. */
  label?: { text: string; lines: number };
  /** On the pitch: how wide the name may be. */
  nameWidth?: number;
};

export function slotA11yLabel(position: Position | null, footballer: Footballer | undefined): string {
  // Bug hunt 12 Dec (bug 18): the screen reader says the position in full.
  const where = position ? positionName(position) : t('games.dream.bench');
  return footballer ? `${where}: ${footballer.name}` : t('games.dream.slotEmpty', { where });
}

/** The circle and the name. A filled one doesn't depend on the position, so a
 *  formation change never draws its flag again. */
const SlotDisc = memo(function SlotDisc({
  slot,
  name,
  flag,
  empty,
  format,
  lines,
  nameWidth,
}: {
  slot: string;
  name: string;
  flag: string | null;
  empty: boolean;
  format: DreamFormat;
  lines: number;
  nameWidth: number | undefined;
}) {
  return (
    <PlayerDisc
      testID={`dream-team-disc-${slot}`}
      name={name}
      players={format}
      silhouette
      hideSilhouette
      flag={flag}
      empty={empty}
      nameLines={lines}
      nameWidth={nameWidth}
      onNight
    />
  );
});

export const DreamSlot = memo(function DreamSlot({ slot, position, footballer, format, onPress, dragging = false, label, nameWidth }: DreamSlotProps) {
  const styles = useStyles();
  // A memo: subscribe so a language change draws the codes again.
  useTranslation();
  return (
    <Pressable
      testID={`dream-team-slot-${slot}`}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={slotA11yLabel(position, footballer)}
      disabled={!onPress}
      onPress={onPress ? () => onPress(slot, position) : undefined}
      style={({ pressed }) => [styles.slot, { width: slotWidth(format) }, (pressed || dragging) && styles.lifted]}>
      <SlotDisc
        slot={slot}
        name={footballer ? (label?.text ?? shortName(footballer.name)) : position ? positionCode(position) : benchCode()}
        flag={footballer?.countryCode ?? null}
        empty={!footballer}
        format={format}
        lines={footballer ? (label?.lines ?? 1) : 1}
        nameWidth={nameWidth}
      />
    </Pressable>
  );
});

const useStyles = makeStyles(() => ({
  slot: { minHeight: MIN_TOUCH, alignItems: 'center' },
  lifted: { opacity: 0.8, transform: [{ scale: 1.08 }] },
}));
