import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import { OrdersRow } from '@/components/venue/orders-row';

// P3b: the dashboard's Orders row, with how many of today's orders are new
// (the server's new_count for the Cyprus day).

loadWithFile(OrdersRow);

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

beforeEach(() => mockRpc.mockReset());

describe('OrdersRow', () => {
  it('shows the new count and opens the orders', async () => {
    mockRpc.mockResolvedValue({ data: { day: '2026-12-12', new_count: 2, orders: [] }, error: null });
    const onOpen = jest.fn();
    await render(<OrdersRow venueId="v1" onOpen={onOpen} />);
    await act(async () => {});
    expect(mockRpc).toHaveBeenCalledWith('venue_orders_for_day', { p_venue_id: 'v1', p_day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(screen.getByTestId('orders-row-new')).toHaveTextContent('2 new');
    await fireEvent.press(screen.getByText('Orders'));
    expect(onOpen).toHaveBeenCalled();
  });

  it('no count when nothing is new, or the read failed', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await render(<OrdersRow venueId="v1" onOpen={jest.fn()} />);
    await act(async () => {});
    expect(screen.getByText("Today's food and drink orders")).toBeTruthy();
    expect(screen.queryByTestId('orders-row-new')).toBeNull();
  });
});
