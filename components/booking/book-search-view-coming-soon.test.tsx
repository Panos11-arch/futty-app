// Venues that aren't live yet show greyed as "Coming soon" (decided by Panos,
// 1 December): every venue's name and city in Book, after the live ones, and
// none of them can be opened or booked. With no venue live, the search,
// date, format and filters show greyed and take no taps, and there is no
// "No venues found".
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { StyleSheet } from 'react-native';

import { BookSearchView, type BookSearchViewProps } from '@/components/booking/book-search-view';
import { DISABLED_OPACITY } from '@/components/ui/foundation';
import { loadWithFile } from '@/components/ui/test-utils';
import { defaultBookQuery, type BookResult, type SearchOptions } from '@/lib/booking-search';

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

loadWithFile(Image);

const options: SearchOptions = {
  today: '2026-11-24',
  window_days: 7,
  is_premium: false,
  six_on_five_available: true,
  game_lengths: [60, 90, 120],
  default_game_length: 60,
};
const query = defaultBookQuery(options, null);

const kamares: BookResult = {
  venue_id: 'v1',
  name: 'Kamares Sports Centre',
  town: 'Limassol',
  area: 'Kamares',
  photo_path: null,
  photoUrl: 'https://example.test/kamares.jpg',
  amenities: ['parking'],
  is_favourite: false,
  from_player_cents: 680,
  slots: [{ day: '2026-11-24', start: '18:00', end: '19:00', player_cents: 680 }],
};

const alpha = { id: 's1', name: 'Alpha Park', city: 'Nicosia' };
const zeta = { id: 's2', name: 'Zeta Arena', city: 'Limassol' };

function props(overrides: Partial<BookSearchViewProps> = {}): BookSearchViewProps {
  return {
    options: { status: 'ready', data: options },
    query,
    onQueryChange: jest.fn(),
    results: { status: 'ready', data: [kamares] },
    refreshing: false,
    onRefresh: jest.fn(),
    onRetryOptions: jest.fn(),
    onRetryResults: jest.fn(),
    filterCount: 1,
    onFilterDraft: jest.fn(),
    towns: ['Limassol'],
    venues: [{ id: 'v1', name: 'Kamares Sports Centre', city: 'Limassol' }],
    recents: [],
    onPickPlace: jest.fn(),
    onOpenVenue: jest.fn(),
    onTime: jest.fn(),
    onFavourite: jest.fn(() => Promise.resolve()),
    onRequestVenue: jest.fn(() => Promise.resolve()),
    comingSoon: [alpha, zeta],
    ...overrides,
  };
}

const opacity = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).opacity;

/** The cards in the list, in order: live (free-venue-…) and coming soon. */
function cardOrder() {
  const inList = within(screen.getByTestId('book-results'));
  return [...new Set(inList.queryAllByTestId(/^(free-venue-[^-]+|book-soon-[^-]+)$/).map((n) => String(n.props.testID)))];
}

describe('a coming-soon card', () => {
  it('shows the name, the city and "Coming soon", greyed', async () => {
    await render(<BookSearchView {...props()} />);
    const card = screen.getByTestId('book-soon-s1');
    expect(within(card).getByText('Alpha Park')).toBeTruthy();
    expect(within(card).getByText('Nicosia')).toBeTruthy();
    expect(within(card).getByText('Coming soon')).toBeTruthy();
    expect(opacity('book-soon-s1')).toBe(DISABLED_OPACITY);
  });

  it('no price, no times, no photo, no heart', async () => {
    await render(<BookSearchView {...props()} />);
    const card = screen.getByTestId('book-soon-s1');
    expect(within(card).queryByText(/per player/)).toBeNull();
    expect(within(card).queryByText(/\d\d:\d\d/)).toBeNull();
    expect(within(card).queryByLabelText(/^Photo of/)).toBeNull();
    expect(within(card).queryByLabelText(/^(Save|Remove) /)).toBeNull();
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
  });

  it('says "<name>, coming soon" to VoiceOver and is disabled', async () => {
    await render(<BookSearchView {...props()} />);
    const card = screen.getByTestId('book-soon-s1');
    expect(card.props.accessibilityLabel).toBe('Alpha Park, coming soon');
    expect(card.props.accessibilityState).toEqual({ disabled: true });
    expect(card.props.accessible).toBe(true);
  });

  it('does nothing on tap: no venue page, no time, no booking', async () => {
    const p = props();
    await render(<BookSearchView {...p} />);
    await fireEvent.press(screen.getByTestId('book-soon-s1'));
    await fireEvent.press(within(screen.getByTestId('book-soon-s1')).getByText('Alpha Park'));
    expect(p.onOpenVenue).not.toHaveBeenCalled();
    expect(p.onTime).not.toHaveBeenCalled();
  });
});

describe('some venues live', () => {
  it('the live ones first, working as today; the coming-soon ones greyed after them', async () => {
    const p = props();
    await render(<BookSearchView {...p} />);
    expect(cardOrder()).toEqual(['free-venue-v1', 'book-soon-s1', 'book-soon-s2']);
    expect(screen.getByText('from €6.80 per player')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('free-venue-v1-info'));
    expect(p.onOpenVenue).toHaveBeenCalledWith('v1');
    await fireEvent.press(screen.getByTestId('book-venue-v1-time-2026-11-24-1800'));
    expect(p.onTime).toHaveBeenCalledWith(kamares, kamares.slots[0]);
  });

  it('the search, date, format and filters work as today', async () => {
    const p = props();
    await render(<BookSearchView {...p} />);
    for (const id of ['book-search-field', 'book-chip-filters', 'book-chip-format', 'book-chip-date', 'book-chip-time']) {
      expect(screen.getByTestId(id).props.accessibilityState?.disabled ?? false).toBe(false);
    }
    await fireEvent.press(screen.getByTestId('book-favourites'));
    expect(p.onQueryChange).toHaveBeenCalledWith(expect.objectContaining({ favouritesOnly: true }));
  });

  it('filters that leave no live venue: "No venues found", with the coming-soon list still under it', async () => {
    await render(<BookSearchView {...props({ results: { status: 'ready', data: [] } })} />);
    expect(screen.getByText('No venues found')).toBeTruthy();
    expect(screen.getByTestId('book-soon-s1')).toBeTruthy();
    expect(screen.getByTestId('book-soon-s2')).toBeTruthy();
  });

  it('none coming soon: as today', async () => {
    await render(<BookSearchView {...props({ comingSoon: [] })} />);
    expect(cardOrder()).toEqual(['free-venue-v1']);
    expect(screen.queryByText('Coming soon')).toBeNull();
  });
});

describe('no venue live', () => {
  const none = () => props({ noneLive: true, results: { status: 'ready', data: [] } });

  it('shows every coming-soon card greyed, and no empty state', async () => {
    await render(<BookSearchView {...none()} />);
    expect(cardOrder()).toEqual(['book-soon-s1', 'book-soon-s2']);
    expect(opacity('book-soon-s1')).toBe(DISABLED_OPACITY);
    expect(opacity('book-soon-s2')).toBe(DISABLED_OPACITY);
    expect(screen.queryByText('No venues found')).toBeNull();
    expect(screen.queryByTestId('book-missing-venue')).toBeNull();
  });

  it('the search, date, format and filters show, greyed and disabled', async () => {
    await render(<BookSearchView {...none()} />);
    for (const id of [
      'book-search-field',
      'book-favourites',
      'book-chip-filters',
      'book-chip-format',
      'book-chip-date',
      'book-chip-time',
      'book-chip-amenities',
    ]) {
      expect(screen.getByTestId(id).props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    }
    // The search bar greys as one; each chip greys itself (Chip's disabled look).
    expect(opacity('book-search-bar')).toBe(DISABLED_OPACITY);
    expect(screen.getByText(query.format)).toBeTruthy();
    expect(screen.getByText('Filters')).toBeTruthy();
  });

  it('none of them takes a tap: no picker, no sheet, no change', async () => {
    const p = none();
    await render(<BookSearchView {...p} />);
    for (const id of [
      'book-search-field',
      'book-favourites',
      'book-chip-filters',
      'book-chip-format',
      'book-chip-date',
      'book-chip-time',
      'book-chip-amenities',
    ]) {
      await fireEvent.press(screen.getByTestId(id));
    }
    expect(screen.queryByText('Where do you want to play?')).toBeNull();
    expect(screen.queryByTestId('book-where-input')).toBeNull();
    expect(p.onQueryChange).not.toHaveBeenCalled();
    expect(p.onFilterDraft).not.toHaveBeenCalled();
  });

  it('"Coming soon" is the only new text, one per card', async () => {
    await render(<BookSearchView {...none()} />);
    expect(screen.getAllByText('Coming soon')).toHaveLength(2);
  });
});
