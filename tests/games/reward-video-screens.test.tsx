// G4b: out of lives in any of the four games, with the answer held by the
// server: the Watch card (image 21) when this build can show a video, and
// Show answer. No answer, no "Go to games" until it's over. The life itself
// only ever comes from the server.
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ComponentType } from 'react';

import CareerPathScreen from '@/app/games/career-path';
import GridScreen from '@/app/games/grid';
import GuessThePlayerScreen from '@/app/games/guess-the-player';
import QuizScreen from '@/app/games/quiz';
import { watchTitle } from '@/components/games/watch-card';
import type { GamePlay, QuizState } from '@/lib/games';

let mockState: Record<string, unknown>;
const mockWatch = jest.fn();
const mockShowAnswer = jest.fn();
let mockVideo = true;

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
jest.mock('@/lib/rewarded-ad', () => ({ rewardedVideoAvailable: () => mockVideo }));
// One switch for ads (app_rules.ads_live): on unless a test switches it off.
let mockAdsLive = true;
jest.mock('@/lib/ads', () => ({ ...jest.requireActual('@/lib/ads'), useAdsLive: () => mockAdsLive }));
jest.mock('@/lib/use-games', () => ({
  useGamePlay: (gameId: string) => ({
    ...mockState,
    gameId,
    reload: jest.fn(),
    start: jest.fn(),
    watchVideo: mockWatch,
    showAnswer: mockShowAnswer,
  }),
}));
jest.mock('@/components/dream-team/footballer-search-sheet', () => ({ FootballerSearchSheet: () => null }));

const quiz: QuizState = {
  total: 10,
  answered: 3,
  score: 0,
  questions: [
    ...[0, 1, 2].map((i) => ({
      kind: 'position' as const,
      subject: { name: `Subject ${i}` },
      options: ['GK', 'DEF', 'MID', 'FWD'],
      chosen: (i + 1) % 4,
      answer: i % 4,
    })),
    // The next question, held: no choice, no answer.
    { kind: 'position', subject: { name: 'Subject 3' }, options: ['GK', 'DEF', 'MID', 'FWD'], chosen: null, answer: null },
  ],
};

function held(gameId: string, over: Partial<GamePlay> = {}): GamePlay {
  return {
    gameId,
    day: '2026-12-10',
    status: 'lost',
    clues: [{ kind: 'position', value: 'MID' }],
    cluesShown: 4,
    cluesTotal: 6,
    guesses: [],
    unlimitedLives: false,
    livesPerDay: 3,
    livesLeft: 0,
    answer: null,
    answerShown: false,
    reward: { canWatch: true, usedToday: 1, perDay: 3 },
    grid:
      gameId === 'grid'
        ? {
            rows: ['A', 'B', 'C'].map((n) => ({ kind: 'club' as const, id: n, name: `${n} FC` })),
            cols: ['Spain', 'France', 'Brazil'].map((n) => ({ kind: 'nation' as const, id: n, name: n })),
            cells: Array.from({ length: 9 }, () => null),
            filled: 0,
            solutions: null,
          }
        : null,
    quiz: gameId === 'quiz' ? quiz : null,
    ...over,
  };
}

const GAMES: [string, string, ComponentType][] = [
  ['guess', 'guess_player', GuessThePlayerScreen],
  ['career', 'career_path', CareerPathScreen],
  ['grid', 'grid', GridScreen],
  ['quiz', 'quiz', QuizScreen],
];

beforeEach(() => {
  jest.clearAllMocks();
  mockVideo = true;
  mockAdsLive = true;
});

describe.each(GAMES)('%s: out of lives', (prefix, gameId, Screen) => {
  it('the Watch card with the server’s count, and Show answer; no Go to games', async () => {
    mockState = { status: 'ready', play: held(gameId), busy: false, actionError: null };
    await render(<Screen />);
    expect(screen.getByTestId(`${prefix}-watch-card`)).toBeTruthy();
    expect(screen.getByText(watchTitle())).toBeTruthy();
    expect(screen.getByText('1 of 3 used today')).toBeTruthy();
    expect(screen.getByTestId(`${prefix}-show-answer`)).toBeTruthy();
    expect(screen.queryByTestId(`${prefix}-done`)).toBeNull();

    await fireEvent.press(screen.getByTestId(`${prefix}-watch`));
    expect(mockWatch).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId(`${prefix}-show-answer`));
    expect(mockShowAnswer).toHaveBeenCalledTimes(1);
  });

  it('while the video runs: Watch and Show answer wait', async () => {
    mockState = { status: 'ready', play: held(gameId), busy: true, actionError: null };
    await render(<Screen />);
    await fireEvent.press(screen.getByTestId(`${prefix}-watch`));
    await fireEvent.press(screen.getByTestId(`${prefix}-show-answer`));
    expect(mockWatch).not.toHaveBeenCalled();
    expect(mockShowAnswer).not.toHaveBeenCalled();
  });

  it('ads switched off (ads_live): no Watch card, even in a build with a video; Show answer as before', async () => {
    mockAdsLive = false;
    mockState = { status: 'ready', play: held(gameId), busy: false, actionError: null };
    await render(<Screen />);
    expect(screen.queryByTestId(`${prefix}-watch-card`)).toBeNull();
    expect(screen.queryByTestId(`${prefix}-watch`)).toBeNull();
    expect(screen.queryByText(watchTitle())).toBeNull();
    expect(screen.getByTestId(`${prefix}-show-answer`)).toBeTruthy();
    expect(screen.queryByTestId(`${prefix}-done`)).toBeNull();
    await fireEvent.press(screen.getByTestId(`${prefix}-show-answer`));
    expect(mockShowAnswer).toHaveBeenCalledTimes(1);
  });

  it('a build without a video (production today, e2e): Show answer only', async () => {
    mockVideo = false;
    mockState = { status: 'ready', play: held(gameId), busy: false, actionError: null };
    await render(<Screen />);
    expect(screen.queryByTestId(`${prefix}-watch-card`)).toBeNull();
    expect(screen.getByTestId(`${prefix}-show-answer`)).toBeTruthy();
  });

  it('an error (no video, daily limit) shows one line', async () => {
    mockState = { status: 'ready', play: held(gameId), busy: false, actionError: 'No video right now. Try again later.' };
    await render(<Screen />);
    expect(screen.getByText('No video right now. Try again later.')).toBeTruthy();
  });

  it('no video left today: over, as before (Go to games, no Watch)', async () => {
    mockState = {
      status: 'ready',
      play: held(gameId, { reward: { canWatch: false, usedToday: 3, perDay: 3 } }),
      busy: false,
      actionError: null,
    };
    await render(<Screen />);
    expect(screen.queryByTestId(`${prefix}-watch-card`)).toBeNull();
    expect(screen.queryByTestId(`${prefix}-show-answer`)).toBeNull();
    expect(screen.getByTestId(`${prefix}-done`)).toBeTruthy();
  });

  it('Premium Plus (no reward at all): never a Watch card', async () => {
    mockState = {
      status: 'ready',
      play: held(gameId, { status: 'playing', unlimitedLives: true, livesLeft: null, reward: null }),
      busy: false,
      actionError: null,
    };
    await render(<Screen />);
    expect(screen.queryByTestId(`${prefix}-watch-card`)).toBeNull();
    expect(screen.queryByTestId(`${prefix}-show-answer`)).toBeNull();
  });
});

describe('Quiz while held', () => {
  it('shows only the answered questions, not the next one', async () => {
    mockState = { status: 'ready', play: held('quiz'), busy: false, actionError: null };
    await render(<QuizScreen />);
    expect(screen.getAllByTestId('quiz-review-row')).toHaveLength(3);
    expect(screen.queryByText('Subject 3’s position?')).toBeNull();
    expect(screen.queryByTestId('quiz-option-0')).toBeNull();
  });
});

describe('Guess the player while held', () => {
  it('no answer card: the lives row with none left', async () => {
    mockState = { status: 'ready', play: held('guess_player'), busy: false, actionError: null };
    await render(<GuessThePlayerScreen />);
    expect(screen.queryByTestId('guess-answer')).toBeNull();
    expect(screen.getByTestId('guess-lives')).toBeTruthy();
  });
});
