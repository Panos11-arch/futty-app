import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { MyBookingsView, type MyBookingsViewProps } from '@/components/booking/my-bookings-view';
import { i18n } from '@/lib/i18n';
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

// R5a (Futty Redesign 2): each booking is a card: the venue as the title,
// one fact per grey pill, a coloured status pill and a circle chevron.
describe('MyBookingsView: R5a cards', () => {
  it('the venue is the title; the city, day, time and format are pills', async () => {
    await render(<MyBookingsView {...props()} />);
    const card = within(screen.getByTestId('booking-b1'));
    expect(card.getByText('Nuevo Campo')).toBeTruthy();
    const facts = within(screen.getByTestId('booking-b1-facts'));
    for (const fact of ['Nicosia', 'Mon 16 Nov', '19:00–20:00', '5-a-side']) expect(facts.getByText(fact)).toBeTruthy();
    expect(screen.queryByText(/ · /)).toBeNull();
  });

  it('a coloured status pill: the list holds only confirmed bookings (my bookings)', async () => {
    await render(<MyBookingsView {...props()} />);
    expect(within(screen.getByTestId('booking-b1')).getByText('Confirmed')).toBeTruthy();
  });

  it('a circle chevron, and the whole card opens the booking', async () => {
    const p = props();
    await render(<MyBookingsView {...p} />);
    expect(screen.getByTestId('booking-b1-chevron', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('booking-b1').props.accessibilityLabel).toBe('Open booking at Nuevo Campo, Mon 16 Nov · 19:00–20:00');
    await fireEvent.press(screen.getByTestId('booking-b1'));
    expect(p.onOpen).toHaveBeenCalledWith('b1');
  });

  it('an unknown venue keeps its words and no city pill', async () => {
    await render(<MyBookingsView {...props({ venues: [] })} />);
    expect(within(screen.getByTestId('booking-b1')).getByText('Unknown venue')).toBeTruthy();
    expect(within(screen.getByTestId('booking-b1-facts')).queryByText('Nicosia')).toBeNull();
  });
});

// City names in Greek (Panos's retest, 14 December): the city pill through cityLabel.
describe('MyBookingsView: the city pill in Greek', () => {
  afterEach(() => i18n.changeLanguage('en'));

  it('«Λευκωσία (Λακατάμια)» in Greek, as stored in English', async () => {
    const venues = [{ id: 'v1', name: 'Nuevo Campo', city: 'Nicosia (Lakatamia)' }];
    await render(<MyBookingsView {...props({ venues })} />);
    expect(within(screen.getByTestId('booking-b1-facts')).getByText('Nicosia (Lakatamia)')).toBeTruthy();
    await i18n.changeLanguage('el');
    await render(<MyBookingsView {...props({ venues })} />);
    const pill = within(screen.getByTestId('booking-b1-facts')).getByText('Λευκωσία (Λακατάμια)');
    expect(pill.props.numberOfLines ?? 0).toBe(0);
    expect(screen.queryByText(/Nicosia/)).toBeNull();
  });
});
