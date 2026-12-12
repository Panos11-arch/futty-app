// PR 349 (Panos, 3 December): the Futty Games at the largest text size. Jest
// has no layout engine, so these check the layout that is chosen, not the fit.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';

import { FuttyGamesSection } from '@/components/home/futty-games-section';
import { flatStyle } from '@/components/ui/test-utils';
import { typeSpec } from '@/constants/futty-theme';
import type { Clue, GameSummary } from '@/lib/games';

import FuttyGamesScreen from '@/app/games';
import { CareerList } from './career-list';
import { DuoCard } from './duo-card';
import { GameActionBar } from './game-action-bar';
import { GameCard } from './game-card';
import { GameScreen } from './game-screen';

let mockFontScale = 1;
let mockWidth = 375;
let mockGame: Record<string, unknown> = {};
let mockHub: Record<string, unknown> = {};
const mockPush = jest.fn();

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: mockWidth, height: 812, scale: 3, fontScale: mockFontScale }),
}));
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), canGoBack: () => true, back: jest.fn() },
  Stack: { Screen: () => null },
  useFocusEffect: jest.fn(),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/use-games', () => ({ useGamesHub: () => mockHub, useGamePlay: () => mockGame }));
jest.mock('@/components/games/use-streak', () => ({ useStreak: () => null }));
jest.mock('@/components/ads/ad-banner', () => ({ AdBanner: () => null }));
jest.mock('@/lib/ads', () => ({ useAdsLive: () => false }));
jest.mock('@/components/games/leaderboard-card', () => ({ LeaderboardCard: () => null }));
jest.mock('@/components/friends/profile-sheet', () => ({ ProfileSheetHost: ({ children }: { children: import('react').ReactNode }) => children }));
jest.mock('@/components/dream-team/footballer-search-sheet', () => ({ FootballerSearchSheet: () => null }));
jest.mock('@/components/games/watch-card', () => ({ WatchCard: () => null }));

/** 200% two ways: our slider, and the phone's own text size. */
const LARGEST = [
  ['the slider', 2, 1],
  ['the phone', 1, 2],
] as const;

async function show(ui: ReactElement, slider = 1, phone = 1) {
  mockFontScale = phone;
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(
    <TestThemeProvider settings={{ textScale: slider }} system={{ fontScale: phone }}>
      {ui}
    </TestThemeProvider>,
  );
}

/** A font size as the phone draws it. */
const drawn = (el: { props: { style?: unknown; maxFontSizeMultiplier?: number } }, phone: number) =>
  Number(flatStyle(el).fontSize) * Math.min(phone, el.props.maxFontSizeMultiplier ?? phone);

function uncut(el: { props: Record<string, unknown> }) {
  expect(el.props.numberOfLines).toBeUndefined();
  expect(el.props.ellipsizeMode).toBeUndefined();
}

/** The rendered tree with each style flattened, to compare props and layout. */
function tree(): unknown {
  const walk = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(walk);
    if (!n || typeof n !== 'object') return n;
    const { type, props, children } = n as { type: string; props: Record<string, unknown>; children: unknown };
    const { style, ...rest } = props;
    return { type, props: { ...rest, style: StyleSheet.flatten(style as never) ?? {} }, children: walk(children) };
  };
  return walk(screen.toJSON());
}

const club = (name: string): Clue => ({ kind: 'club', value: { clubId: name, name, from: 1998, to: 2003 } }) as never;
const game = (over: Partial<GameSummary> = {}): GameSummary =>
  ({
    id: 'guess_player',
    title: 'Guess the player',
    subtitle: 'Five clues, one footballer',
    available: true,
    status: 'play',
    livesLeft: 3,
    ...over,
  }) as GameSummary;
const card = (over: Partial<GameSummary> = {}, onOpen = jest.fn(), adsLive = true) => (
  <GameCard game={game(over)} livesPerDay={3} adsLive={adsLive} onOpen={onOpen} />
);

beforeEach(() => {
  jest.clearAllMocks();
  mockFontScale = 1;
  mockWidth = 375;
  mockHub = {
    status: 'ready',
    reload: jest.fn(),
    yesterday: [],
    today: {
      day: '2026-12-10',
      resetsAt: '2026-12-10T22:00:00+00:00',
      livesPerDay: 3,
      unlimitedLives: false,
      streak: 0,
      playedToday: false,
      games: [game(), game({ id: 'quiz', title: 'Quiz', subtitle: 'Ten questions, four options', status: 'won' })],
    },
  };
});

// Recorded from the code before this change.
describe('at 100% nothing changes', () => {
  it.each([
    ['play', card()],
    ['continue', card({ status: 'playing', livesLeft: 1 })],
    ['done', card({ status: 'won' })],
    ['watch', card({ status: 'lost', held: true, livesLeft: 0 } as never)],
    ['unlimited lives', card({ livesLeft: null })],
    ['career rows', <CareerList key="c" clues={[club('Middlesbrough'), club('Second Club FC')]} />],
    ['duo card', <DuoCard key="d" testID="games-duo" />],
  ])('%s: the same props and layout', async (_name, ui) => {
    await show(ui);
    expect(tree()).toMatchSnapshot();
  });
});

// Android bug hunt 12 Dec (bug 19): at 100% the hub and Home cut the titles
// («Μάντεψε το όν…», «Δέκα ερωτήσεις, τέσσερις επιλο…»). They wrap between
// words now, at every size.
describe('at 100% a title and its line wrap, never cut', () => {
  it('the long Greek quiz line and game title are whole', async () => {
    await show(card({ id: 'quiz', title: 'Quiz', subtitle: 'Ten questions, four choices' }));
    // The card reads "<title>, <line>, <state>": both words are drawn whole.
    const [title, line] = String(screen.getByTestId('games-card-quiz').props.accessibilityLabel).split(', ');
    uncut(screen.getByText(title));
    uncut(screen.getByText(new RegExp(`^${line}`)));
  });
});

describe.each(LARGEST)('200%% from %s', (_name, slider, phone) => {
  it('Career path: the years under the club name, never cut', async () => {
    await show(<CareerList clues={[club('Real Sample'), club('Middlesbrough')]} />, slider, phone);
    for (const n of [1, 2]) {
      const row = screen.getByTestId(`career-club-${n}`);
      const text = within(row).getByTestId(`career-text-${n}`);
      expect(flatStyle(text).flexDirection).toBeUndefined();
      expect(within(text).getByTestId(`career-years-${n}`)).toBeTruthy();
      uncut(within(text).getByText(n === 1 ? 'Real Sample' : 'Middlesbrough'));
      expect(flatStyle(screen.getByTestId(`career-badge-${n}`))).toMatchObject({ width: 44, height: 44 });
    }
    expect(screen.getByLabelText('Club 1: Real Sample, 1998–2003')).toBeTruthy();
    expect(screen.getByLabelText('Club 2: Middlesbrough, 1998–2003')).toBeTruthy();
  });

  it('only a word too long for its line shrinks, not a long name of short words', async () => {
    await show(<CareerList clues={[club('Real Club of Sample Town'), club('Middlesbrough')]} />, slider, phone);
    const full = 2 * typeSpec.headline.size;
    expect(drawn(screen.getByText('Real Club of Sample Town'), phone)).toBeCloseTo(full);
    const small = drawn(screen.getByText('Middlesbrough'), phone);
    expect(small).toBeLessThan(full);
    expect(small).toBeGreaterThan(full * 0.8);
  });

  it('on a narrow phone, a pair kept together never shrinks a name', async () => {
    mockWidth = 320;
    await show(<CareerList clues={[club('Sample City FC1')]} />, slider, phone);
    expect(drawn(screen.getByText('Sample City FC1'), phone)).toBeCloseTo(2 * typeSpec.headline.size);
  });

  it.each(['Next clue', 'Next club'])('"%s" is Next, with the full words for VoiceOver', async (label) => {
    const next = jest.fn();
    mockGame = {
      status: 'ready',
      busy: false,
      actionError: null,
      showNextClue: next,
      start: jest.fn(),
      play: {
        gameId: 'career_path',
        day: '2026-12-10',
        status: 'playing',
        clues: [club('First')],
        cluesShown: 1,
        cluesTotal: 9,
        guesses: [],
        unlimitedLives: false,
        livesPerDay: 3,
        livesLeft: 3,
        answer: null,
      },
    };
    const ids = new Proxy({}, { get: (_t, k) => String(k) }) as never;
    await show(<GameScreen gameId="career_path" title="t" nextLabel={label} ids={ids} renderClues={() => null} />, slider, phone);
    const button = screen.getByTestId('nextTestID');
    expect(within(button).getByText('Next')).toBeTruthy();
    expect(within(button).queryByTestId('icon-plus')).toBeNull();
    expect(button.props.accessibilityLabel).toBe(label);
    expect(screen.getByTestId('searchTestID').props.accessibilityLabel).toBe('Guess');
    expect(flatStyle(screen.getByTestId('game-action-bar')).flexDirection).toBe('row');
    await fireEvent.press(button);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Play', { status: 'play' }, 'games-play-guess_player'],
    ['Continue', { status: 'playing' }, 'games-play-guess_player'],
    ['Done', { status: 'won' }, 'games-done-guess_player'],
    ['Watch', { status: 'lost', held: true }, 'games-watch-guess_player'],
  ])('a game’s title and subtitle wrap; %s is below them', async (state, over, id) => {
    const open = jest.fn();
    await show(card(over as never, open), slider, phone);
    uncut(screen.getByText('Guess the player'));
    uncut(screen.getByText('Five clues, one footballer'));
    expect(within(screen.getByTestId('games-below-guess_player')).getByTestId(id)).toBeTruthy();
    const top = within(screen.getByTestId('games-top-guess_player'));
    expect(top.queryByTestId(id)).toBeNull();
    expect(top.getByText('Guess the player')).toBeTruthy();
    expect(screen.queryByTestId('games-lives-guess_player') === null).toBe(state === 'Done');
    const whole = screen.getByTestId('games-card-guess_player');
    expect(whole.props.accessibilityLabel).toBe(`Guess the player, Five clues, one footballer, ${state}`);
    await fireEvent.press(whole);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('the circle’s mark keeps its size, in a game’s card and the Grid for two’s', async () => {
    await show(<>{card({ id: 'career_path' })}<DuoCard testID="games-duo" /></>, slider, phone);
    for (const mark of ['CP', 'XO']) expect(drawn(screen.getByText(mark), phone)).toBeCloseTo(typeSpec.title.size);
    uncut(screen.getByText('Grid for two'));
    expect(flatStyle(screen.getByTestId('games-duo-friend').parent!).flexWrap).toBe('wrap');
    for (const mode of ['friend', 'bot']) await fireEvent.press(screen.getByTestId(`games-duo-${mode}`));
    expect(mockPush).toHaveBeenCalledTimes(2);
  });

  it('Home and the hub both use the large layout', async () => {
    const view = await show(<FuttyGamesSection refreshSignal={0} />, slider, phone);
    expect(screen.getByTestId('games-below-guess_player')).toBeTruthy();
    expect(screen.getByTestId('games-below-quiz')).toBeTruthy();
    await view.unmount();
    await show(<FuttyGamesScreen />, slider, phone);
    expect(screen.getByTestId('games-below-guess_player')).toBeTruthy();
    expect(screen.getByTestId('games-below-quiz')).toBeTruthy();
  });
});

describe('the action bar', () => {
  const bar = (
    <GameActionBar
      secondary={{ label: 'Next clue', shortLabel: 'Next', icon: 'plus', onPress: jest.fn(), testID: 'n' }}
      primary={{ label: 'Guess', onPress: jest.fn(), loading: true, testID: 'g' }}
    />
  );
  const flex = () => ['n', 'g'].map((id) => flatStyle(screen.getByTestId(id).parent!).flex);

  it('100%: the full words, the icon and equal pills', async () => {
    await show(bar);
    expect(screen.getByText('Next clue')).toBeTruthy();
    expect(screen.getByTestId('icon-plus')).toBeTruthy();
    expect(flex()).toEqual([1, 1]);
  });

  it('a little larger: the full words on a wider pill', async () => {
    await show(bar, 1.1);
    expect(screen.getByText('Next clue')).toBeTruthy();
    expect(flex()).toEqual([1.5, 1]);
  });

  it('large: fixed shares, so the spinner never moves them', async () => {
    await show(bar, 2);
    expect(flex()).toEqual([1, 1.2]);
  });
});

it('a little larger than 100%: one row, but nothing cut', async () => {
  await show(card(), 1.1);
  uncut(screen.getByText('Guess the player'));
  expect(screen.queryByTestId('games-below-guess_player')).toBeNull();
});

// Android re-check (Panos, 12 December): each Grid column header writes its
// category out under the circle (a nation's name, a position in full); the
// circle keeps its short form. At 100% and 200%, light and dark, the words
// wrap between words and are never cut.
describe('the Grid headers write the category out', () => {
  const grid = {
    rows: [
      { kind: 'club', id: 'Q1', name: 'Tottenham Hotspur Football Club', shortName: 'Tottenham Hotspur' },
      { kind: 'club', id: 'Q2', name: 'Beta FC' },
      { kind: 'club', id: 'Q3', name: 'Gamma FC' },
    ],
    cols: [
      { kind: 'nation', id: 'Q1008', name: "Côte d'Ivoire", code: 'CI' },
      { kind: 'nation', id: 'Q29', name: 'Spain', code: 'ES' },
      { kind: 'position', id: 'GK', name: 'Goalkeeper' },
    ],
    cells: Array(9).fill(null),
    filled: 0,
    solutions: null,
  } as never;

  it.each([
    ['100%, light', 1, 1, 'light'],
    ['200% from the slider, dark', 2, 1, 'dark'],
    ['200% from the phone, light', 1, 2, 'light'],
  ] as const)('%s', async (_name, slider, phone, colorScheme) => {
    const { GridBoard } = jest.requireActual<typeof import('./grid-board')>('./grid-board');
    mockFontScale = phone;
    const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
    await render(
      <TestThemeProvider settings={{ textScale: slider }} system={{ fontScale: phone, colorScheme }}>
        <GridBoard grid={grid} playing busy={false} onSquare={jest.fn()} />
      </TestThemeProvider>,
    );
    expect(screen.getByTestId('grid-col-0-name')).toHaveTextContent(/Ivoire/);
    expect(screen.getByTestId('grid-col-1-name')).toHaveTextContent('Spain');
    expect(screen.getByTestId('grid-col-2-name')).toHaveTextContent('Goalkeeper');
    expect(screen.getByTestId('grid-row-0-name')).toHaveTextContent('Tottenham Hotspur');
    for (const id of ['grid-col-0-name', 'grid-col-1-name', 'grid-col-2-name', 'grid-row-0-name']) {
      uncut(screen.getByTestId(id));
      expect(screen.getByTestId(id).props.adjustsFontSizeToFit).toBeUndefined();
    }
    // The full words for VoiceOver.
    expect(screen.getByTestId('grid-col-2').props.accessibilityLabel).toBe('Goalkeeper');
    expect(screen.getByTestId('grid-col-0').props.accessibilityLabel).toMatch(/Ivoire/);
  });
});
