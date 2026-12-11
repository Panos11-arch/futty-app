// Phone test, 11 December: on the dream-team pitch every circle and its
// name sit in clear grass, never on a marking or cut at an edge, in every
// formation of every format, on narrow and wide phones, at 100% and 200%
// text. Before this, 2-1-2's MID covered the centre circle, 3-1-1's middle
// DEF straddled the halfway line and FWD sat on the box line.
import { playerDiscSize } from '@/components/ui/player-disc';
import { DREAM_FORMATS, type DreamFormat, FORMATIONS } from '@/lib/dream-teams';

import { boardSpots } from './dream-board';
import { slotWidth } from './dream-slot';
import { CLEAR, PITCH_RATIO, pitchLayout } from './pitch-layout';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

type Box = { left: number; right: number; top: number; bottom: number };
type Segment = { name: string; x1: number; y1: number; x2: number; y2: number };

/** Board widths: the dream team view and the edit screen on a 320 phone,
 *  the same two on an SE, and the edit screen on a 390 phone. */
const WIDTHS = [264, 288, 319, 343, 358];
const SCALES = [1, 2];

function markingSegments(format: DreamFormat, formation: string, width: number, scale: number): { segments: Segment[]; circle: Box } {
  const { height, markings } = pitchLayout(format, formation, width, scale);
  const { topBoxDepth: top, boxWidth, halfwayY, centreCircle, bottomBoxDepth } = markings;
  const l = (width - boxWidth) / 2;
  const r = (width + boxWidth) / 2;
  const b = height - bottomBoxDepth;
  return {
    segments: [
      { name: 'top box side', x1: l, y1: 0, x2: l, y2: top },
      { name: 'top box side', x1: r, y1: 0, x2: r, y2: top },
      { name: 'top box line', x1: l, y1: top, x2: r, y2: top },
      { name: 'halfway line', x1: 0, y1: halfwayY, x2: width, y2: halfwayY },
      { name: 'bottom box line', x1: l, y1: b, x2: r, y2: b },
      { name: 'bottom box side', x1: l, y1: b, x2: l, y2: height },
      { name: 'bottom box side', x1: r, y1: b, x2: r, y2: height },
    ],
    circle: {
      left: width / 2 - centreCircle / 2,
      right: width / 2 + centreCircle / 2,
      top: halfwayY - centreCircle / 2,
      bottom: halfwayY + centreCircle / 2,
    },
  };
}

/** Does a horizontal or vertical segment come within `clear` of the box? */
function touches(box: Box, s: Segment, clear: number): boolean {
  const left = Math.min(s.x1, s.x2);
  const right = Math.max(s.x1, s.x2);
  const top = Math.min(s.y1, s.y2);
  const bottom = Math.max(s.y1, s.y2);
  return left < box.right + clear && right > box.left - clear && top < box.bottom + clear && bottom > box.top - clear;
}

const overlaps = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const CASES = DREAM_FORMATS.flatMap((format) =>
  FORMATIONS[format].flatMap((formation) =>
    WIDTHS.flatMap((width) => SCALES.map((scale) => [format, formation, width, scale] as const)),
  ),
);

describe.each(CASES)('%s-a-side %s, %spt wide, text %sx', (format, formation, width, scale) => {
  const layout = pitchLayout(format, formation, width, scale);
  const spots = boardSpots(format, formation, width, scale).filter((s) => s.position !== null);
  // Room for the spot's name lines (two where a line is crowded).
  const h = layout.spotHeight;
  const w = slotWidth(format);
  const boxes = spots.map((s) => ({
    key: s.key,
    position: s.position,
    box: { left: s.x - w / 2, right: s.x + w / 2, top: s.y - h / 2, bottom: s.y + h / 2 },
  }));
  const { segments, circle } = markingSegments(format, formation, width, scale);

  it('no circle or name touches a line, a box side or the centre circle', () => {
    for (const { key, box } of boxes) {
      for (const s of segments) {
        if (touches(box, s, CLEAR - 0.001)) throw new Error(`${key} sits on the ${s.name}`);
      }
      if (overlaps(box, circle)) throw new Error(`${key} covers the centre circle`);
    }
  });

  it('none is cut at an edge, and no circle covers another', () => {
    for (const { key, box } of boxes) {
      expect([key, box.left >= -0.001, box.right <= width + 0.001, box.top >= 0, box.bottom <= layout.height]).toEqual([
        key,
        true,
        true,
        true,
        true,
      ]);
    }
    const d = playerDiscSize(format);
    const discs = spots.map((s) => ({ key: s.key, box: { left: s.x - d / 2, right: s.x + d / 2, top: s.y - h / 2, bottom: s.y - h / 2 + d } }));
    for (let i = 0; i < discs.length; i += 1) {
      for (let j = i + 1; j < discs.length; j += 1) {
        if (overlaps(discs[i].box, discs[j].box)) throw new Error(`${discs[i].key} covers ${discs[j].key}`);
      }
    }
  });

  it('the goalkeeper is inside the top box; every other line is in its own band below it', () => {
    const gk = boxes.find((b) => b.position === 'GK')!.box;
    const { topBoxDepth, boxWidth } = layout.markings;
    expect(gk.bottom).toBeLessThanOrEqual(topBoxDepth - CLEAR + 0.001);
    expect(gk.left).toBeGreaterThanOrEqual((width - boxWidth) / 2 + CLEAR - 0.001);
    expect(gk.right).toBeLessThanOrEqual((width + boxWidth) / 2 - CLEAR + 0.001);
    const ys = [...new Set(spots.map((s) => s.y))];
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
  });

  it('each line is evenly spaced and centred', () => {
    for (const row of layout.rows) {
      const gaps = row.xs.slice(1).map((x, i) => x - row.xs[i]);
      for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0]);
      expect(row.xs[0] + row.xs[row.xs.length - 1]).toBeCloseTo(width);
    }
  });
});

describe('the board height', () => {
  it.each(DREAM_FORMATS.flatMap((format) => WIDTHS.flatMap((width) => SCALES.map((scale) => [format, width, scale] as const))))(
    '%s-a-side, %spt, %sx: the same for every formation, never below today\'s',
    (format, width, scale) => {
      const heights = FORMATIONS[format].map((f) => pitchLayout(format, f, width, scale));
      for (const l of heights) {
        expect(l.height).toBe(heights[0].height);
        expect(l.markings).toEqual(heights[0].markings);
      }
      expect(heights[0].height).toBeGreaterThanOrEqual(width * PITCH_RATIO);
    },
  );

  // The PR's table: the pitch height per format (the bench strip is unchanged).
  it('per format, at 100% and 200%, on the 343pt edit board (SE)', () => {
    const table = DREAM_FORMATS.map((f) => [f, Math.round(pitchLayout(f, null, 343, 1).height), Math.round(pitchLayout(f, null, 343, 2).height)]);
    expect(table).toMatchInlineSnapshot(`
[
  [
    5,
    416,
    488,
  ],
  [
    6,
    400,
    472,
  ],
  [
    7,
    394,
    456,
  ],
  [
    9,
    394,
    424,
  ],
  [
    11,
    408,
    552,
  ],
]
`);
  });
});
