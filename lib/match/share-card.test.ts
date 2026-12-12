// A6 share cards (05-product section 6): the card shows get_match_page's
// fields unchanged, and only for a confirmed match with a score.
// A6b: the Book on Futty QR, the hat-trick and Team of the Week cards.
import genMatrix from 'react-native-qrcode-svg/src/genMatrix';
import transformMatrixIntoPath from 'react-native-qrcode-svg/src/transformMatrixIntoPath';

import { mockLogPlayer, mockMatchLog } from '@/lib/match/log-score-mock';
import { mockMatchPage, mockPagePlayer } from '@/lib/match/mock';
import {
  BOOK_ON_FUTTY_URL,
  bookQr,
  canShareMotm,
  hatTrickCardData,
  instagramHandle,
  shareCardData,
  totwPlayerCardData,
  totwTeamCardData,
} from '@/lib/match/share-card';
import type { TeamOfTheWeek, TeamOfTheWeekPlayer } from '@/lib/match/stats-api';

// weekRangeLabel's module loads the client; nothing here calls the server.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

describe('shareCardData', () => {
  it.each(['scheduled', 'played', 'disputed', 'no_result', 'void'] as const)('is null for a %s match', (status) => {
    expect(shareCardData(mockMatchPage({ status }))).toBeNull();
  });

  it('is null for a confirmed forfeit, which has no score', () => {
    expect(shareCardData(mockMatchPage({ forfeit: { side: 'b', reason: 'no_show' } }))).toBeNull();
  });

  it('is null when the server sent no score', () => {
    const page = mockMatchPage();
    page.sides = page.sides.map((s) => ({ ...s, score: null }));
    expect(shareCardData(page)).toBeNull();
  });

  it("passes the server's fields through unchanged", () => {
    const page = mockMatchPage({
      sides: [
        { side: 'a', label: 'Limassol Lions', teamId: 't1', score: 3, kitColour: 'kitRed' },
        { side: 'b', label: 'Nicosia Nomads', teamId: 't2', score: 1, kitColour: null },
      ],
      goals: [
        { side: 'b', scorer: mockPagePlayer('p-nikos'), assist: null },
        { side: 'a', scorer: mockPagePlayer('p-booker'), assist: null },
        { side: 'a', scorer: null, assist: null },
        { side: 'a', scorer: mockPagePlayer('p-booker'), assist: null },
      ],
      motm: [
        { ...mockPagePlayer('p-booker'), votes: 3 },
        { ...mockPagePlayer('p-nikos'), votes: 3 },
      ],
    });
    const booker = mockPagePlayer('p-booker').name;
    const nikos = mockPagePlayer('p-nikos').name;
    expect(shareCardData(page)).toEqual({
      matchId: 'm1',
      // Bug hunt 12 Dec (bug 29): a player's goals are one line, «Name ×2».
      a: { label: 'Limassol Lions', score: 3, scorers: [`${booker} ×2`, 'Own goal'], team: { kitColour: 'kitRed' } },
      b: { label: 'Nicosia Nomads', score: 1, scorers: [nikos], team: { kitColour: null } },
      motm: [booker, nikos],
      venue: 'Nuevo Campo',
      venueId: 'v1',
      // 17:00 UTC is 19:00 in Cyprus in November.
      date: 'Sat 14 Nov · 19:00',
    });
  });

  // Android bug hunt 12 Dec (bug 29): a 2-goal scorer was listed twice.
  it('lists each scorer once, in the order of their first goal, with ×N from 2 goals', () => {
    const p = (id: string, name: string) => ({ playerId: id, profileId: null, name, guestName: null });
    const page = mockMatchPage({
      sides: [
        { side: 'a', label: 'A', teamId: null, score: 6 },
        { side: 'b', label: 'B', teamId: null, score: 1 },
      ],
      goals: [
        { side: 'a', scorer: p('x', 'Xenis'), assist: null },
        { side: 'a', scorer: p('y', 'Yiannis'), assist: null },
        { side: 'a', scorer: p('x', 'Xenis'), assist: null },
        { side: 'a', scorer: null, assist: null },
        { side: 'a', scorer: p('x', 'Xenis'), assist: null },
        { side: 'a', scorer: null, assist: null },
        // The same name on two different players stays two lines.
        { side: 'b', scorer: p('y2', 'Yiannis'), assist: null },
      ],
    });
    const data = shareCardData(page)!;
    expect(data.a.scorers).toEqual(['Xenis ×3', 'Yiannis', 'Own goal ×2']);
    expect(data.b.scorers).toEqual(['Yiannis']);
  });

  it('has no venue when the server sends none, and Bibs / Non-bibs for a pickup', () => {
    const data = shareCardData(mockMatchPage({ venue: null }))!;
    expect(data.venue).toBeNull();
    expect([data.a.label, data.b.label]).toEqual(['Bibs', 'Non-bibs']);
  });

  it('has no team avatar for a side with no team (a pickup)', () => {
    const data = shareCardData(mockMatchPage())!;
    expect([data.a.team, data.b.team]).toEqual([null, null]);
  });

  it("gives a team's avatar no kit colour when the server sent none", () => {
    const data = shareCardData(
      mockMatchPage({
        sides: [
          { side: 'a', label: 'Old Team', teamId: 't1', score: 1 },
          { side: 'b', label: 'Kit Team', teamId: 't2', score: 0, kitColour: 'kitBlue' },
        ],
      }),
    )!;
    expect([data.a.team, data.b.team]).toEqual([{ kitColour: null }, { kitColour: 'kitBlue' }]);
  });
});

describe('canShareMotm', () => {
  it('only once the man of the match is decided', () => {
    expect(canShareMotm(shareCardData(mockMatchPage())!)).toBe(false);
    const decided = shareCardData(mockMatchPage({ motm: [{ ...mockPagePlayer('p-booker'), votes: 2 }] }))!;
    expect(canShareMotm(decided)).toBe(true);
  });
});

describe('Book on Futty QR', () => {
  it('encodes exactly https://futty.app', () => {
    expect(BOOK_ON_FUTTY_URL).toBe('https://futty.app');
    expect(bookQr(72)).toEqual(transformMatrixIntoPath(genMatrix('https://futty.app', 'M'), 72));
  });

  // Guard: the QR uses react-native-qrcode-svg's internal files. If an
  // upgrade moves or changes them, this fails (re-check the cards then).
  it("react-native-qrcode-svg's internals still give a square QR matrix and a path", () => {
    const matrix = genMatrix('https://futty.app', 'M');
    expect(matrix.length).toBeGreaterThanOrEqual(21);
    expect((matrix.length - 21) % 4).toBe(0);
    expect(matrix.every((row) => row.length === matrix.length)).toBe(true);
    const { path, cellSize } = transformMatrixIntoPath(matrix, 72);
    expect(path.length).toBeGreaterThan(0);
    expect(path.startsWith('M')).toBe(true);
    expect(cellSize).toBeCloseTo(72 / matrix.length);
  });
});

describe('instagramHandle', () => {
  it.each([
    ['@nuevocampo', 'nuevocampo'],
    ['nuevo.campo_cy', 'nuevo.campo_cy'],
    ['  @Nuevo  ', 'Nuevo'],
    ['https://www.instagram.com/nuevocampo/', 'nuevocampo'],
    ['instagram.com/nuevocampo?igsh=abc', 'nuevocampo'],
  ])('%s → %s', (raw, handle) => {
    expect(instagramHandle(raw)).toBe(handle);
  });

  it.each([null, undefined, '', '   ', '@', 'nuevo campo', 'https://facebook.com/nuevo', 'a'.repeat(31)])('%p → null', (raw) => {
    expect(instagramHandle(raw)).toBeNull();
  });
});

describe('hatTrickCardData', () => {
  // Kostas (a1) is the viewer: prof-a1.
  const page = () =>
    mockMatchPage({
      sides: [
        { side: 'a', label: 'Bibs', teamId: null, score: 4 },
        { side: 'b', label: 'Non-bibs', teamId: null, score: 1 },
      ],
    });
  const log = (goals: number) =>
    mockMatchLog({
      status: 'confirmed',
      stats: {
        a: { players: [{ playerId: 'a1', goals, assists: 0 }, { playerId: 'a2', goals: 4 - goals, assists: 0 }], ownGoals: 0 },
        b: { players: [{ playerId: 'b1', goals: 1, assists: 0 }], ownGoals: 0 },
      },
    });

  it("is the scorer's card at 3 goals, with the server's name and count", () => {
    expect(hatTrickCardData(page(), log(3), 'prof-a1')).toEqual({
      matchId: 'm1',
      name: 'Kostas',
      goals: 3,
      a: { label: 'Bibs', score: 4 },
      b: { label: 'Non-bibs', score: 1 },
      venue: 'Nuevo Campo',
      venueId: 'v1',
      date: 'Sat 14 Nov · 19:00',
    });
  });

  it('counts nothing itself: 4 goals from the server shows 4', () => {
    expect(hatTrickCardData(page(), log(4), 'prof-a1')?.goals).toBe(4);
  });

  it('is null at 2 goals', () => {
    expect(hatTrickCardData(page(), log(2), 'prof-a1')).toBeNull();
  });

  it("is null for another viewer of the same match, even one in it", () => {
    expect(hatTrickCardData(page(), log(3), 'prof-a2')).toBeNull();
    expect(hatTrickCardData(page(), log(3), 'someone-else')).toBeNull();
  });

  it("is null when the viewer isn't in his side's stats", () => {
    const l = log(3);
    l.stats = { a: { players: [], ownGoals: 0 }, b: l.stats.b };
    expect(hatTrickCardData(page(), l, 'prof-a1')).toBeNull();
    l.stats = { b: l.stats.b };
    expect(hatTrickCardData(page(), l, 'prof-a1')).toBeNull();
  });

  it('is null with no log, no viewer, or the log of another match', () => {
    expect(hatTrickCardData(page(), null, 'prof-a1')).toBeNull();
    expect(hatTrickCardData(page(), log(3), null)).toBeNull();
    expect(hatTrickCardData(page(), { ...log(3), matchId: 'm2' }, 'prof-a1')).toBeNull();
  });

  it('is null for a forfeit or an unconfirmed match', () => {
    expect(hatTrickCardData(mockMatchPage({ forfeit: { side: 'b', reason: 'no_show' } }), log(3), 'prof-a1')).toBeNull();
    expect(hatTrickCardData(mockMatchPage({ status: 'played' }), log(3), 'prof-a1')).toBeNull();
  });

  it('a guest never gets one (no profile)', () => {
    const guest = { ...mockLogPlayer('g1', 'a', 'Guest'), profileId: null, guestName: 'Guest' };
    const l = mockMatchLog({ players: [guest], stats: { a: { players: [{ playerId: 'g1', goals: 3, assists: 0 }], ownGoals: 0 } } });
    expect(hatTrickCardData(page(), l, 'prof-g1')).toBeNull();
  });
});

const team = (overrides: Partial<TeamOfTheWeek> = {}): TeamOfTheWeek => ({
  id: 't1',
  week_start: '2026-11-16',
  kind: 'general',
  area: 'city',
  area_key: 'limassol',
  area_name: 'Limassol',
  league_id: null,
  format: '5-a-side',
  matches: 9,
  ...overrides,
});

const player = (id: string, name: string, slot: TeamOfTheWeekPlayer['slot'], sort: number): TeamOfTheWeekPlayer => ({
  profile_id: id,
  name,
  slot,
  sort,
  games: 2,
  goals: 1,
  assists: 1,
  clean_sheets: 0,
  average_rating: 7.5,
  player_of_the_week: false,
});

// The server's order (sort), not the order rows arrive in. "Nikos" is an
// under-18: the server sends his first name only, and it passes through.
const PLAYERS = [
  player('p3', 'Andreas Georgiou', 'mid', 3),
  player('p1', 'Kostas Ioannou', 'gk', 1),
  player('p5', 'Nikos', 'fwd', 5),
  player('p2', 'Chris Pappas', 'def', 2),
  player('p4', 'Stelios Michael', 'mid', 4),
];

describe('totwTeamCardData', () => {
  it("lists the server's players by line in its order, with format, week and area", () => {
    expect(totwTeamCardData(team(), PLAYERS)).toEqual({
      format: '5-a-side',
      week: '16–22 Nov',
      area: 'Limassol',
      venueId: null,
      rows: [['Kostas Ioannou'], ['Chris Pappas'], ['Andreas Georgiou', 'Stelios Michael'], ['Nikos']],
    });
  });

  it("a venue's team carries the venue for its handle", () => {
    expect(totwTeamCardData(team({ area: 'venue', area_key: 'v1', area_name: 'Nuevo Campo' }), PLAYERS)?.venueId).toBe('v1');
  });

  it('is null with no team or no players', () => {
    expect(totwTeamCardData(null, PLAYERS)).toBeNull();
    expect(totwTeamCardData(team(), [])).toBeNull();
  });
});

describe('totwPlayerCardData', () => {
  it('is the picked player\'s own card', () => {
    expect(totwPlayerCardData(team(), PLAYERS, 'p5')).toEqual({
      name: 'Nikos',
      format: '5-a-side',
      week: '16–22 Nov',
      area: 'Limassol',
      venueId: null,
    });
  });

  it("is null for a viewer the server didn't pick, or none", () => {
    expect(totwPlayerCardData(team(), PLAYERS, 'p9')).toBeNull();
    expect(totwPlayerCardData(team(), PLAYERS, null)).toBeNull();
    expect(totwPlayerCardData(null, PLAYERS, 'p5')).toBeNull();
  });
});
