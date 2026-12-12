// G3: Grid. Rows 3 clubs, columns 3 nations (or a position); tap an empty
// square, pick a footballer who fits both; each footballer once. The server
// checks every guess; a miss costs a life. Finished: the result, and an
// answer for each empty square.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import GridScreen from '@/app/games/grid';
import type { Footballer } from '@/lib/dream-teams';
import type { GamePlay, GridState } from '@/lib/games';

let mockState: Record<string, unknown>;
let mockGameId: string | null = null;
const mockStart = jest.fn();
const mockGuessSquare = jest.fn();
const mockReload = jest.fn();
let mockPicked: Footballer | null = null;

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: { Screen: ({ options }: { options: { title: string } }) => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return <Text testID="screen-title">{options.title}</Text>;
  } },
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/use-games', () => ({
  useGamePlay: (gameId: string) => {
    mockGameId = gameId;
    return { ...mockState, gameId, reload: mockReload, start: mockStart, guessSquare: mockGuessSquare };
  },
}));
jest.mock('@/components/dream-team/footballer-search-sheet', () => ({
  FootballerSearchSheet: ({
    visible,
    title,
    inTeam,
    onPick,
  }: {
    visible: boolean;
    title?: string;
    inTeam: string[];
    onPick: (f: Footballer) => void;
  }) => {
    const { Pressable, Text } = jest.requireActual<typeof import('react-native')>('react-native');
    if (!visible) return null;
    return (
      <Pressable testID="mock-sheet" accessibilityLabel={`${title} | ${inTeam.join(',')}`} onPress={() => mockPicked && onPick(mockPicked)}>
        <Text>pick</Text>
      </Pressable>
    );
  },
}));

const footballer = (id: string, name: string): Footballer => ({
  id,
  name,
  nationality: 'Spain',
  position: 'MID',
  birthYear: 1980,
  activeFrom: 1998,
  activeTo: 2019,
  shirtColours: ['#AA151B'],
});

const board = (over: Partial<GridState> = {}): GridState => ({
  rows: [
    { kind: 'club', id: 'Q1', name: 'Alpha FC' },
    { kind: 'club', id: 'Q2', name: 'Beta FC' },
    { kind: 'club', id: 'Q3', name: 'Gamma FC' },
  ],
  cols: [
    { kind: 'nation', id: 'Q29', name: 'Spain' },
    { kind: 'nation', id: 'Q142', name: 'France' },
    { kind: 'position', id: 'GK', name: 'Goalkeeper' },
  ],
  cells: Array.from({ length: 9 }, () => null),
  filled: 0,
  solutions: null,
  ...over,
});

const play = (over: Partial<GamePlay> = {}): GamePlay => ({
  gameId: 'grid',
  day: '2026-12-21',
  status: 'playing',
  clues: [],
  cluesShown: 1,
  cluesTotal: 0,
  guesses: [],
  unlimitedLives: false,
  livesPerDay: 3,
  livesLeft: 3,
  answer: null,
  grid: board(),
  quiz: null,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(router.canGoBack).mockReturnValue(true);
  mockPicked = null;
  mockGameId = null;
  mockState = { status: 'ready', play: play(), busy: false, actionError: null };
});

describe('Grid', () => {
  it('plays today’s Grid, titled Grid', async () => {
    await render(<GridScreen />);
    expect(mockGameId).toBe('grid');
    expect(screen.getByTestId('screen-title').props.children).toBe('Grid');
    expect(screen.getByTestId('grid-screen')).toBeTruthy();
  });

  it('shows a skeleton while loading, and starts a game not started yet', async () => {
    mockState = { status: 'loading', busy: false, actionError: null };
    await render(<GridScreen />);
    expect(screen.getByTestId('grid-skeleton')).toBeTruthy();
    expect(mockStart).not.toHaveBeenCalled();

    mockState = { status: 'ready', play: null, busy: false, actionError: null };
    await render(<GridScreen />);
    expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it('a load error: one line and Try again', async () => {
    mockState = { status: 'error', message: 'No game today. Try again later.', busy: false, actionError: null };
    await render(<GridScreen />);
    expect(screen.getByText('No game today. Try again later.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('shows the rows, the columns (a flag, a position short), your lives and how many are filled', async () => {
    await render(<GridScreen />);
    expect(screen.getByTestId('grid-row-0')).toHaveTextContent(/Alpha FC/);
    expect(screen.getByTestId('grid-row-2')).toHaveTextContent(/Gamma FC/);
    // Futty Games v2: a nation is its flag (named for VoiceOver), a position a short label.
    expect(within(screen.getByTestId('grid-col-1')).getByLabelText('France')).toBeTruthy();
    // Android re-check (12 December): the short form stays in the circle, the
    // category is written out under it, and a flag gets its country name.
    expect(screen.getByTestId('grid-col-2')).toHaveTextContent('GKGoalkeeper');
    expect(screen.getByTestId('grid-col-2-name')).toHaveTextContent('Goalkeeper');
    expect(screen.getByTestId('grid-col-1-name')).toHaveTextContent('France');
    expect(screen.getByTestId('grid-col-2').props.accessibilityLabel).toBe('Goalkeeper');
    expect(screen.getByTestId('grid-lives')).toBeTruthy();
    expect(screen.getByTestId('grid-count')).toHaveTextContent('0 of 9');
    for (let i = 0; i < 9; i += 1) expect(screen.getByTestId(`grid-square-${i}`)).toBeTruthy();
    expect(screen.getByTestId('grid-square-5').props.accessibilityLabel).toBe('Beta FC, Goalkeeper, empty');
    // The squares are the action: no Guess bar, no Go to games while playing.
    expect(screen.queryByTestId('grid-done')).toBeNull();
  });

  it('tap an empty square: the search names it; a pick is sent for that square', async () => {
    mockPicked = footballer('Q11', 'Sample Player');
    mockState = { status: 'ready', play: play({ guesses: [footballer('Q9', 'Wrong One')] }), busy: false, actionError: null };
    await render(<GridScreen />);
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('grid-square-4'));
    // Android re-check (12 December): only names on the board are tagged
    // Guessed; a wrong guess may still fit another square (my call).
    expect(screen.getByTestId('mock-sheet').props.accessibilityLabel).toBe('Beta FC × France | ');
    await fireEvent.press(screen.getByTestId('mock-sheet'));
    expect(mockGuessSquare).toHaveBeenCalledWith(4, 'Q11');
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
  });

  it('a filled square shows its footballer and can’t be tapped; misses are listed', async () => {
    const cells = board().cells.slice();
    cells[0] = footballer('Q11', 'Sample Player');
    mockState = {
      status: 'ready',
      play: play({
        grid: board({ cells, filled: 1 }),
        guesses: [footballer('Q9', 'Wrong One'), footballer('Q11', 'Sample Player')],
        livesLeft: 2,
      }),
      busy: false,
      actionError: null,
    };
    await render(<GridScreen />);
    expect(screen.getByTestId('grid-square-0')).toHaveTextContent('Sample Player');
    expect(screen.getByTestId('grid-square-0').props.accessibilityLabel).toBe('Alpha FC, Spain, Sample Player');
    expect(screen.getByTestId('grid-count')).toHaveTextContent('1 of 9');
    await fireEvent.press(screen.getByTestId('grid-square-0'));
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
    expect(screen.getAllByTestId('grid-wrong-row')).toHaveLength(1);
    expect(screen.getByTestId('grid-wrong')).toHaveTextContent(/Wrong One/);
  });

  it('a refused guess shows its line', async () => {
    mockState = { status: 'ready', play: play(), busy: false, actionError: 'That square is filled. Pick another.' };
    await render(<GridScreen />);
    expect(screen.getByText('That square is filled. Pick another.')).toBeTruthy();
  });

  it('squares wait while a guess is being checked', async () => {
    mockState = { status: 'ready', play: play(), busy: true, actionError: null };
    await render(<GridScreen />);
    await fireEvent.press(screen.getByTestId('grid-square-1'));
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
  });

  it('won: Full grid, then Go to games', async () => {
    const cells = Array.from({ length: 9 }, (_, i) => footballer(`Q${i + 20}`, `Player ${i}`));
    mockState = { status: 'ready', play: play({ status: 'won', grid: board({ cells, filled: 9, solutions: Array(9).fill(null) }) }), busy: false, actionError: null };
    await render(<GridScreen />);
    expect(screen.getByTestId('grid-result')).toHaveTextContent(/Full grid/);
    expect(screen.getByTestId('grid-result')).toHaveTextContent(/9 of 9/);
    expect(screen.queryByTestId('grid-lives')).toBeNull();
    await fireEvent.press(screen.getByTestId('grid-done'));
    // Bug hunt 12 Dec (bug 19): back to the games hub, never Home.
    expect(router.dismissTo).toHaveBeenCalledWith('/games');
  });

  it('lost: Out of lives, and each empty square shows an answer', async () => {
    const cells = board().cells.slice();
    cells[4] = footballer('Q11', 'Sample Player');
    const solutions = cells.map((c, i) => (c ? null : footballer(`Q${i + 40}`, `Answer ${i}`)));
    mockState = {
      status: 'ready',
      play: play({ status: 'lost', livesLeft: 0, grid: board({ cells, filled: 1, solutions }) }),
      busy: false,
      actionError: null,
    };
    jest.mocked(router.canGoBack).mockReturnValue(false);
    await render(<GridScreen />);
    expect(screen.getByTestId('grid-result')).toHaveTextContent(/Out of lives/);
    expect(screen.getByTestId('grid-result')).toHaveTextContent(/1 of 9/);
    expect(screen.getByTestId('grid-square-4')).toHaveTextContent('Sample Player');
    expect(screen.getByTestId('grid-square-0')).toHaveTextContent('Answer 0');
    expect(screen.getByTestId('grid-square-0').props.accessibilityLabel).toBe('Alpha FC, Spain, empty, Answer 0');
    await fireEvent.press(screen.getByTestId('grid-square-0'));
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('grid-done'));
    expect(router.dismissTo).toHaveBeenCalledWith('/games');
  });

  it('Premium Plus: unlimited lives in words', async () => {
    mockState = { status: 'ready', play: play({ unlimitedLives: true, livesLeft: null }), busy: false, actionError: null };
    await render(<GridScreen />);
    expect(screen.getByTestId('grid-lives')).toHaveTextContent('Unlimited lives');
  });
});

// Futty Games v2 (decided by Panos, 30 November 2026), SofaScore-style.
describe('Grid: badges and flags', () => {
  const v2 = (over: Partial<GridState> = {}) =>
    board({
      rows: [
        { kind: 'club', id: 'Q8682', name: 'Real Madrid Club de Fútbol', shortName: 'Real Madrid', colours: ['#FFFFFF', '#00529F'] },
        { kind: 'club', id: 'Q7156', name: 'FC Barcelona', shortName: 'Barcelona', colours: [] },
        { kind: 'club', id: 'Q3', name: 'Gamma FC' },
      ],
      cols: [
        { kind: 'nation', id: 'Q155', name: 'Brazil', code: 'BR' },
        { kind: 'nation', id: 'Q21', name: 'England', code: 'GB-ENG' },
        { kind: 'position', id: 'MID', name: 'Midfielder' },
      ],
      ...over,
    });

  it('a club: its badge with the short name under it, never the full name', async () => {
    mockState = { status: 'ready', play: play({ grid: v2() }), busy: false, actionError: null };
    await render(<GridScreen />);
    expect(screen.getByTestId('grid-row-0-badge')).toBeTruthy();
    expect(screen.getByTestId('grid-row-0')).toHaveTextContent(/Real Madrid/);
    expect(screen.queryByText('Real Madrid Club de Fútbol')).toBeNull();
    expect(screen.getByTestId('grid-row-0').props.accessibilityLabel).toBe('Real Madrid');
  });

  it('a nation: its flag filling the space; a position: short', async () => {
    mockState = { status: 'ready', play: play({ grid: v2() }), busy: false, actionError: null };
    await render(<GridScreen />);
    expect(screen.getByTestId('grid-col-0-flag')).toBeTruthy();
    expect(screen.getByTestId('grid-col-1-flag')).toBeTruthy();
    expect(screen.getByTestId('grid-col-2')).toHaveTextContent('MIDMidfielder');
    expect(screen.getByTestId('grid-col-0-name')).toHaveTextContent('Brazil');
    expect(screen.getByTestId('grid-col-1-name')).toHaveTextContent('England');
    expect(screen.getByTestId('grid-square-1').props.accessibilityLabel).toBe('Real Madrid, England, empty');
  });

  it('a filled square: the flag and the display name; the search is titled with short names', async () => {
    const cells = v2().cells.slice();
    cells[0] = { ...footballer('Q1', 'Ronaldo'), displayName: 'Ronaldo (Brazil)', countryCode: 'BR', nationality: 'Brazil' };
    mockState = { status: 'ready', play: play({ grid: v2({ cells, filled: 1 }) }), busy: false, actionError: null };
    await render(<GridScreen />);
    expect(screen.getByTestId('grid-square-0')).toHaveTextContent(/Ronaldo \(Brazil\)/);
    expect(within(screen.getByTestId('grid-square-0')).getByLabelText('Brazil')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('grid-square-4'));
    expect(screen.getByTestId('mock-sheet').props.accessibilityLabel).toMatch(/^Barcelona × England/);
  });

  it('wrong guesses: a card each with a red cross, the flag and the name', async () => {
    const miss = { ...footballer('Q9', 'Wrong One'), countryCode: 'FR', nationality: 'France' };
    mockState = { status: 'ready', play: play({ guesses: [miss] }), busy: false, actionError: null };
    await render(<GridScreen />);
    const card = within(screen.getByTestId('grid-wrong-row'));
    expect(card.getByLabelText('Wrong')).toBeTruthy();
    expect(card.getByLabelText('France')).toBeTruthy();
    expect(card.getByText('Wrong One')).toBeTruthy();
  });

  it('no nationality: no flag and no placeholder in a square or a wrong guess; nor for a shown answer', async () => {
    const none = (id: string, name: string) => ({ ...footballer(id, name), countryCode: null, nationality: null });
    const cells = v2().cells.slice();
    cells[0] = none('Q1', 'Filled');
    const solutions = v2().cells.slice();
    solutions[1] = none('Q2', 'Answer');
    solutions[2] = { ...footballer('Q4', 'Flagged'), countryCode: 'BR', nationality: 'Brazil' };
    mockState = {
      status: 'ready',
      play: play({ status: 'lost', guesses: [none('Q3', 'Miss')], grid: v2({ cells, solutions, filled: 1 }) }),
      busy: false,
      actionError: null,
    };
    await render(<GridScreen />);
    expect(screen.getByText('Filled')).toBeTruthy();
    expect(screen.getByText('Miss')).toBeTruthy();
    expect(screen.queryByLabelText('Unknown country')).toBeNull();
    expect(within(screen.getByTestId('grid-square-2')).getByLabelText('Brazil')).toBeTruthy();
  });
});

// Futty Redesign 2, 3b (Panos, 3 December).
describe('Grid: one player', () => {
  it('no X or O, no turn bar; lives and filled in the hero', async () => {
    const cells = board().cells.slice();
    cells[0] = footballer('Q11', 'Sample Player');
    mockState = { status: 'ready', play: play({ livesLeft: 2, grid: board({ cells, filled: 1 }) }), busy: false, actionError: null };
    await render(<GridScreen />);
    const hero = within(screen.getByTestId('game-hero'));
    expect(hero.getByLabelText('2 of 3 lives')).toBeTruthy();
    expect(hero.getByText('1 of 9')).toBeTruthy();
    expect(screen.queryByTestId('duo-bar')).toBeNull();
    expect(screen.queryByTestId(/^grid-mark-/)).toBeNull();
  });
});
