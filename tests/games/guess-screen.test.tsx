// G1: Guess the player.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import GuessThePlayerScreen from '@/app/games/guess-the-player';
import type { Footballer } from '@/lib/dream-teams';
import type { Clue, GamePlay } from '@/lib/games';
import { i18n } from '@/lib/i18n';

let mockState: Record<string, unknown>;
const mockStart = jest.fn();
const mockNext = jest.fn();
const mockGuess = jest.fn();
const mockReload = jest.fn();
let mockPicked: Footballer | null = null;

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: { Screen: () => null },
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/use-games', () => ({
  useGamePlay: (gameId: string) => ({
    ...mockState,
    gameId,
    reload: mockReload,
    start: mockStart,
    showNextClue: mockNext,
    guess: mockGuess,
  }),
}));
// The search sheet is S21's (tested there); here it hands back one pick.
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
  gameId: 'guess_player',
  day: '2026-12-10',
  status: 'playing',
  clues: [
    { kind: 'position', value: 'MID' },
    { kind: 'active', value: { from: 1998, to: 2019 } },
  ],
  cluesShown: 2,
  cluesTotal: 5,
  guesses: [],
  unlimitedLives: false,
  livesPerDay: 3,
  livesLeft: 3,
  answer: null,
  ...over,
});

// Five clues since 11 December (no Flag colours), hardest first.
const fiveClues: Clue[] = [
  { kind: 'position', value: 'MID' },
  { kind: 'active', value: { from: 1998, to: 2019 } },
  { kind: 'born', value: 1980 },
  { kind: 'nationality', value: 'Spain', code: 'ES' },
  { kind: 'initial', value: 'X' },
];

beforeEach(() => {
  jest.clearAllMocks();
  mockPicked = null;
  mockState = { status: 'ready', play: play(), busy: false, actionError: null };
});
afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('Guess the player', () => {
  it('shows a skeleton while loading', async () => {
    mockState = { status: 'loading', busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    expect(screen.getByTestId('guess-skeleton')).toBeTruthy();
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('starts the game on open when it has not started', async () => {
    mockState = { status: 'ready', play: null, busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('guess-skeleton')).toBeTruthy();
  });

  it('a failed start shows the line and Try again', async () => {
    mockState = { status: 'ready', play: null, busy: false, actionError: 'No game today. Try again later.' };
    await render(<GuessThePlayerScreen />);
    expect(mockStart).not.toHaveBeenCalled();
    expect(screen.getByText('No game today. Try again later.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockStart).toHaveBeenCalled();
  });

  it('a load error shows one line and Try again', async () => {
    mockState = { status: 'error', message: 'Something went wrong. Try again.', busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalled();
  });

  it('shows the clues so far, the lives and the clue count', async () => {
    await render(<GuessThePlayerScreen />);
    expect(screen.getByText('Position')).toBeTruthy();
    expect(screen.getByText('Midfielder')).toBeTruthy();
    expect(screen.getByText('Years active')).toBeTruthy();
    expect(screen.getByText('1998–2019')).toBeTruthy();
    expect(screen.getByText('Clue 2 of 5')).toBeTruthy();
    expect(screen.getByLabelText('3 of 3 lives')).toBeTruthy();
    expect(screen.queryByTestId('guess-result')).toBeNull();
  });

  it('five clues, the count and the bar from the server: «Στοιχείο 5 από 5» at the end (11 December)', async () => {
    await i18n.changeLanguage('el');
    mockState = { status: 'ready', play: play({ clues: fiveClues.slice(0, 1), cluesShown: 1, cluesTotal: 5 }), busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    expect(screen.getByText('Στοιχείο 1 από 5')).toBeTruthy();
    expect(screen.getAllByTestId(/^guess-clue-left-/, { includeHiddenElements: true })).toHaveLength(4);
    expect(screen.getAllByTestId(/^segment-/, { includeHiddenElements: true })).toHaveLength(5);

    mockState = { status: 'ready', play: play({ clues: fiveClues, cluesShown: 5, cluesTotal: 5 }), busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    expect(screen.getByText('Στοιχείο 5 από 5')).toBeTruthy();
    expect(screen.getAllByTestId(/^guess-clue-\d$/)).toHaveLength(5);
    expect(screen.queryByTestId('guess-clue-6')).toBeNull();
    expect(screen.queryAllByTestId(/^guess-clue-left-/, { includeHiddenElements: true })).toHaveLength(0);
    expect(screen.getAllByTestId('segment-done', { includeHiddenElements: true })).toHaveLength(5);
    expect(screen.getByTestId('guess-clue-4').props.accessibilityLabel).toBe('Εθνικότητα: Ισπανία');
    expect(screen.getByTestId('guess-clue-5').props.accessibilityLabel).toBe('Πρώτο γράμμα: X');
    await fireEvent.press(screen.getByTestId('guess-next-clue'));
    expect(mockNext).not.toHaveBeenCalled();
  });

  it('a puzzle played before 11 December keeps its Flag colours clue: its label alone, no disc', async () => {
    mockState = {
      status: 'ready',
      play: play({ clues: [{ kind: 'shirt', value: ['#FF0000', '#FFD700'] }], cluesShown: 1, cluesTotal: 6 }),
      busy: false,
      actionError: null,
    };
    await render(<GuessThePlayerScreen />);
    expect(screen.getByTestId('guess-clue-1').props.accessibilityLabel).toBe('Flag colours');
    expect(screen.queryByTestId('guess-clue-value-1')).toBeNull();
    expect(screen.queryAllByTestId('colours-band', { includeHiddenElements: true })).toHaveLength(0);
    expect(screen.getByText('Clue 1 of 6')).toBeTruthy();
  });

  it('Next clue asks the server; off at the last clue', async () => {
    await render(<GuessThePlayerScreen />);
    await fireEvent.press(screen.getByTestId('guess-next-clue'));
    expect(mockNext).toHaveBeenCalled();

    mockState = { status: 'ready', play: play({ cluesShown: 5 }), busy: false, actionError: null };
    mockNext.mockClear();
    await render(<GuessThePlayerScreen />);
    await fireEvent.press(screen.getByTestId('guess-next-clue'));
    expect(mockNext).not.toHaveBeenCalled();
  });

  it('Guess opens the search and sends the pick to the server', async () => {
    mockPicked = footballer('Q7', 'Sample Mid');
    mockState = { status: 'ready', play: play({ guesses: [footballer('Q5', 'First Try')] }), busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('guess-open-search'));
    expect(screen.getByLabelText('guess Q5')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('mock-sheet'));
    expect(mockGuess).toHaveBeenCalledWith('Q7');
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
  });

  it('lists the wrong guesses', async () => {
    mockState = {
      status: 'ready',
      play: play({ guesses: [footballer('Q5', 'First Try')], livesLeft: 2 }),
      busy: false,
      actionError: null,
    };
    await render(<GuessThePlayerScreen />);
    expect(screen.getByText('Wrong guesses')).toBeTruthy();
    expect(screen.getByText('First Try')).toBeTruthy();
    expect(screen.getByLabelText('2 of 3 lives')).toBeTruthy();
  });

  it('shows an action error', async () => {
    mockState = { status: 'ready', play: play(), busy: false, actionError: 'You guessed that player. Pick another.' };
    await render(<GuessThePlayerScreen />);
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
    await render(<GuessThePlayerScreen />);
    expect(screen.getByText('Got it')).toBeTruthy();
    expect(screen.getByTestId('guess-answer').props.accessibilityLabel).toBe('Sample Mid');
    expect(screen.queryByTestId('guess-next-clue')).toBeNull();
    expect(screen.queryByTestId('guess-open-search')).toBeNull();
    // The right guess isn't listed as wrong.
    expect(screen.getAllByTestId('guess-wrong-row')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('guess-done'));
    // Bug hunt 12 Dec (bug 19): back to the games hub, never Home.
    expect(router.dismissTo).toHaveBeenCalledWith('/games');
  });

  it('lost: Out of lives, with the answer', async () => {
    const answer = footballer('Q7', 'Sample Mid');
    mockState = { status: 'ready', play: play({ status: 'lost', livesLeft: 0, answer }), busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    expect(screen.getByText('Out of lives')).toBeTruthy();
    expect(screen.getByTestId('guess-answer').props.accessibilityLabel).toBe('Sample Mid');
  });

  it('Go to games without history opens the hub', async () => {
    jest.mocked(router.canGoBack).mockReturnValue(false);
    const answer = footballer('Q7', 'Sample Mid');
    mockState = { status: 'ready', play: play({ status: 'won', answer }), busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    await fireEvent.press(screen.getByTestId('guess-done'));
    expect(router.dismissTo).toHaveBeenCalledWith('/games');
  });

  it('Premium Plus: unlimited lives', async () => {
    mockState = { status: 'ready', play: play({ unlimitedLives: true, livesLeft: null }), busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    expect(screen.getByText('Unlimited lives')).toBeTruthy();
  });
});

// Futty Games v2 (decided by Panos, 30 November 2026).
describe('Guess the player: wrong guesses', () => {
  it('a card per guess: a red cross, the flag and the name', async () => {
    const xavi = { ...footballer('Q5', 'Xavi'), displayName: 'Xavi', countryCode: 'BR', nationality: 'Brazil' };
    mockState = { status: 'ready', play: play({ guesses: [xavi], livesLeft: 2 }), busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    const card = within(screen.getByTestId('guess-wrong-row'));
    expect(card.getByText('Xavi')).toBeTruthy();
    expect(card.getByLabelText('Wrong')).toBeTruthy();
    expect(card.getByLabelText('Brazil')).toBeTruthy();
  });

  // Same-name footballers (Anghelo, 12 December): a shared name shows plain,
  // with no flag: the guess list never said which footballer was meant.
  it('a shared name: the plain name and no flag', async () => {
    const ronaldo = { ...footballer('Q5', 'Ronaldo'), displayName: 'Ronaldo (Brazil)', countryCode: 'BR', nationality: 'Brazil' };
    mockState = { status: 'ready', play: play({ guesses: [ronaldo], livesLeft: 2 }), busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    const card = within(screen.getByTestId('guess-wrong-row'));
    expect(card.getByText('Ronaldo')).toBeTruthy();
    expect(card.queryByText('Ronaldo (Brazil)')).toBeNull();
    expect(card.queryByLabelText('Brazil')).toBeNull();
  });

  it('the answer by its display name', async () => {
    const answer = { ...footballer('Q7', 'Ronaldo'), displayName: 'Ronaldo (Portugal)', countryCode: 'PT', nationality: 'Portugal' };
    mockState = { status: 'ready', play: play({ status: 'won', guesses: [answer], answer }), busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    expect(screen.getByText('Ronaldo (Portugal)')).toBeTruthy();
    expect(within(screen.getByTestId('guess-result')).getByLabelText('Portugal')).toBeTruthy();
    // The flag itself: VoiceOver reads the country once, from its pill.
    expect(screen.getByTestId('game-answer-flag', { includeHiddenElements: true })).toBeTruthy();
  });

  it('no nationality: no flag and no placeholder, on a guess or the answer', async () => {
    const guess = { ...footballer('Q5', 'Wrong'), countryCode: null, nationality: null };
    const answer = { ...footballer('Q7', 'Right'), countryCode: null, nationality: null };
    mockState = { status: 'ready', play: play({ status: 'won', guesses: [guess, answer], answer }), busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    expect(screen.getByText('Wrong')).toBeTruthy();
    expect(screen.queryByLabelText('Unknown country')).toBeNull();
  });
});
