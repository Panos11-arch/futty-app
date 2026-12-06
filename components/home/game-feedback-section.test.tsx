// Home's "How was the game at <venue>?" (N3, spec 05 section 17, place 3).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { GameFeedbackSection } from '@/components/home/game-feedback-section';
import { CASES, expectNotCut, show } from '../../tests/r4c/scale';

let mockDue: Record<string, unknown> = { status: 'loading' };
const mockReload = jest.fn();
const mockDismiss = jest.fn();
const mockSubmit = jest.fn();

jest.mock('@/lib/match/use-match-log', () => ({
  useMyGameFeedbackDue: () => ({ ...mockDue, reload: mockReload }),
}));
jest.mock('@/lib/match/game-feedback-api', () => ({
  dismissGameFeedback: (...a: unknown[]) => mockDismiss(...a),
  submitGameFeedback: (...a: unknown[]) => mockSubmit(...a),
}));
// N3b: a comment goes through the text check (review-text).
const mockSendComment = jest.fn();
jest.mock('@/lib/venue-reviews', () => ({
  sendFeedbackComment: (...a: unknown[]) => mockSendComment(...a),
  fetchMyReviewShowsName: () => Promise.resolve(true),
}));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../../tests/r4c/scale')>('../../tests/r4c/scale').windowDimensionsMock(),
);

const VENUE = 'Nuevo Campo Football Centre Strovolos';
const GAME = { match_id: 'm1', venue_id: 'v1', venue_name: VENUE, ends_at: '2026-12-04T19:00:00Z' };

beforeEach(() => {
  mockReload.mockReset();
  mockDismiss.mockReset();
  mockSubmit.mockReset();
  mockSendComment.mockReset();
});

describe('GameFeedbackSection', () => {
  it('loading: nothing (no jump under the quick actions); nothing to ask: nothing', async () => {
    mockDue = { status: 'loading' };
    const view = await render(<GameFeedbackSection refreshSignal={0} />);
    expect(screen.queryByTestId('home-game-feedback-section')).toBeNull();
    mockDue = { status: 'ready', due: [] };
    await view.rerender(<GameFeedbackSection refreshSignal={0} />);
    expect(screen.queryByTestId('home-game-feedback-section')).toBeNull();
  });

  it('an error: one line and Try again', async () => {
    mockDue = { status: 'error', message: 'boom' };
    await render(<GameFeedbackSection refreshSignal={0} />);
    expect(screen.getByText('Could not load your games to rate.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalled();
  });

  it('a card per game the server lists (it stops listing one after 48 hours)', async () => {
    mockDue = { status: 'ready', due: [GAME, { ...GAME, match_id: 'm2', venue_name: 'Arena' }] };
    await render(<GameFeedbackSection refreshSignal={0} />);
    const card = within(screen.getByTestId('home-game-feedback-m1'));
    expect(card.getByRole('header', { name: `How was the game at ${VENUE}?` })).toBeTruthy();
    expect(card.getAllByRole('radio')).toHaveLength(5);
    expect(screen.getByTestId('home-game-feedback-m2')).toBeTruthy();
  });

  it('a game the server no longer lists (past 48 hours) has no card', async () => {
    mockDue = { status: 'ready', due: [{ ...GAME, match_id: 'm2' }] };
    await render(<GameFeedbackSection refreshSignal={0} />);
    expect(screen.queryByTestId('home-game-feedback-m1')).toBeNull();
  });

  it('choosing stars opens the sheet with them chosen; sending reloads Home\'s list', async () => {
    mockDue = { status: 'ready', due: [GAME] };
    mockSendComment.mockResolvedValue({ googleReviewUrl: 'https://g.page/r/x', error: null });
    await render(<GameFeedbackSection refreshSignal={0} />);
    await fireEvent.press(screen.getByTestId('home-game-feedback-m1-stars-4'));
    expect(screen.getByText('How was the game?')).toBeTruthy();
    expect(screen.getByTestId('game-feedback-sheet-stars-4').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.changeText(screen.getByTestId('game-feedback-sheet-comment'), 'Great lights');
    await fireEvent.press(screen.getByTestId('game-feedback-sheet-send'));
    expect(mockSendComment).toHaveBeenCalledWith('m1', 4, 'Great lights');
    expect(await screen.findByTestId('game-feedback-sheet-google')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('game-feedback-sheet-close'));
    await waitFor(() => expect(mockReload).toHaveBeenCalled());
  });

  it('Not now: not asked again; the list reloads', async () => {
    mockDue = { status: 'ready', due: [GAME] };
    mockDismiss.mockResolvedValue({ error: null });
    await render(<GameFeedbackSection refreshSignal={0} />);
    await fireEvent.press(screen.getByTestId('home-game-feedback-m1-not-now'));
    expect(mockDismiss).toHaveBeenCalledWith('m1');
    expect(mockReload).toHaveBeenCalled();
  });

  it('a failed Not now: one line and Try again', async () => {
    mockDue = { status: 'ready', due: [GAME] };
    mockDismiss.mockResolvedValueOnce({ error: { message: 'boom' } }).mockResolvedValueOnce({ error: null });
    await render(<GameFeedbackSection refreshSignal={0} />);
    await fireEvent.press(screen.getByTestId('home-game-feedback-m1-not-now'));
    expect(await screen.findByText("That didn't go through. Try again.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReload).toHaveBeenCalled();
  });

  it('pull to refresh reloads it', async () => {
    mockDue = { status: 'ready', due: [GAME] };
    const view = await render(<GameFeedbackSection refreshSignal={0} />);
    await view.rerender(<GameFeedbackSection refreshSignal={1} />);
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it.each(CASES)('%s, %s: the venue is never cut', async (scheme, _l, slider, phone) => {
    mockDue = { status: 'ready', due: [GAME] };
    await show(<GameFeedbackSection refreshSignal={0} />, scheme, slider, phone);
    expectNotCut(`How was the game at ${VENUE}?`);
    expect(screen.getByText('Not now').props.numberOfLines ?? 1).toBe(1);
  });
});
