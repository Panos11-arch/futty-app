import { fireEvent, render, screen } from '@testing-library/react-native';

import { MyBookingsView, type MyBookingsViewProps } from '@/components/booking/my-bookings-view';
import type { MyBooking } from '@/lib/use-my-bookings';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const booking: MyBooking = {
  id: 'b1',
  venue_id: 'v1',
  booking_day: '2026-11-16',
  start_time: '19:00:00',
  end_time: '20:00:00',
  pitches: 1,
  capacity: 10,
  format: '5-a-side',
};

function props(overrides: Partial<MyBookingsViewProps> = {}): MyBookingsViewProps {
  return {
    bookings: { status: 'ready', bookings: [booking, { ...booking, id: 'b2', start_time: '21:00:00', end_time: '22:00:00' }], reload: jest.fn() },
    venues: [{ id: 'v1', name: 'Nuevo Campo', city: 'Nicosia' }],
    linkedBooking: null,
    onOpen: jest.fn(),
    ...overrides,
  };
}

describe('MyBookingsView', () => {
  it('each row opens that booking’s detail', async () => {
    const p = props();
    await render(<MyBookingsView {...p} />);
    expect(p.onOpen).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('booking-b2'));
    expect(p.onOpen).toHaveBeenCalledTimes(1);
    expect(p.onOpen).toHaveBeenCalledWith('b2');
  });

  it('a ?booking= link from the calendar opens that booking once', async () => {
    const p = props({ linkedBooking: 'b1' });
    const view = await render(<MyBookingsView {...p} />);
    expect(p.onOpen).toHaveBeenCalledTimes(1);
    expect(p.onOpen).toHaveBeenCalledWith('b1');

    // Re-rendering with the same link (coming back to the list) doesn't open it again.
    await view.rerender(<MyBookingsView {...p} onOpen={p.onOpen} />);
    expect(p.onOpen).toHaveBeenCalledTimes(1);
  });

  it('the link opens the booking even while the list is still loading', async () => {
    const p = props({ linkedBooking: 'b9', bookings: { status: 'loading', reload: jest.fn() } });
    await render(<MyBookingsView {...p} />);
    expect(p.onOpen).toHaveBeenCalledWith('b9');
  });

  it('no bookings: one line and Book a pitch (S24)', async () => {
    const onBook = jest.fn();
    await render(<MyBookingsView {...props({ bookings: { status: 'ready', bookings: [], reload: jest.fn() }, onBook })} />);
    expect(screen.getByText('No upcoming bookings.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('my-bookings-book'));
    expect(onBook).toHaveBeenCalled();
  });

  it("an error: one line, never the server's message, and Try again (S24)", async () => {
    const reload = jest.fn();
    await render(<MyBookingsView {...props({ bookings: { status: 'error', message: 'JWT expired', reload } })} />);
    expect(screen.getByText('Could not load your bookings.')).toBeTruthy();
    expect(screen.queryByText(/JWT/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalled();
  });
});

describe('MyBookingsView: testIDs for the Maestro tests (.maestro)', () => {
  it('names the list and the empty state', async () => {
    await render(<MyBookingsView {...props()} />);
    expect(screen.getByTestId('my-bookings-list')).toBeTruthy();
    await render(<MyBookingsView {...props({ bookings: { status: 'ready', bookings: [], reload: jest.fn() } })} />);
    expect(screen.getByTestId('my-bookings-empty')).toBeTruthy();
  });
});
