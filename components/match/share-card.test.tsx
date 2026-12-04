// A6: each card shows get_match_page's data unchanged (05-product section 6).
// A6b: hat-trick and Team of the Week cards; on every card, the Book on Futty
// QR (exactly https://futty.app) and nothing in Instagram's top and bottom
// 250 px.
import { render, screen } from '@testing-library/react-native';
import genMatrix from 'react-native-qrcode-svg/src/genMatrix';
import transformMatrixIntoPath from 'react-native-qrcode-svg/src/transformMatrixIntoPath';

import {
  BAND_TOP,
  CONTENT_BOTTOM,
  HatTrickCard,
  MotmCard,
  QR_SIZE,
  ResultCard,
  SAFE_BOTTOM,
  SAFE_TOP,
  TotwPlayerCard,
  TotwTeamCard,
} from '@/components/match/share-card';
import { colors } from '@/constants/futty-theme';
import { mockMatchPage, mockPagePlayer } from '@/lib/match/mock';
import {
  shareCardData,
  type HatTrickCardData,
  type ShareCardData,
  type TotwPlayerCardData,
  type TotwTeamCardData,
} from '@/lib/match/share-card';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

// The card's <Svg> and <Text> as plain views that keep the props they were
// drawn with, so the test reads the words, fills and places as the card set them.
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text, View } = jest.requireActual<typeof import('react-native')>('react-native');
  const actual = jest.requireActual<typeof import('react-native-svg')>('react-native-svg');
  return {
    ...actual,
    __esModule: true,
    default: (props: object) => React.createElement(View, props),
    Text: (props: object) => React.createElement(Text, props),
    G: (props: object) => React.createElement(View, props),
    Path: (props: object) => React.createElement(View, props),
    Rect: (props: object) => React.createElement(View, props),
  };
});

const booker = mockPagePlayer('p-booker').name!;
const nikos = mockPagePlayer('p-nikos').name!;

function data(overrides: Parameters<typeof mockMatchPage>[0] = {}): ShareCardData {
  return shareCardData(
    mockMatchPage({
      sides: [
        { side: 'a', label: 'Limassol Lions', teamId: 't1', score: 3 },
        { side: 'b', label: 'Nicosia Nomads', teamId: 't2', score: 1 },
      ],
      goals: [
        { side: 'a', scorer: mockPagePlayer('p-booker'), assist: null },
        { side: 'b', scorer: mockPagePlayer('p-nikos'), assist: null },
        { side: 'a', scorer: null, assist: null },
        { side: 'a', scorer: mockPagePlayer('p-booker'), assist: null },
      ],
      motm: [{ ...mockPagePlayer('p-booker'), votes: 4 }],
      ...overrides,
    }),
  )!;
}

const HAT_TRICK: HatTrickCardData = {
  matchId: 'm1',
  name: 'Kostas',
  goals: 3,
  a: { label: 'Limassol Lions', score: 4 },
  b: { label: 'Nicosia Nomads', score: 1 },
  venue: 'Nuevo Campo',
  venueId: 'v1',
  date: 'Sat 14 Nov · 19:00',
};

const TOTW_PLAYER: TotwPlayerCardData = { name: 'Nikos', format: '5-a-side', week: '16–22 Nov', area: 'Limassol', venueId: null };

// An 11-a-side team, the most lines a card holds. "Nikos" is an under-18:
// the server sends his first name only.
const TOTW_TEAM: TotwTeamCardData = {
  format: '11-a-side',
  week: '16–22 Nov',
  area: 'Limassol',
  venueId: null,
  rows: [
    ['Kostas Ioannou'],
    ['Chris Pappas', 'Andreas Georgiou', 'Stelios Michael', 'Marios Constantinou'],
    ['Panos Alepis', 'Dimitris Kyriakou', 'Anghelo George', 'Giorgos Christou'],
    ['Nikos', 'Savvas Antoniou'],
  ],
};

/** The card's text elements with this testID, as drawn (their own props, not the native ones). */
const lines = (id: string) => screen.queryAllByTestId(id);
const texts = (id: string) => lines(id).map((n) => n.props.children as string);
const text = (id: string) => texts(id)[0];

type Node = { props: Record<string, unknown>; children: (Node | string)[] | null };

/** Every text line drawn on the card: baseline y and font size. */
function drawnText(): { y: number; fontSize: number; fill: unknown; text: unknown }[] {
  const out: { y: number; fontSize: number; fill: unknown; text: unknown }[] = [];
  const walk = (n: Node | Node[] | string | null) => {
    if (!n || typeof n === 'string') return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (typeof n.props.y === 'number' && typeof n.props.fontSize === 'number') {
      out.push({ y: n.props.y, fontSize: n.props.fontSize, fill: n.props.fill, text: n.children?.[0] });
    }
    n.children?.forEach(walk);
  };
  walk(screen.toJSON() as unknown as Node);
  return out;
}

const VARIANTS = [
  ['result', 'result-card', () => <ResultCard data={data()} width={360} />],
  ['man of the match', 'motm-card', () => <MotmCard data={data()} width={360} />],
  ['hat-trick', 'hattrick-card', () => <HatTrickCard data={HAT_TRICK} width={360} />],
  ['Team of the Week player', 'totw-player-card', () => <TotwPlayerCard data={TOTW_PLAYER} width={360} />],
  ['Team of the Week team', 'totw-team-card', () => <TotwTeamCard data={TOTW_TEAM} width={360} />],
] as const;

describe.each(VARIANTS)('the %s card', (_name, testID, card) => {
  it('is story-shaped at any width', async () => {
    await render(card());
    expect(screen.getByTestId(testID).props).toMatchObject({ width: 360, height: 640, viewBox: '0 0 360 640' });
  });

  it('has the Book on Futty QR, encoding exactly https://futty.app', async () => {
    await render(card());
    expect(screen.getAllByTestId('share-card-qr')).toHaveLength(1);
    const expected = transformMatrixIntoPath(genMatrix('https://futty.app', 'M'), QR_SIZE);
    expect(screen.getByTestId('share-card-qr-path').props).toMatchObject({ d: expected.path, strokeWidth: expected.cellSize });
    expect(text('card-book')).toBe('Book on Futty');
    expect(text('card-site')).toBe('futty.app');
  });

  it("keeps everything out of Instagram's top and bottom 250 px", async () => {
    await render(card());
    const qr = screen.getByTestId('share-card-qr').props as { y: number };
    expect(qr.y).toBeGreaterThanOrEqual(SAFE_TOP);
    expect(qr.y + QR_SIZE).toBeLessThanOrEqual(SAFE_BOTTOM);
    const drawn = drawnText();
    expect(drawn.length).toBeGreaterThan(4);
    for (const line of drawn) {
      // The top of the glyphs (about a font size above the baseline) and the baseline.
      expect(line.y - line.fontSize).toBeGreaterThanOrEqual(SAFE_TOP);
      expect(line.y).toBeLessThanOrEqual(SAFE_BOTTOM);
    }
  });

  it('never lets its content into the QR band', async () => {
    await render(card());
    const band = new Set(['Book on Futty', 'futty.app']);
    const drawn = drawnText();
    for (const line of drawn.filter((l) => band.has(String(l.text)))) expect(line.y).toBeGreaterThan(BAND_TOP);
    for (const line of drawn.filter((l) => !band.has(String(l.text)))) expect(line.y).toBeLessThanOrEqual(CONTENT_BOTTOM);
  });

  it("shows the venue's @handle when it has one, and nothing otherwise", async () => {
    await render(card());
    expect(lines('card-instagram')).toEqual([]);
    const withHandle = { ...card(), props: { ...card().props, instagram: 'nuevocampo' } };
    await render(withHandle);
    expect(text('card-instagram')).toBe('@nuevocampo');
    expect(lines('card-instagram')[0].props.y).toBeLessThanOrEqual(SAFE_BOTTOM);
  });

  it('draws the wordmark in ink, not brand', async () => {
    await render(card());
    expect(text('card-wordmark')).toBe('Futty');
    expect(lines('card-wordmark')[0].props.fill).toBe(colors.ink);
  });
});

describe('ResultCard', () => {
  it("shows the server's score, sides, scorers, man of the match, venue and date unchanged", async () => {
    await render(<ResultCard data={data()} width={360} />);
    expect(text('card-when')).toBe('Sat 14 Nov · 19:00 · Nuevo Campo');
    expect(text('card-side-a')).toBe('Limassol Lions');
    expect(text('card-score')).toBe('3 : 1');
    expect(text('card-side-b')).toBe('Nicosia Nomads');
    expect(texts('card-scorer-a')).toEqual([booker, 'Own goal', booker]);
    expect(texts('card-scorer-b')).toEqual([nikos]);
    expect(text('card-motm')).toBe(booker);
  });

  it('has no man of the match line before the vote is decided, and no scorers when none were entered', async () => {
    await render(<ResultCard data={data({ motm: [], goals: [] })} width={360} />);
    expect(lines('card-motm')).toEqual([]);
    expect(lines('card-scorer-a')).toEqual([]);
    expect(screen.queryByText('Man of the match')).toBeNull();
  });

  it('keeps many scorers above the man of the match', async () => {
    const many = Array.from({ length: 12 }, () => ({ side: 'a' as const, scorer: mockPagePlayer('p-booker'), assist: null }));
    await render(<ResultCard data={data({ goals: many, sides: [{ side: 'a', label: 'A', teamId: null, score: 12 }, { side: 'b', label: 'B', teamId: null, score: 0 }] })} width={360} />);
    const last = lines('card-scorer-a').at(-1)!.props.y as number;
    expect(last).toBeLessThan(screen.getByText('Man of the match').props.y as number);
  });
});

describe('MotmCard', () => {
  it('shows every tied winner, the match, venue and date', async () => {
    await render(
      <MotmCard
        data={data({ motm: [{ ...mockPagePlayer('p-booker'), votes: 3 }, { ...mockPagePlayer('p-nikos'), votes: 3 }] })}
        width={360}
      />,
    );
    expect(texts('card-motm')).toEqual([booker, nikos]);
    expect(text('card-match')).toBe('Limassol Lions 3 : 1 Nicosia Nomads');
    expect(text('card-when')).toBe('Sat 14 Nov · 19:00 · Nuevo Campo');
  });
});

describe('HatTrickCard', () => {
  it("shows the scorer, the server's goal count, the score, both sides, venue and date", async () => {
    await render(<HatTrickCard data={HAT_TRICK} width={360} />);
    expect(screen.getByText('Hat-trick')).toBeTruthy();
    expect(text('card-player')).toBe('Kostas');
    expect(text('card-goals')).toBe('3 goals');
    expect(text('card-match')).toBe('Limassol Lions 4 : 1 Nicosia Nomads');
    expect(text('card-when')).toBe('Sat 14 Nov · 19:00 · Nuevo Campo');
  });
});

describe('TotwPlayerCard', () => {
  it('shows "I made Team of the Week", the name as the server sent it, format, week and area', async () => {
    await render(<TotwPlayerCard data={TOTW_PLAYER} width={360} />);
    expect(text('card-title')).toBe('I made Team of the Week');
    expect(text('card-player')).toBe('Nikos');
    expect(text('card-format')).toBe('5-a-side');
    expect(text('card-when')).toBe('16–22 Nov · Limassol');
  });

  it('draws green only on the night panel', async () => {
    await render(<TotwPlayerCard data={TOTW_PLAYER} width={360} />);
    expect(lines('card-title')[0].props.fill).toBe(colors.green);
    const others = drawnText().filter((l) => l.text !== 'I made Team of the Week');
    expect(others.every((l) => l.fill !== colors.green)).toBe(true);
  });
});

describe('TotwTeamCard', () => {
  it("shows the title, format, week, area and every player's name, two to a line", async () => {
    await render(<TotwTeamCard data={TOTW_TEAM} width={360} />);
    expect(text('card-title')).toBe('Team of the Week');
    expect(text('card-format')).toBe('11-a-side');
    expect(text('card-when')).toBe('16–22 Nov · Limassol');
    expect(texts('card-team-line')).toEqual([
      'Kostas Ioannou',
      'Chris Pappas  ·  Andreas Georgiou',
      'Stelios Michael  ·  Marios Constantinou',
      'Panos Alepis  ·  Dimitris Kyriakou',
      'Anghelo George  ·  Giorgos Christou',
      'Nikos  ·  Savvas Antoniou',
    ]);
  });
});
