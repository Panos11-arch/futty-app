import {
  autofillLineup,
  BENCH_SLOTS,
  DREAM_FORMATS,
  dreamErrorMessage,
  dreamTeamLink,
  emptyStarterSlots,
  footballerLine,
  FORMATIONS,
  formatTitle,
  type Footballer,
  type Lineup,
  lineupFromPlayers,
  lineupPayload,
  parseFormat,
  place,
  removeSlot,
  slotPosition,
  slotRows,
  starterCount,
  surname,
  swapSlots,
  yearsActive,
} from './dream-teams';
import { i18n } from '@/lib/i18n';

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));

const f = (id: string, position: Footballer['position'] = 'MID', name = `Player ${id}`): Footballer => ({
  id,
  name,
  nationality: 'Spain',
  position,
  birthYear: 1980,
  activeFrom: 2000,
  activeTo: 2015,
  shirtColours: ['#AA151B', '#F1BF00'],
});

describe('formats and formations', () => {
  it('has the five formats and the agreed presets (28 November), the first the default', () => {
    expect(DREAM_FORMATS).toEqual([5, 6, 7, 9, 11]);
    expect(FORMATIONS).toEqual({
      5: ['1-2-1', '2-1-1', '2-2'],
      6: ['2-1-2', '2-2-1', '3-1-1'],
      7: ['2-3-1', '3-2-1', '3-1-2'],
      9: ['3-3-2', '3-2-3', '4-3-1'],
      11: ['4-3-3', '4-4-2', '3-5-2'],
    });
    expect(BENCH_SLOTS).toEqual(['B1', 'B2', 'B3']);
  });

  it('every formation adds up to the format', () => {
    for (const format of DREAM_FORMATS) {
      for (const formation of FORMATIONS[format]) {
        expect(slotRows(format, formation).flat()).toHaveLength(format);
      }
    }
  });

  it('reads a format from a route param', () => {
    expect(parseFormat('5')).toBe(5);
    expect(parseFormat('11')).toBe(11);
    expect(parseFormat('8')).toBeNull();
    expect(parseFormat('5abc')).toBeNull();
    expect(parseFormat(undefined)).toBeNull();
    expect(parseFormat(['7'])).toBe(7);
  });

  it('titles a team', () => {
    expect(formatTitle(5, null)).toBe('Your 5-a-side');
    expect(formatTitle(11, 'Ann')).toBe('Ann’s 11-a-side');
  });
});

describe('slots on the pitch', () => {
  it('puts the goalkeeper on top, then defence, midfield and attack', () => {
    expect(slotRows(5, '1-2-1')).toEqual([
      [{ key: 'S1', position: 'GK' }],
      [{ key: 'S2', position: 'DEF' }],
      [{ key: 'S3', position: 'MID' }, { key: 'S4', position: 'MID' }],
      [{ key: 'S5', position: 'FWD' }],
    ]);
  });

  it('reads a two-number formation as defence and attack', () => {
    expect(slotRows(5, '2-2').map((row) => row.map((s) => s.position))).toEqual([['GK'], ['DEF', 'DEF'], ['FWD', 'FWD']]);
  });

  it('falls back to the default formation for one that does not fit', () => {
    expect(slotRows(5, '4-4-2')).toEqual(slotRows(5, '1-2-1'));
  });

  it('knows each slot’s position; the bench has none', () => {
    expect(slotPosition(11, '4-3-3', 'S1')).toBe('GK');
    expect(slotPosition(11, '4-3-3', 'S5')).toBe('DEF');
    expect(slotPosition(11, '4-3-3', 'S6')).toBe('MID');
    expect(slotPosition(11, '4-3-3', 'S11')).toBe('FWD');
    expect(slotPosition(11, '4-3-3', 'B1')).toBeNull();
    expect(slotPosition(5, '1-2-1', 'S9')).toBeNull();
  });
});

describe('editing a lineup', () => {
  const lineup: Lineup = { S1: f('Q1', 'GK'), S3: f('Q3'), B1: f('Q9', 'FWD') };

  it('counts starters only', () => {
    expect(starterCount(lineup)).toBe(2);
    expect(starterCount({})).toBe(0);
  });

  it('places a footballer, moving him if he is already in the team', () => {
    expect(place(lineup, 'S2', f('Q2', 'DEF'))).toEqual({ ...lineup, S2: f('Q2', 'DEF') });
    const moved = place(lineup, 'S4', f('Q3'));
    expect(moved.S3).toBeUndefined();
    expect(moved.S4?.id).toBe('Q3');
    expect(Object.keys(moved)).toHaveLength(3);
  });

  it('removes and swaps without changing the original', () => {
    expect(removeSlot(lineup, 'S3')).toEqual({ S1: lineup.S1, B1: lineup.B1 });
    expect(swapSlots(lineup, 'S1', 'B1')).toEqual({ S1: lineup.B1, S3: lineup.S3, B1: lineup.S1 });
    expect(swapSlots(lineup, 'S3', 'S5')).toEqual({ S1: lineup.S1, S5: lineup.S3, B1: lineup.B1 });
    expect(swapSlots(lineup, 'S3', 'S3')).toBe(lineup);
    expect(lineup.S3?.id).toBe('Q3');
  });

  it('drops starters that no longer fit the format', () => {
    expect(lineupPayload({ S1: f('Q1'), S6: f('Q6'), B2: f('Q7') }, 5)).toEqual({ S1: 'Q1', B2: 'Q7' });
  });

  it('builds a lineup from saved players', () => {
    expect(lineupFromPlayers([{ ...f('Q1', 'GK'), slot: 'S1' }, { ...f('Q2'), slot: 'B3' }])).toEqual({
      S1: f('Q1', 'GK'),
      B3: f('Q2'),
    });
  });

  it('lists the empty starting spots with their positions', () => {
    expect(emptyStarterSlots(5, '1-2-1', lineup)).toEqual([
      { key: 'S2', position: 'DEF' },
      { key: 'S4', position: 'MID' },
      { key: 'S5', position: 'FWD' },
    ]);
  });
});

describe('auto-fill', () => {
  it('fills only the empty spots, by position, never repeating a player', async () => {
    const fetch = jest.fn(async (position: Footballer['position'], exclude: string[], count: number) =>
      Array.from({ length: count }, (_, i) => f(`${position}${i}${exclude.length}`, position)),
    );
    const lineup: Lineup = { S1: f('Q1', 'GK'), B1: f('Q9') };
    const filled = await autofillLineup(5, '1-2-1', lineup, fetch);
    expect(starterCount(filled)).toBe(5);
    expect(filled.S1).toBe(lineup.S1);
    expect(filled.B1).toBe(lineup.B1);
    expect(filled.S3?.position).toBe('MID');
    expect(fetch).not.toHaveBeenCalledWith('GK', expect.anything(), expect.anything());
    expect(fetch).toHaveBeenCalledWith('DEF', ['Q1', 'Q9'], 1);
    expect(fetch).toHaveBeenCalledWith('MID', ['Q1', 'Q9', filled.S2!.id], 2);
    // Later positions exclude players already placed.
    const fwdCall = fetch.mock.calls.find(([p]) => p === 'FWD')!;
    expect(fwdCall[1]).toEqual(expect.arrayContaining(['Q1', 'Q9', filled.S2!.id, filled.S3!.id]));
  });

  it('leaves spots empty when there are not enough players', async () => {
    const filled = await autofillLineup(5, '2-2', {}, async (position) => (position === 'GK' ? [f('G', 'GK')] : []));
    expect(filled).toEqual({ S1: f('G', 'GK') });
  });

  it('does nothing for a full team', async () => {
    const full: Lineup = { S1: f('1'), S2: f('2'), S3: f('3'), S4: f('4'), S5: f('5') };
    const fetch = jest.fn();
    expect(await autofillLineup(5, '1-2-1', full, fetch)).toBe(full);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('words', () => {
  it('shows a surname, keeping name particles', () => {
    expect(surname('Víctor Valdés')).toBe('Valdés');
    expect(surname('Kevin De Bruyne')).toBe('De Bruyne');
    expect(surname('Virgil van Dijk')).toBe('van Dijk');
    expect(surname('Xavi')).toBe('Xavi');
    expect(surname('  ')).toBe('');
  });

  it('shows years active', () => {
    expect(yearsActive(2002, 2017)).toBe('2002–2017');
    expect(yearsActive(2016, null)).toBe('2016–now');
    expect(yearsActive(null, 2001)).toBe('Until 2001');
    expect(yearsActive(null, null)).toBeNull();
    // Bug hunt 15 Dec, bug 11: a spell inside one year is that year, not «2019–2019».
    expect(yearsActive(2019, 2019)).toBe('2019');
  });

  it('describes a footballer in one line', () => {
    expect(footballerLine(f('Q1', 'GK'))).toBe('Spain · Goalkeeper · 2000–2015');
    expect(footballerLine({ ...f('Q1'), nationality: null, activeFrom: null, activeTo: null })).toBe('Midfielder');
  });

  it('names the country from its code in the language shown (WORDS-GREEK-GAMES)', async () => {
    const messi = { ...f('Q2', 'FWD'), nationality: 'Argentina', countryCode: 'AR' };
    expect(footballerLine(messi)).toBe('Argentina · Forward · 2000–2015');
    await i18n.changeLanguage('el');
    try {
      expect(footballerLine(messi).startsWith('Αργεντινή · ')).toBe(true);
      expect(footballerLine({ ...messi, countryCode: null }).startsWith('Argentina · ')).toBe(true);
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('builds the share link', () => {
    expect(dreamTeamLink('ann', 5)).toBe('https://futty.app/p/ann/dream/5');
    expect(dreamTeamLink('a b', 11)).toBe('https://futty.app/p/a%20b/dream/11');
  });

  it('turns server errors into one line with what to do', () => {
    expect(dreamErrorMessage('blocked')).toBe('You can’t see this team.');
    expect(dreamErrorMessage('duplicate_footballer')).toBe('A player is in twice. Remove one.');
    expect(dreamErrorMessage('unknown_footballer')).toBe('A player wasn’t found. Replace them.');
    expect(dreamErrorMessage('too_young')).toBe('Your account is locked. Contact support.');
    expect(dreamErrorMessage('anything else')).toBe('Something went wrong. Try again.');
    for (const code of ['blocked', 'duplicate_footballer', 'unknown_footballer', 'too_young', 'x']) {
      expect(dreamErrorMessage(code).split(' ').length).toBeLessThanOrEqual(10);
    }
  });
});
