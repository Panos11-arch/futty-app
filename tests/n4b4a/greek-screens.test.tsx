// N4b-4a: finding a game and booking on a Greek phone: Book a pitch (the
// search bar, its chips, the venue cards, no results, the map), its sheets
// (Filter, Format, Choose your days, At what time?, Amenities, Where do you
// want to play?, Missing a venue?), Save a search and the saved searches
// list, the search suggestions, and Find a match (no filters, the games by
// day, nothing found, its filter sheet's steps and a card). The Greek words
// are there, no English is left but the fixtures' names (user data) and brand
// names, and nothing that matters is cut, at 100% and 200% (the app's slider
// and the phone's text size), light and dark. English is pinned word for word
// by each component's own tests in components/booking.
import { fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { AmenitiesSheet } from '@/components/booking/book-search/amenities-sheet';
import { ChooseDaysSheet } from '@/components/booking/book-search/choose-days-sheet';
import { FilterSheet } from '@/components/booking/book-search/filter-sheet';
import { FormatSheet } from '@/components/booking/book-search/format-sheet';
import { MissingVenueSheet } from '@/components/booking/book-search/missing-venue-sheet';
import { TimeSheet } from '@/components/booking/book-search/time-sheet';
import { VenuesMap } from '@/components/booking/book-search/venues-map';
import { WherePicker } from '@/components/booking/book-search/where-picker';
import { BookSearchView, type BookSearchViewProps } from '@/components/booking/book-search-view';
import { FindMatchView, type FindMatchViewProps } from '@/components/booking/find-match/find-match-view';
import { MatchCard } from '@/components/booking/find-match/match-card';
import { MatchFilterSheet } from '@/components/booking/find-match/match-filter-sheet';
import { SavedSearchForm } from '@/components/booking/saved-search-form';
import { SavedSearchesList } from '@/components/booking/saved-searches-list';
import { SearchSuggestions } from '@/components/booking/search-suggestions';
import { defaultBookQuery, type BookResult, type SearchOptions } from '@/lib/booking-search';
import { buildCards, emptyFilters, groupByDay, type MatchRow } from '@/lib/find-match';
import { i18n } from '@/lib/i18n';
import { draftFromSearch, type SavedSearch } from '@/lib/saved-searches';
import { englishLeft } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

const NBSP = ' ';
const TODAY = '2026-12-09';
const options: SearchOptions = {
  today: TODAY,
  window_days: 7,
  is_premium: false,
  six_on_five_available: true,
  game_lengths: [60, 90, 120],
  default_game_length: 60,
};
const query = { ...defaultBookQuery(options, '5-a-side'), amenities: [] };
const alpha: BookResult = {
  venue_id: 'v1',
  name: 'Alpha Arena',
  town: 'Limassol',
  area: null,
  photo_path: null,
  photoUrl: null,
  amenities: [],
  is_favourite: false,
  from_player_cents: 680,
  slots: [{ day: TODAY, start: '18:00', end: '19:00', player_cents: 680 }],
};
/** User data and brand names a Greek screen may show in Latin letters (SS:
 *  Staff Sam's initials on an avatar). */
const NAMES = ['Alpha Arena', 'Limassol', 'Nicosia', 'Andreas', 'Staff Sam', 'Limassol Lions', 'Nuevo Campo', 'Futty', 'Eleni', 'SS'];

function bookProps(over: Partial<BookSearchViewProps> = {}): BookSearchViewProps {
  return {
    options: { status: 'ready', data: options },
    query,
    onQueryChange: jest.fn(),
    results: { status: 'ready', data: [alpha] },
    refreshing: false,
    onRefresh: jest.fn(),
    onRetryOptions: jest.fn(),
    onRetryResults: jest.fn(),
    filterCount: 2,
    onFilterDraft: jest.fn(),
    towns: ['Limassol'],
    venues: [],
    recents: [],
    onPickPlace: jest.fn(),
    onOpenVenue: jest.fn(),
    onTime: jest.fn(),
    onFavourite: jest.fn(() => Promise.resolve()),
    onRequestVenue: jest.fn(() => Promise.resolve()),
    ...over,
  };
}

function row(over: Partial<MatchRow> = {}): MatchRow {
  return {
    post_id: 'p1',
    kind: 'players',
    scheduled_at: '2026-12-09T17:00:00Z',
    format: '7-a-side',
    venue_id: 'v1',
    venue_name: 'Nuevo Campo',
    venue_city: 'Limassol',
    organiser_id: 'u1',
    organiser_name: 'Andreas',
    team_id: null,
    team_name: null,
    players_in: 12,
    capacity: 14,
    level_min: '4.00',
    level_max: '6.00',
    people: [{ id: 'u1', name: 'Andreas' }, { id: null, name: 'Staff Sam' }],
    booking_id: null,
    ...over,
  };
}
const prices = new Map([['p1', { share_cents: 680, fee_cents: null, pitch_cents: null }]]);
const cards = buildCards(
  [
    row(),
    row({ post_id: 'p2', kind: 'opposition', scheduled_at: '2026-12-10T18:00:00Z', team_id: 't1', team_name: 'Limassol Lions', players_in: null, capacity: null }),
    row({ post_id: 'p3', scheduled_at: '2026-12-12T18:00:00Z' }),
  ],
  new Map(),
  prices,
);

function findProps(over: Partial<FindMatchViewProps> = {}): FindMatchViewProps {
  return {
    today: TODAY,
    windowDays: 7,
    towns: ['Limassol'],
    venues: [],
    recents: [],
    filters: { ...emptyFilters(), format: '7-a-side' },
    results: { status: 'ready', data: groupByDay(cards, TODAY) },
    refreshing: false,
    onRefresh: jest.fn(),
    onRetry: jest.fn(),
    onApplyFilters: jest.fn(),
    onPickPlace: jest.fn(),
    onRequestVenue: jest.fn(() => Promise.resolve()),
    onOpenCard: jest.fn(),
    onOpenPlayer: jest.fn(),
    onOpenTeam: jest.fn(),
    onStartMatch: jest.fn(),
    onFindOpponent: jest.fn(),
    onBrowseTeams: jest.fn(),
    ...over,
  };
}

const saved: SavedSearch = {
  id: 's1',
  day: null,
  weekday: 3,
  from_local: '18:00:00',
  to_local: '21:00:00',
  minutes: 60,
  format: '5-a-side',
  city: 'Limassol',
  area: null,
  created_at: '',
};

const expectGreek = (...words: string[]) => {
  for (const word of words) expect(screen.getAllByText(word).length).toBeGreaterThan(0);
};

beforeEach(async () => {
  mockLanguage = 'el';
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

describe.each(CASES)('Book a pitch in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('the search bar, its chips and a venue card', async () => {
    await show(<BookSearchView {...bookProps()} />, scheme, slider, phoneScale);
    expectGreek('Φίλτρα', '5x5', 'Σήμερα', 'Όλη την ημέρα', 'Παροχές', 'Όλα τα γήπεδα');
    expect(screen.getByText(`από 6,80${NBSP}€ ανά άτομο`)).toBeTruthy();
    expectNotCut(`από 6,80${NBSP}€ ανά άτομο`);
    expect(screen.getByLabelText('Πού: Όλα τα γήπεδα')).toBeTruthy();
    expect(screen.getByLabelText('Μόνο αγαπημένα')).toBeTruthy();
    expect(screen.getByLabelText('Αποθήκευσε: Alpha Arena')).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('no venue found, a failed load and the debt banner', async () => {
    await show(
      <BookSearchView {...bookProps({ results: { status: 'ready', data: [] }, debtMessage: 'x', onPayOwed: jest.fn() })} />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Δεν βρέθηκαν γήπεδα', 'Δοκίμασε άλλες ημέρες, ώρες ή φίλτρα.', 'Πρότεινε γήπεδο', 'Πλήρωσε ό,τι χρωστάς');
    expectNotCut('Δοκίμασε άλλες ημέρες, ώρες ή φίλτρα.');
    expect(englishLeft([...NAMES, 'x'])).toEqual([]);
  });

  it('the map, with a venue and with none', async () => {
    const props = { results: [alpha], placeLine: () => 'Limassol', onOpenVenue: jest.fn(), onList: jest.fn() };
    await show(<VenuesMap {...props} coordinates={{}} />, scheme, slider, phoneScale);
    expectGreek('Δεν υπάρχουν γήπεδα στον χάρτη', 'Δες λίστα');
    expect(englishLeft(NAMES)).toEqual([]);
  });
});

describe.each(CASES)('the Book sheets in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('Filter, with the live count and the venue page’s words', async () => {
    await show(
      <FilterSheet visible onClose={jest.fn()} value={query} defaults={query} lengths={[60, 90]} sixOnFiveAllowed count={2} towns={['Limassol']} onDraftChange={jest.fn()} onApply={jest.fn()} />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Φίλτρο', 'Επαναφορά', 'Δείξε γήπεδα χωρίς ελεύθερες ώρες', 'Περιοχή', 'Είδος', 'Εσωτερικό', 'Εξωτερικό');
    expectGreek('Μορφή', '5x5', '11x11', 'Παίκτες ανά ομάδα', '6x6', 'Διάρκεια αγώνα', '60 λεπτά', 'Δες 2 αποτελέσματα');
    expectNotCut('Δείξε γήπεδα χωρίς ελεύθερες ώρες');
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('Format, Choose your days, At what time? and Amenities', async () => {
    await show(<FormatSheet visible onClose={jest.fn()} value="5-a-side" onPick={jest.fn()} />, scheme, slider, phoneScale);
    expectGreek('Μορφή', '7x7');
    expect(englishLeft()).toEqual([]);
    await show(<ChooseDaysSheet visible onClose={jest.fn()} today={TODAY} windowDays={7} selected={[TODAY]} onApply={jest.fn()} />, scheme, slider, phoneScale);
    expectGreek('Διάλεξε ημέρες', 'Δες αποτελέσματα');
    // The week's letters are hidden from VoiceOver (each day reads its date).
    expect(screen.getByTestId('book-weekday-Mo', { includeHiddenElements: true }).props.children).toBe('Δευ');
    expect(screen.getByTestId('book-weekday-Su', { includeHiddenElements: true }).props.children).toBe('Κυρ');
    expect(englishLeft()).toEqual([]);
    await show(<TimeSheet visible onClose={jest.fn()} value={{ preset: 'specific', from: '18:00', to: '21:00' }} onApply={jest.fn()} />, scheme, slider, phoneScale);
    expectGreek('Τι ώρα;', 'Συγκεκριμένες ώρες', 'Πρωί', 'Απόγευμα', 'Βράδυ', 'Από', 'Έως');
    expect(englishLeft()).toEqual([]);
    await show(<AmenitiesSheet visible onClose={jest.fn()} value={[]} onApply={jest.fn()} />, scheme, slider, phoneScale);
    expectGreek('Παροχές', 'Καθαρισμός', 'Πάρκινγκ');
    expect(englishLeft(['Wi-Fi'])).toEqual([]);
  });

  it('Where do you want to play?, typed and not, and Missing a venue?', async () => {
    const where = { visible: true, onClose: jest.fn(), towns: ['Limassol'], venues: [], onPick: jest.fn(), onMissingVenue: jest.fn() };
    await show(<WherePicker {...where} recents={[{ kind: 'town', town: 'Limassol' }]} onAroundMe={jest.fn()} />, scheme, slider, phoneScale);
    expectGreek('Πού θέλεις να παίξεις;', 'Κοντά μου', 'Δες όλα τα γήπεδα', 'Πρόσφατα');
    expect(screen.getByLabelText('Γήπεδο ή πόλη')).toBeTruthy();
    expect(screen.getByLabelText('Κλείσιμο')).toBeTruthy();
    expectNotCut('Πού θέλεις να παίξεις;');
    expect(englishLeft(NAMES)).toEqual([]);
    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'zzz');
    expectGreek('Δεν βρέθηκαν γήπεδα', 'Πρότεινε γήπεδο');
    await show(<MissingVenueSheet visible onClose={jest.fn()} onSend={jest.fn()} />, scheme, slider, phoneScale);
    expectGreek('Λείπει κάποιο γήπεδο;', 'Όνομα γηπέδου', 'Πόλη', 'Στείλε');
    expect(englishLeft()).toEqual([]);
  });
});

describe.each(CASES)('Save a search and the suggestions in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('the form, with a game that doesn’t fit', async () => {
    const initial = { ...draftFromSearch({ day: TODAY, start: '18:00', minutes: 120, format: '5-a-side' }), to_local: '19:00' };
    await show(
      <SavedSearchForm initial={initial} today={TODAY} windowDays={7} places={{ status: 'ready', data: [{ city: 'Limassol', areas: [] }] }} saving={false} error={null} onSave={jest.fn()} />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Ημέρα', 'Μία μέρα', 'Κάθε εβδομάδα', 'Από', 'Έως', 'Διάρκεια', 'Μορφή', 'Οποιαδήποτε', 'Πού', 'Οπουδήποτε');
    expectGreek('Limassol: όλες οι περιοχές', 'Αποθήκευσε την αναζήτηση');
    expect(screen.getByText('Αγώνας 120 λεπτών δεν χωράει ανάμεσα σε 18:00 και 19:00.')).toBeTruthy();
    expectNotCut('Αγώνας 120 λεπτών δεν χωράει ανάμεσα σε 18:00 και 19:00.');
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('the list, empty and with a search', async () => {
    const list = { deletingId: null, error: null, onDelete: jest.fn(), onRetry: jest.fn(), onNewSearch: jest.fn() };
    await show(<SavedSearchesList {...list} searches={{ status: 'ready', data: [] }} />, scheme, slider, phoneScale);
    expectGreek('Δεν υπάρχουν ακόμα αποθηκευμένες αναζητήσεις.', 'Πρόσθεσε αναζήτηση');
    await show(<SavedSearchesList {...list} searches={{ status: 'ready', data: [saved] }} />, scheme, slider, phoneScale);
    expect(screen.getByLabelText('Διαγραφή')).toBeTruthy();
    expectGreek('60 λεπτά', '5x5');
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('the suggestions: nothing found, and a failed search', async () => {
    const result = { players: [], teams: [], query: 'Eleni', active: true, loading: false, error: null, retry: jest.fn() };
    await show(<SearchSuggestions result={result} open testID="s" />, scheme, slider, phoneScale);
    expect(screen.getByText('Δεν βρέθηκε άτομο ή ομάδα με όνομα «Eleni»')).toBeTruthy();
    await show(<SearchSuggestions result={{ ...result, error: 'x' }} open testID="s" />, scheme, slider, phoneScale);
    expectGreek('Δοκίμασε ξανά');
    expect(englishLeft([...NAMES, 'x'])).toEqual([]);
  });
});

describe.each(CASES)('Find a match in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('the games by day, a players card and an opposition card', async () => {
    await show(<FindMatchView {...findProps()} />, scheme, slider, phoneScale);
    expectGreek('ΣΗΜΕΡΑ', 'ΑΥΡΙΟ', 'Ξεκίνα αγώνα', 'Βρες αντίπαλη ομάδα', 'Ομάδες για αγώνα', 'Αναζήτησε γήπεδο ή πόλη');
    expectGreek('7x7 | Περιοχές | Ημέρες και ώρες', 'Επίπεδο 4,0–6,0', 'Διοργάνωση: Andreas', 'Ζητείται αντίπαλη ομάδα');
    expect(screen.getAllByText(`6,80${NBSP}€ ανά άτομο`).length).toBeGreaterThan(0);
    expect(screen.getByText(/^ΣΑΒΒΑΤΟ 12 ΔΕΚ/)).toBeTruthy();
    expect(screen.getByLabelText('Φίλτρα: 7x7 | Περιοχές | Ημέρες και ώρες')).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('no filters yet (the open games at once), nothing found and a failed load', async () => {
    await show(<FindMatchView {...findProps({ filters: null })} />, scheme, slider, phoneScale);
    expectGreek('Μορφή | Περιοχές | Ημέρες και ώρες', 'ΣΗΜΕΡΑ');
    expect(screen.queryByText('Δεν υπάρχουν ακόμα φίλτρα')).toBeNull();
    expect(englishLeft(NAMES)).toEqual([]);
    await show(<FindMatchView {...findProps({ results: { status: 'ready', data: [] } })} />, scheme, slider, phoneScale);
    expectGreek('Δεν υπάρχουν ανοιχτοί αγώνες', 'Άλλαξε φίλτρα');
    await show(<FindMatchView {...findProps({ results: { status: 'error', message: 'x' } })} />, scheme, slider, phoneScale);
    expectGreek('Δοκίμασε ξανά');
    expect(englishLeft([...NAMES, 'x'])).toEqual([]);
  });

  // Bug hunt 22: two equal buttons, side by side, one a row from 120% text.
  it('«Βρες αντίπαλη ομάδα» and «Ομάδες για αγώνα»: equal, never cut, stacked at large text', async () => {
    await show(<FindMatchView {...findProps()} />, scheme, slider, phoneScale);
    expectNotCut('Βρες αντίπαλη ομάδα');
    expectNotCut('Ομάδες για αγώνα');
    const row = StyleSheet.flatten(screen.getByTestId('find-match-top-actions').props.style);
    expect(row.flexDirection).toBe(slider * phoneScale > 1 ? 'column' : 'row');
  });

  // Bug hunt 22: «Περιοχές» showed "Nicosia" in English beside venue names.
  it('places: cities in Greek under «Πόλεις», venues under «Γήπεδα»; an unknown city as sent', async () => {
    await show(
      <MatchFilterSheet
        visible
        onClose={jest.fn()}
        initial={{ ...emptyFilters(), format: '5-a-side' }}
        today={TODAY}
        windowDays={7}
        towns={['Nicosia', 'Paralimni']}
        venues={[{ id: 'v1', name: 'Nuevo Campo', city: 'Limassol' }]}
        onApply={jest.fn()}
      />,
      scheme,
      slider,
      phoneScale,
    );
    await fireEvent.press(screen.getByTestId('find-match-filter-next-format'));
    expectGreek('Όλες οι περιοχές', 'Πόλεις', 'Λευκωσία', 'Γήπεδα');
    expect(screen.queryByText('Nicosia')).toBeNull();
    expect(screen.getByText('Paralimni')).toBeTruthy();
    expectNotCut('Λευκωσία');
    expect(englishLeft([...NAMES, 'Paralimni'])).toEqual([]);
  });

  it('the filter sheet’s four steps', async () => {
    await show(
      <MatchFilterSheet visible onClose={jest.fn()} initial={null} today={TODAY} windowDays={7} towns={['Limassol']} venues={[]} onApply={jest.fn()} />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Ποια μορφή;', '5x5', 'Επόμενο');
    expect(englishLeft()).toEqual([]);
    await fireEvent.press(screen.getByText('5x5'));
    await fireEvent.press(screen.getByTestId('find-match-filter-next-format'));
    expectGreek('Περιοχές', 'Όλες οι περιοχές');
    await fireEvent.press(screen.getByTestId('find-match-filter-next-places'));
    expectGreek('Διάλεξε ημέρες');
    await fireEvent.press(screen.getByTestId('find-match-filter-next-days'));
    expectGreek('Τι ώρα;', 'Δες αποτελέσματα');
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('a card’s VoiceOver summary', async () => {
    await show(<MatchCard card={cards[0]} onOpen={jest.fn()} onOpenPlayer={jest.fn()} onOpenTeam={jest.fn()} />, scheme, slider, phoneScale);
    const summary = screen.getByTestId('find-match-card-p1').props.accessibilityLabel as string;
    expect(summary).toContain('7x7');
    expect(summary).toContain('12 από 14 άτομα');
    expect(within(screen.getByTestId('find-match-card-p1')).getAllByLabelText('Άνοιξε: Andreas').length).toBeGreaterThan(0);
    expect(englishLeft(NAMES)).toEqual([]);
  });
});
