// P3b: the menu screen (app/venue/menu.tsx). With a booking it reads the
// server's menu, asks the server to price the basket each time it changes,
// sends only ids, quantities and the timing to create-order-payment, shows
// Stripe's sheet, and goes to Order sent. Without one it is the venue page's
// menu, read-only.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import MenuScreen from '@/app/venue/menu';
import { loadWithFile } from '@/components/ui/test-utils';

loadWithFile(MenuScreen);

let mockParams: Record<string, string> = {};
const mockReplace = jest.fn();
const mockRpc = jest.fn();
const mockInvoke = jest.fn();
const mockInit = jest.fn(() => Promise.resolve({}));
const mockPresent = jest.fn(() => Promise.resolve({}));

jest.mock('expo-router', () => ({
  router: { replace: (...a: unknown[]) => mockReplace(...a), push: jest.fn() },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));
jest.mock('@stripe/stripe-react-native', () => ({
  usePaymentSheet: () => ({ initPaymentSheet: mockInit, presentPaymentSheet: mockPresent }),
}));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
  },
}));
jest.mock('@/lib/haptics', () => ({ haptic: { success: jest.fn(), error: jest.fn(), tap: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
const READY_PAGE = {
  status: 'ready',
  data: { menu: [{ id: 'water', name: 'Water 500 ml', category: 'Drinks', price_cents: 100 }] },
  photoUrls: {},
};
let mockVenuePage: unknown = READY_PAGE;
jest.mock('@/lib/use-venue-page', () => ({
  useVenuePage: () => ({ state: mockVenuePage, reload: jest.fn() }),
}));

const menu = {
  booking_id: 'b1',
  venue_id: 'v1',
  venue_name: 'Demo Arena',
  can_order_before_kickoff: true,
  can_order_after_match: true,
  reason: null,
  items: [
    { id: 'water', name: 'Water 500 ml', category: 'Drinks', description: null, price_cents: 100, photo_path: null, dietary_tags: null, is_alcohol: false, orderable: true },
    { id: 'frappe', name: 'Frappé', category: 'Drinks', description: null, price_cents: 300, photo_path: null, dietary_tags: null, is_alcohol: false, orderable: true },
  ],
};
const detail = {
  booking: { booking_day: '2026-12-12', start_time: '18:00:00', kickoff_at: '2026-12-12T16:00:00Z' },
  venue: { name: 'Demo Arena' },
  v2: { pitch_label: 'Pitch 2' },
};
const quote = {
  booking_id: 'b1',
  venue_id: 'v1',
  timing: 'after_match',
  lines: [],
  items_cents: 500,
  service_fee_cents: 33,
  total_cents: 533,
  cancellation_moments: { free_until: null, fee_until: '2026-12-12T10:00:00Z', fee_cents: 50, card_back_cents: 483, credit_back_cents: 0 },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { venueId: 'v1', bookingId: 'b1' };
  mockRpc.mockImplementation((fn: string) => {
    if (fn === 'venue_order_menu') return Promise.resolve({ data: menu, error: null });
    if (fn === 'booking_detail') return Promise.resolve({ data: detail, error: null });
    if (fn === 'venue_order_quote') return Promise.resolve({ data: quote, error: null });
    return Promise.resolve({ data: null, error: null });
  });
  mockInvoke.mockResolvedValue({
    data: { orderId: 'o1', clientSecret: 'pi_secret', customerId: 'c', ephemeralKey: 'e', itemsCents: 500, serviceFeeCents: 33, totalCents: 533, venueName: 'Demo Arena' },
    error: null,
  });
});

describe('the menu screen', () => {
  it('orders: the server prices the basket, Pay sends only ids, then Order sent', async () => {
    await render(<MenuScreen />);
    expect(await screen.findByTestId('menu-subtitle')).toHaveTextContent('Demo Arena · Pitch 2, Sat 12 Dec 18:00');
    await fireEvent.press(screen.getByTestId('tile-A1'));
    await fireEvent.press(screen.getByTestId('tile-A1'));
    await fireEvent.press(screen.getByTestId('tile-A2'));
    await fireEvent.press(screen.getByTestId('timing-after_match'));
    expect(await screen.findByText('Pay €5.33 · after the match', {}, { timeout: 2000 })).toBeTruthy();
    expect(mockRpc).toHaveBeenLastCalledWith('venue_order_quote', {
      p_booking_id: 'b1',
      p_timing: 'after_match',
      p_items: [
        { item_id: 'water', quantity: 2 },
        { item_id: 'frappe', quantity: 1 },
      ],
    });
    expect(screen.getByTestId('menu-basket-line')).toHaveTextContent('3 items €5.00 + service fee €0.33');

    await fireEvent.press(screen.getByTestId('menu-pay'));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith({ pathname: '/venue/order-sent', params: { bookingId: 'b1', orderId: 'o1' } }),
    );
    const body = mockInvoke.mock.calls[0][1].body;
    expect(body).toEqual({
      bookingId: 'b1',
      timing: 'after_match',
      items: [
        { itemId: 'water', quantity: 2 },
        { itemId: 'frappe', quantity: 1 },
      ],
    });
    expect(JSON.stringify(body)).not.toMatch(/cents|price|fee|total/i);
    expect(mockInit).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentClientSecret: 'pi_secret' }));
  });

  it('a closed sheet stays on the menu', async () => {
    mockPresent.mockResolvedValueOnce({ error: { code: 'Canceled', message: '' } } as never);
    await render(<MenuScreen />);
    await fireEvent.press(await screen.findByTestId('tile-A1'));
    await fireEvent.press(await screen.findByTestId('menu-pay', {}, { timeout: 2000 }));
    await waitFor(() => expect(mockPresent).toHaveBeenCalled());
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.queryByTestId('menu-pay-error')).toBeNull();
  });

  // Bug hunt 1a, bug 26: the read-only menu was blank while it loaded.
  it('without a booking, while the menu loads: the loading skeleton, not a blank screen', async () => {
    mockParams = { venueId: 'v1' };
    mockVenuePage = { status: 'loading' };
    try {
      await render(<MenuScreen />);
      expect(screen.getByTestId('menu-loading')).toBeTruthy();
      expect(screen.getAllByLabelText('Loading').length).toBeGreaterThan(0);
      expect(screen.queryByTestId('read-only-menu')).toBeNull();
    } finally {
      mockVenuePage = READY_PAGE;
    }
  });

  it('without a booking: the venue page’s menu, read-only', async () => {
    mockParams = { venueId: 'v1' };
    await render(<MenuScreen />);
    expect(screen.getByTestId('read-only-menu')).toBeTruthy();
    expect(screen.getByText('You can order here with a booking that day.')).toBeTruthy();
    expect(screen.getByTestId('tile-A1')).toHaveTextContent(/Water 500 ml.*€1\.00/);
    expect(mockRpc).not.toHaveBeenCalled();
  });
});
