// R5a bug A (Panos, 3 December): Booked loads the booking right after
// paying, while it still waits for Stripe's webhook, so the opposition is
// closed (booking_not_confirmed). Opened from paying and not confirmed yet,
// the screen waits for the confirmation for every booking (no team
// preselected) and loads it again, and loads it again when it comes back
// into focus. While it waits, a skeleton keeps the opposition's place.
import { act, render, screen, waitFor, within } from '@testing-library/react-native';

import BookingAfterPayScreen from '@/app/booking-after-pay';
import type { BookingDetailData } from '@/lib/booking-detail';
import { bookerDetail } from '@/lib/booking-detail.fixtures';
import { v2Fixture } from '@/lib/booking-opposition.fixtures';
import { primeRules } from '@/lib/rules.fixtures';

let mockParams: Record<string, string> = {};
let mockFocus: (() => void) | null = null;
jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({ addListener: () => () => undefined }),
  useFocusEffect: (effect: () => void) => {
    mockFocus = effect;
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]);
  },
  Stack: { Screen: () => null },
}));
const mockFetchDetail = jest.fn();
jest.mock('@/lib/booking-detail', () => ({
  fetchBookingDetail: (...a: unknown[]) => mockFetchDetail(...a),
  shareText: () => 'Football at Arena.',
}));
jest.mock('@/lib/booking-opposition', () => ({
  ...jest.requireActual<typeof import('@/lib/booking-opposition')>('@/lib/booking-opposition'),
  fetchPlayAsTeams: jest.fn(async () => []),
}));
jest.mock('@/lib/use-invite-many', () => ({ useInviteMany: () => undefined }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-rules', () => ({ useRules: () => undefined }));
jest.mock('@/lib/venue-extras', () => ({ fetchVenueExtras: () => Promise.resolve(null) }));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('@/lib/community', () => ({ searchPlayers: jest.fn(async () => ({ data: [], error: null })) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
// The payment webhook is waited for; no real waiting in tests.
let mockSleep: () => Promise<void> = async () => {};
jest.mock('@/lib/start-match', () => {
  const actual = jest.requireActual<typeof import('@/lib/start-match')>('@/lib/start-match');
  return {
    ...actual,
    takeStartMatch: () => false,
    waitUntilConfirmed: (check: () => Promise<boolean>, opts: { tries: number; delayMs: number }) =>
      actual.waitUntilConfirmed(check, { ...opts, sleep: () => mockSleep() }),
  };
});

const sideA = v2Fixture().sides[0];
// Ahead of today, so the booking is live.
const KICKOFF = '2030-11-16T17:00:00+00:00';

/** A half pitch, side A's captain: closed until confirmed (booking_not_confirmed). */
function half(status: string): BookingDetailData {
  const confirmed = status === 'confirmed';
  const detail = bookerDetail({
    v2: v2Fixture({ sides: [sideA], opposition: { found: false, open: confirmed, invited: 0 } }),
  });
  detail.booking = { ...detail.booking, status, kickoff_at: KICKOFF } as BookingDetailData['booking'];
  return detail;
}

function whole(status: string): BookingDetailData {
  const detail = bookerDetail({ v2: v2Fixture({ kind: 'whole', sides: [], opposition: null }) });
  detail.booking = { ...detail.booking, status, kickoff_at: KICKOFF } as BookingDetailData['booking'];
  return detail;
}

beforeEach(() => {
  primeRules();
  mockFetchDetail.mockReset();
  mockFocus = null;
  mockSleep = async () => {};
  mockParams = { bookingId: 'b1', from: 'pay' };
});

describe('Booked: waits for the payment to be confirmed (R5a bug A)', () => {
  it('half pitch, side A, paid but not confirmed, no team preselected: then confirmed, the opposition shows', async () => {
    let release: () => void = () => undefined;
    // The first sleep holds, so the waiting state can be seen.
    mockSleep = () => new Promise<void>((resolve) => (release = resolve));
    mockFetchDetail
      .mockResolvedValueOnce(half('pending_payment')) // the screen's first load
      .mockResolvedValueOnce(half('pending_payment')) // first check: not yet
      .mockResolvedValue(half('confirmed')); // then confirmed, and reloaded
    await render(<BookingAfterPayScreen />);
    await screen.findByTestId('after-pay-opposition-waiting');
    expect(screen.queryByTestId('after-pay-opposition')).toBeNull();
    expect(screen.queryByText('Invite opposition')).toBeNull();
    // The status pill shows the server's status: paid, not yet confirmed.
    expect(within(screen.getByTestId('after-pay-status')).queryByText('Confirmed')).toBeNull();

    await act(async () => release());
    await screen.findByTestId('after-pay-opposition');
    expect(screen.getByText('Invite opposition')).toBeTruthy();
    expect(screen.getByTestId('after-pay-find-opponent')).toBeTruthy();
    expect(screen.queryByTestId('after-pay-opposition-waiting')).toBeNull();
    expect(within(screen.getByTestId('after-pay-status')).getByText('Confirmed')).toBeTruthy();
  });

  it('a whole pitch never shows the opposition, nor its skeleton', async () => {
    mockFetchDetail.mockResolvedValueOnce(whole('pending_payment')).mockResolvedValue(whole('confirmed'));
    await render(<BookingAfterPayScreen />);
    await waitFor(() => expect(mockFetchDetail.mock.calls.length).toBeGreaterThanOrEqual(3));
    await screen.findByTestId('after-pay-page');
    expect(screen.queryByTestId('after-pay-opposition')).toBeNull();
    expect(screen.queryByTestId('after-pay-opposition-waiting')).toBeNull();
    expect(screen.queryByTestId('after-pay-find-opponent')).toBeNull();
  });

  it('already confirmed: no waiting, no extra load', async () => {
    mockFetchDetail.mockResolvedValue(half('confirmed'));
    await render(<BookingAfterPayScreen />);
    await screen.findByTestId('after-pay-opposition');
    await act(async () => undefined);
    expect(mockFetchDetail).toHaveBeenCalledTimes(1);
  });

  it('opened from a booking (not from paying): no waiting', async () => {
    mockParams = { bookingId: 'b1' };
    mockFetchDetail.mockResolvedValue(half('pending_payment'));
    await render(<BookingAfterPayScreen />);
    await screen.findByTestId('after-pay-page');
    await act(async () => undefined);
    expect(mockFetchDetail).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('after-pay-opposition-waiting')).toBeNull();
  });

  it('back in focus: loads the booking again, in place', async () => {
    mockParams = { bookingId: 'b1' };
    mockFetchDetail.mockResolvedValueOnce(half('pending_payment')).mockResolvedValue(half('confirmed'));
    await render(<BookingAfterPayScreen />);
    await screen.findByTestId('after-pay-page');
    expect(screen.queryByTestId('after-pay-opposition')).toBeNull();
    await act(async () => mockFocus?.());
    await screen.findByTestId('after-pay-opposition');
    expect(mockFetchDetail).toHaveBeenCalledTimes(2);
  });
});
