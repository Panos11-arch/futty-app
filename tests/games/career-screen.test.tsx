// G2: Career path. A footballer's clubs in order, one at a time from the
// first; Next club shows one more; a wrong guess costs a life and shows the
// next club (all checked on the server).
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import CareerPathScreen from '@/app/games/career-path';
import type { Footballer } from '@/lib/dream-teams';
import type { GamePlay } from '@/lib/games';

let mockState: Record<string, unknown>;
let mockGameId: string | null = null;
const mockStart = jest.fn();
const mockNext = jest.fn();
const mockGuess = jest.fn();
const mockReload = jest.fn();
let mockPicked: Footballer | null = null;

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: { Screen: ({ options }: { options: { title: string } }) => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return <Text testID="screen-title">{options.title}</Text>;
  } },
}));
// Jest's own window is at 200% text; these are the screen at 100% (large-text.test.tsx has 200%).
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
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
    return { ...mockState, gameId, reload: mockReload, start: mockStart, showNextClue: mockNext, guess: mockGuess };
  },
}));
jest.mock('@/components/dream-team/footballer-search-sheet', () => ({
  FootballerSearchSheet: ({
    visible,
    variant,
    inTeam,
    onPick,
  }: {
    visible: boolean;
    variant: string;
    inTeam: string[];
    onPick: (f: Footballer) => void;
  }) => {
    const { Pressable, Text } = jest.requireActual<typeof import('react-native')>('react-native');
    if (!visible) return null;
    return (
      <Pressable testID="mock-sheet" accessibilityLabel={`${variant} ${inTeam.join(',')}`} onPress={() => mockPicked && onPick(mockPicked)}>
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

const play = (over: Partial<GamePlay> = {}): GamePlay => ({
  gameId: 'career_path',
  day: '2026-12-10',
  status: 'playing',
  clues: [
    { kind: 'club', value: { name: 'First Club', from: 1998, to: 2003 } },
    { kind: 'club', value: { name: 'Second Club', from: 2003, to: null } },
  ],
  cluesShown: 2,
  cluesTotal: 9,
  guesses: [],
  unlimitedLives: false,
  livesPerDay: 3,
  livesLeft: 3,
  answer: null,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(router.canGoBack).mockReturnValue(true);
  mockPicked = null;
  mockGameId = null;
  mockState = { status: 'ready', play: play(), busy: false, actionError: null };
});

describe('Career path', () => {
  it('plays today’s Career path, titled Career path', async () => {
    await render(<CareerPathScreen />);
    expect(mockGameId).toBe('career_path');
    expect(screen.getByTestId('screen-title').props.children).toBe('Career path');
    expect(screen.getByTestId('career-screen')).toBeTruthy();
  });

  it('shows a skeleton while loading', async () => {
    mockState = { status: 'loading', busy: false, actionError: null };
    await render(<CareerPathScreen />);
    expect(screen.getByTestId('career-skeleton')).toBeTruthy();
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('starts the game on open when it has not started', async () => {
    mockState = { status: 'ready', play: null, busy: false, actionError: null };
    await render(<CareerPathScreen />);
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('career-skeleton')).toBeTruthy();
  });

  it('a failed start shows the line and Try again', async () => {
    mockState = { status: 'ready', play: null, busy: false, actionError: 'No game today. Try again later.' };
    await render(<CareerPathScreen />);
    expect(screen.getByText('No game today. Try again later.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockStart).toHaveBeenCalled();
  });

  it('a load error shows one line and Try again', async () => {
    mockState = { status: 'error', message: 'Something went wrong. Try again.', busy: false, actionError: null };
    await render(<CareerPathScreen />);
    expect(screen.getByText('Something went wrong. Try again.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalled();
  });

  it('lists the clubs so far in order, each with its badge and years', async () => {
    await render(<CareerPathScreen />);
    const first = within(screen.getByTestId('career-club-1'));
    // Futty Games v2: a ClubBadge beside each club (its number is in the label).
    expect(first.getByTestId('career-badge-1')).toBeTruthy();
    expect(first.getByText('First Club')).toBeTruthy();
    expect(first.getByText('1998–2003')).toBeTruthy();
    const second = within(screen.getByTestId('career-club-2'));
    expect(second.getByText('Second Club')).toBeTruthy();
    expect(second.getByText('2003–now')).toBeTruthy();
    expect(screen.queryByTestId('career-club-3')).toBeNull();
    expect(screen.getByLabelText('Club 1: First Club, 1998–2003')).toBeTruthy();
    expect(screen.getByText('Club 2 of 9')).toBeTruthy();
    expect(screen.getByLabelText('3 of 3 lives')).toBeTruthy();
    expect(screen.queryByTestId('career-result')).toBeNull();
  });

  // Bug hunt 15 Dec, bug 11: Málaga 2019–2019 read «2019–2019».
  it('a spell inside one year shows that year once, read out too', async () => {
    mockState = {
      status: 'ready',
      play: play({ clues: [{ kind: 'club', value: { name: 'Málaga', from: 2019, to: 2019 } }], cluesShown: 1 }),
      busy: false,
      actionError: null,
    };
    await render(<CareerPathScreen />);
    const club = within(screen.getByTestId('career-club-1'));
    expect(club.getByText('2019')).toBeTruthy();
    expect(screen.queryByText('2019–2019')).toBeNull();
    expect(screen.getByLabelText('Club 1: Málaga, 2019')).toBeTruthy();
  });

  it('Next club asks the server; off at the last club', async () => {
    await render(<CareerPathScreen />);
    expect(screen.getByText('Next club')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('career-next-club'));
    expect(mockNext).toHaveBeenCalled();

    mockState = { status: 'ready', play: play({ cluesShown: 9 }), busy: false, actionError: null };
    mockNext.mockClear();
    await render(<CareerPathScreen />);
    await fireEvent.press(screen.getByTestId('career-next-club'));
    expect(mockNext).not.toHaveBeenCalled();
  });

  it('Guess opens the search and sends the pick to the server', async () => {
    mockPicked = footballer('Q7', 'Sample Mid');
    mockState = { status: 'ready', play: play({ guesses: [footballer('Q5', 'First Try')] }), busy: false, actionError: null };
    await render(<CareerPathScreen />);
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('career-open-search'));
    expect(screen.getByLabelText('guess Q5')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('mock-sheet'));
    expect(mockGuess).toHaveBeenCalledWith('Q7');
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
  });

  it('lists the wrong guesses with a life gone', async () => {
    mockState = {
      status: 'ready',
      play: play({ guesses: [footballer('Q5', 'First Try')], livesLeft: 2 }),
      busy: false,
      actionError: null,
    };
    await render(<CareerPathScreen />);
    expect(screen.getByText('Wrong guesses')).toBeTruthy();
    expect(screen.getAllByTestId('career-wrong-row')).toHaveLength(1);
    expect(screen.getByText('First Try')).toBeTruthy();
    expect(screen.getByLabelText('2 of 3 lives')).toBeTruthy();
  });

  it('shows an action error', async () => {
    mockState = { status: 'ready', play: play(), busy: false, actionError: 'You guessed that player. Pick another.' };
    await render(<CareerPathScreen />);
    expect(screen.getByText('You guessed that player. Pick another.')).toBeTruthy();
  });

  it('won: the answer, and Go to games', async () => {
    const answer = footballer('Q7', 'Sample Mid');
    mockState = {
      status: 'ready',
      play: play({ status: 'won', guesses: [footballer('Q5', 'First Try'), answer], answer }),
      busy: false,
      actionError: null,
    };
    await render(<CareerPathScreen />);
    expect(screen.getByText('Got it')).toBeTruthy();
    expect(screen.getByTestId('career-answer').props.accessibilityLabel).toBe('Sample Mid');
    expect(screen.queryByTestId('career-next-club')).toBeNull();
    expect(screen.queryByTestId('career-open-search')).toBeNull();
    expect(screen.getAllByTestId('career-wrong-row')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('career-done'));
    // Bug hunt 12 Dec (bug 19): back to the games hub, never Home.
    expect(router.dismissTo).toHaveBeenCalledWith('/games');
  });

  it('lost: Out of lives, with the answer and every club shown', async () => {
    const answer = footballer('Q7', 'Sample Mid');
    mockState = { status: 'ready', play: play({ status: 'lost', livesLeft: 0, answer }), busy: false, actionError: null };
    await render(<CareerPathScreen />);
    expect(screen.getByText('Out of lives')).toBeTruthy();
    expect(screen.getByTestId('career-answer').props.accessibilityLabel).toBe('Sample Mid');
    expect(screen.getByTestId('career-clubs')).toBeTruthy();
  });

  it('Go to games without history opens the hub', async () => {
    jest.mocked(router.canGoBack).mockReturnValue(false);
    const answer = footballer('Q7', 'Sample Mid');
    mockState = { status: 'ready', play: play({ status: 'won', answer }), busy: false, actionError: null };
    await render(<CareerPathScreen />);
    await fireEvent.press(screen.getByTestId('career-done'));
    expect(router.dismissTo).toHaveBeenCalledWith('/games');
  });

  it('Premium Plus: unlimited lives', async () => {
    mockState = { status: 'ready', play: play({ unlimitedLives: true, livesLeft: null }), busy: false, actionError: null };
    await render(<CareerPathScreen />);
    expect(screen.getByText('Unlimited lives')).toBeTruthy();
  });
});
