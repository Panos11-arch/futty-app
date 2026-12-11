// Phone test, 11 December (Anghelo): every dream-team circle sits in clear
// grass, never on a marking, in every formation of every format. Each line
// of players gets its own band of grass and the markings are drawn in the
// gaps between the bands, not at real-pitch proportions:
//
//   ┌──[ GK ]──┐   the top box, just deep enough for the goalkeeper
//   DEF DEF DEF     the first line
//   ─────◯─────     halfway, with a small centre circle in its own gap
//      MID          the other lines, evenly in the half
//   FWD     FWD
//     └────┘        a shallow, empty bottom box
//
// The pitch keeps today's height (its width × 1.15) and grows only by what
// the bands still need. It is worked out from the format's largest number
// of lines, never the formation's, so switching formation moves the players
// and never the board or its markings.
import { MIN_TOUCH } from '@/components/ui/foundation';
import { playerDiscSize } from '@/components/ui/player-disc';
import { space, typeSpec } from '@/constants/futty-theme';
import { type DreamFormat, FORMATIONS, slotRows } from '@/lib/dream-teams';

import { slotWidth } from './dream-slot';

/** Today's pitch: a little taller than wide. */
export const PITCH_RATIO = 1.15;
/** Clear grass between a spot and any marking. */
export const CLEAR = space.xs;
/** The centre circle's diameter. */
export const CENTRE_CIRCLE = space.xl;
/** The empty bottom box's depth. */
export const BOTTOM_BOX = space.lg;

export type PitchMarkings = {
  /** The top box: from the top edge down this far. */
  topBoxDepth: number;
  /** Both boxes' width, centred. */
  boxWidth: number;
  halfwayY: number;
  centreCircle: number;
  bottomBoxDepth: number;
};

export type PitchRow = { y: number; xs: number[] };

export type PitchLayout = {
  height: number;
  /** A spot's height: its circle and its name, at least a touch target. */
  spotHeight: number;
  /** The starting rows, top to bottom (goalkeeper first): centres. */
  rows: PitchRow[];
  markings: PitchMarkings;
};

/** A spot: the circle, the gap and one line of name at this text size. */
export function spotHeight(format: DreamFormat, textScale: number): number {
  return Math.max(MIN_TOUCH, playerDiscSize(format) + space.xs + typeSpec.caption.line * textScale);
}

/** The most rows a formation of this format has: the goalkeeper and its lines. */
function maxRows(format: DreamFormat): number {
  return Math.max(...FORMATIONS[format].map((f) => slotRows(format, f).length));
}

export function pitchLayout(format: DreamFormat, formation: string | null, width: number, textScale = 1): PitchLayout {
  const spot = spotHeight(format, textScale);
  const band = spot + 2 * CLEAR;
  const total = maxRows(format);
  const need = total * band + CENTRE_CIRCLE + BOTTOM_BOX;
  const height = Math.max(width * PITCH_RATIO, need);
  // Room left over goes evenly to the bands and the centre gap.
  const extra = (height - need) / (total + 1);
  const bandHeight = band + extra;
  const gap = CENTRE_CIRCLE + extra;

  // Own half: the goalkeeper's band and the first line's band.
  const ownTop = 0;
  const halfwayY = ownTop + 2 * bandHeight + gap / 2;
  // The other half: the remaining bands of the largest formation, shared by
  // this formation's remaining lines.
  const otherTop = 2 * bandHeight + gap;
  const otherBands = total - 2;
  const otherHeight = otherBands * bandHeight;

  const rows = slotRows(format, formation);
  // Evenly across the pitch; a line too crowded for that (five across on a
  // narrow phone) is spread evenly from edge to edge instead, so the outer
  // names are never cut. The circles never touch.
  const spotWidth = slotWidth(format);
  const xs = (count: number) => {
    if (count === 1 || width / count >= spotWidth) return Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * width);
    const step = (width - spotWidth) / (count - 1);
    return Array.from({ length: count }, (_, i) => spotWidth / 2 + i * step);
  };
  const others = rows.length - 2;
  const placed: PitchRow[] = rows.map((row, r) => {
    if (r < 2) return { y: r * bandHeight + bandHeight / 2, xs: xs(row.length) };
    const share = otherHeight / others;
    return { y: otherTop + (r - 2) * share + share / 2, xs: xs(row.length) };
  });

  return {
    height,
    spotHeight: spot,
    rows: placed,
    markings: {
      topBoxDepth: bandHeight,
      boxWidth: Math.max(width / 2, spotWidth + 2 * CLEAR),
      halfwayY,
      centreCircle: CENTRE_CIRCLE,
      bottomBoxDepth: BOTTOM_BOX,
    },
  };
}
