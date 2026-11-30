// S20B: futtyapp://next-game, what tapping the lock screen's next game opens:
// the player's next booking (the one in its window, else the next one),
// else My Bookings. Loading, error with Try again, signed out.
import { fireEvent, render, screen } from '@testing-library/react-native';

import NextGameScreen from '@/app/next-game';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  router: { replace: (...a: unknown[]) => mockReplace(...a) },
  Stack: { Screen: () => null },
}));

let mockUser: { id: string } | null = { id: 'me' };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));

const mockFetch = jest.fn();
jest.mock('@/lib/next-game', () => ({
  ...jest.requireActual('@/lib/next-game'),
  fetchMyNextGames: (...a: unknown[]) => mockFetch(...a),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

beforeEach(() => {
  mockReplace.mockReset();
  mockFetch.mockReset();
  mockUser = { id: 'me' };
});

const soon = (id: string, hoursAhead: number) => {
  const kickoff = new Date(Date.now() + hoursAhead * 3600_000);
  return {
    bookingId: id,
    kickoffAt: kickoff.toISOString(),
    endsAt: new Date(kickoff.getTime() + 3600_000).toISOString(),
    joinedAt: new Date(Date.now() - 86400_000).toISOString(),
  };
};

it('opens the next booking, replacing itself', async () => {
  mockFetch.mockResolvedValue([soon('b1', 3), soon('b2', 30)]);
  await render(<NextGameScreen />);
  expect(screen.getByTestId('next-game-screen')).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledWith('me', expect.any(Date));
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
});

it('no game: My Bookings', async () => {
  mockFetch.mockResolvedValue([]);
  await render(<NextGameScreen />);
  expect(mockReplace).toHaveBeenCalledWith('/my-bookings');
});

it('loading: a skeleton', async () => {
  mockFetch.mockReturnValue(new Promise(() => undefined));
  await render(<NextGameScreen />);
  expect(screen.getByTestId('next-game-loading')).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();
});

it('offline: one line and Try again, which tries again', async () => {
  mockFetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([soon('b1', 3)]);
  await render(<NextGameScreen />);
  expect(screen.getByText("Couldn't open your next game. Try again.")).toBeTruthy();
  await fireEvent.press(screen.getByTestId('next-game-retry'));
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
});

it('signed out: Home, which asks him to sign in', async () => {
  mockUser = null;
  await render(<NextGameScreen />);
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith('/');
});
