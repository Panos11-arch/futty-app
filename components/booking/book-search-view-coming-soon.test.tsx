// Book never names a venue that isn't live (decided by Panos, 16 December;
// it replaces the 1 December "Coming soon" list). With no venue the player
// can book (noneLive, from book_venues), Book shows only "Venues coming
// soon": no venue cards, no venue names, and the search, date, format and
// filters greyed and taking no taps. Once a venue is live for the player,
// Book works as before, with no coming-soon card and no "none" row.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { StyleSheet } from 'react-native';

import { BookSearchView, type BookSearchViewProps } from '@/components/booking/book-search-view';
import { DISABLED_OPACITY } from '@/components/ui/foundation';
import { loadWithFile } from '@/components/ui/test-utils';
import { defaultBookQuery, type BookResult, type SearchOptions } from '@/lib/booking-search';
import { i18n } from '@/lib/i18n';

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
const demo: BookResult = { ...kamares, venue_id: 'd1', name: 'Futty Demo Arena', town: 'Nicosia', area: null };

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
    ...overrides,
  };
}

const CONTROLS = [
  'book-search-field',
  'book-favourites',
  'book-chip-filters',
  'book-chip-format',
  'book-chip-date',
  'book-chip-time',
  'book-chip-amenities',
];

describe('no venue the player can book', () => {
  const none = (over: Partial<BookSearchViewProps> = {}) =>
    props({ noneLive: true, results: { status: 'ready', data: [] }, venues: [], ...over });

  it('shows only "Venues coming soon", with its line', async () => {
    await render(<BookSearchView {...none()} />);
    const soon = screen.getByTestId('book-venues-soon');
    expect(within(soon).getByText('Venues coming soon')).toBeTruthy();
    expect(within(soon).getByText("We're adding pitches across Cyprus. Check back soon.")).toBeTruthy();
    expect(screen.queryByTestId('book-results')).toBeNull();
    expect(screen.queryByText('No venues found')).toBeNull();
    expect(screen.queryByTestId('book-missing-venue')).toBeNull();
  });

  it('no venue card and no venue name, even if a result came back', async () => {
    await render(<BookSearchView {...none({ results: { status: 'ready', data: [kamares] } })} />);
    expect(screen.queryByText('Kamares Sports Centre')).toBeNull();
    expect(screen.queryByTestId('free-venue-v1')).toBeNull();
    expect(screen.queryByText('Coming soon')).toBeNull();
    expect(screen.queryByTestId(/^book-soon-/)).toBeNull();
  });

  it('the map view shows the coming-soon state too, no pins', async () => {
    await render(<BookSearchView {...none({ view: 'map' })} />);
    expect(screen.getByTestId('book-venues-soon')).toBeTruthy();
    expect(screen.queryByText('Kamares Sports Centre')).toBeNull();
  });

  it('the search, date, format and filters show greyed and disabled', async () => {
    await render(<BookSearchView {...none()} />);
    for (const id of CONTROLS) {
      expect(screen.getByTestId(id).props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    }
    expect(StyleSheet.flatten(screen.getByTestId('book-search-bar').props.style).opacity).toBe(DISABLED_OPACITY);
  });

  it('none of them takes a tap: no picker, no sheet, no change', async () => {
    const p = none();
    await render(<BookSearchView {...p} />);
    for (const id of CONTROLS) await fireEvent.press(screen.getByTestId(id));
    expect(screen.queryByText('Where do you want to play?')).toBeNull();
    expect(screen.queryByTestId('book-where-input')).toBeNull();
    expect(p.onQueryChange).not.toHaveBeenCalled();
    expect(p.onFilterDraft).not.toHaveBeenCalled();
  });

  it('says it in Greek', async () => {
    await i18n.changeLanguage('el');
    try {
      await render(<BookSearchView {...none()} />);
      expect(screen.getByText('Τα γήπεδα έρχονται σύντομα')).toBeTruthy();
      expect(screen.getByText('Προσθέτουμε γήπεδα σε όλη την Κύπρο. Ξαναδές σύντομα.')).toBeTruthy();
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});

describe('venues the player can book', () => {
  it('the live venues as before, and no coming-soon state or card', async () => {
    const p = props();
    await render(<BookSearchView {...p} />);
    expect(screen.queryByTestId('book-venues-soon')).toBeNull();
    expect(screen.queryByText('Coming soon')).toBeNull();
    expect(screen.queryByTestId(/^book-soon-/)).toBeNull();
    expect(screen.getByText('from €6.80 per player')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('free-venue-v1-info'));
    expect(p.onOpenVenue).toHaveBeenCalledWith('v1');
    await fireEvent.press(screen.getByTestId('book-venue-v1-time-2026-11-24-1800'));
    expect(p.onTime).toHaveBeenCalledWith(kamares, kamares.slots[0]);
  });

  it('the search, date, format and filters work as before', async () => {
    const p = props();
    await render(<BookSearchView {...p} />);
    for (const id of CONTROLS) {
      expect(screen.getByTestId(id).props.accessibilityState?.disabled ?? false).toBe(false);
    }
    await fireEvent.press(screen.getByTestId('book-favourites'));
    expect(p.onQueryChange).toHaveBeenCalledWith(expect.objectContaining({ favouritesOnly: true }));
  });

  it('filters that leave no venue: "No venues found" as before, with nothing under it', async () => {
    await render(<BookSearchView {...props({ results: { status: 'ready', data: [] } })} />);
    expect(screen.getByText('No venues found')).toBeTruthy();
    expect(screen.getByTestId('book-missing-venue')).toBeTruthy();
    expect(screen.queryByTestId('book-venues-soon')).toBeNull();
    expect(screen.queryByTestId(/^book-soon-/)).toBeNull();
  });

  it('the Where picker names only the venues the player can book', async () => {
    await render(<BookSearchView {...props()} />);
    await fireEvent.press(screen.getByTestId('book-search-field'));
    expect(screen.queryByTestId(/^book-where-soon-/)).toBeNull();
    expect(screen.queryByText('Coming soon')).toBeNull();
  });

  it('the review account or an admin with only the demo venue sees it and can pick a time', async () => {
    const p = props({
      results: { status: 'ready', data: [demo] },
      venues: [{ id: 'd1', name: 'Futty Demo Arena', city: 'Nicosia' }],
    });
    await render(<BookSearchView {...p} />);
    expect(screen.queryByTestId('book-venues-soon')).toBeNull();
    expect(screen.getByText('Futty Demo Arena')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('book-venue-d1-time-2026-11-24-1800'));
    expect(p.onTime).toHaveBeenCalledWith(demo, demo.slots[0]);
  });
});
