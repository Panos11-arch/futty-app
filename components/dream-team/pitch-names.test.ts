// Phone test, 11 December: in 11-a-side 3-5-2 and 9-a-side 4-3-1 long names
// could touch on narrow phones. A name that doesn't fit its share of the row
// shows the surname only; if that still doesn't fit it wraps between words,
// never inside one, and never reaches a neighbour's name. Checked on a
// 320-point-wide phone: the dream team view's board (264) and the edit
// screen's (288), at 100% and 200% text.
import { typeSpec } from '@/constants/futty-theme';
import { type DreamFormat, FORMATIONS } from '@/lib/dream-teams';
import { shortName } from '@/lib/pitch';

import { slotWidth } from './dream-slot';
import { NAME_GAP, nameLines, nameTextWidth, pitchLayout, slotName, spotHeight } from './pitch-layout';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

/** A 320-point phone: the view's board and the edit screen's board. */
const NARROW = [264, 288];
const SCALES = [1, 2];
const CROWDED: [DreamFormat, string][] = [
  [11, '3-5-2'],
  [9, '4-3-1'],
];

const LONG_NAMES = [
  'Andrea Pirlo',
  'Bastian Schweinsteiger',
  'Virgil van Dijk',
  'Pierre-Emerick Aubameyang',
  'Giovanni van Bronckhorst',
  'Ruud van Nistelrooy',
  'Zinedine Zidane',
  'Luka Modrić',
  'Xavi',
];

const CASES = CROWDED.flatMap(([format, formation]) =>
  NARROW.flatMap((width) => SCALES.map((scale) => [format, formation, width, scale] as const)),
);

describe.each(CASES)('%s-a-side %s on a %spt board, text %sx', (format, formation, width, scale) => {
  const layout = pitchLayout(format, formation, width, scale);

  it('gives each name its share of the row, a gap short of its neighbours, inside the board', () => {
    for (const row of layout.rows) {
      expect(row.nameWidth).toBeLessThanOrEqual(slotWidth(format));
      for (let i = 1; i < row.xs.length; i += 1) {
        expect(row.xs[i] - row.xs[i - 1]).toBeGreaterThanOrEqual(row.nameWidth + NAME_GAP - 0.001);
      }
      expect(row.xs[0] - row.nameWidth / 2).toBeGreaterThanOrEqual(0);
      expect(row.xs[row.xs.length - 1] + row.nameWidth / 2).toBeLessThanOrEqual(width);
    }
    // The crowded line is narrower than a spot: that is where names touched.
    expect(Math.min(...layout.rows.map((r) => r.nameWidth))).toBeLessThan(slotWidth(format));
  });

  it('keeps room under each circle for a name on two lines', () => {
    expect(layout.nameLines).toBe(2);
    expect(layout.spotHeight).toBe(spotHeight(format, scale, 2));
  });

  it.each(LONG_NAMES)('%s: the short name, else the surname, else whole words on their own lines', (name) => {
    for (const row of layout.rows) {
      const shown = slotName(name, row.nameWidth, layout.nameLines, scale);
      const short = shortName(name);
      const surname = short.replace(/^.\. /, '');
      const fits = (text: string) => nameTextWidth(text, scale) <= row.nameWidth;
      if (fits(short)) {
        expect(shown).toEqual({ text: short, lines: 1 });
        continue;
      }
      // Never the initial once it doesn't fit; the words, in order, never cut.
      expect(shown.text.replace(/\n/g, ' ')).toBe(surname);
      expect(shown.lines).toBeLessThanOrEqual(layout.nameLines);
      expect(shown.text.split('\n')).toHaveLength(shown.lines);
      if (fits(surname)) expect(shown).toEqual({ text: surname, lines: 1 });
      else if (surname.includes(' ')) expect(shown.lines).toBe(2);
    }
  });
});

describe('the names on a 288pt board at 100%', () => {
  const layout = pitchLayout(11, '3-5-2', 288, 1);
  const mids = layout.rows[2];
  const gk = layout.rows[0];

  it('the five midfielders drop the initial; the goalkeeper keeps it', () => {
    expect(mids.xs).toHaveLength(5);
    expect(slotName('Luka Modrić', mids.nameWidth, layout.nameLines, 1)).toEqual({ text: 'Modrić', lines: 1 });
    expect(slotName('Gianluigi Buffon', gk.nameWidth, layout.nameLines, 1)).toEqual({ text: 'G. Buffon', lines: 1 });
    expect(slotName('Xavi', mids.nameWidth, layout.nameLines, 1)).toEqual({ text: 'Xavi', lines: 1 });
  });

  it('a surname of two words that is still too wide goes on two lines', () => {
    expect(slotName('Giovanni van Bronckhorst', mids.nameWidth, layout.nameLines, 1)).toEqual({ text: 'van\nBronckhorst', lines: 2 });
  });

  it('one long word stays on one line (it shrinks to fit there, never cut in two)', () => {
    expect(slotName('Bastian Schweinsteiger', mids.nameWidth, layout.nameLines, 1)).toEqual({ text: 'Schweinsteiger', lines: 1 });
  });
});

describe('where there is room', () => {
  it('a format with no crowded line keeps one line and today\'s height', () => {
    expect(nameLines(5, 288)).toBe(1);
    expect(pitchLayout(5, '1-2-1', 288, 1).spotHeight).toBe(spotHeight(5, 1));
  });

  it('measures text at the text size', () => {
    expect(nameTextWidth('Pirlo', 2)).toBeCloseTo(2 * nameTextWidth('Pirlo', 1));
    expect(nameTextWidth('Pirlo', 1)).toBeGreaterThan(0);
    expect(spotHeight(11, 1, 2) - spotHeight(11, 1, 1)).toBe(typeSpec.caption.line);
  });

  it('every formation of a format reserves the same lines, so the board never jumps', () => {
    for (const width of NARROW) {
      for (const scale of SCALES) {
        for (const format of [9, 11] as const) {
          const lines = FORMATIONS[format].map((f) => pitchLayout(format, f, width, scale).nameLines);
          expect(new Set(lines).size).toBe(1);
        }
      }
    }
  });
});
