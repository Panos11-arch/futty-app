// S20C: Home's opponent pop-up: on focus it asks my_open_opponent_offers and
// shows the first offer still waiting on me, once per offer on this device.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { OpponentOfferPopup } from '@/components/match/opponent/opponent-offer-popup';
import { needsMe, shownKey } from '@/lib/match/use-opponent-offer-popup';

const mockOpen = jest.fn();
const mockFetch = jest.fn();
const mockAnswer = jest.fn();
let mockFocus: () => void = () => {};

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useFocusEffect: (effect: () => void) => {
      mockFocus = effect;
      useEffect(effect, [effect]);
    },
  };
});
jest.mock('@stripe/stripe-react-native', () => ({
  usePaymentSheet: () => ({ initPaymentSheet: jest.fn(), presentPaymentSheet: jest.fn() }),
}));
jest.mock('@/lib/haptics', () => ({ haptic: { success: jest.fn(), error: jest.fn(), tap: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/match/opponent', () => ({
  ...jest.requireActual('@/lib/match/opponent'),
  fetchMyOpenOpponentOffers: (...a: unknown[]) => mockOpen(...a),
  fetchOpponentOffer: (...a: unknown[]) => mockFetch(...a),
  answerOpponentOffer: (...a: unknown[]) => mockAnswer(...a),
}));

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  offer_id: id,
  booking_id: 'b1',
  expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  my_side: 'b',
  status: 'open',
  answered: false,
  ...extra,
});

const offer = (id: string) => ({
  id,
  status: 'open',
  expires_at: new Date(Date.now() + 3_000_000).toISOString(),
  my_side: 'b',
  booking_id: 'b1',
  kickoff_at: '2026-12-03T18:00:00Z',
  format: '5-a-side',
  losers_pay: false,
  venue_name: 'Arena',
  pitch_names: [],
  team_a: { id: 'ta', name: 'Lions', kit_colour: null, city: null, level: 6, provisional: false, rank: null },
  team_b: { id: 'tb', name: 'United', kit_colour: null, city: null, level: 6.5, provisional: false, rank: null },
  other_form: [],
  other_members: [],
  your_share: { kind: 'per_player', amount_cents: 480 },
  your_share_all: null,
  a_accepted: false,
  b_accepted: false,
  can_answer: true,
});

const originalOS = Platform.OS;

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  Platform.OS = 'android';
  mockFetch.mockImplementation(async (id: string) => offer(id));
});

afterEach(() => {
  Platform.OS = originalOS;
});

it('waiting on me: open and unanswered, or agreed and unpaid', () => {
  expect(needsMe(row('o1') as never)).toBe(true);
  expect(needsMe(row('o1', { answered: true }) as never)).toBe(false);
  expect(needsMe(row('o1', { status: 'agreed', answered: true }) as never)).toBe(true);
});

it('shows an open offer once, and not again on the next focus', async () => {
  mockOpen.mockResolvedValue([row('o1')]);
  await render(<OpponentOfferPopup />);
  expect(await screen.findByTestId('opponent-offer-card')).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledWith('o1');
  expect(await AsyncStorage.getItem(shownKey('me', 'o1'))).toBe('true');

  await fireEvent.press(screen.getByTestId('opponent-offer-team-a'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'ta' } });
  await waitFor(() => expect(screen.queryByTestId('opponent-offer-card')).toBeNull());

  // Home is focused again: same offer, no pop-up.
  mockFocus();
  await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(2));
  expect(screen.queryByTestId('opponent-offer-card')).toBeNull();
});

it('skips an offer already shown and shows the next', async () => {
  await AsyncStorage.setItem(shownKey('me', 'o1'), 'true');
  mockOpen.mockResolvedValue([row('o1'), row('o2')]);
  await render(<OpponentOfferPopup />);
  await screen.findByTestId('opponent-offer-card');
  expect(mockFetch).toHaveBeenCalledWith('o2');
});

it('nothing waiting, or the server fails: no pop-up', async () => {
  mockOpen.mockResolvedValueOnce([row('o1', { answered: true })]);
  await render(<OpponentOfferPopup />);
  await waitFor(() => expect(mockOpen).toHaveBeenCalled());
  expect(screen.queryByTestId('opponent-offer-card')).toBeNull();
  mockOpen.mockRejectedValueOnce(new Error('x'));
  mockFocus();
  await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(2));
  expect(screen.queryByTestId('opponent-offer-card')).toBeNull();
});

it('declining closes the pop-up', async () => {
  mockOpen.mockResolvedValue([row('o1')]);
  mockAnswer.mockResolvedValue({ answer: { status: 'declined', offer_id: 'o1' } });
  await render(<OpponentOfferPopup />);
  await fireEvent.press(await screen.findByTestId('opponent-offer-decline'));
  await waitFor(() => expect(screen.queryByTestId('opponent-offer-card')).toBeNull());
  expect(router.push).not.toHaveBeenCalled();
});

it('on iOS it moves on only once the Modal has gone', async () => {
  Platform.OS = 'ios';
  mockOpen.mockResolvedValue([row('o1', { status: 'agreed', answered: true })]);
  mockFetch.mockResolvedValue({ ...offer('o1'), status: 'agreed', b_accepted: true, a_accepted: true, can_answer: false });
  await render(<OpponentOfferPopup />);
  const pay = await screen.findByTestId('opponent-offer-pay');
  const modal = screen.getByTestId('opponent-offer-popup');
  await fireEvent.press(pay);
  expect(router.push).not.toHaveBeenCalled();
  await act(async () => modal.props.onDismiss());
  expect(router.push).toHaveBeenCalledWith({ pathname: '/booking-payment', params: { bookingId: 'b1' } });
});

// I1: Home's invite pop-up waits while this one checks for an offer or shows
// one, and opens once it has closed (iOS shows one Modal at a time).
describe('I1: tells Home when it is busy', () => {
  it('busy while it checks and while an offer shows; free once it has closed', async () => {
    let finish: (rows: unknown[]) => void = () => {};
    mockOpen.mockReturnValue(new Promise((r) => (finish = r)));
    mockAnswer.mockResolvedValue({ answer: { status: 'declined', offer_id: 'o1' } });
    const busy: boolean[] = [];
    await render(<OpponentOfferPopup onBusyChange={(b) => busy.push(b)} />);
    expect(busy.at(-1)).toBe(true);
    await act(async () => finish([row('o1')]));
    await screen.findByTestId('opponent-offer-card');
    expect(busy.at(-1)).toBe(true);
    await fireEvent.press(screen.getByTestId('opponent-offer-decline'));
    await waitFor(() => expect(screen.queryByTestId('opponent-offer-card')).toBeNull());
    expect(busy.at(-1)).toBe(false);
  });

  it('on iOS it stays busy until the Modal has gone (onClosed)', async () => {
    Platform.OS = 'ios';
    mockOpen.mockResolvedValue([row('o1')]);
    mockAnswer.mockResolvedValue({ answer: { status: 'declined', offer_id: 'o1' } });
    const busy: boolean[] = [];
    await render(<OpponentOfferPopup onBusyChange={(b) => busy.push(b)} />);
    const decline = await screen.findByTestId('opponent-offer-decline');
    const modal = screen.getByTestId('opponent-offer-popup');
    await fireEvent.press(decline);
    expect(busy.at(-1)).toBe(true);
    await act(async () => modal.props.onDismiss());
    expect(busy.at(-1)).toBe(false);
  });

  it('nothing waiting, or the server fails: free once it has asked', async () => {
    mockOpen.mockResolvedValueOnce([]);
    const busy: boolean[] = [];
    await render(<OpponentOfferPopup onBusyChange={(b) => busy.push(b)} />);
    await waitFor(() => expect(busy.at(-1)).toBe(false));
    mockOpen.mockRejectedValueOnce(new Error('x'));
    await act(async () => mockFocus());
    await waitFor(() => expect(busy.at(-1)).toBe(false));
    expect(busy).toContain(true);
  });
});
