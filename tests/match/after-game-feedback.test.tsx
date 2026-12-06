// N3 (spec 05 section 17, place 1): "How was the game?" opens at the end of
// the after-game steps, when the captain logs or a player votes, if the
// server says the player is asked: one game's status, with no time limit, so
// logging 49 hours after the game still opens it. The screen moves on once
// the sheet has closed.
import '../navigation/mocks';

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import AfterGameScreen from '@/app/match/after-game';
import { mockMatchLog } from '@/lib/match/log-score-mock';
import { PAGE_OPEN, mockMatchPage, mockRoster } from '@/lib/match/mock';

let mockLog: Record<string, unknown> = { status: 'loading' };
const mockReloadLog = jest.fn();
const mockStatus = jest.fn();
const mockSubmit = jest.fn();
const mockDismiss = jest.fn();
let mockLoggedStatus = 'confirmed';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'm1' }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/match/use-match-log', () => ({
  useMatchLog: () => ({ ...mockLog, reload: mockReloadLog }),
}));
jest.mock('@/lib/match/use-match-page', () => ({
  useMatchPage: () => ({ status: 'ready', page: mockMatchPage(), reload: jest.fn() }),
  useMatchRoster: () => ({ status: 'ready', roster: mockRoster(), reload: jest.fn() }),
}));
jest.mock('@/lib/match/game-feedback-api', () => ({
  getGameFeedbackStatus: (...a: unknown[]) => mockStatus(...a),
  submitGameFeedback: (...a: unknown[]) => mockSubmit(...a),
  dismissGameFeedback: (...a: unknown[]) => mockDismiss(...a),
}));
// The flow and the vote are tested on their own: here they only finish.
jest.mock('@/components/match/log-score/log-score-flow', () => {
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    LogScoreFlow: ({ onLogged }: { onLogged: (s: string) => void }) => (
      <RN.Pressable testID="fake-log" onPress={() => onLogged(mockLoggedStatus)}>
        <RN.Text>Log</RN.Text>
      </RN.Pressable>
    ),
  };
});
jest.mock('@/components/match/match-motm', () => {
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    MatchMotm: ({ onVoted }: { onVoted: () => void }) => (
      <RN.Pressable testID="fake-vote" onPress={onVoted}>
        <RN.Text>Vote</RN.Text>
      </RN.Pressable>
    ),
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});

const DUE = { status: { due: true, venue_name: 'Nuevo Campo' }, error: null };
const NOT_DUE = { status: { due: false, venue_name: 'Nuevo Campo' }, error: null };

beforeEach(() => {
  mockLoggedStatus = 'confirmed';
  mockReloadLog.mockReset();
  mockStatus.mockReset();
  mockSubmit.mockReset();
  mockDismiss.mockReset();
  jest.mocked(router.replace).mockClear();
});

const openMatch = { pathname: '/match/[id]', params: { id: 'm1' } };

describe('After the game: "How was the game?"', () => {
  it('the captain logs (even 49 hours after the game): the sheet opens before the match does', async () => {
    mockLog = { status: 'ready', log: mockMatchLog() };
    mockStatus.mockResolvedValue(DUE);
    await render(<AfterGameScreen />);
    await fireEvent.press(screen.getByTestId('fake-log'));
    expect(mockStatus).toHaveBeenCalledWith('m1');
    expect(await screen.findByText('How was the game?')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Nuevo Campo' })).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('answering, then Done: the sheet closes and the match opens', async () => {
    mockLog = { status: 'ready', log: mockMatchLog() };
    mockStatus.mockResolvedValue(DUE);
    mockSubmit.mockResolvedValue({ googleReviewUrl: null, error: null });
    await render(<AfterGameScreen />);
    await fireEvent.press(screen.getByTestId('fake-log'));
    await fireEvent.press(await screen.findByTestId('game-feedback-sheet-stars-4'));
    await fireEvent.press(screen.getByTestId('game-feedback-sheet-send'));
    // N3b: stars only go straight to submit_game_feedback, with no comment.
    expect(mockSubmit).toHaveBeenCalledWith('m1', 4, null);
    await fireEvent.press(await screen.findByTestId('game-feedback-sheet-close'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(openMatch));
  });

  it('a score waiting for the other captain: after the sheet, the screen reloads', async () => {
    mockLoggedStatus = 'submitted';
    mockLog = { status: 'ready', log: mockMatchLog() };
    mockStatus.mockResolvedValue(DUE);
    mockDismiss.mockResolvedValue({ error: null });
    await render(<AfterGameScreen />);
    await fireEvent.press(screen.getByTestId('fake-log'));
    await fireEvent.press(await screen.findByTestId('game-feedback-sheet-not-now'));
    expect(mockDismiss).toHaveBeenCalledWith('m1');
    await waitFor(() => expect(mockReloadLog).toHaveBeenCalled());
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('not asked (already answered, or did not play): straight on to the match', async () => {
    mockLog = { status: 'ready', log: mockMatchLog() };
    mockStatus.mockResolvedValue(NOT_DUE);
    await render(<AfterGameScreen />);
    await fireEvent.press(screen.getByTestId('fake-log'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(openMatch));
    expect(screen.queryByText('How was the game?')).toBeNull();
  });

  it('the status could not be read: never blocks the player, straight on', async () => {
    mockLog = { status: 'ready', log: mockMatchLog() };
    mockStatus.mockResolvedValue({ status: null, error: { message: 'boom' } });
    await render(<AfterGameScreen />);
    await fireEvent.press(screen.getByTestId('fake-log'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(openMatch));
  });

  it('a player votes for man of the match: the sheet opens, then the match', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(PAGE_OPEN);
    mockLog = { status: 'ready', log: mockMatchLog({ writableSides: [], canLog: false }) };
    mockStatus.mockResolvedValue(DUE);
    mockDismiss.mockResolvedValue({ error: null });
    await render(<AfterGameScreen />);
    await fireEvent.press(screen.getByTestId('fake-vote'));
    expect(await screen.findByText('How was the game?')).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('game-feedback-sheet-not-now'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(openMatch));
    jest.restoreAllMocks();
  });
});
