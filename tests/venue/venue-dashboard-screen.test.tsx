import 'react-native-gesture-handler/jestSetup';

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { router } from 'expo-router';
import { AccessibilityInfo, Modal } from 'react-native';

import VenueDashboardScreen from '@/app/venue-dashboard';
import { loadWithFile } from '@/components/ui/test-utils';
import { EXAMPLE_E, formatWait } from '@/lib/venue-move.fixtures';
import { cyprusToday } from '@/lib/venue-today';
import {
  appRoster,
  blockClashes,
  blockSaved,
  counterRoster,
  dayBoard,
  venueQuote,
  walkIn,
} from '@/lib/venue-today.fixtures';
import { ATTRIBUTION, CALM_FORECAST } from '@/lib/weather.fixtures';

// The venue dashboard's Today screen (app/venue-dashboard.tsx, P6c): the day
// calendar per pitch from venue_day_board, the blocks and flags on it, and
// every write going to its server function with ids only. Detailed sheet
// behaviour is tested in components/venue/*.test.tsx.

loadWithFile(Modal, VenueDashboardScreen);

type Row = Record<string, unknown>;
const mockTables: Record<string, Row[]> = {};
const mockCalls: { table: string; method: string; args: unknown[] }[] = [];
const mockRpcData: Record<string, unknown> = {};
/** A test's own answer for one function (a slow or failing one). */
const mockRpcHandlers: Record<string, (args: Record<string, unknown>) => Promise<unknown>> = {};
const mockRpc = jest.fn();
let mockRole = 'venue_owner';

jest.mock('@/lib/supabase', () => {
  const builder = (table: string) => {
    const query: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'in', 'or', 'gte', 'order', 'update', 'insert', 'delete']) {
      query[method] = (...args: unknown[]) => {
        mockCalls.push({ table, method, args });
        return query;
      };
    }
    query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve({ data: mockTables[table] ?? [], error: null }).then(resolve, reject);
    return query;
  };
  return {
    supabase: {
      from: (table: string) => builder(table),
      rpc: (name: string, args: unknown) => {
        mockRpc(name, args);
        const handler = mockRpcHandlers[name];
        if (handler) return handler(args as Record<string, unknown>);
        return Promise.resolve({ data: mockRpcData[name] ?? null, error: null });
      },
      functions: { invoke: jest.fn(async () => ({ data: { cancelled: true }, error: null })) },
    },
  };
});
// Early morning in Cyprus, so no slot of today's calendar has passed yet.
jest.mock('@/lib/venue-today', () => ({
  ...jest.requireActual<typeof import('@/lib/venue-today')>('@/lib/venue-today'),
  cyprusNow: () => '06:00',
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'staff1' } }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ status: 'ready', profile: { id: 'staff1', role: mockRole }, reload: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const React = jest.requireActual<typeof import('react')>('react');
  return { __esModule: true, default: (props: object) => React.createElement(View, props), DateTimePickerAndroid: { open: jest.fn() } };
});
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const block = { id: 'blk1', pitch_id: 'p2', starts_at: '09:00:00', ends_at: '10:00:00', reason: 'Resurfacing' };
const flag = { id: 'f1', pitch_id: null, starts_at: '18:00:00', ends_at: '20:00:00', note: 'Waterlogged' };

beforeEach(() => {
  mockCalls.length = 0;
  mockRpc.mockReset();
  for (const key of Object.keys(mockRpcHandlers)) delete mockRpcHandlers[key];
  invoke().mockClear();
  invoke().mockImplementation(async () => ({ data: { cancelled: true }, error: null }));
  mockRole = 'venue_owner';
  for (const key of Object.keys(mockTables)) delete mockTables[key];
  mockTables.venues = [{ id: 'v1', name: 'Nuevo Campo', base_pitches: 2, allows_6v6_on_5s: false }];
  mockRpcData.venue_day_board = dayBoard({ day: cyprusToday(), blocks: [block], flags: [flag] });
  mockRpcData.venue_booking_roster = appRoster();
  mockRpcData.slot_price_cents = 5000;
  mockRpcData.cancellation_quote = venueQuote();
});

const invoke = () => jest.requireMock<typeof import('@/lib/supabase')>('@/lib/supabase').supabase.functions.invoke as jest.Mock;

const rpcCalls = (name: string) => mockRpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

const setupDone = {
  photos: true,
  amenities: true,
  menu: true,
  hours: true,
  contact: true,
  pitches: true,
  prices: true,
  complete: true,
};

describe('Venue dashboard: Set up your venue (S5A)', () => {
  it('at the top until complete, from the server; a step opens its screen for this venue', async () => {
    mockRpcData.venue_setup_status = { ...setupDone, menu: false, contact: false, complete: false };
    await open();
    const card = await screen.findByTestId('venue-setup-checklist');
    expect(rpcCalls('venue_setup_status')).toEqual([{ p_venue_id: 'v1' }]);
    expect(within(card).getByText('Venue setup')).toBeTruthy();
    expect(screen.getByTestId('venue-setup-step-menu').props.accessibilityState).toMatchObject({ checked: false });
    const push = jest.requireMock<typeof import('expo-router')>('expo-router').router.push as jest.Mock;
    push.mockClear();
    await fireEvent.press(screen.getByTestId('venue-setup-step-contact'));
    expect(push.mock.calls).toEqual([[{ pathname: '/venue-contact', params: { venueId: 'v1' } }]]);
  });

  it('Phone and website shows ticked as the server says (a phone is enough; the website is optional)', async () => {
    mockRpcData.venue_setup_status = { ...setupDone, menu: false, complete: false };
    await open();
    await screen.findByTestId('venue-setup-checklist');
    expect(screen.getByTestId('venue-setup-step-contact').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('venue-setup-step-menu').props.accessibilityState).toMatchObject({ checked: false });
  });

  it('hidden once complete', async () => {
    mockRpcData.venue_setup_status = setupDone;
    await open();
    expect(screen.queryByTestId('venue-setup-checklist')).toBeNull();
  });
});

async function open() {
  await render(<VenueDashboardScreen />);
  await screen.findByTestId('booking-b-walk');
}

describe('Venue dashboard: Today', () => {
  it("shows today's calendar per pitch, in Cyprus time", async () => {
    await open();
    expect(rpcCalls('venue_day_board')).toEqual([{ p_venue_id: 'v1', p_day: cyprusToday() }]);
    expect(screen.getByText('Today')).toBeTruthy();
  });

  it('R5b: one night hero with the venue, the day, and the date and the day\'s counts as pills', async () => {
    const { lightPalette, radius } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    await open();
    const hero = screen.getByTestId('dashboard-hero');
    expect(flatStyle(hero)).toMatchObject({ backgroundColor: lightPalette.night, borderRadius: radius.hero });
    expect(within(hero).getByText('Today')).toBeTruthy();
    const board = mockRpcData.venue_day_board as { pitches: unknown[]; bookings: unknown[] };
    const facts = within(screen.getByTestId('dashboard-hero-facts'));
    // Panos, 5 December: the date in words ("Sat 5 Dec"), never "2026-12-05".
    const { dayDatePill } = jest.requireActual<typeof import('@/lib/venue-today')>('@/lib/venue-today');
    expect(facts.getByText(dayDatePill(cyprusToday(), cyprusToday()) as string)).toBeTruthy();
    expect(facts.queryByText(cyprusToday())).toBeNull();
    expect(facts.getByText(`${board.pitches.length} ${board.pitches.length === 1 ? 'pitch' : 'pitches'}`)).toBeTruthy();
    expect(facts.getByText(`${board.bookings.length} ${board.bookings.length === 1 ? 'booking' : 'bookings'}`)).toBeTruthy();
    expect(within(hero).getByLabelText('Previous day')).toBeTruthy();
  });

  it('labels a walk-in by its source and contact, never as a booking of the staff member who added it', async () => {
    await open();
    const walk = screen.getByTestId('booking-b-walk');
    // Retest 14 December: the kind is the block's colour, and read out.
    expect(walk.props.accessibilityLabel).toMatch(/^Walk-in, Andreas/);
    expect(walk).toHaveTextContent(/Andreas/);
    expect(walk).not.toHaveTextContent(/staff/i);
  });

  it('shows blocks and flags, on the calendar and in the list', async () => {
    await open();
    expect(screen.getByTestId('cell-p2-09:00')).toHaveTextContent('Blocked');
    expect(screen.getByTestId('cell-p2-18:00')).toHaveTextContent('Flagged');
    expect(screen.getByTestId('block-blk1')).toHaveTextContent(/Pitch 2 · 09:00–10:00.*Resurfacing/);
    expect(screen.getByTestId('flag-f1')).toHaveTextContent(/All pitches · 18:00–20:00.*Waterlogged/);
  });

  it('removes a block by its id and reloads the day', async () => {
    await open();
    await act(() => fireEvent.press(within(screen.getByTestId('block-blk1')).getByText('Remove')));
    expect(mockCalls.filter((c) => c.table === 'venue_blocks').map((c) => [c.method, c.args])).toEqual([
      ['delete', []],
      ['eq', ['id', 'blk1']],
    ]);
    expect(rpcCalls('venue_day_board')).toHaveLength(2);
  });

  it('clears a flag by its id', async () => {
    await open();
    await act(() => fireEvent.press(within(screen.getByTestId('flag-f1')).getByText('Remove')));
    expect(rpcCalls('clear_conditions')).toEqual([{ p_flag_id: 'f1' }]);
  });

  it('opens a booking and ticks cash on the second tap, with the share id only', async () => {
    await open();
    await act(() => fireEvent.press(screen.getByTestId('booking-b-app')));
    expect(rpcCalls('venue_booking_roster')).toEqual([{ p_booking_id: 'b-app' }]);
    const tick = await screen.findByText('Mark €6.00 paid');
    await act(() => fireEvent.press(tick));
    expect(rpcCalls('mark_cash_received')).toEqual([]);
    await act(() => fireEvent.press(screen.getByText('Confirm €6.00 received')));
    expect(rpcCalls('mark_cash_received')).toEqual([{ p_share_id: 's2' }]);
  });

  // S22 (b): staff tap a player through to the venue's customer screen, not
  // the social profile, once the booking sheet has gone.
  it('a player in a booking opens the venue customer screen for this venue', async () => {
    await open();
    await act(() => fireEvent.press(screen.getByTestId('booking-b-app')));
    await act(async () => fireEvent.press(await screen.findByTestId('player-s2-open')));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith({ pathname: '/venue-customer', params: { venueId: 'v1', kind: 'player', id: 'u2' } }),
    );
    expect(router.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/player-profile' }));
  });

  it('a walk-in contact opens as a contact', async () => {
    mockRpcData.venue_booking_roster = counterRoster();
    await open();
    await act(() => fireEvent.press(screen.getByTestId('booking-b-walk')));
    await act(async () => fireEvent.press(await screen.findByTestId('counter-contact-open')));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith({ pathname: '/venue-customer', params: { venueId: 'v1', kind: 'contact', id: 'c1' } }),
    );
  });

  it('a slow roster for one booking never shows under another', async () => {
    let answerFirst: (value: unknown) => void = () => {};
    mockRpcHandlers.venue_booking_roster = (args) =>
      args.p_booking_id === 'b-app'
        ? new Promise((resolve) => {
            answerFirst = resolve;
          })
        : Promise.resolve({ data: counterRoster(), error: null });
    await open();
    await act(() => fireEvent.press(screen.getByTestId('booking-b-app')));
    await act(() => fireEvent.press(screen.getByTestId('booking-b-walk')));
    expect(await screen.findByText('Cancel walk-in')).toBeTruthy();
    await act(async () => answerFirst({ data: appRoster(), error: null }));
    expect(screen.getByText('Cancel walk-in')).toBeTruthy();
    expect(screen.queryByText(/Booked by/)).toBeNull();
  });

  it("venue cancel asks the server for its quote first, then cancels exactly that quote", async () => {
    await open();
    await act(() => fireEvent.press(screen.getByTestId('booking-b-app')));
    const cancel = await screen.findByText('Cancel booking');
    await act(() => fireEvent.press(cancel));
    expect(rpcCalls('cancellation_quote')).toEqual([{ p_booking_id: 'b-app', p_scope: 'venue' }]);
    expect(invoke().mock.calls.filter((c) => c[0] === 'cancel-booking')).toEqual([]);
    expect(screen.getByText('Petros: nothing was taken.')).toBeTruthy();
    await act(() => fireEvent.press(screen.getByText('Cancel and refund')));
    expect(invoke()).toHaveBeenCalledWith('cancel-booking', { body: { bookingId: 'b-app', scope: 'venue', quote: 'q-1' } });
  });

  it("venue cancel shows the server's refusal when the quote can't be read, and cancels nothing", async () => {
    mockRpcHandlers.cancellation_quote = async () => ({ data: null, error: { message: 'not_venue_staff' } });
    await open();
    await act(() => fireEvent.press(screen.getByTestId('booking-b-app')));
    const cancel = await screen.findByText('Cancel booking');
    await act(() => fireEvent.press(cancel));
    expect(screen.getByText("You're not staff at this venue.")).toBeTruthy();
    expect(screen.queryByText('Cancel and refund')).toBeNull();
    expect(invoke().mock.calls.filter((c) => c[0] === 'cancel-booking')).toEqual([]);
  });

  it('tapping a blocked slot offers to remove that block', async () => {
    await open();
    await act(() => fireEvent.press(screen.getByTestId('cell-p2-09:00')));
    expect(screen.queryByText('Close to new bookings')).toBeNull();
    await act(() => fireEvent.press(screen.getByText('Remove block')));
    expect(mockCalls.filter((c) => c.table === 'venue_blocks').map((c) => [c.method, c.args])).toEqual([
      ['delete', []],
      ['eq', ['id', 'blk1']],
    ]);
  });

  it('lists training slots from the server (V1), never from the bookings table', async () => {
    await open();
    expect(rpcCalls('venue_training_series')).toEqual([{ p_venue_id: 'v1' }]);
    expect(mockCalls.filter((c) => c.table === 'venue_bookings')).toEqual([]);
  });

  it('adds a walk-in at a free slot with no price unless staff change it', async () => {
    await open();
    await act(() => fireEvent.press(screen.getByTestId('cell-p1-10:00')));
    expect(rpcCalls('slot_price_cents')).toEqual([
      { p_venue_id: 'v1', p_day: cyprusToday(), p_start: '10:00', p_end: '11:00', p_format: '5-a-side' },
    ]);
    await act(() => fireEvent.changeText(screen.getByLabelText('Name'), 'Andreas'));
    await act(() => fireEvent.press(screen.getByText('Add, paid cash')));
    expect(rpcCalls('add_counter_booking')).toEqual([
      expect.objectContaining({ p_venue_id: 'v1', p_pitch_id: 'p1', p_charged_cents: null, p_paid_method: 'cash' }),
    ]);
  });

  it('blocks every pitch for the day in two taps: nothing clashes, so it saves with the list’s quote', async () => {
    mockRpcData.venue_block_clashes = { clashes: [], venue_stripe_fee_cents: 0, quote: 'bq-empty' };
    mockRpcData.venue_add_block = { block_id: 'blk-new', cancelled: 0, call_them: [] };
    await open();
    await act(() => fireEvent.press(screen.getByTestId('venue-dashboard-block')));
    await act(() => fireEvent.press(screen.getByTestId('mark-sheet-submit')));
    expect(rpcCalls('venue_block_clashes')).toEqual([
      { p_venue_id: 'v1', p_pitch_id: null, p_day: cyprusToday(), p_start: null, p_end: null },
    ]);
    expect(rpcCalls('venue_add_block')).toEqual([
      {
        p_venue_id: 'v1',
        p_pitch_id: null,
        p_day: cyprusToday(),
        p_start: null,
        p_end: null,
        p_reason: null,
        p_expected_quote: 'bq-empty',
      },
    ]);
    // Doc 28: never a direct insert any more.
    expect(mockCalls.filter((c) => c.table === 'venue_blocks' && c.method === 'insert')).toEqual([]);
    expect(screen.queryByTestId('clash-sheet')).toBeNull();
  });

  it('blocks one pitch for a time range, with that pitch and those times', async () => {
    mockRpcData.venue_block_clashes = { clashes: [], venue_stripe_fee_cents: 0, quote: 'bq-empty' };
    mockRpcData.venue_add_block = { block_id: 'blk-new', cancelled: 0, call_them: [] };
    await open();
    await act(() => fireEvent.press(screen.getByText('Block')));
    await act(() => fireEvent.press(screen.getByTestId('mark-sheet-pitch-p1')));
    await act(() => fireEvent.press(screen.getByText('Time range')));
    await act(() => fireEvent.press(screen.getByTestId('from-19:30')));
    await act(() => fireEvent.press(screen.getByTestId('to-21:00')));
    await act(() => fireEvent.press(screen.getByTestId('mark-sheet-submit')));
    expect(rpcCalls('venue_add_block')).toEqual([
      expect.objectContaining({ p_pitch_id: 'p1', p_day: cyprusToday(), p_start: '19:30', p_end: '21:00' }),
    ]);
  });

  it('a clash: the clash sheet lists it before anything is saved; move, confirm, then who to phone', async () => {
    const clashes = blockClashes();
    mockRpcData.venue_block_clashes = clashes;
    mockRpcData.venue_add_block = blockSaved();
    await open();
    await act(() => fireEvent.press(screen.getByTestId('venue-dashboard-block')));
    await act(() => fireEvent.press(screen.getByTestId('mark-sheet-pitch-p1')));
    await act(() => fireEvent.press(screen.getByTestId('mark-sheet-submit')));
    expect(await screen.findByTestId('clash-sheet')).toBeTruthy();
    expect(screen.getByText('Pitch 1 · All day')).toBeTruthy();
    expect(rpcCalls('venue_add_block')).toEqual([]);

    // Move the app booking: its id and the server's pitch ids, then the list again.
    const boardLoads = rpcCalls('venue_day_board').length;
    await act(() => fireEvent.press(screen.getByTestId('clash-sheet-move-b-app')));
    await act(() => fireEvent.press(screen.getByTestId('clash-sheet-move-b-app-0')));
    expect(rpcCalls('venue_move_booking')).toEqual([{ p_booking_id: 'b-app', p_pitch_ids: ['p3'] }]);
    expect(rpcCalls('venue_block_clashes')).toHaveLength(2);
    expect(rpcCalls('venue_day_board').length).toBeGreaterThan(boardLoads);

    // Confirm: saved with the quote shown, then the walk-in to phone.
    await act(() => fireEvent.press(screen.getByTestId('clash-sheet-confirm')));
    expect(rpcCalls('venue_add_block')).toEqual([
      expect.objectContaining({ p_pitch_id: 'p1', p_start: null, p_end: null, p_expected_quote: clashes.quote }),
    ]);
    expect(screen.getByText('Call them')).toBeTruthy();
    expect(screen.getByText('They paid €45.00 at the counter — refund it.')).toBeTruthy();
    await act(() => fireEvent.press(screen.getByTestId('clash-sheet-done')));
    expect(screen.queryByTestId('clash-sheet-call')).toBeNull();
  });

  it('the list changed before confirming: the new list shows, nothing saved', async () => {
    mockRpcData.venue_block_clashes = blockClashes();
    mockRpcHandlers.venue_add_block = async () => ({ data: null, error: { message: 'clashes_changed' } });
    await open();
    await act(() => fireEvent.press(screen.getByTestId('venue-dashboard-block')));
    await act(() => fireEvent.press(screen.getByTestId('mark-sheet-submit')));
    await screen.findByTestId('clash-sheet');
    await act(() => fireEvent.press(screen.getByTestId('clash-sheet-confirm')));
    expect(screen.getByText('The games changed. Check the list again.')).toBeTruthy();
    expect(screen.getByTestId('clash-sheet')).toBeTruthy();
  });

  it('a refused clash list shows on the Block sheet, which stays open', async () => {
    mockRpcHandlers.venue_block_clashes = async () => ({ data: null, error: { message: 'invalid_block_time' } });
    await open();
    await act(() => fireEvent.press(screen.getByTestId('venue-dashboard-block')));
    await act(() => fireEvent.press(screen.getByTestId('mark-sheet-submit')));
    expect(screen.getByText('Pick an end time after the start time.')).toBeTruthy();
    expect(rpcCalls('venue_add_block')).toEqual([]);
  });

  it('tapping a flagged slot opens Flag with that pitch and half hour filled in', async () => {
    await open();
    await act(() => fireEvent.press(screen.getByTestId('cell-p2-18:00')));
    await act(() => fireEvent.press(screen.getByText('Flag and notify')));
    expect(rpcCalls('flag_conditions')).toEqual([
      { p_venue_id: 'v1', p_day: cyprusToday(), p_start: '18:00', p_end: '18:30', p_pitch_id: 'p2', p_note: null },
    ]);
    expect(rpcCalls('slot_price_cents')).toEqual([]);
  });

  it('flags conditions for the day in two taps', async () => {
    await open();
    await act(() => fireEvent.press(screen.getByText('Flag conditions')));
    await act(() => fireEvent.press(screen.getByText('Flag and notify')));
    expect(rpcCalls('flag_conditions')).toEqual([
      { p_venue_id: 'v1', p_day: cyprusToday(), p_start: null, p_end: null, p_pitch_id: null, p_note: null },
    ]);
  });

  it('switches 6 v 6 on 5-a-side pitches on', async () => {
    await open();
    await act(() => fireEvent.press(screen.getByText('Allowed')));
    expect(rpcCalls('set_venue_allows_6v6')).toEqual([{ p_venue_id: 'v1', p_allowed: true }]);
  });

  it('moves to the next day', async () => {
    await open();
    await act(() => fireEvent.press(screen.getByLabelText('Next day')));
    expect(rpcCalls('venue_day_board').at(-1)).toMatchObject({ p_day: expect.not.stringMatching(cyprusToday()) });
    expect(screen.getByText('Tomorrow')).toBeTruthy();
  });

  it.each([
    ['Money', '/venue-money'],
    ['Bookings', '/venue-bookings'],
    ['Customers', '/venue-customers'],
    ['Debts', '/venue-debts'],
    ['Credits', '/venue-credits'],
    ['Payouts', '/venue-payouts'],
  ])('the %s chip opens %s for this venue', async (label, pathname) => {
    const push = jest.requireMock<typeof import('expo-router')>('expo-router').router.push as jest.Mock;
    push.mockClear();
    await open();
    await fireEvent.press(within(screen.getByTestId('dashboard-sections')).getByText(label));
    expect(push.mock.calls).toEqual([[{ pathname, params: { venueId: 'v1' } }]]);
  });

  it.each([
    ['Opening hours', '/venue-hours'],
    ['Closures', '/venue-closures'],
    ['Prices', '/venue-prices'],
    ['Pitches', '/venue-pitches'],
    ['Photos', '/venue-photos'],
    ['Amenities', '/venue-amenities'],
    ['Contact', '/venue-contact'],
    ['Food and drink', '/venue-menu'],
  ])('the %s setup row opens %s for this venue (P6e)', async (label, pathname) => {
    // (The S5A checklist would show these too; it's complete here.)
    mockRpcData.venue_setup_status = { ...setupDone, complete: true };
    const push = jest.requireMock<typeof import('expo-router')>('expo-router').router.push as jest.Mock;
    push.mockClear();
    await open();
    await fireEvent.press(within(screen.getByTestId('venue-setup')).getByText(label));
    expect(push.mock.calls).toEqual([[{ pathname, params: { venueId: 'v1' } }]]);
  });

  it('setup rows are labels only, as on the agreed screen; Prices keeps its line (S23a)', async () => {
    mockRpcData.venue_setup_status = { ...setupDone, complete: true };
    await open();
    const setup = within(screen.getByTestId('venue-setup'));
    expect(setup.getByText('One price an hour per format')).toBeTruthy();
    for (const gone of [
      'Your hours each day of the week',
      'Days closed to new bookings',
      'Add, edit, close and combine pitches',
      'The first one is the cover',
      'Parking, showers and more',
      'Your menu and post-match offers',
    ]) {
      expect(setup.queryByText(gone)).toBeNull();
    }
  });

  it('keeps the Payouts row with what it is for (P4d), opening the same screen', async () => {
    const push = jest.requireMock<typeof import('expo-router')>('expo-router').router.push as jest.Mock;
    push.mockClear();
    await open();
    const row = screen.getByText('Stripe setup, payouts and what each booking paid');
    await fireEvent.press(row);
    expect(push.mock.calls).toEqual([[{ pathname: '/venue-payouts', params: { venueId: 'v1' } }]]);
  });

  it('is only for venue owners', async () => {
    mockRole = 'player';
    await render(<VenueDashboardScreen />);
    expect(screen.getByText('This screen is only available to venue owner accounts.')).toBeTruthy();
  });

  it('still names a walk-in by its contact when there is only that booking', async () => {
    mockRpcData.venue_day_board = dayBoard({ day: cyprusToday(), bookings: [walkIn({ contact_name: 'Maria' })] });
    await render(<VenueDashboardScreen />);
    expect(await screen.findByTestId('booking-b-walk')).toHaveTextContent(/Maria/);
  });
});

describe('Venue dashboard: weather nudge (P11)', () => {
  const day = '2026-11-21';
  const badSlot = {
    booking_id: 'b-rain',
    day,
    start: '18:00',
    end: '19:00',
    pitch_ids: ['p1'],
    forecast: { ...CALM_FORECAST, heavy_rain: true, warnings: ['heavy_rain'] },
  };
  const answerWeather = (slots: unknown[]) =>
    invoke().mockImplementation(async (name: string) =>
      name === 'venue-weather'
        ? { data: { attribution: slots.length ? ATTRIBUTION : null, slots }, error: null }
        : { data: { cancelled: true }, error: null },
    );

  it('a bad forecast for a booked game 12h+ ahead: shown, and one tap flags that game on its pitch', async () => {
    answerWeather([badSlot]);
    await open();
    expect(invoke()).toHaveBeenCalledWith('venue-weather', { body: { venue_id: 'v1', nudges: true } });
    const row = await screen.findByTestId('weather-nudge-b-rain');
    expect(row).toHaveTextContent(/18:00–19:00/);
    expect(row).toHaveTextContent(/Heavy rain/);
    await act(() => fireEvent.press(within(row).getByText('Flag conditions')));
    expect(rpcCalls('flag_conditions')).toEqual([
      { p_venue_id: 'v1', p_day: day, p_start: '18:00', p_end: '19:00', p_pitch_id: 'p1', p_note: null },
    ]);
    // Asked again, so a flagged game drops out.
    expect(invoke().mock.calls.filter((c) => c[0] === 'venue-weather')).toHaveLength(2);
  });

  it('a game played on two pitches is flagged on both', async () => {
    answerWeather([{ ...badSlot, pitch_ids: ['p1', 'p2'] }]);
    await open();
    const row = await screen.findByTestId('weather-nudge-b-rain');
    await act(() => fireEvent.press(within(row).getByText('Flag conditions')));
    expect(rpcCalls('flag_conditions').map((a) => (a as { p_pitch_id: string }).p_pitch_id)).toEqual(['p1', 'p2']);
  });

  it('review fix: a game with no pitch is never flagged venue-wide from the nudge', async () => {
    answerWeather([{ ...badSlot, pitch_ids: [] }]);
    await open();
    const row = await screen.findByTestId('weather-nudge-b-rain');
    await act(() => fireEvent.press(within(row).getByText('Flag conditions')));
    expect(rpcCalls('flag_conditions')).toEqual([]);
    expect(screen.getByText(/No pitch assigned/)).toBeTruthy();
  });

  it('no bad forecast (good slots are never returned): no nudge', async () => {
    answerWeather([]);
    await open();
    expect(screen.queryByText('Bad forecast for a booked game')).toBeNull();
  });
});

// N2: teams ask the venue for a player. "We offer players" sits next to the
// 6 v 6 control (off until staff turn it on); open requests show under
// "Player requests", and "Offer a player" opens that booking's sheet with
// the name field open. Only ids and on/off are sent.
describe('Venue dashboard: player requests (N2)', () => {
  const request = {
    id: 'r1',
    booking_id: 'b-app',
    booking_day: cyprusToday(),
    start_time: '19:00',
    end_time: '20:00',
    requested_by: 'Andreas',
    players: 2,
    players_added: 0,
  };

  beforeEach(() => {
    delete mockRpcData.venue_open_player_requests;
  });

  it('"We offer players" is off until staff turn it on, and sends the venue id and on', async () => {
    await open();
    const toggle = screen.getByTestId('offers-players-switch');
    expect(toggle.props.value).toBe(false);
    await act(() => fireEvent(toggle, 'valueChange', true));
    expect(rpcCalls('set_venue_offers_players')).toEqual([{ p_venue_id: 'v1', p_on: true }]);
  });

  it('"We offer players" shows on when the venue has it on', async () => {
    mockTables.venues = [{ id: 'v1', name: 'Nuevo Campo', base_pitches: 2, allows_6v6_on_5s: false, offers_venue_players: true }];
    await open();
    expect(screen.getByTestId('offers-players-switch').props.value).toBe(true);
    expect(mockCalls).toContainEqual({
      table: 'venues',
      method: 'select',
      args: ['id, name, base_pitches, allows_6v6_on_5s, offers_venue_players'],
    });
  });

  it('reads the venue’s open requests and lists them', async () => {
    mockRpcData.venue_open_player_requests = [request];
    await open();
    expect(rpcCalls('venue_open_player_requests')).toEqual([{ p_venue_id: 'v1' }]);
    expect(await screen.findByText('Player requests')).toBeTruthy();
    expect(screen.getByTestId('player-request-r1')).toHaveTextContent(/Andreas/);
  });

  it('no requests: no section', async () => {
    await open();
    expect(screen.queryByText('Player requests')).toBeNull();
  });

  it('"Offer a player" opens the booking’s sheet with the name field open and the request shown', async () => {
    mockRpcData.venue_open_player_requests = [request];
    mockRpcData.venue_booking_roster = appRoster({ can_offer_player: true });
    await open();
    await act(() => fireEvent.press(screen.getByTestId('offer-for-request-r1')));
    await waitFor(() => expect(rpcCalls('venue_booking_roster')).toEqual([{ p_booking_id: 'b-app' }]));
    expect(await screen.findByLabelText("Player's name")).toBeTruthy();
    expect(screen.getByTestId('sheet-player-requested')).toBeTruthy();

    await act(() => fireEvent.changeText(screen.getByLabelText("Player's name"), 'Loizos'));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Offer Loizos' })));
    expect(rpcCalls('offer_venue_player')).toEqual([{ p_booking_id: 'b-app', p_name: 'Loizos' }]);
    // The request list is read again: the offer may have answered it.
    await waitFor(() => expect(rpcCalls('venue_open_player_requests').length).toBe(2));
  });

  it('opening a booking from the calendar keeps the name field closed', async () => {
    mockRpcData.venue_booking_roster = appRoster({ can_offer_player: true });
    await open();
    await act(() => fireEvent.press(screen.getByTestId('booking-b-app')));
    await screen.findByRole('button', { name: 'Offer a player' });
    expect(screen.queryByLabelText("Player's name")).toBeNull();
  });
});

describe('Venue dashboard: Insights (N1)', () => {
  it('the Insights card sits above the day hero, reads this venue, and Open shows the Insights screen', async () => {
    mockRpcHandlers.venue_weekly_kpis = async (args) => ({
      data: jest.requireActual<typeof import('@/lib/venue-insights.fixtures')>('@/lib/venue-insights.fixtures').weeklyKpis(
        args.p_week_start as string,
      ),
      error: null,
    });
    await open();
    const card = await screen.findByTestId('insights-card');
    const order = (id: string) => JSON.stringify(screen.toJSON()).indexOf(`"testID":"${id}"`);
    expect(order('dashboard-sections')).toBeLessThan(order('insights-card'));
    expect(order('insights-card')).toBeLessThan(order('dashboard-hero'));
    expect(within(card).getByText('Insights')).toBeTruthy();
    await waitFor(() => expect(rpcCalls('venue_weekly_kpis')).toContainEqual(expect.objectContaining({ p_venue_id: 'v1' })));
    await act(() => fireEvent.press(screen.getByTestId('insights-open')));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/venue-insights', params: { venueId: 'v1' } });
    // N2's parts stay where they were.
    expect(screen.getByTestId('offers-players-switch')).toBeTruthy();
    expect(order('offers-players-row')).toBeGreaterThan(order('dashboard-hero'));
  });
});

// 9D, Futty Night (spec 15 section 0.2.1): the Setup → Pitches row wears the
// pitches feature colour; the other setup rows stay neutral.
describe('Venue dashboard: Futty Night feature colours (9D)', () => {
  const { flatStyle, withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { lightPalette, darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
  const hidden = { includeHiddenElements: true };

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: Pitches has its icon on a featurePitchesSoft circle; Hours stays a plain icon', async (appearance, palette) => {
    mockRpcData.venue_setup_status = { ...setupDone, complete: true };
    await render(withTheme(<VenueDashboardScreen />, { appearance }));
    await screen.findByTestId('booking-b-walk');
    const setup = within(screen.getByTestId('venue-setup'));
    const circle = setup.getByTestId('venue-setup-pitches-icon', hidden);
    expect(flatStyle(circle).backgroundColor).toBe(palette.featurePitchesSoft);
    expect(within(circle).getByTestId('icon-sportscourt.fill', hidden)).toBeTruthy();
    expect(setup.queryAllByTestId(/^venue-setup-.*-icon$/, hidden)).toHaveLength(1);
    expect(setup.getAllByTestId('list-row-leading-icon', hidden).length).toBeGreaterThan(0);
  });
});

// Android retest, 14 December (B6, b6-dashboard-dark-200-button-overflow):
// «Δήλωσε κακές συνθήκες» ran off the right edge at 200% (and was clipped a
// little at 100%). Block and Flag conditions wrap: the second goes under the
// first when both don't fit, each label on one line.
describe('Venue dashboard: Block and Flag conditions at large text (retest 14 December)', () => {
  const { flatStyle, withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');

  it.each([
    ['light', 1],
    ['light', 2],
    ['dark', 1],
    ['dark', 2],
  ] as const)('in Greek, %s at %sx: the two buttons wrap instead of running off the screen', async (appearance, textScale) => {
    await i18n.changeLanguage('el');
    try {
      await render(withTheme(<VenueDashboardScreen />, { appearance, textScale }));
      await screen.findByTestId('booking-b-walk');
      const row = screen.getByTestId('venue-dashboard-actions');
      expect(flatStyle(row)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
      expect(within(row).getByTestId('venue-dashboard-block')).toBeTruthy();
      expect(within(row).getByText('Δήλωσε κακές συνθήκες')).toBeTruthy();
    } finally {
      await act(async () => {
        await i18n.changeLanguage('en');
      });
    }
  });
});

// Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
// section 3: Move on a booking, or a drop on the calendar, opens the Move
// sheet; it asks booking_move_check, calls the booker with the number
// venue_booking_phones gives, and Save calls booking_move with ids, the day
// and the time only, then reloads the day.
describe('Venue dashboard: moving a booking', () => {
  const slot = (start: string, end: string, pitch: string) => ({
    day: cyprusToday(),
    start_time: `${start}:00`,
    end_time: `${end}:00`,
    pitch_ids: [pitch],
    pitches: pitch === 'p1' ? 'Pitch 1' : 'Pitch 2',
  });

  beforeEach(() => {
    mockRpcData.booking_move_check = {
      ok: true,
      reason: null,
      booking_id: 'b-app',
      from: slot('18:00', '19:00', 'p1'),
      to: slot('19:00', '20:00', 'p1'),
    };
    mockRpcData.booking_move = { booking_id: 'b-app', move_id: 'm1', from: slot('18:00', '19:00', 'p1'), to: slot('19:00', '20:00', 'p1') };
    mockRpcData.venue_booking_phones = [
      { booking_id: 'b-app', profile_id: 'u1', name: 'Nikos Georgiou', phone: '+35799123456', is_minor: false, is_booker: true },
    ];
  });

  async function openMoveFromBooking(id = 'b-app') {
    await open();
    await act(() => fireEvent.press(screen.getByTestId(`booking-${id}`)));
    await act(async () => fireEvent.press(await screen.findByTestId('booking-move')));
    await screen.findByTestId('move-sheet');
  }

  it('Move on the booking opens the Move sheet once the booking’s sheet has gone', async () => {
    await openMoveFromBooking();
    expect(screen.getByText('Move booking')).toBeTruthy();
    expect(screen.queryByTestId('booking-move')).toBeNull();
  });

  it('a new time is checked, then Save moves it with ids only and reloads the day', async () => {
    await openMoveFromBooking();
    await act(() => fireEvent.press(screen.getByTestId('move-time-19:00')));
    await waitFor(() =>
      expect(rpcCalls('booking_move_check')).toEqual([{ p_booking_id: 'b-app', p_day: cyprusToday(), p_start: '19:00', p_pitch_ids: ['p1'], p_format: null }]),
    );
    const boards = rpcCalls('venue_day_board').length;
    await act(async () => fireEvent.press(await screen.findByTestId('move-save')));
    expect(rpcCalls('booking_move')).toEqual([{ p_booking_id: 'b-app', p_day: cyprusToday(), p_start: '19:00', p_pitch_ids: ['p1'], p_format: null }]);
    await waitFor(() => expect(rpcCalls('venue_day_board').length).toBe(boards + 1));
  });

  // Bug hunt 15 December (venue 6): on staging the day took 10 s to come
  // back, and the calendar kept the block in its old place meanwhile. The
  // save's own answer shows the new place at once; the day is read again.
  it('after Save the block shows at its new place at once, from the server’s answer, before the day comes back', async () => {
    await openMoveFromBooking();
    await act(() => fireEvent.press(screen.getByTestId('move-time-19:00')));
    await waitFor(() => expect(rpcCalls('booking_move_check').length).toBe(1));
    // The next read of the day is slow.
    let answerDay: (board: unknown) => void = () => {};
    mockRpcHandlers.venue_day_board = () => new Promise((resolve) => (answerDay = (board) => resolve({ data: board, error: null })));
    await act(async () => fireEvent.press(await screen.findByTestId('move-save')));
    await waitFor(() => expect(screen.queryByTestId('move-sheet')).toBeNull());
    // Still waiting for the day: the block already says 19:00–20:00.
    expect(within(screen.getByTestId('booking-b-app')).getByTestId('block-line-detail')).toHaveTextContent(/19:00–20:00/);
    // A tap on it opens that booking, never a new one.
    await act(() => fireEvent.press(screen.getByTestId('booking-b-app')));
    expect(await screen.findByTestId('booking-move')).toBeTruthy();
    expect(screen.queryByText('Add a booking')).toBeNull();
    // The day comes back: what the server says wins.
    const board = mockRpcData.venue_day_board as ReturnType<typeof dayBoard>;
    await act(async () =>
      answerDay({
        ...board,
        bookings: board.bookings.map((b) => (b.id === 'b-app' ? { ...b, start_time: '19:30:00', end_time: '20:30:00' } : b)),
      }),
    );
    await waitFor(() =>
      expect(within(screen.getByTestId('booking-b-app')).getByTestId('block-line-detail')).toHaveTextContent(/19:30–20:30/),
    );
  });

  it('a move to another day takes the booking off this day at once', async () => {
    mockRpcData.booking_move = {
      booking_id: 'b-app',
      move_id: 'm1',
      from: slot('18:00', '19:00', 'p1'),
      to: { ...slot('19:00', '20:00', 'p1'), day: '2099-01-02' },
    };
    await openMoveFromBooking();
    await act(() => fireEvent.press(screen.getByTestId('move-time-19:00')));
    await waitFor(() => expect(rpcCalls('booking_move_check').length).toBe(1));
    mockRpcHandlers.venue_day_board = () => new Promise(() => {});
    await act(async () => fireEvent.press(await screen.findByTestId('move-save')));
    await waitFor(() => expect(screen.queryByTestId('booking-b-app')).toBeNull());
    expect(screen.getByTestId('booking-b-walk')).toBeTruthy();
  });

  it('a refusal on Save shows the reason; nothing reloads', async () => {
    mockRpcHandlers.booking_move = async () => ({ data: null, error: { message: 'too_far_ahead' } });
    await openMoveFromBooking();
    await act(() => fireEvent.press(screen.getByTestId('move-time-19:00')));
    await act(async () => fireEvent.press(await screen.findByTestId('move-save')));
    expect(await screen.findByText('Too far ahead for this booking')).toBeTruthy();
  });

  it('the booker’s number is read for this booking when the sheet opens', async () => {
    await openMoveFromBooking();
    // Read once by the booking's sheet (Call and WhatsApp, #525) and again by
    // the Move sheet: each sheet reads the numbers when it opens, none keeps them.
    expect(rpcCalls('venue_booking_phones')).toEqual([
      { p_venue_id: 'v1', p_booking_id: 'b-app' },
      { p_venue_id: 'v1', p_booking_id: 'b-app' },
    ]);
    expect(await screen.findByTestId('move-call-booker')).toBeTruthy();
  });

  it('a walk-in: its contact’s number from its roster, no player phones', async () => {
    mockRpcData.venue_booking_roster = counterRoster();
    await openMoveFromBooking('b-walk');
    expect(rpcCalls('venue_booking_phones')).toEqual([]);
    expect(await screen.findByTestId('move-call-booker')).toBeTruthy();
  });

  it('the venue’s combinations, each with its format, are read for the format and pitch choices', async () => {
    await openMoveFromBooking();
    const eqs = mockCalls.filter((c) => c.table === 'pitch_combinations' && c.method === 'eq').map((c) => c.args);
    expect(eqs).toEqual([['venue_id', 'v1']]);
    expect(mockCalls.find((c) => c.table === 'pitch_combinations' && c.method === 'select')?.args).toEqual(['pitch_ids, format']);
  });

  it('dropping a dragged booking opens the Move sheet on that slot', async () => {
    await open();
    await act(async () => {
      fireGestureHandler(getByGestureTestId('drag-b-app'), [
        { state: State.BEGAN, x: 10, y: 10, absoluteX: 100, absoluteY: 500 },
        { state: State.ACTIVE, x: 10, y: 10, absoluteX: 100, absoluteY: 500 },
        { state: State.ACTIVE, x: 10, y: 98, absoluteX: 100, absoluteY: 588 },
        { state: State.END, x: 10, y: 98, absoluteX: 100, absoluteY: 588 },
      ]);
    });
    await screen.findByTestId('move-sheet');
    // Rows grow with this test's text size, so the finger lands a row or two later.
    await waitFor(() => expect(rpcCalls('booking_move_check').length).toBeGreaterThan(0));
    const asked = rpcCalls('booking_move_check') as { p_booking_id: string; p_day: string; p_start: string; p_pitch_ids: string[] }[];
    expect(asked[0]).toMatchObject({ p_booking_id: 'b-app', p_day: cyprusToday(), p_pitch_ids: ['p1'] });
    expect(asked[0].p_start > '18:00').toBe(true);
    // The sheet asks about the very slot it was dropped on.
    expect(asked.every((a) => a.p_start === asked[0].p_start)).toBe(true);
    expect(await screen.findByTestId('move-to')).toBeTruthy();
  });
});

// Spec 13 section 4: moving to another format. A bigger one waits for the
// booker to pay: the booking says «Αναμονή πληρωμής» with its deadline and
// its target shows as held; when the wait is gone (paid, or run out:
// worked example F) the day is read again.
describe('Venue dashboard: changing format', () => {
  const day = () => cyprusToday();
  const slot = (start: string, end: string, pitches: string[]) => ({
    day: day(),
    start_time: `${start}:00`,
    end_time: `${end}:00`,
    pitch_ids: pitches,
    pitches: pitches.map((p) => (p === 'p1' ? 'Pitch 1' : 'Pitch 2')).join(' + '),
  });
  const waiting = () => formatWait({ to_day: day(), pay_by: '2099-01-01T16:15:00Z' });

  beforeEach(() => {
    mockRpcData.venue_booking_phones = [];
    mockTables.pitch_combinations = [{ pitch_ids: ['p1', 'p2'], format: '7-a-side' }];
  });

  it('reads the day’s open format changes with the board, never their Stripe ids', async () => {
    await open();
    await waitFor(() => expect(mockCalls.some((c) => c.table === 'booking_format_moves')).toBe(true));
    const calls = mockCalls.filter((c) => c.table === 'booking_format_moves');
    expect(calls.find((c) => c.method === 'select')?.args[0]).not.toMatch(/stripe/);
    expect(calls.find((c) => c.method === 'in')?.args).toEqual(['status', ['charging', 'awaiting_booker']]);
    expect(calls.find((c) => c.method === 'or')?.args).toEqual([`to_day.eq.${day()},booking_id.in.(b-app,b-walk)`]);
  });

  it('a waiting change: «Awaiting payment» on the booking and its sheet, its target held', async () => {
    mockTables.booking_format_moves = [waiting()];
    await open();
    await waitFor(() => expect(screen.getByTestId('booking-b-app')).toHaveTextContent(/Awaiting payment/));
    expect(screen.getByTestId('cell-p1-19:00')).toHaveTextContent('Held');
    expect(screen.getByTestId('cell-p2-19:00')).toHaveTextContent('Held');
    await act(() => fireEvent.press(screen.getByTestId('booking-b-app')));
    const card = await screen.findByTestId('booking-move-wait');
    expect(within(card).getByText('Awaiting payment')).toBeTruthy();
    expect(within(card).getByText('€41.80')).toBeTruthy();
  });

  it('worked example F: the wait runs out unpaid; on the next minute the slot is free and the day is read again', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      mockTables.booking_format_moves = [waiting()];
      await open();
      await waitFor(() => expect(screen.getByTestId('cell-p1-19:00')).toHaveTextContent('Held'));
      const boards = rpcCalls('venue_day_board').length;
      mockTables.booking_format_moves = [];
      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      await waitFor(() => expect(rpcCalls('venue_day_board').length).toBe(boards + 1));
      await waitFor(() => expect(screen.getByTestId('cell-p1-19:00')).not.toHaveTextContent('Held'));
      // Nothing changes: the booking stays a 5 v 5 at its old time.
      expect(screen.getByTestId('booking-b-app')).not.toHaveTextContent(/Awaiting payment/);
      expect(screen.getByTestId('booking-b-app')).toHaveTextContent(/18:00–19:00/);
    } finally {
      jest.useRealTimers();
    }
  });

  it('nothing waiting: the minute passes without asking again', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      await open();
      await waitFor(() => expect(mockCalls.some((c) => c.table === 'booking_format_moves')).toBe(true));
      const reads = mockCalls.filter((c) => c.table === 'booking_format_moves' && c.method === 'select').length;
      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      expect(mockCalls.filter((c) => c.table === 'booking_format_moves' && c.method === 'select').length).toBe(reads);
    } finally {
      jest.useRealTimers();
    }
  });

  it('worked example E from the Move sheet: 7-a-side on Pitch 1 + 2, then the booker is asked to pay', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    mockRpcData.booking_move_check = {
      ok: true,
      reason: null,
      booking_id: 'b-app',
      from: slot('18:00', '19:00', ['p1']),
      to: slot('18:00', '19:00', ['p1', 'p2']),
      format_change: EXAMPLE_E,
    };
    mockRpcData.booking_move = {
      booking_id: 'b-app',
      move_id: 'fm1',
      status: 'awaiting_payment',
      pay_by: '2099-01-01T16:15:00Z',
      from: slot('18:00', '19:00', ['p1']),
      to: slot('18:00', '19:00', ['p1', 'p2']),
      format_change: EXAMPLE_E,
    };
    await open();
    await act(() => fireEvent.press(screen.getByTestId('booking-b-app')));
    await act(async () => fireEvent.press(await screen.findByTestId('booking-move')));
    await screen.findByTestId('move-sheet');
    await act(() => fireEvent.press(screen.getByTestId('move-format-7-a-side')));
    await act(() => fireEvent.press(screen.getByTestId('move-pitch-p1+p2')));
    expect(await screen.findByText('The booker will be charged €41.80')).toBeTruthy();
    expect(rpcCalls('booking_move_check')).toContainEqual({
      p_booking_id: 'b-app',
      p_day: day(),
      p_start: '18:00',
      p_pitch_ids: ['p1', 'p2'],
      p_format: '7-a-side',
    });
    const boards = rpcCalls('venue_day_board').length;
    await act(async () => fireEvent.press(await screen.findByTestId('move-save')));
    expect(rpcCalls('booking_move')).toEqual([
      { p_booking_id: 'b-app', p_day: day(), p_start: '18:00', p_pitch_ids: ['p1', 'p2'], p_format: '7-a-side' },
    ]);
    await waitFor(() => expect(rpcCalls('venue_day_board').length).toBe(boards + 1));
    expect(announce).toHaveBeenCalledWith('Awaiting payment from the booker');
    announce.mockRestore();
  });
});
