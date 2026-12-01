// S24 (performance): Book's venue cards render again only when their own
// venue changes, never when a sheet opens or closes or a banner shows. Each
// card still opens its venue, books its time and saves its heart, with the
// screen's latest state (a debt arriving after the card rendered blocks it).
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { BookSearchView, type BookSearchViewProps } from '@/components/booking/book-search-view';
import { defaultBookQuery, type BookResult, type SearchOptions } from '@/lib/booking-search';

const mockCardRenders: Record<string, number> = {};

jest.mock('@/components/booking/book-search/venue-result-card', () => {
  const { Pressable: P, Text: T, View: V } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    VenueResultCard: (props: {
      result: { venue_id: string; name: string; slots: { start: string }[] };
      onOpen: () => void;
      onTime: (slot: { start: string }) => void;
      onFavourite: (on: boolean) => void;
    }) => {
      const id = props.result.venue_id;
      mockCardRenders[id] = (mockCardRenders[id] ?? 0) + 1;
      return (
        <V>
          <T>{props.result.name}</T>
          <P accessibilityRole="button" accessibilityLabel={`open ${id}`} onPress={props.onOpen} />
          <P accessibilityRole="button" accessibilityLabel={`time ${id}`} onPress={() => props.onTime(props.result.slots[0])} />
          <P accessibilityRole="button" accessibilityLabel={`heart ${id}`} onPress={() => props.onFavourite(true)} />
        </V>
      );
    },
  };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const options: SearchOptions = {
  today: '2026-11-24',
  window_days: 7,
  is_premium: false,
  six_on_five_available: true,
  game_lengths: [60, 90, 120],
  default_game_length: 60,
};
const query = defaultBookQuery(options, null);

const venue = (id: string, name: string): BookResult => ({
  venue_id: id,
  name,
  town: 'Limassol',
  area: null,
  photo_path: null,
  photoUrl: null,
  amenities: [],
  is_favourite: false,
  from_player_cents: 680,
  slots: [{ day: '2026-11-24', start: '18:00', end: '19:00', player_cents: 680 }],
});
const a = venue('v1', 'Alpha');
const b = venue('v2', 'Beta');

function props(overrides: Partial<BookSearchViewProps> = {}): BookSearchViewProps {
  return {
    options: { status: 'ready', data: options },
    query,
    onQueryChange: jest.fn(),
    results: { status: 'ready', data: [a, b] },
    refreshing: false,
    onRefresh: jest.fn(),
    onRetryOptions: jest.fn(),
    onRetryResults: jest.fn(),
    filterCount: 1,
    onFilterDraft: jest.fn(),
    towns: ['Limassol'],
    venues: [],
    recents: [],
    onPickPlace: jest.fn(),
    onOpenVenue: jest.fn(),
    onTime: jest.fn(),
    onFavourite: jest.fn(() => Promise.resolve()),
    onRequestVenue: jest.fn(() => Promise.resolve()),
    ...overrides,
  };
}

beforeEach(() => {
  for (const k of Object.keys(mockCardRenders)) delete mockCardRenders[k];
});

describe('Book renders (S24)', () => {
  it('each card renders once on open', async () => {
    await render(<BookSearchView {...props()} />);
    expect(mockCardRenders).toEqual({ v1: 1, v2: 1 });
  });

  it('opening and closing a sheet renders no card again', async () => {
    await render(<BookSearchView {...props()} />);
    await fireEvent.press(screen.getByTestId('book-chip-format'));
    await fireEvent.press(screen.getByTestId('book-chip-time'));
    expect(mockCardRenders).toEqual({ v1: 1, v2: 1 });
  });

  it('the screen re-rendering with the same results renders no card again', async () => {
    const p = props();
    await render(<BookSearchView {...p} />);
    await screen.rerender(<BookSearchView {...p} onOpenVenue={jest.fn()} onTime={jest.fn()} />);
    expect(mockCardRenders).toEqual({ v1: 1, v2: 1 });
  });

  it('a heart renders only its own card again', async () => {
    await render(<BookSearchView {...props()} />);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'heart v1' })));
    expect(mockCardRenders.v1).toBe(2);
    expect(mockCardRenders.v2).toBe(1);
  });

  it("the cards still call the screen's latest handlers with their own venue", async () => {
    const first = props();
    await render(<BookSearchView {...first} />);
    const onOpenVenue = jest.fn();
    const onTime = jest.fn();
    const onFavourite = jest.fn(() => Promise.resolve());
    await screen.rerender(<BookSearchView {...first} onOpenVenue={onOpenVenue} onTime={onTime} onFavourite={onFavourite} />);
    await fireEvent.press(screen.getByRole('button', { name: 'open v2' }));
    expect(onOpenVenue).toHaveBeenCalledWith('v2');
    await fireEvent.press(screen.getByRole('button', { name: 'time v1' }));
    expect(onTime).toHaveBeenCalledWith(a, a.slots[0]);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'heart v2' })));
    expect(onFavourite).toHaveBeenCalledWith('v2', true);
    expect(first.onOpenVenue).not.toHaveBeenCalled();
    expect(first.onTime).not.toHaveBeenCalled();
  });

  it('a debt that arrives after the cards rendered blocks their times', async () => {
    const p = props();
    await render(<BookSearchView {...p} />);
    await screen.rerender(<BookSearchView {...p} debtMessage="You owe €6.80. Pay it to book." />);
    await fireEvent.press(screen.getByRole('button', { name: 'time v1' }));
    expect(p.onTime).not.toHaveBeenCalled();
  });
});
