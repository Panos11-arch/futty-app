// Venues that aren't live yet (decided by Panos, 1 December): the Book screen
// reads coming_soon_venues and hands the view the greyed list, and says
// when no venue is live. A failed read shows the live venues as today.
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
// The live venues (useVenues({ liveOnly: true })); the coming-soon read is the real one.
let mockLive: { status: string; venues?: { id: string; name: string; city: string }[] };
const mockLiveReload = jest.fn();
jest.mock('@/lib/use-venues', () => ({
  ...jest.requireActual<typeof import('@/lib/use-venues')>('@/lib/use-venues'),
  useVenues: () => ({ ...mockLive, cities: [], reload: mockLiveReload }),
}));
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
const soon = [
  { id: 's1', name: 'Alpha Park', city: 'Nicosia' },
  { id: 's2', name: 'Zeta Arena', city: 'Limassol' },
];

function serve({ comingSoon = { data: soon, error: null } as unknown, results = [kamares] } = {}) {
  mockRpc.mockImplementation((name: string) => {
    if (name === 'booking_search_options') return Promise.resolve({ data: options, error: null });
    if (name === 'saved_search_places') return Promise.resolve({ data: [], error: null });
    if (name === 'book_search') return Promise.resolve({ data: results, error: null });
    if (name === 'coming_soon_venues')
      return comingSoon instanceof Error ? Promise.reject(comingSoon) : Promise.resolve(comingSoon);
    return Promise.resolve({ data: null, error: null });
  });
}

function view(): BookSearchViewProps {
  if (!mockView) throw new Error('not rendered');
  return mockView;
}

async function settled() {
  await waitFor(() => expect(view().results.status).toBe('ready'));
  await waitFor(() => expect(mockRpc).toHaveBeenCalledWith('coming_soon_venues'));
  await act(async () => {});
  return view();
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockView = null;
  mockHeader = null;
  mockLive = { status: 'ready', venues: [{ id: 'v1', name: 'Kamares Sports Centre', city: 'Limassol' }] };
  await AsyncStorage.clear();
  serve();
});

describe('Book screen: coming soon', () => {
  it('some venues live: the live ones as today, the coming-soon list under them', async () => {
    await render(<BookScreen />);
    const v = await settled();
    expect(v.noneLive).toBe(false);
    expect(v.comingSoon).toEqual(soon);
    expect(v.venues).toEqual([{ id: 'v1', name: 'Kamares Sports Centre', city: 'Limassol' }]);
    expect(v.results).toEqual({ status: 'ready', data: [kamares] });
  });

  it('no venue live: noneLive, with every coming-soon venue', async () => {
    mockLive = { status: 'ready', venues: [] };
    serve({ results: [] });
    await render(<BookScreen />);
    const v = await settled();
    expect(v.noneLive).toBe(true);
    expect(v.comingSoon).toEqual(soon);
  });

  it('no venue live: View map shows greyed and takes no tap', async () => {
    mockLive = { status: 'ready', venues: [] };
    serve({ results: [] });
    await render(<BookScreen />);
    await settled();
    const header = await render(mockHeader!.headerRight());
    const button = header.getByTestId('book-view-map');
    expect(button.props.accessibilityState).toEqual({ disabled: true });
    expect(StyleSheet.flatten(button.props.style).opacity).toBe(DISABLED_OPACITY);
    await fireEvent.press(button);
    expect(view().view).toBe('list');
  });

  it('while the live venues load, it is not "none live"', async () => {
    mockLive = { status: 'loading' };
    await render(<BookScreen />);
    const v = await settled();
    expect(v.noneLive).toBe(false);
  });

  it.each([
    ['refuses', { data: null, error: { message: 'not_signed_in' } }],
    ['is out of reach', new Error('offline')],
  ])('the coming-soon read %s: the live venues as today, no coming-soon list', async (_, failure) => {
    serve({ comingSoon: failure });
    await render(<BookScreen />);
    const v = await settled();
    expect(v.comingSoon).toEqual([]);
    expect(v.noneLive).toBe(false);
    expect(v.results).toEqual({ status: 'ready', data: [kamares] });
  });

  it('no venue live and the read fails: as today (the empty state), never greyed with nothing under it', async () => {
    mockLive = { status: 'ready', venues: [] };
    serve({ comingSoon: new Error('offline'), results: [] });
    await render(<BookScreen />);
    const v = await settled();
    expect(v.noneLive).toBe(false);
    expect(v.comingSoon).toEqual([]);
  });

  it('pull to refresh reads the coming-soon list again', async () => {
    await render(<BookScreen />);
    const v = await settled();
    const before = mockRpc.mock.calls.filter(([n]) => n === 'coming_soon_venues').length;
    await act(async () => v.onRefresh());
    expect(mockRpc.mock.calls.filter(([n]) => n === 'coming_soon_venues').length).toBe(before + 1);
  });
});
