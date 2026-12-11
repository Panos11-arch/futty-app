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
//
// Phone test, 11 December: in 11-a-side 3-5-2 and 9-a-side 4-3-1 long names
// touched on narrow phones. In a line narrower than a spot each name gets
// its share of the line (nameWidth, a gap short of the next centre). A name
// that doesn't fit it shows the surname only (slotName); one that still
// doesn't fit wraps between words, never inside one. A format with any crowded line keeps room for two lines
// under every circle, so the board is the same for all its formations.
import { MIN_TOUCH } from '@/components/ui/foundation';
import { playerDiscSize } from '@/components/ui/player-disc';
import { space, typeSpec } from '@/constants/futty-theme';
import { type DreamFormat, FORMATIONS, slotRows, surname } from '@/lib/dream-teams';
import { shortName } from '@/lib/pitch';

import { slotWidth } from './dream-slot';

/** Today's pitch: a little taller than wide. */
export const PITCH_RATIO = 1.15;
/** Clear grass between a spot and any marking. */
export const CLEAR = space.xs;
/** The centre circle's diameter. */
export const CENTRE_CIRCLE = space.xl;
/** The empty bottom box's depth. */
export const BOTTOM_BOX = space.lg;
/** The least room between two names in a line. */
export const NAME_GAP = space.xs;

export type PitchMarkings = {
  /** The top box: from the top edge down this far. */
  topBoxDepth: number;
  /** Both boxes' width, centred. */
  boxWidth: number;
  halfwayY: number;
  centreCircle: number;
  bottomBoxDepth: number;
};

export type PitchRow = {
  y: number;
  xs: number[];
  /** How wide each name in this line may be: never into a neighbour's. */
  nameWidth: number;
};

export type PitchLayout = {
  height: number;
  /** A spot's height: its circle and its name, at least a touch target. */
  spotHeight: number;
  /** The lines of name each spot keeps room for: 1, or 2 where a line is crowded. */
  nameLines: number;
  /** The starting rows, top to bottom (goalkeeper first): centres. */
  rows: PitchRow[];
  markings: PitchMarkings;
};

/** A spot: the circle, the gap and its lines of name at this text size. */
export function spotHeight(format: DreamFormat, textScale: number, lines = 1): number {
  return Math.max(MIN_TOUCH, playerDiscSize(format) + space.xs + typeSpec.caption.line * textScale * lines);
}

/** The centres of a line of `count` spots: evenly across the pitch; a line
 *  too crowded for that (five across on a narrow phone) is spread evenly
 *  from edge to edge instead, so the outer names are never cut. */
function lineXs(count: number, width: number, spotWidth: number): number[] {
  if (count === 1 || width / count >= spotWidth) return Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * width);
  const step = (width - spotWidth) / (count - 1);
  return Array.from({ length: count }, (_, i) => spotWidth / 2 + i * step);
}

/** Each name's share of its line: up to the gap before the next centre (and
 *  the edge), never wider than a spot. */
function lineNameWidth(xs: number[], width: number, spotWidth: number): number {
  const step = xs.length > 1 ? xs[1] - xs[0] : Infinity;
  return Math.min(spotWidth, step - NAME_GAP, 2 * xs[0], 2 * (width - xs[xs.length - 1]));
}

/** Two lines of name where any formation of the format has a crowded line
 *  at this width, so switching formation never changes the board. */
export function nameLines(format: DreamFormat, width: number): number {
  const spot = slotWidth(format);
  const crowded = FORMATIONS[format].some((f) =>
    slotRows(format, f).some((row) => lineNameWidth(lineXs(row.length, width, spot), width, spot) < spot),
  );
  return crowded ? 2 : 1;
}

/** Inter Bold's advance widths, in ems, a little generous: narrow letters
 *  and marks, half-narrow ones, the widest, capitals, everything else. */
const NARROW_CHARS = /[ijlI.,'’!|:;\s]/;
const HALF_NARROW = /[frt\-()]/;
const WIDEST = /[mwMWŒœÆæ]/;
const EM = { narrow: 0.3, halfNarrow: 0.42, widest: 0.95, capital: 0.76, other: 0.63 } as const;

/** About how wide a name is in the bold caption at this text size. */
export function nameTextWidth(text: string, textScale: number): number {
  let ems = 0;
  for (const ch of Array.from(text)) {
    if (NARROW_CHARS.test(ch)) ems += EM.narrow;
    else if (HALF_NARROW.test(ch)) ems += EM.halfNarrow;
    else if (WIDEST.test(ch)) ems += EM.widest;
    else if (ch !== ch.toLowerCase()) ems += EM.capital;
    else ems += EM.other;
  }
  return ems * typeSpec.caption.size * textScale;
}

/** What a spot shows: the short name ("A. Pirlo") if it fits its share of
 *  the line, else the surname ("Pirlo"); a surname still too wide goes on up
 *  to `lines` lines, broken only between words. One word too wide stays on
 *  one line (the text shrinks to fit there). */
export function slotName(name: string, width: number, lines: number, textScale: number): { text: string; lines: number } {
  const fits = (text: string) => nameTextWidth(text, textScale) <= width;
  const short = shortName(name);
  if (fits(short)) return { text: short, lines: 1 };
  const last = surname(name);
  const words = last.split(' ');
  if (fits(last) || words.length === 1 || lines < 2) return { text: last, lines: 1 };
  const broken: string[] = [];
  for (const word of words) {
    const current = broken[broken.length - 1];
    if (current !== undefined && (fits(`${current} ${word}`) || broken.length === lines)) broken[broken.length - 1] = `${current} ${word}`;
    else broken.push(word);
  }
  return { text: broken.join('\n'), lines: broken.length };
}

/** The most rows a formation of this format has: the goalkeeper and its lines. */
function maxRows(format: DreamFormat): number {
  return Math.max(...FORMATIONS[format].map((f) => slotRows(format, f).length));
}

export function pitchLayout(format: DreamFormat, formation: string | null, width: number, textScale = 1): PitchLayout {
  const lines = nameLines(format, width);
  const spot = spotHeight(format, textScale, lines);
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
  // The circles never touch (lineXs).
  const spotWidth = slotWidth(format);
  const line = (count: number) => {
    const xs = lineXs(count, width, spotWidth);
    return { xs, nameWidth: lineNameWidth(xs, width, spotWidth) };
  };
  const others = rows.length - 2;
  const placed: PitchRow[] = rows.map((row, r) => {
    if (r < 2) return { y: r * bandHeight + bandHeight / 2, ...line(row.length) };
    const share = otherHeight / others;
    return { y: otherTop + (r - 2) * share + share / 2, ...line(row.length) };
  });

  return {
    height,
    spotHeight: spot,
    nameLines: lines,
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
