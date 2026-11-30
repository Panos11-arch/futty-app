import { pitchDisc, space } from '@/constants/futty-theme';
import { pitchPlayers, pitchRowGap, shortName } from '@/lib/pitch';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

describe('shortName: the name under a disc, as SofaScore writes it', () => {
  it.each([
    ['Panos Alepis', 'P. Alepis'],
    ['Franz Beckenbauer', 'F. Beckenbauer'],
    ['Virgil van Dijk', 'V. van Dijk'],
    ['Lionel Andrés Messi', 'L. Messi'],
    ['Víctor Valdés', 'V. Valdés'],
    ['Émile Mpenza', 'É. Mpenza'],
    ['  Kostas   Pierides ', 'K. Pierides'],
  ])('%s → %s', (full, short) => {
    expect(shortName(full)).toBe(short);
  });

  it('one name stays as it is: a footballer known by one name, or a minor shown by first name only', () => {
    expect(shortName('Xavi')).toBe('Xavi');
    expect(shortName('Eleni')).toBe('Eleni');
  });

  it('nothing in, nothing out', () => {
    expect(shortName('')).toBe('');
    expect(shortName('   ')).toBe('');
  });
});

describe('pitchPlayers: players per side from a format', () => {
  it.each([
    ['5-a-side', 5],
    ['6-a-side', 6],
    ['7-a-side', 7],
    ['9-a-side', 9],
    ['11-a-side', 11],
    [5, 5],
    [11, 11],
  ] as const)('%s → %s', (format, players) => {
    expect(pitchPlayers(format)).toBe(players);
  });

  it('outside 5 to 11 it clamps; unreadable is 11, the smallest discs, so it always fits', () => {
    expect(pitchPlayers('4-a-side')).toBe(5);
    expect(pitchPlayers('12-a-side')).toBe(11);
    expect(pitchPlayers('futsal')).toBe(11);
    expect(pitchPlayers(null)).toBe(11);
  });
});

describe('pitchRowGap: rows spaced for each format', () => {
  it('fewer players, more room between rows; every gap is a space token', () => {
    const tokens = Object.values(space) as number[];
    const sizes = Object.keys(pitchDisc.size).map(Number) as (keyof typeof pitchDisc.size)[];
    const gaps = sizes.map(pitchRowGap);
    for (const g of gaps) expect(tokens).toContain(g);
    for (let i = 1; i < gaps.length; i += 1) expect(gaps[i]).toBeLessThanOrEqual(gaps[i - 1]);
    expect(pitchRowGap(5)).toBeGreaterThan(pitchRowGap(11));
  });
});
