// N3 (spec 05 section 17, place 2): the game_feedback notification opens
// /match/game-feedback for one game. Its status has no time limit, so the
// card still shows 49 hours after the game, as long as the player hasn't
// answered or said Not now.
import '../navigation/mocks';

import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import GameFeedbackScreen from '@/app/match/game-feedback';
import { CASES, expectNotCut, show } from '../r4c/scale';

let mockState: Record<string, unknown> = { status: 'loading' };
const mockReload = jest.fn();
const mockUseStatus = jest.fn();
const mockDismiss = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'm1' }),
}));
jest.mock('@/lib/match/use-match-log', () => ({
  useGameFeedbackStatus: (...a: unknown[]) => {
    mockUseStatus(...a);
    return { ...mockState, reload: mockReload };
  },
}));
jest.mock('@/lib/match/game-feedback-api', () => ({
  submitGameFeedback: jest.fn(),
  dismissGameFeedback: (...a: unknown[]) => mockDismiss(...a),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

const VENUE = 'Nuevo Campo Football Centre Strovolos';
const openMatch = { pathname: '/match/[id]', params: { id: 'm1' } };

beforeEach(() => {
  mockReload.mockReset();
  mockDismiss.mockReset();
  jest.mocked(router.replace).mockClear();
});

describe('/match/game-feedback', () => {
  it('loads this game\'s status: a skeleton first', async () => {
    mockState = { status: 'loading' };
    await render(<GameFeedbackScreen />);
    expect(mockUseStatus).toHaveBeenCalledWith('m1');
    expect(screen.getByTestId('game-feedback-skeleton')).toBeTruthy();
  });

  it('an error: one line and Try again', async () => {
    mockState = { status: 'error', message: 'boom' };
    await render(<GameFeedbackScreen />);
    expect(screen.getByText('Could not load this game.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalled();
  });

  it('due, even 49 hours after the game: the question for this venue', async () => {
    mockState = readyWith({ due: true, venue_name: VENUE });
    await render(<GameFeedbackScreen />);
    expect(screen.getByRole('header', { name: VENUE })).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(5);
  });

  it('Not now: on to the match', async () => {
    mockState = readyWith({ due: true, venue_name: VENUE });
    mockDismiss.mockResolvedValue({ error: null });
    await render(<GameFeedbackScreen />);
    await fireEvent.press(screen.getByTestId('game-feedback-not-now'));
    expect(mockDismiss).toHaveBeenCalledWith('m1');
    expect(router.replace).toHaveBeenCalledWith(openMatch);
  });

  it('already answered or not asked: one line and Open match', async () => {
    mockState = readyWith({ due: false, venue_name: VENUE });
    await render(<GameFeedbackScreen />);
    expect(screen.getByText('Nothing to rate for this game.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('game-feedback-open-match'));
    expect(router.replace).toHaveBeenCalledWith(openMatch);
  });

  it("someone else's game: not found", async () => {
    mockState = readyWith(null);
    await render(<GameFeedbackScreen />);
    expect(screen.getByText('Game not found')).toBeTruthy();
  });

  it.each(CASES)('%s, %s: the venue is never cut', async (scheme, _l, slider, phone) => {
    mockState = readyWith({ due: true, venue_name: VENUE });
    await show(<GameFeedbackScreen />, scheme, slider, phone);
    expectNotCut(VENUE);
  });
});

function readyWith(status: { due: boolean; venue_name: string | null } | null) {
  return { status: 'ready', feedback: status };
}
