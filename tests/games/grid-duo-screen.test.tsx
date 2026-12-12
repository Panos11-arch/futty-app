// Futty Games v2: the Grid for two (decided by Panos, 30 November 2026).
// "Play a friend" on one phone and "Play the bot". The server makes the
// board and checks each answer (mocked here at supabase.rpc, so the rules
// in lib/games-duo.ts and the turns in lib/use-grid-duo.ts run for real).
// Turns, the 20-second timer, a win, a draw, the bot, and nothing counted on
// the daily leaderboard.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import GridDuoScreen from '@/app/games/grid-duo';
import type { Footballer } from '@/lib/dream-teams';
import { supabase } from '@/lib/supabase';

let mockParams: Record<string, string> = { mode: 'friend' };
let mockPicked: Footballer | null = null;

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: () => mockParams,
  Stack: {
    Screen: ({ options }: { options: { title: string } }) => {
      const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
      return <Text testID="screen-title">{options.title}</Text>;
    },
  },
}));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/components/dream-team/footballer-search-sheet', () => ({
  FootballerSearchSheet: ({ visible, title, onPick }: { visible: boolean; title?: string; onPick: (f: Footballer) => void }) => {
    const { Pressable, Text } = jest.requireActual<typeof import('react-native')>('react-native');
    if (!visible) return null;
    return (
      <Pressable testID="mock-sheet" accessibilityLabel={title} onPress={() => mockPicked && onPick(mockPicked)}>
        <Text>pick</Text>
      </Pressable>
    );
  },
}));

// The first render loads the whole screen (the board, the sheet): slow on a cold run.
jest.setTimeout(30_000);

const rpc = supabase.rpc as jest.Mock;

const footballer = (id: string, name: string): Footballer => ({
  id,
  name,
  displayName: name,
  nationality: 'Spain',
  countryCode: 'ES',
  position: 'MID',
  birthYear: 1980,
  activeFrom: 1998,
  activeTo: 2019,
  shirtColours: [],
});

type Cells = (Footballer | null)[];
const empty = (): Cells => Array.from({ length: 9 }, () => null);
const game = (cells: Cells = empty(), marks: ('x' | 'o' | null)[] = Array.from({ length: 9 }, () => null)) => ({
  gameId: 'g1',
  mode: mockParams.mode,
  level: mockParams.mode === 'bot' ? 'advanced' : null,
  rows: [
    { kind: 'club', id: 'Q1', name: 'Real Madrid Club de Fútbol', shortName: 'Real Madrid', colours: [] },
    { kind: 'club', id: 'Q2', name: 'FC Barcelona', shortName: 'Barcelona', colours: [] },
    { kind: 'club', id: 'Q3', name: 'Juventus FC', shortName: 'Juventus', colours: [] },
  ],
  cols: [
    { kind: 'nation', id: 'Q155', name: 'Brazil', code: 'BR' },
    { kind: 'nation', id: 'Q142', name: 'France', code: 'FR' },
    { kind: 'nation', id: 'Q21', name: 'England', code: 'GB-ENG' },
  ],
  cells,
  marks,
});

// The server's board as the answers fill it.
let cells: Cells;
let marks: ('x' | 'o' | null)[];
/** What grid_duo_answer says next: right, wrong or used. */
let verdict: 'right' | 'wrong' | 'used';

function serve() {
  rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'grid_duo_start') {
      cells = empty();
      marks = Array.from({ length: 9 }, () => null);
      return { data: game(), error: null };
    }
    if (fn === 'grid_duo_answer') {
      const f = mockPicked!;
      // Android re-check (12 December): a name on the board is refused.
      if (verdict === 'used') return { data: null, error: { message: 'name_on_board' } };
      if (verdict === 'right') {
        cells[args.p_square as number] = f;
        marks[args.p_square as number] = args.p_mark as 'x' | 'o';
      }
      return {
        data: { right: verdict === 'right', reason: verdict === 'right' ? null : verdict, footballer: f, game: game([...cells], [...marks]) },
        error: null,
      };
    }
    if (fn === 'grid_duo_bot_answer') {
      const f = footballer('Q900', 'Bot Pick');
      cells[args.p_square as number] = f;
      marks[args.p_square as number] = args.p_mark as 'x' | 'o';
      return { data: { footballer: f, game: game([...cells], [...marks]) }, error: null };
    }
    return { data: null, error: { message: `unexpected ${fn}` } };
  });
}

async function startGame({ mark = 'x', level }: { mark?: 'x' | 'o'; level?: string } = {}) {
  await render(<GridDuoScreen />);
  if (level) await fireEvent.press(screen.getByTestId(`duo-level-${level}`));
  await fireEvent.press(screen.getByTestId(`duo-mark-${mark}`));
  await fireEvent.press(screen.getByTestId('duo-start'));
}

/** The player whose turn it is answers square `sq` with `name`. */
async function answer(sq: number, name: string, result: typeof verdict = 'right') {
  verdict = result;
  mockPicked = footballer(`Q-${name}`, name);
  await fireEvent.press(screen.getByTestId(`grid-square-${sq}`));
  await fireEvent.press(screen.getByTestId('mock-sheet'));
}

async function seconds(n: number) {
  for (let i = 0; i < n; i++) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockParams = { mode: 'friend' };
  mockPicked = null;
  verdict = 'right';
  serve();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('Grid for two: play a friend', () => {
  it('first the mark: Player 1 picks X or O; Start game asks the server for a new board', async () => {
    await render(<GridDuoScreen />);
    expect(screen.getByTestId('screen-title')).toHaveTextContent('Grid for two');
    expect(screen.getByText('Player 1')).toBeTruthy();
    expect(screen.queryByTestId('duo-level-beginner')).toBeNull();
    await fireEvent.press(screen.getByTestId('duo-start'));
    expect(rpc).toHaveBeenCalledWith('grid_duo_start', { p_mode: 'friend', p_level: null });
    expect(screen.getByTestId('grid-row-0')).toHaveTextContent(/Real Madrid/);
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Player 1 · X');
    expect(screen.getByTestId('duo-timer')).toHaveTextContent('20s');
  });

  it('a skeleton while the board comes; an error: one line and Try again', async () => {
    let finish: (v: unknown) => void = () => {};
    rpc.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    await render(<GridDuoScreen />);
    await fireEvent.press(screen.getByTestId('duo-start'));
    expect(screen.getByTestId('duo-skeleton')).toBeTruthy();
    await act(async () => finish({ data: null, error: { message: 'no_puzzle' } }));
    expect(screen.getByText('No board right now. Try again later.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('duo-turn')).toBeTruthy();
  });

  it('a right answer: the square gets the mark and the turn passes', async () => {
    await startGame();
    await answer(4, 'Zidane');
    expect(rpc).toHaveBeenLastCalledWith('grid_duo_answer', { p_game_id: 'g1', p_square: 4, p_footballer_id: 'Q-Zidane', p_mark: 'x' });
    expect(screen.getByTestId('grid-square-4')).toHaveTextContent(/X/);
    expect(screen.getByTestId('grid-square-4')).toHaveTextContent(/Zidane/);
    // His flag beside his mark.
    expect(within(screen.getByTestId('grid-square-4')).getByLabelText('Spain')).toBeTruthy();
    expect(screen.getByTestId('duo-last')).toHaveTextContent('X: Zidane');
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Player 2 · O');
  });

  it('a wrong answer: the square stays empty and the turn passes', async () => {
    await startGame();
    await answer(0, 'Pelé', 'wrong');
    expect(screen.getByTestId('duo-last')).toHaveTextContent('Wrong: Pelé');
    expect(screen.getByTestId('grid-square-0')).not.toHaveTextContent(/Pelé/);
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Player 2 · O');
  });

  // Android re-check (12 December; my call: as the daily Grid): a name on the
  // board is refused with a line; it isn't a miss, the turn stays and the
  // clock keeps running.
  it('a name already on the board: a line, the turn stays, the clock runs', async () => {
    await startGame();
    await seconds(5);
    await answer(1, 'Zidane', 'used');
    expect(screen.getByText('That name is already on the board')).toBeTruthy();
    expect(screen.queryByText(/Zidane/)).toBeNull();
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Player 1 · X');
    expect(screen.getByTestId('duo-timer')).toHaveTextContent('15s');
    await seconds(1);
    expect(screen.getByTestId('duo-timer')).toHaveTextContent('14s');
    // Not a miss: a right answer then passes the turn as usual.
    await answer(1, 'Pelé', 'right');
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Player 2 · O');
  });

  // Same-name footballers (12 December): a wrong shared name shows plain; a
  // right one names the footballer the server placed.
  it('a shared name: plain when wrong, the placed footballer when right', async () => {
    await startGame();
    verdict = 'wrong';
    mockPicked = { ...footballer('Q-pepe', 'Pepe'), displayName: 'Pepe (Brazil)' };
    await fireEvent.press(screen.getByTestId('grid-square-0'));
    await fireEvent.press(screen.getByTestId('mock-sheet'));
    expect(screen.getByTestId('duo-last')).toHaveTextContent('Wrong: Pepe');
    expect(screen.getByTestId('duo-last')).not.toHaveTextContent(/Brazil/);
    verdict = 'right';
    mockPicked = { ...footballer('Q-pepe2', 'Pepe'), displayName: 'Pepe (Spain)' };
    await fireEvent.press(screen.getByTestId('grid-square-1'));
    await fireEvent.press(screen.getByTestId('mock-sheet'));
    expect(screen.getByTestId('duo-last')).toHaveTextContent('O: Pepe (Spain)');
  });

  it('the timer: 20 seconds without answering passes the turn', async () => {
    await startGame();
    await seconds(19);
    expect(screen.getByTestId('duo-timer')).toHaveTextContent('1s');
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Player 1 · X');
    await seconds(1);
    expect(screen.getByTestId('duo-last')).toHaveTextContent("Time's up");
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Player 2 · O');
    expect(screen.getByTestId('duo-timer')).toHaveTextContent('20s');
  });

  it('the timer closes the search when time runs out', async () => {
    await startGame();
    await fireEvent.press(screen.getByTestId('grid-square-0'));
    expect(screen.getByTestId('mock-sheet').props.accessibilityLabel).toBe('Real Madrid × Brazil');
    await seconds(20);
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
  });

  it('first to three in a row wins; Play again starts over, Go to games goes back', async () => {
    await startGame({ mark: 'o' });
    // Player 1 chose O; X still starts, so X is Player 2.
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Player 2 · X');
    await answer(0, 'A');
    await answer(3, 'B', 'wrong');
    await answer(1, 'C');
    await answer(4, 'D', 'wrong');
    await answer(2, 'E');
    expect(screen.getByTestId('duo-outcome')).toHaveTextContent('Player 2 wins');
    expect(screen.queryByTestId('duo-timer')).toBeNull();
    await fireEvent.press(screen.getByTestId('grid-square-5'));
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('duo-done'));
    // Bug hunt 12 Dec (bug 19): back to the games hub, never Home.
    expect(router.dismissTo).toHaveBeenCalledWith('/games');
    await fireEvent.press(screen.getByTestId('duo-again'));
    expect(screen.getByTestId('duo-start')).toBeTruthy();
  });

  it('a draw: 3 misses in a row by both players', async () => {
    await startGame();
    for (let i = 0; i < 5; i++) await seconds(20);
    expect(screen.queryByTestId('duo-outcome')).toBeNull();
    await seconds(20);
    expect(screen.getByTestId('duo-outcome')).toHaveTextContent('Draw');
  });

  it('a draw: a full board with no line', async () => {
    await startGame();
    // X O X / X O O / O X X: no line.
    for (const sq of [0, 1, 2, 4, 3, 5, 7, 6, 8]) await answer(sq, `P${sq}`);
    expect(screen.getByTestId('duo-outcome')).toHaveTextContent('Draw');
  });
});

describe('Grid for two: play the bot', () => {
  beforeEach(() => {
    mockParams = { mode: 'bot' };
  });

  it('three levels; the level goes to the server', async () => {
    await render(<GridDuoScreen />);
    expect(screen.getByText('Your mark')).toBeTruthy();
    expect(screen.getByTestId('duo-level-beginner')).toBeTruthy();
    expect(screen.getByTestId('duo-level-medium')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('duo-level-advanced'));
    await fireEvent.press(screen.getByTestId('duo-start'));
    expect(rpc).toHaveBeenCalledWith('grid_duo_start', { p_mode: 'bot', p_level: 'advanced' });
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Your turn · X');
  });

  it("the bot's turn: no timer, no tapping; right, its answer is the server's for the square it picked", async () => {
    // Beginner, fixed randomness: 0.99 picks the last empty square, 0.3 < 40% is right.
    jest.spyOn(Math, 'random').mockReturnValueOnce(0.99).mockReturnValueOnce(0.3);
    await startGame({ level: 'beginner', mark: 'o' });
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Bot · X');
    expect(screen.queryByTestId('duo-timer')).toBeNull();
    await fireEvent.press(screen.getByTestId('grid-square-0'));
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(900);
    });
    expect(rpc).toHaveBeenLastCalledWith('grid_duo_bot_answer', { p_game_id: 'g1', p_square: 8, p_mark: 'x' });
    expect(screen.getByTestId('duo-last')).toHaveTextContent('X: Bot Pick');
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Your turn · O');
  });

  it('Beginner is wrong 60% of the time: "Bot missed", no server answer', async () => {
    jest.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.4);
    await startGame({ level: 'beginner', mark: 'o' });
    await act(async () => {
      jest.advanceTimersByTime(900);
    });
    expect(rpc).not.toHaveBeenCalledWith('grid_duo_bot_answer', expect.anything());
    expect(screen.getByTestId('duo-last')).toHaveTextContent('Bot missed');
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Your turn · O');
  });

  it('Medium blocks your line (fixed randomness)', async () => {
    const random = jest.spyOn(Math, 'random');
    await startGame({ level: 'medium' });
    await answer(0, 'A');
    random.mockReturnValueOnce(0.99).mockReturnValueOnce(0.95); // any square, then a miss
    await act(async () => {
      jest.advanceTimersByTime(900);
    });
    await answer(1, 'B');
    // X has 0 and 1: Medium blocks at 2 (0.99 can't pick another), and is right (0.1 < 65%).
    random.mockReturnValueOnce(0.99).mockReturnValueOnce(0.1);
    await act(async () => {
      jest.advanceTimersByTime(900);
    });
    expect(rpc).toHaveBeenLastCalledWith('grid_duo_bot_answer', { p_game_id: 'g1', p_square: 2, p_mark: 'o' });
  });

  it('Advanced is right 90% of the time and takes the centre after a corner', async () => {
    const random = jest.spyOn(Math, 'random');
    await startGame({ level: 'advanced' });
    await answer(0, 'A');
    random.mockReturnValueOnce(0.5).mockReturnValueOnce(0.89);
    await act(async () => {
      jest.advanceTimersByTime(900);
    });
    expect(rpc).toHaveBeenLastCalledWith('grid_duo_bot_answer', { p_game_id: 'g1', p_square: 4, p_mark: 'o' });
  });

  it('you beat the bot: "You win"', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.95); // the bot always misses
    await startGame({ level: 'advanced' });
    for (const sq of [0, 1, 2]) {
      await answer(sq, `P${sq}`);
      if (sq < 2) {
        await act(async () => {
          jest.advanceTimersByTime(900);
        });
      }
    }
    expect(screen.getByTestId('duo-outcome')).toHaveTextContent('You win');
  });

  it("nothing reaches the daily games: only the Grid for two's own calls", async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.1);
    await startGame({ level: 'advanced' });
    await answer(0, 'A');
    await act(async () => {
      jest.advanceTimersByTime(900);
    });
    const called = rpc.mock.calls.map(([fn]) => fn as string);
    expect(called.length).toBeGreaterThan(2);
    expect(called.every((fn) => fn.startsWith('grid_duo_'))).toBe(true);
  });
});
