// G3: Quiz. Ten questions from the footballers data, four options each; a
// wrong answer costs a life; the score is the right answers. The server
// keeps each answer until you've given yours.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import QuizScreen from '@/app/games/quiz';
import type { GamePlay, QuizQuestion, QuizState } from '@/lib/games';

let mockState: Record<string, unknown>;
let mockGameId: string | null = null;
const mockStart = jest.fn();
const mockAnswer = jest.fn();
const mockReload = jest.fn();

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
    return { ...mockState, gameId, reload: mockReload, start: mockStart, answer: mockAnswer };
  },
}));

const q = (over: Partial<QuizQuestion> = {}): QuizQuestion => ({
  kind: 'nationality',
  subject: { name: 'Sample Player' },
  options: ['Spain', 'France', 'Brazil', 'Italy'],
  chosen: null,
  answer: null,
  ...over,
});

const quiz = (over: Partial<QuizState> = {}): QuizState => ({
  total: 10,
  answered: 0,
  score: 0,
  questions: [q()],
  ...over,
});

const play = (over: Partial<GamePlay> = {}): GamePlay => ({
  gameId: 'quiz',
  day: '2026-12-20',
  status: 'playing',
  clues: [],
  cluesShown: 1,
  cluesTotal: 0,
  guesses: [],
  unlimitedLives: false,
  livesPerDay: 3,
  livesLeft: 3,
  answer: null,
  grid: null,
  quiz: quiz(),
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(router.canGoBack).mockReturnValue(true);
  mockGameId = null;
  mockState = { status: 'ready', play: play(), busy: false, actionError: null };
});

describe('Quiz', () => {
  it('plays today’s Quiz, titled Quiz', async () => {
    await render(<QuizScreen />);
    expect(mockGameId).toBe('quiz');
    expect(screen.getByTestId('screen-title').props.children).toBe('Quiz');
    expect(screen.getByTestId('quiz-screen')).toBeTruthy();
  });

  it('shows a skeleton while loading, and starts a game not started yet', async () => {
    mockState = { status: 'loading', busy: false, actionError: null };
    await render(<QuizScreen />);
    expect(screen.getByTestId('quiz-skeleton')).toBeTruthy();
    mockState = { status: 'ready', play: null, busy: false, actionError: null };
    await render(<QuizScreen />);
    expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it('a load error: one line and Try again', async () => {
    mockState = { status: 'error', message: 'Something went wrong. Try again.', busy: false, actionError: null };
    await render(<QuizScreen />);
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('the current question, its four options, your lives and which question it is', async () => {
    await render(<QuizScreen />);
    expect(screen.getByTestId('quiz-question')).toHaveTextContent('Sample Player’s nationality?');
    expect(screen.getByTestId('quiz-option-0')).toHaveTextContent('Spain');
    expect(screen.getByTestId('quiz-option-3')).toHaveTextContent('Italy');
    expect(screen.getByTestId('quiz-count')).toHaveTextContent('Question 1 of 10');
    expect(screen.getByTestId('quiz-lives')).toBeTruthy();
    expect(screen.queryByTestId('quiz-review')).toBeNull();
    expect(screen.queryByTestId('quiz-done')).toBeNull();
  });

  it('a tap answers the current question with that option', async () => {
    mockState = {
      status: 'ready',
      play: play({ quiz: quiz({ answered: 2, score: 1, questions: [q({ chosen: 0, answer: 0 }), q({ chosen: 1, answer: 2 }), q()] }) }),
      busy: false,
      actionError: null,
    };
    await render(<QuizScreen />);
    expect(screen.getByTestId('quiz-count')).toHaveTextContent('Question 3 of 10');
    await fireEvent.press(screen.getByTestId('quiz-option-2'));
    expect(mockAnswer).toHaveBeenCalledWith(2, 2);
  });

  it('positions read in full', async () => {
    mockState = {
      status: 'ready',
      play: play({ quiz: quiz({ questions: [q({ kind: 'position', options: ['GK', 'DEF', 'MID', 'FWD'] })] }) }),
      busy: false,
      actionError: null,
    };
    await render(<QuizScreen />);
    expect(screen.getByTestId('quiz-question')).toHaveTextContent('Sample Player’s position?');
    expect(screen.getByTestId('quiz-option-1')).toHaveTextContent('Defender');
  });

  it('answered questions: newest first, right ones with your answer, wrong ones with the right answer', async () => {
    mockState = {
      status: 'ready',
      play: play({
        livesLeft: 2,
        quiz: quiz({
          answered: 2,
          score: 1,
          questions: [
            q({ subject: { name: 'First Player' }, chosen: 0, answer: 0 }),
            q({ subject: { name: 'Second Player' }, chosen: 1, answer: 2 }),
            q({ subject: { name: 'Third Player' } }),
          ],
        }),
      }),
      busy: false,
      actionError: null,
    };
    await render(<QuizScreen />);
    const rows = screen.getAllByTestId('quiz-review-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Second Player’s nationality\?/);
    expect(rows[0]).toHaveTextContent(/Right answer: Brazil/);
    expect(rows[1]).toHaveTextContent(/First Player’s nationality\?/);
    expect(rows[1]).toHaveTextContent(/Spain/);
    expect(screen.getByTestId('quiz-question')).toHaveTextContent('Third Player’s nationality?');
  });

  it('options wait while an answer is being checked', async () => {
    mockState = { status: 'ready', play: play(), busy: true, actionError: null };
    await render(<QuizScreen />);
    await fireEvent.press(screen.getByTestId('quiz-option-0'));
    expect(mockAnswer).not.toHaveBeenCalled();
  });

  it('a refused answer shows its line', async () => {
    mockState = { status: 'ready', play: play(), busy: false, actionError: 'Already answered. Carry on.' };
    await render(<QuizScreen />);
    expect(screen.getByText('Already answered. Carry on.')).toBeTruthy();
  });

  it('finished: the score, every question in order, then Go to games', async () => {
    const questions = Array.from({ length: 10 }, (_, i) =>
      q({ subject: { name: `Player ${i}` }, chosen: i === 3 ? 1 : 0, answer: 0 }),
    );
    mockState = {
      status: 'ready',
      play: play({ status: 'won', livesLeft: 2, quiz: quiz({ answered: 10, score: 9, questions }) }),
      busy: false,
      actionError: null,
    };
    await render(<QuizScreen />);
    expect(screen.getByTestId('quiz-result')).toHaveTextContent(/Quiz done/);
    expect(screen.getByTestId('quiz-score')).toHaveTextContent('9 of 10 right');
    expect(screen.queryByTestId('quiz-question')).toBeNull();
    expect(screen.queryByTestId('quiz-lives')).toBeNull();
    const rows = screen.getAllByTestId('quiz-review-row');
    expect(rows).toHaveLength(10);
    expect(rows[0]).toHaveTextContent(/Player 0/);
    expect(rows[3]).toHaveTextContent(/Right answer: Spain/);
    await fireEvent.press(screen.getByTestId('quiz-done'));
    // Bug hunt 12 Dec (bug 19): back to the games hub, never Home.
    expect(router.dismissTo).toHaveBeenCalledWith('/games');
  });

  it('out of lives: the score so far, and the answers to the questions not reached', async () => {
    const questions = [
      q({ chosen: 1, answer: 0 }),
      q({ chosen: 2, answer: 0 }),
      q({ chosen: 3, answer: 0 }),
      q({ subject: { name: 'Not Reached' }, answer: 2 }),
    ];
    mockState = {
      status: 'ready',
      play: play({ status: 'lost', livesLeft: 0, quiz: quiz({ total: 4, answered: 3, score: 0, questions }) }),
      busy: false,
      actionError: null,
    };
    await render(<QuizScreen />);
    expect(screen.getByTestId('quiz-result')).toHaveTextContent(/Out of lives/);
    expect(screen.getByTestId('quiz-score')).toHaveTextContent('0 of 4 right');
    const rows = screen.getAllByTestId('quiz-review-row');
    expect(rows[3]).toHaveTextContent(/Not Reached/);
    expect(rows[3]).toHaveTextContent(/Right answer: Brazil/);
  });
});

// Futty Games v2 (decided by Panos, 30 November 2026).
describe('Quiz: after an answer', () => {
  const answered = (chosen: number) =>
    play({
      quiz: quiz({
        answered: 1,
        score: chosen === 2 ? 1 : 0,
        questions: [q({ subject: { name: 'First Player' }, chosen, answer: 2 }), q({ subject: { name: 'Next Player' } })],
      }),
    });

  it('wrong: your option red, the right one green, until Next', async () => {
    const view = await render(<QuizScreen />);
    await fireEvent.press(screen.getByTestId('quiz-option-1'));
    expect(mockAnswer).toHaveBeenCalledWith(0, 1);
    mockState = { status: 'ready', play: answered(1), busy: false, actionError: null };
    await view.rerender(<QuizScreen />);
    expect(screen.getByTestId('quiz-revealed')).toHaveTextContent(/First Player’s nationality\?/);
    expect(screen.getByTestId('quiz-option-1-wrong')).toHaveTextContent('France');
    expect(screen.getByTestId('quiz-option-2-right')).toHaveTextContent('Brazil');
    expect(screen.getByTestId('quiz-option-0-none')).toBeTruthy();
    expect(screen.getByLabelText('France, your answer, wrong')).toBeTruthy();
    expect(screen.getByLabelText('Brazil, right answer')).toBeTruthy();
    expect(screen.queryByTestId('quiz-question')).toBeNull();
    await fireEvent.press(screen.getByTestId('quiz-next'));
    expect(screen.queryByTestId('quiz-revealed')).toBeNull();
    expect(screen.getByTestId('quiz-question')).toHaveTextContent('Next Player’s nationality?');
  });

  // Bug hunt 15 Dec, bug 12: the pill moved to «Ερώτηση 2 από 10» while
  // question 1 and Next were still on screen.
  it('the count stays on the answered question until Next shows the next one', async () => {
    const view = await render(<QuizScreen />);
    expect(screen.getByTestId('quiz-count')).toHaveTextContent('Question 1 of 10');
    await fireEvent.press(screen.getByTestId('quiz-option-1'));
    mockState = { status: 'ready', play: answered(1), busy: false, actionError: null };
    await view.rerender(<QuizScreen />);
    expect(screen.getByTestId('quiz-revealed')).toBeTruthy();
    expect(screen.getByTestId('quiz-count')).toHaveTextContent('Question 1 of 10');
    await fireEvent.press(screen.getByTestId('quiz-next'));
    expect(screen.getByTestId('quiz-count')).toHaveTextContent('Question 2 of 10');
  });

  it('right: your option green', async () => {
    const view = await render(<QuizScreen />);
    await fireEvent.press(screen.getByTestId('quiz-option-2'));
    mockState = { status: 'ready', play: answered(2), busy: false, actionError: null };
    await view.rerender(<QuizScreen />);
    expect(screen.getByTestId('quiz-option-2-right')).toBeTruthy();
    expect(screen.getByLabelText('Brazil, right answer, your answer')).toBeTruthy();
    expect(screen.queryByTestId('quiz-option-1-wrong')).toBeNull();
  });

  it('a refused answer: the question stays, with the line', async () => {
    const view = await render(<QuizScreen />);
    await fireEvent.press(screen.getByTestId('quiz-option-1'));
    mockState = { status: 'ready', play: play(), busy: false, actionError: 'Already answered. Carry on.' };
    await view.rerender(<QuizScreen />);
    expect(screen.queryByTestId('quiz-revealed')).toBeNull();
    expect(screen.getByTestId('quiz-question')).toBeTruthy();
  });

  it('the Answers list: a green tick or a red cross (ResultIcon)', async () => {
    mockState = {
      status: 'ready',
      play: play({
        quiz: quiz({
          answered: 2,
          questions: [q({ chosen: 0, answer: 0 }), q({ chosen: 1, answer: 2 }), q()],
        }),
      }),
      busy: false,
      actionError: null,
    };
    await render(<QuizScreen />);
    const icons = screen.getAllByTestId('quiz-review-icon');
    expect(icons.map((i) => i.props.accessibilityLabel)).toEqual(['Wrong', 'Right']);
  });
});

describe('Quiz: the answer being checked', () => {
  it('is filled until the server answers; the rest are not', async () => {
    const view = await render(<QuizScreen />);
    await fireEvent.press(screen.getByTestId('quiz-option-1'));
    mockState = { status: 'ready', play: play(), busy: true, actionError: null };
    await view.rerender(<QuizScreen />);
    const selected = () => [0, 1, 2, 3].map((i) => screen.getByTestId(`quiz-option-${i}`).props.accessibilityState.selected);
    expect(selected()).toEqual([false, true, false, false]);
    mockState = { status: 'ready', play: play(), busy: false, actionError: 'Already answered. Carry on.' };
    await view.rerender(<QuizScreen />);
    expect(selected()).toEqual([false, false, false, false]);
  });
});
