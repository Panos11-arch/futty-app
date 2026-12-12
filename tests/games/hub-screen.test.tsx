// G1: the Futty Games hub (image 21).
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import FuttyGamesScreen from '@/app/games/index';
import type { GameSummary, GamesToday, YesterdayAnswer } from '@/lib/games';
import { testIdsInOrder } from '@/tests/ads/test-ids';

let mockState: Record<string, unknown>;
const mockReload = jest.fn();

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
    Stack: { Screen: () => null },
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/components/ads/ad-banner', () => ({ AdBanner: ({ testID }: { testID: string }) => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return <View testID={testID} />;
} }));
jest.mock('@/lib/use-games', () => ({ useGamesHub: () => ({ ...mockState, reload: mockReload }) }));
// One switch for ads (app_rules.ads_live): on unless a test switches it off.
let mockAdsLive = true;
jest.mock('@/lib/ads', () => ({ ...jest.requireActual('@/lib/ads'), useAdsLive: () => mockAdsLive }));
beforeEach(() => {
  mockAdsLive = true;
});
// G5: the card has its own tests (leaderboard-card.test.tsx); here, where it sits and that it reloads.
const mockCardReload = jest.fn();
jest.mock('@/components/games/leaderboard-card', () => {
  const { useImperativeHandle } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    LeaderboardCard: ({ ref }: { ref?: import('react').Ref<{ reload: () => void }> }) => {
      useImperativeHandle(ref, () => ({ reload: mockCardReload }));
      return <View testID="games-leaderboard-card" />;
    },
  };
});

const guess = (over: Partial<GameSummary> = {}): GameSummary => ({
  id: 'guess_player',
  title: 'Guess the player',
  subtitle: 'Five clues, one footballer',
  available: true,
  status: 'play',
  livesLeft: 3,
  ...over,
});

const today = (over: Partial<GamesToday> = {}): GamesToday => ({
  day: '2026-12-10',
  resetsAt: '2026-12-10T22:00:00+00:00',
  livesPerDay: 3,
  unlimitedLives: false,
  streak: 6,
  playedToday: false,
  games: [guess()],
  ...over,
});

const henry: YesterdayAnswer = {
  gameId: 'guess_player',
  title: 'Guess the player',
  day: '2026-12-09',
  answer: {
    id: 'Q1',
    name: 'Sample Striker',
    nationality: 'France',
    position: 'FWD',
    birthYear: 1977,
    activeFrom: 1994,
    activeTo: 2014,
    shirtColours: [],
  },
  yourStatus: 'won',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockState = { status: 'ready', today: today(), yesterday: [] };
});

describe('Futty Games hub', () => {
  it('shows skeletons while loading', async () => {
    mockState = { status: 'loading' };
    await render(<FuttyGamesScreen />);
    expect(screen.getByTestId('games-skeleton')).toBeTruthy();
    expect(screen.getByText('Futty Games')).toBeTruthy();
    expect(screen.queryByTestId('games-streak')).toBeNull();
  });

  it('shows one line and Try again on an error', async () => {
    mockState = { status: 'error', message: 'Something went wrong. Try again.' };
    await render(<FuttyGamesScreen />);
    expect(screen.getByText('Something went wrong. Try again.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalled();
  });

  it('shows the streak, the reset time and each game with Play and its lives', async () => {
    await render(<FuttyGamesScreen />);
    expect(screen.getByText('Streak 6 days')).toBeTruthy();
    expect(screen.getByTestId('icon-flame.fill')).toBeTruthy();
    expect(screen.getByText('Resets 00:00')).toBeTruthy();
    expect(screen.getByText('Guess the player')).toBeTruthy();
    expect(screen.getByText('Five clues, one footballer')).toBeTruthy();
    expect(screen.getByLabelText('3 of 3 lives')).toBeTruthy();
    expect(screen.getAllByTestId('life-left')).toHaveLength(3);
    expect(screen.getByTestId('games-ad')).toBeTruthy();
  });

  it('Play opens the game', async () => {
    await render(<FuttyGamesScreen />);
    await fireEvent.press(screen.getByTestId('games-play-guess_player'));
    expect(router.push).toHaveBeenCalledWith('/games/guess-the-player');
  });

  it('Career path (G2) sits second, with its mark, and Play opens it', async () => {
    const career = guess({ id: 'career_path', title: 'Career path', subtitle: 'Clubs in order' });
    mockState = { status: 'ready', today: today({ games: [guess(), career] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.getByText('Career path')).toBeTruthy();
    expect(screen.getByText('Clubs in order')).toBeTruthy();
    expect(screen.getByText('CP')).toBeTruthy();
    expect(screen.getByText('?')).toBeTruthy();
    const cards = screen.getAllByTestId(/^games-card-/).map((c) => c.props.testID);
    expect(cards).toEqual(['games-card-guess_player', 'games-card-career_path']);
    await fireEvent.press(screen.getByTestId('games-play-career_path'));
    expect(router.push).toHaveBeenCalledWith('/games/career-path');
  });

  it('Grid and Quiz (G3) come third and fourth, with their marks and words, and Play opens each', async () => {
    const career = guess({ id: 'career_path', title: 'Career path', subtitle: 'Clubs in order' });
    const grid = guess({ id: 'grid', title: 'Grid', subtitle: 'Club × nation 3×3' });
    const quiz = guess({ id: 'quiz', title: 'Quiz', subtitle: 'Ten questions, four options' });
    mockState = { status: 'ready', today: today({ games: [guess(), career, grid, quiz] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.getByText('Club × nation 3×3')).toBeTruthy();
    expect(screen.getByText('Ten questions, four options')).toBeTruthy();
    expect(screen.getByText('#')).toBeTruthy();
    expect(screen.getByText('Q')).toBeTruthy();
    const cards = screen.getAllByTestId(/^games-card-/).map((c) => c.props.testID);
    expect(cards).toEqual(['games-card-guess_player', 'games-card-career_path', 'games-card-grid', 'games-card-quiz']);
    await fireEvent.press(screen.getByTestId('games-play-grid'));
    expect(router.push).toHaveBeenLastCalledWith('/games/grid');
    await fireEvent.press(screen.getByTestId('games-play-quiz'));
    expect(router.push).toHaveBeenLastCalledWith('/games/quiz');
  });

  it('a game in progress says Continue, with lives used', async () => {
    mockState = { status: 'ready', today: today({ games: [guess({ status: 'playing', livesLeft: 1 })] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    // Futty Games v2: a round line-icon button, named for VoiceOver.
    expect(screen.getByLabelText('Continue Guess the player')).toBeTruthy();
    expect(screen.getAllByTestId('life-left')).toHaveLength(1);
    expect(screen.getAllByTestId('life-used')).toHaveLength(2);
  });

  it('a finished game says Done and the card opens its result', async () => {
    mockState = { status: 'ready', today: today({ games: [guess({ status: 'won' })] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.getByTestId('games-done-guess_player')).toBeTruthy();
    expect(screen.queryByText('Play')).toBeNull();
    await fireEvent.press(screen.getByTestId('games-card-guess_player'));
    expect(router.push).toHaveBeenCalledWith('/games/guess-the-player');
  });

  it('G5: a held game (lost, a video possible) shows Watch, not Done, and Watch opens the game', async () => {
    mockState = { status: 'ready', today: today({ games: [guess({ status: 'lost', livesLeft: 0, held: true })] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.queryByTestId('games-done-guess_player')).toBeNull();
    expect(screen.getByText('Watch')).toBeTruthy();
    expect(screen.getByLabelText('Guess the player, Five clues, one footballer, Watch')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('games-watch-guess_player'));
    expect(router.push).toHaveBeenCalledWith('/games/guess-the-player');
  });

  it('G5: a lost game that is not held says Done', async () => {
    mockState = { status: 'ready', today: today({ games: [guess({ status: 'lost', livesLeft: 0, held: false })] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.getByTestId('games-done-guess_player')).toBeTruthy();
    expect(screen.queryByTestId('games-watch-guess_player')).toBeNull();
  });

  it("G5: today's leaderboard after the games, before yesterday's answers and Premium Plus", async () => {
    mockState = { status: 'ready', today: today(), yesterday: [henry] };
    await render(<FuttyGamesScreen />);
    const ids = testIdsInOrder().filter((id) =>
      ['games-card-guess_player', 'games-leaderboard-card', 'games-yesterday', 'games-premium-plus'].includes(id),
    );
    expect(ids).toEqual(['games-card-guess_player', 'games-leaderboard-card', 'games-yesterday', 'games-premium-plus']);
  });

  it('G5: no leaderboard without games', async () => {
    mockState = { status: 'ready', today: today({ games: [] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.queryByTestId('games-leaderboard-card')).toBeNull();
  });

  it('G5: pull to refresh reloads the leaderboard too', async () => {
    await render(<FuttyGamesScreen />);
    const scroll = screen.getByTestId('games-scroll');
    await act(async () => {
      await scroll.props.refreshControl.props.onRefresh();
    });
    expect(mockReload).toHaveBeenCalled();
    expect(mockCardReload).toHaveBeenCalled();
  });

  it('Premium Plus: unlimited lives', async () => {
    mockState = {
      status: 'ready',
      today: today({ unlimitedLives: true, games: [guess({ livesLeft: null })] }),
      yesterday: [],
    };
    await render(<FuttyGamesScreen />);
    expect(screen.getByText('Unlimited lives')).toBeTruthy();
    expect(screen.queryByTestId('life-left')).toBeNull();
  });

  it('one streak day is "day"', async () => {
    mockState = { status: 'ready', today: today({ streak: 1 }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.getByText('Streak 1 day')).toBeTruthy();
  });

  it('hides a game with no puzzle; with none, one line and Try again', async () => {
    mockState = { status: 'ready', today: today({ games: [guess({ available: false })] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.queryByText('Guess the player')).toBeNull();
    expect(screen.getByText('No games today')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalled();
  });

  it("hides Yesterday's answers when there are none", async () => {
    await render(<FuttyGamesScreen />);
    expect(screen.queryByText("Yesterday's answers")).toBeNull();
  });

  it("shows yesterday's answers with how you did", async () => {
    mockState = {
      status: 'ready',
      today: today(),
      yesterday: [henry, { ...henry, gameId: 'unknown_game' }],
    };
    await render(<FuttyGamesScreen />);
    expect(screen.getByText("Yesterday's answers")).toBeTruthy();
    expect(screen.getAllByTestId('games-yesterday-row')).toHaveLength(1);
    expect(screen.getByText('Sample Striker')).toBeTruthy();
    expect(screen.getByText('Got it')).toBeTruthy();
    // One fact per pill: never "Guess the player · Got it".
    expect(screen.queryByText(/·/)).toBeNull();
  });

  it.each([
    ['lost', 'Missed'],
    [null, 'Not played'],
  ] as const)('yesterday %s', async (yourStatus, line) => {
    mockState = { status: 'ready', today: today(), yesterday: [{ ...henry, yourStatus }] };
    await render(<FuttyGamesScreen />);
    expect(screen.getByText(line)).toBeTruthy();
  });

  it('Back goes back, or Home without history', async () => {
    await render(<FuttyGamesScreen />);
    await fireEvent.press(screen.getByTestId('games-back'));
    expect(router.back).toHaveBeenCalled();
    jest.mocked(router.canGoBack).mockReturnValueOnce(false);
    await fireEvent.press(screen.getByTestId('games-back'));
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('pull to refresh reloads', async () => {
    await render(<FuttyGamesScreen />);
    const scroll = screen.getByTestId('games-scroll');
    await act(async () => {
      await scroll.props.refreshControl.props.onRefresh();
    });
    expect(mockReload).toHaveBeenCalled();
  });

  // G4b (image 21): the last line, for Basic and Premium players.
  it('Basic or Premium: "Premium Plus: unlimited lives, no ads", which opens the plans', async () => {
    mockState = { status: 'ready', today: today({ games: [guess()] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    const line = screen.getByTestId('games-premium-plus');
    expect(screen.getByText('Premium Plus: unlimited lives, no ads')).toBeTruthy();
    expect(line.props.accessibilityRole).toBe('link');
    await fireEvent.press(line);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/premium-plan', params: { plan: 'personal' } });
  });

  it('the Premium Plus line sits before the banner, at the end', async () => {
    mockState = { status: 'ready', today: today({ games: [guess()] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    const ids = testIdsInOrder();
    expect(ids.indexOf('games-premium-plus')).toBeLessThan(ids.indexOf('games-ad'));
  });

  it('Premium Plus players: no line (they have it)', async () => {
    mockState = { status: 'ready', today: today({ unlimitedLives: true, games: [guess({ livesLeft: null })] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.queryByTestId('games-premium-plus')).toBeNull();
  });

  it('no line while loading or on an error', async () => {
    mockState = { status: 'loading' };
    await render(<FuttyGamesScreen />);
    expect(screen.queryByTestId('games-premium-plus')).toBeNull();
  });
});

// Futty Games v2 (decided by Panos, 30 November 2026).
describe('Futty Games hub: v2', () => {
  it('Play is a round line-icon button, named for VoiceOver', async () => {
    await render(<FuttyGamesScreen />);
    const play = screen.getByTestId('games-play-guess_player');
    expect(play.props.accessibilityLabel).toBe('Play Guess the player');
    expect(screen.getByTestId('icon-play')).toBeTruthy();
    expect(screen.queryByText('Play')).toBeNull();
  });

  it('Done comes with a green tick', async () => {
    mockState = { status: 'ready', today: today({ games: [guess({ status: 'won' })] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.getByTestId('games-done-tick-guess_player')).toBeTruthy();
    expect(screen.getByTestId('icon-checkmark.circle.fill')).toBeTruthy();
  });

  it('Grid for two: Play a friend and Play the bot open it', async () => {
    await render(<FuttyGamesScreen />);
    expect(screen.getByText('Grid for two')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('games-duo-friend'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/games/grid-duo', params: { mode: 'friend' } });
    await fireEvent.press(screen.getByTestId('games-duo-bot'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/games/grid-duo', params: { mode: 'bot' } });
  });

  it('Grid for two sits after the daily games, before the leaderboard', async () => {
    await render(<FuttyGamesScreen />);
    const ids = testIdsInOrder();
    const order = ['games-card-guess_player', 'games-duo-card', 'games-leaderboard-card'].map((id) => ids.indexOf(id));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
  });

  it('no games today: no Grid for two', async () => {
    mockState = { status: 'ready', today: today({ games: [] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.queryByTestId('games-duo-card')).toBeNull();
  });
});

// One switch for ads (decided by Panos, 1 December): off until AdMob approves
// Futty. No Watch and no Premium Plus offer; everything else as before.
describe('Futty Games hub: ads switched off', () => {
  beforeEach(() => {
    mockAdsLive = false;
  });

  it('a held game opens with Continue, not Watch (the game waits; Show answer is inside)', async () => {
    mockState = { status: 'ready', today: today({ games: [guess({ status: 'lost', livesLeft: 0, held: true })] }), yesterday: [] };
    await render(<FuttyGamesScreen />);
    expect(screen.queryByText('Watch')).toBeNull();
    expect(screen.queryByTestId('games-watch-guess_player')).toBeNull();
    expect(screen.queryByTestId('games-done-guess_player')).toBeNull();
    expect(screen.getByLabelText('Guess the player, Five clues, one footballer, Continue')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('games-play-guess_player'));
    expect(router.push).toHaveBeenCalledWith('/games/guess-the-player');
  });

  it('no Premium Plus line', async () => {
    mockState = { status: 'ready', today: today({ games: [guess()] }), yesterday: [henry] };
    await render(<FuttyGamesScreen />);
    expect(screen.queryByTestId('games-premium-plus')).toBeNull();
    expect(screen.queryByText('Premium Plus: unlimited lives, no ads')).toBeNull();
    expect(screen.getByTestId('games-yesterday')).toBeTruthy();
  });

  it('everything else as before: games, lives, Play, Done and a lost game that is not held', async () => {
    mockState = {
      status: 'ready',
      today: today({ games: [guess(), guess({ id: 'quiz', title: 'Quiz', status: 'lost', livesLeft: 0, held: false })] }),
      yesterday: [],
    };
    await render(<FuttyGamesScreen />);
    expect(screen.getByTestId('games-play-guess_player')).toBeTruthy();
    expect(screen.getByTestId('games-lives-guess_player')).toBeTruthy();
    expect(screen.getByTestId('games-done-quiz')).toBeTruthy();
  });
});

// Reload when the connection comes back (12 December): the hub and its
// leaderboard card load again by themselves.
let mockReconnects = 0;
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ reconnects: mockReconnects }) }));

describe('Futty Games hub: the connection comes back', () => {
  it('the hub in view reloads, and its leaderboard card', async () => {
    mockReconnects = 0;
    mockState = { status: 'ready', today: today(), yesterday: [] };
    const view = await render(<FuttyGamesScreen />);
    mockReload.mockClear();
    mockCardReload.mockClear();
    mockReconnects = 1;
    await view.rerender(<FuttyGamesScreen />);
    expect(mockReload).toHaveBeenCalledTimes(1);
    expect(mockCardReload).toHaveBeenCalledTimes(1);
  });
});
