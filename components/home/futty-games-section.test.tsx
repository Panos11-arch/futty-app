// G1: Home's Futty Games section.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { FuttyGamesSection } from './futty-games-section';

let mockState: Record<string, unknown>;
const mockReload = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useFocusEffect: jest.fn(),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/use-games', () => ({ useGamesHub: () => ({ ...mockState, reload: mockReload }) }));

const game = {
  id: 'guess_player',
  title: 'Guess the player',
  subtitle: 'Six clues, one footballer',
  available: true,
  status: 'play',
  livesLeft: 3,
};
const ready = (over: Record<string, unknown> = {}, games: unknown[] = [game]) => ({
  status: 'ready',
  today: { streak: 0, livesPerDay: 3, games, ...over },
  yesterday: [],
});

beforeEach(() => {
  jest.clearAllMocks();
  mockState = ready();
});

it('shows a skeleton while loading', async () => {
  mockState = { status: 'loading' };
  await render(<FuttyGamesSection refreshSignal={0} />);
  expect(screen.getByTestId('home-futty-games-skeleton')).toBeTruthy();
});

it('an error: one line and Try again', async () => {
  mockState = { status: 'error', message: 'x' };
  await render(<FuttyGamesSection refreshSignal={0} />);
  expect(screen.getByText('Could not load Futty Games.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Try again'));
  expect(mockReload).toHaveBeenCalled();
});

it('hidden with no game today', async () => {
  mockState = ready({}, [{ ...game, available: false }]);
  await render(<FuttyGamesSection refreshSignal={0} />);
  expect(screen.queryByTestId('home-futty-games')).toBeNull();
});

it('today’s games; Play opens the game, See all the hub', async () => {
  await render(<FuttyGamesSection refreshSignal={0} />);
  expect(screen.getByText('Futty Games')).toBeTruthy();
  expect(screen.getByText('Guess the player')).toBeTruthy();
  expect(screen.queryByTestId('home-futty-games-streak')).toBeNull();
  await fireEvent.press(screen.getByTestId('games-play-guess_player'));
  expect(router.push).toHaveBeenLastCalledWith('/games/guess-the-player');
  await fireEvent.press(screen.getByText('See all'));
  expect(router.push).toHaveBeenLastCalledWith('/games');
});

it('shows the streak once there is one', async () => {
  mockState = ready({ streak: 4 });
  await render(<FuttyGamesSection refreshSignal={0} />);
  expect(screen.getByText('Streak 4 days')).toBeTruthy();
});

it('reloads on pull to refresh', async () => {
  const { rerender } = await render(<FuttyGamesSection refreshSignal={0} />);
  await rerender(<FuttyGamesSection refreshSignal={1} />);
  expect(mockReload).toHaveBeenCalled();
});
