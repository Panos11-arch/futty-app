// Book names only venues the player can book (decided by Panos, 16
// December; it replaces the 1 December "Coming soon" list). The Book screen
// reads book_venues, the server's list of venues open to this player, for
// the venue names and for "nothing to book" (noneLive): never
// coming_soon_venues. A failed read shows Book as before.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import BookScreen from '@/app/book';
import type { BookSearchViewProps } from '@/components/booking/book-search-view';
import { DISABLED_OPACITY } from '@/components/ui/foundation';
import type { BookResult } from '@/lib/booking-search';

let mockHeader: { headerRight: () => React.ReactElement } | null = null;
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
  Stack: {
    Screen: ({ options }: { options: { headerRight: () => React.ReactElement } }) => {
      mockHeader = options;
      return null;
    },
  },
}));

let mockView: BookSearchViewProps | null = null;
jest.mock('@/components/booking/book-search-view', () => ({
  BookSearchView: (p: BookSearchViewProps) => {
    mockView = p;
    return null;
  },
}));
jest.mock('@/components/futty-ai/ask-ai-button', () => ({ AskAiButton: () => null }));

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    from: () => ({ insert: jest.fn(() => Promise.resolve({ error: null })) }),
    storage: { from: () => ({ createSignedUrls: jest.fn(() => Promise.resolve({ data: [] })) }) },
  },
}));
jest.mock('@/lib/use-owed', () => ({ useDebtBlock: () => ({ message: null }) }));
jest.mock('@/lib/use-rules', () => ({ useRules: () => undefined }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));

const options = {
  today: '2026-11-24',
  window_days: 7,
  is_premium: false,
  six_on_five_available: true,
  game_lengths: [60, 90, 120],
  default_game_length: 60,
};
const kamares: BookResult = {
  venue_id: 'v1',
  name: 'Kamares Sports Centre',
  town: 'Limassol',
  area: null,
  photo_path: null,
  photoUrl: null,
  amenities: [],
  is_favourite: false,
  from_player_cents: 680,
  slots: [{ day: '2026-11-24', start: '19:00', end: '20:00', player_cents: 680 }],
};
const demo: BookResult = { ...kamares, venue_id: 'd1', name: 'Futty Demo Arena', town: 'Nicosia' };
const kamaresVenue = { id: 'v1', name: 'Kamares Sports Centre', city: 'Limassol' };
const demoVenue = { id: 'd1', name: 'Futty Demo Arena', city: 'Nicosia' };
// Venues that aren't live: the server still has them, Book never names them.
const unsigned = [
  { id: 's1', name: 'Alpha Park', city: 'Nicosia' },
  { id: 's2', name: 'Zeta Arena', city: 'Limassol' },
];

function serve({ bookVenues = { data: [kamaresVenue], error: null } as unknown, results = [kamares] } = {}) {
  mockRpc.mockImplementation((name: string) => {
    if (name === 'booking_search_options') return Promise.resolve({ data: options, error: null });
    if (name === 'saved_search_places') return Promise.resolve({ data: [], error: null });
    if (name === 'book_search') return Promise.resolve({ data: results, error: null });
    if (name === 'book_venues')
      return bookVenues instanceof Error ? Promise.reject(bookVenues) : Promise.resolve(bookVenues);
    if (name === 'coming_soon_venues') return Promise.resolve({ data: unsigned, error: null });
    return Promise.resolve({ data: null, error: null });
  });
}

function view(): BookSearchViewProps {
  if (!mockView) throw new Error('not rendered');
  return mockView;
}

async function settled() {
  await waitFor(() => expect(view().results.status).toBe('ready'));
  await waitFor(() => expect(mockRpc).toHaveBeenCalledWith('book_venues'));
  await act(async () => {});
  return view();
}

/** Every venue name the view was handed, anywhere. */
function namesIn(v: BookSearchViewProps): string[] {
  const results = v.results.status === 'ready' ? v.results.data.map((r) => r.name) : [];
  return [...v.venues.map((x) => x.name), ...(v.noneLive ? [] : results)];
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockView = null;
  mockHeader = null;
  await AsyncStorage.clear();
  serve();
});

describe('Book screen: venues coming soon', () => {
  it('no venue the player can book: noneLive, no venue names, even with unsigned venues on the server', async () => {
    serve({ bookVenues: { data: [], error: null }, results: [] });
    await render(<BookScreen />);
    const v = await settled();
    expect(v.noneLive).toBe(true);
    expect(v.venues).toEqual([]);
    expect(namesIn(v)).toEqual([]);
    expect(mockRpc).not.toHaveBeenCalledWith('coming_soon_venues');
    expect('comingSoon' in v).toBe(false);
  });

  it('no venue the player can book: View map shows greyed and takes no tap', async () => {
    serve({ bookVenues: { data: [], error: null }, results: [] });
    await render(<BookScreen />);
    await settled();
    const header = await render(mockHeader!.headerRight());
    const button = header.getByTestId('book-view-map');
    expect(button.props.accessibilityState).toEqual({ disabled: true });
    expect(StyleSheet.flatten(button.props.style).opacity).toBe(DISABLED_OPACITY);
    await fireEvent.press(button);
    expect(view().view).toBe('list');
  });

  it('venues live for the player: them, as before, and never an unsigned one', async () => {
    await render(<BookScreen />);
    const v = await settled();
    expect(v.noneLive).toBe(false);
    expect(v.venues).toEqual([kamaresVenue]);
    expect(v.results).toEqual({ status: 'ready', data: [kamares] });
    for (const u of unsigned) expect(namesIn(v)).not.toContain(u.name);
    expect(mockRpc).not.toHaveBeenCalledWith('coming_soon_venues');
  });

  it('the review account or an admin: the server gives the demo venue, so Book shows and books it', async () => {
    serve({ bookVenues: { data: [demoVenue], error: null }, results: [demo] });
    await render(<BookScreen />);
    const v = await settled();
    expect(v.noneLive).toBe(false);
    expect(v.venues).toEqual([demoVenue]);
    expect(v.results).toEqual({ status: 'ready', data: [demo] });
  });

  it('while the venues load, it is not "nothing to book"', async () => {
    mockRpc.mockImplementation((name: string) => {
      if (name === 'book_venues') return new Promise(() => {});
      if (name === 'booking_search_options') return Promise.resolve({ data: options, error: null });
      if (name === 'book_search') return Promise.resolve({ data: [kamares], error: null });
      return Promise.resolve({ data: [], error: null });
    });
    await render(<BookScreen />);
    await waitFor(() => expect(view().results.status).toBe('ready'));
    expect(view().noneLive).toBe(false);
  });

  it.each([
    ['refuses', { data: null, error: { message: 'not_signed_in' } }],
    ['is out of reach', new Error('offline')],
  ])('the venues read %s: Book as before, never "coming soon"', async (_, failure) => {
    serve({ bookVenues: failure });
    await render(<BookScreen />);
    const v = await settled();
    expect(v.noneLive).toBe(false);
    expect(v.results).toEqual({ status: 'ready', data: [kamares] });
  });

  it('pull to refresh reads the venues again', async () => {
    await render(<BookScreen />);
    const v = await settled();
    const before = mockRpc.mock.calls.filter(([n]) => n === 'book_venues').length;
    await act(async () => v.onRefresh());
    expect(mockRpc.mock.calls.filter(([n]) => n === 'book_venues').length).toBe(before + 1);
  });
});
