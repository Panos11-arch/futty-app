// N4b-2: Home on a Greek phone, signed in, with and without a next game:
// the greeting, the quick actions (Book a pitch is Help's "Κλείσε γήπεδο"),
// every section's heading, error line and buttons, the banner, the featured
// event and Log the score, light and dark, at 100% and 200%, nothing cut.
// Words other areas' helpers give Home (the booking card, dates, prices, the
// owed sentence, the tournament status, Futty Games' streak) are theirs to
// translate (N4b-3/4/5) and are listed per test. English is pinned by
// tests/home/home-screen.test.tsx and each part's own test.
import '../navigation/mocks';

import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import HomeScreen from '@/app/(tabs)/index';
import { homeGreeting } from '@/components/home/home-greeting';
import { QUICK_ACTIONS } from '@/components/home/quick-actions';
import { bannerSlides } from '@/lib/home-banner';
import { i18n } from '@/lib/i18n';
import type { MatchCard } from '@/lib/find-match';
import { signUpLabel } from '@/lib/match/tournament-api';
import type { FeaturedEventState } from '@/lib/use-featured-event';
import { type Owed, type OwedPayment, owedBannerMessage } from '@/lib/use-owed';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

import { englishLeft, shownStrings } from './english-left';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);

type HookState = { status: string; [key: string]: unknown };
let mockBookings: HookState = { status: 'ready', bookings: [] };
let mockGames: MatchCard[] = [];
let mockGamesError = false;
let mockFeatured: FeaturedEventState = { status: 'ready', event: null };
let mockUnscored: { id: string; venue_id: string; booking_day: string; start_time: string }[] = [];
let mockFriendlies: Record<string, unknown>[] = [];
let mockFailing = false;
let mockFeedbackDue: { match_id: string; venue_id: string; venue_name: string; ends_at: string }[] = [];
let mockRecent: Record<string, unknown> = { status: 'ready', results: [] };
let mockGamesHub: Record<string, unknown> = { status: 'ready', today: { games: [], streak: 0, livesPerDay: 3 }, yesterday: [] };
const nothingOwed: Owed = { blocked: false, debt_cents: 0, debts: [], payments: [] };
let mockOwed: Owed = nothingOwed;

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { router: { push: jest.fn() }, useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@/lib/use-games', () => ({ useGamesHub: () => ({ ...mockGamesHub, reload: jest.fn() }) }));
jest.mock('@/lib/invite-links', () => ({
  ...jest.requireActual('@/lib/invite-links'),
  peekPendingInviteCode: () => Promise.resolve(null),
}));
jest.mock('@/lib/invites', () => ({ ...jest.requireActual('@/lib/invites'), myWaitingInvites: () => Promise.resolve([]) }));
jest.mock('@/lib/use-my-bookings', () => ({
  useMyBookings: () => ({ ...mockBookings, reload: jest.fn() }),
  useMyUnscoredBookings: () =>
    mockFailing
      ? { status: 'error', message: 'offline', reload: jest.fn() }
      : { status: 'ready', bookings: mockUnscored, reload: jest.fn() },
}));
const venue = { id: 'v1', name: 'Nuevo Campo', city: 'Nicosia', is_live: true };
jest.mock('@/lib/use-venues', () => ({
  useVenues: () => ({ status: 'ready', venues: [venue], cities: [], reload: jest.fn() }),
}));
jest.mock('@/lib/find-match', () => ({
  ...jest.requireActual('@/lib/find-match'),
  fetchMatches: () => (mockGamesError ? Promise.reject(new Error('offline')) : Promise.resolve(mockGames)),
}));
jest.mock('@/lib/use-featured-event', () => ({ useFeaturedEvent: () => ({ ...mockFeatured, reload: jest.fn() }) }));
jest.mock('@/lib/use-friendly-matches', () => ({
  useMyFriendlyMatches: () =>
    mockFailing
      ? { status: 'error', message: 'offline', reload: jest.fn() }
      : { status: 'ready', matches: mockFriendlies, reload: jest.fn() },
}));
jest.mock('@/lib/use-fixtures', () => ({
  useMyFixtures: () => (mockFailing ? { status: 'error', message: 'offline', reload: jest.fn() } : { status: 'ready', fixtures: [], reload: jest.fn() }),
  useMyCaptainTeamIds: () => [],
}));
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());
jest.mock('@/components/booking-result-form', () => ({ BookingResultForm: () => null }));
jest.mock('@/lib/match/use-match-log', () => {
  const failed = () => ({ status: 'error', message: 'boom', reload: jest.fn() });
  return {
    useMyMatchesToLog: () => (mockFailing ? failed() : { status: 'ready', matches: [], reload: jest.fn() }),
    useMyScoresToCheck: () => (mockFailing ? failed() : { status: 'ready', scores: [], reload: jest.fn() }),
    useMyMotmVotes: () => (mockFailing ? failed() : { status: 'ready', votes: [], reload: jest.fn() }),
    useMyGameFeedbackDue: () => (mockFailing ? failed() : { status: 'ready', due: mockFeedbackDue, reload: jest.fn() }),
  };
});
jest.mock('@/lib/use-recent-results', () => ({
  ...jest.requireActual('@/lib/use-recent-results'),
  useRecentResults: () => ({ ...mockRecent, reload: jest.fn() }),
}));
jest.mock('@/lib/match/score-check-api', () => ({ respondToMatchScore: jest.fn() }));
jest.mock('@/lib/match/use-match-result', () => ({
  useMatchLinks: () => ({
    status: mockFailing ? 'error' : 'ready',
    links: { byBookingId: new Map(), byFriendlyMatchId: new Map(), byLeagueFixtureId: new Map() },
    reload: jest.fn(),
  }),
}));
jest.mock('@/components/fixture-score-form', () => ({ FixtureScoreForm: () => null }));
jest.mock('@/lib/match/use-levels', () => ({ useStartingLevelOffer: () => undefined }));
jest.mock('@/components/match/opponent/opponent-offer-popup', () => ({ OpponentOfferPopup: () => null }));
jest.mock('@/components/booking/no-opponent-choices', () => ({ NoOpponentChoices: () => null }));
jest.mock('@/lib/declared-age-range', () => ({ useAgeRangeCheck: () => undefined }));
jest.mock('@/lib/use-owed', () => ({
  ...jest.requireActual('@/lib/use-owed'),
  useOwed: () => ({ state: { status: 'ready', data: mockOwed }, reload: jest.fn() }),
  useReloadOnReturn: () => undefined,
}));

const booking = {
  id: 'b1',
  venue_id: 'v1',
  booking_day: '2026-12-12',
  start_time: '19:00:00',
  end_time: '20:00:00',
  pitches: 1,
  capacity: 10,
  format: '5-a-side',
};
const game: MatchCard = {
  post_id: 'p1',
  kind: 'players',
  scheduled_at: '2026-12-12T17:30:00.000Z',
  format: '5-a-side',
  venue_id: 'v1',
  venue_name: 'English School',
  venue_city: 'Nicosia',
  organiser_id: 'u1',
  organiser_name: 'Maria',
  team_id: null,
  team_name: null,
  players_in: 9,
  capacity: 10,
  level_min: null,
  level_max: null,
  people: [],
  booking_id: null,
  day: '2026-12-12',
  time: '19:30',
  priceCents: 680,
  v2: true,
  mine: false,
};
const owedPayment: OwedPayment = {
  kind: 'payment_due',
  booking_id: 'b1',
  share_id: null,
  venue_name: 'English School',
  booking_day: '2026-12-12',
  start_time: '19:00:00',
  amount_cents: 680,
};

// Names and venues are data, not words. Formats are words: «5x5» (WORDS-GREEK-GAMES).
const DATA = ['Nuevo Campo', 'English School', 'Nicosia', 'Limassol League', 'Bibs', 'Non-bibs', 'Futty Games', 'Futty', 'Premium'];

/** Home's own words (N4b-2) on screen, whole: no "…", no line limit. */
function expectHomeWordsWhole(words: string[]) {
  for (const word of words) {
    expect({ word, shown: screen.queryAllByText(word).length > 0 }).toEqual({ word, shown: true });
    const capped = screen.getAllByText(word).filter((n) => (n.props.numberOfLines ?? 0) !== 0 || n.props.ellipsizeMode !== undefined);
    expect({ word, capped: capped.length }).toEqual({ word, capped: 0 });
  }
}

beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-12-08T10:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
});
afterAll(() => jest.useRealTimers());

beforeEach(async () => {
  mockBookings = { status: 'ready', bookings: [] };
  mockGames = [];
  mockGamesError = false;
  mockFeatured = { status: 'ready', event: null };
  mockUnscored = [];
  mockFriendlies = [];
  mockFailing = false;
  mockFeedbackDue = [];
  mockRecent = { status: 'ready', results: [] };
  mockOwed = nothingOwed;
  mockGamesHub = { status: 'ready', today: { games: [], streak: 0, livesPerDay: 3 }, yesterday: [] };
  jest.mocked(router.push).mockClear();
  await act(() => i18n.changeLanguage('el'));
});
afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

describe.each(CASES)('%s, %s', (scheme, _label, slider, phoneScale) => {
  it('signed in, no next game: greeting, the four actions and the banner, all Greek', async () => {
    const view = await show(<HomeScreen />, scheme, slider, phoneScale);
    expect(screen.getByTestId('home-greeting')).toHaveTextContent('Πάμε για τον επόμενο αγώνα σου;');
    expect(['tab-book', 'home-action-find-match', 'home-action-leagues', 'home-action-event'].map((id) => screen.getByTestId(id).props.accessibilityLabel)).toEqual([
      'Κλείσε γήπεδο',
      'Βρες αγώνα',
      'Πρωταθλήματα',
      'Μπες σε διοργάνωση',
    ]);
    expectHomeWordsWhole(['Πάμε για τον επόμενο αγώνα σου;', 'Ομάδα της εβδομάδας']);
    expect(screen.queryByText('Επόμενοι αγώνες')).toBeNull();
    expect(englishLeft(DATA)).toEqual([]);
    await fireEvent.press(screen.getByTestId('tab-book'));
    expect(router.push).toHaveBeenCalledWith('/book');
    await view.unmount();
  });

  it('with a next game and everything else: every heading and button Greek', async () => {
    mockBookings = { status: 'ready', bookings: [booking, { ...booking, id: 'b2' }, { ...booking, id: 'b3' }, { ...booking, id: 'b4' }] };
    mockGames = [game];
    mockFeatured = {
      status: 'ready',
      event: { id: 't1', kind: 'tournament', name: 'Limassol League', format: '5-a-side', maxTeams: 16, entryFeeCents: 0, signUp: 'not_open' },
    } as FeaturedEventState;
    mockOwed = { ...nothingOwed, payments: [owedPayment] };
    mockFeedbackDue = [{ match_id: 'm8', venue_id: 'v1', venue_name: 'Nuevo Campo', ends_at: '2026-12-08T19:00:00Z' }];
    mockRecent = {
      status: 'ready',
      results: [
        { key: 'match:m9', kind: 'match', matchId: 'm9', matchKind: 'pickup', homeTeamName: 'Bibs', awayTeamName: 'Non-bibs', homeScore: 3, awayScore: 1, playedAt: '2026-12-06T17:00:00.000Z' },
      ],
    };
    const view = await show(<HomeScreen />, scheme, slider, phoneScale);
    await screen.findByTestId('home-game-p1');
    expectHomeWordsWhole([
      'Επόμενοι αγώνες',
      'Πρόσφατα αποτελέσματα',
      'Αγώνες που θέλουν παίκτες',
      'Προτεινόμενη διοργάνωση',
      'Πλήρωσε ό,τι χρωστάς',
      'Πώς ήταν ο αγώνας στο Nuevo Campo;',
      'Όχι τώρα',
      '1 θέση',
      'Έρχεται σύντομα',
    ]);
    // A fact pill (components/booking/booking-pills, Dimitris's) keeps its own one line.
    expect(screen.getByText('16 ομάδες')).toBeTruthy();
    // The featured tournament's format is a word: «5x5», never "5-a-side" (WORDS-GREEK-GAMES).
    expect(within(screen.getByTestId('home-featured-event')).getByText('5x5')).toBeTruthy();
    expect(screen.queryByText('5-a-side')).toBeNull();
    expect(screen.getAllByText('Δες όλα').length).toBe(2); // Upcoming (4 booked, 3 shown) and Games needing players
    // Other areas' words on Home, translated in their own steps: the booking
    // card (P5, N4b-4), the owed sentence (lib/use-owed, N4b-4), the
    // tournament's sign-up status (lib/match/tournament-api, N4b-5), dates and
    // the result card (N4b-5), the game card's price (lib/find-match, N4b-4).
    // Home polish (Panos, 11 December): the type and the status are two
    // pills; the status is signUpLabel's (N4b-5).
    expect(screen.getByText('Τουρνουά')).toBeTruthy();
    expect(screen.getByTestId('home-featured-status')).toHaveTextContent(signUpLabel('not_open'));
    const shown = shownStrings();
    expect(shown.filter((s) => OURS_ENGLISH.some((w) => s.includes(w)))).toEqual([]);
    // The owed sentence is lib/use-owed's (N4b-4), unchanged here.
    expect(screen.getByText(owedBannerMessage(mockOwed) as string)).toBeTruthy();
    await view.unmount();
  });

  it('Futty Games: the server’s English game names and lines show in Greek (WORDS-GREEK-GAMES)', async () => {
    const summary = (id: string, title: string, subtitle: string) => ({ id, title, subtitle, available: true, status: 'play', livesLeft: 3 });
    mockGamesHub = {
      status: 'ready',
      today: {
        games: [
          summary('guess_player', 'Guess the player', 'Five clues, one footballer'),
          summary('career_path', 'Career path', 'Clubs in order'),
          summary('grid', 'Grid', 'Club × nation 3×3'),
          summary('quiz', 'Quiz', 'Ten questions, four options'),
        ],
        streak: 0,
        livesPerDay: 3,
      },
      yesterday: [],
    };
    const view = await show(<HomeScreen />, scheme, slider, phoneScale);
    for (const word of [
      'Μάντεψε το όνομα',
      'Πέντε στοιχεία, ένα όνομα',
      'Καριέρα',
      'Οι ομάδες με τη σειρά',
      'Πλέγμα',
      '3×3: ομάδα και χώρα',
      'Κουίζ',
      'Δέκα ερωτήσεις, τέσσερις επιλογές',
    ]) {
      expect({ word, shown: screen.queryAllByText(word).length > 0 }).toEqual({ word, shown: true });
    }
    const english = /Guess the player|Five clues|Career path|Clubs in order|Club × nation|Ten questions|^Grid$|^Quiz$/;
    expect(shownStrings().filter((w) => english.test(w))).toEqual([]);
    await view.unmount();
  });

  it('every section that fails says so in Greek, with Δοκίμασε ξανά', async () => {
    mockFailing = true;
    mockBookings = { status: 'error', message: 'offline' };
    mockGamesError = true;
    mockRecent = { status: 'error', message: 'offline' };
    mockGamesHub = { status: 'error', message: 'offline' };
    const view = await show(<HomeScreen />, scheme, slider, phoneScale);
    await screen.findByText('Δεν ήταν δυνατή η φόρτωση των αγώνων που θέλουν παίκτες.');
    const lines = [
      'Δεν ήταν δυνατή η φόρτωση των σκορ για έλεγχο.',
      'Δεν ήταν δυνατή η φόρτωση των φιλικών.',
      'Δεν ήταν δυνατή η φόρτωση των αγώνων πρωταθλήματος.',
      'Δεν ήταν δυνατή η φόρτωση των παλιών κρατήσεων.',
      'Δεν ήταν δυνατή η φόρτωση των αγώνων σου που περιμένουν σκορ.',
      'Δεν ήταν δυνατή η φόρτωση των ψήφων σου για το αστέρι του αγώνα.',
      'Δεν ελέγχθηκε ποιοι αγώνες έχουν καταγραφή.',
      'Δεν ήταν δυνατή η φόρτωση των αγώνων σου για βαθμολογία.',
      'Δεν ήταν δυνατή η φόρτωση των κρατήσεών σου.',
      'Δεν ήταν δυνατή η φόρτωση των αποτελεσμάτων σου.',
      'Δεν ήταν δυνατή η φόρτωση των Futty Games.',
    ];
    expectHomeWordsWhole(lines);
    expect(screen.getAllByText('Δοκίμασε ξανά').length).toBeGreaterThanOrEqual(lines.length);
    expect(englishLeft(DATA)).toEqual([]);
    mockGamesHub = { status: 'ready', today: { games: [], streak: 0, livesPerDay: 3 }, yesterday: [] };
    await view.unmount();
  });
});

/** Home's own English words: none may be left once Greek. */
const OURS_ENGLISH = [
  'Ready for your next game',
  'Book a pitch',
  'Find a match',
  'Join an event',
  'Upcoming matches',
  'Recent results',
  'Games needing players',
  'Featured event',
  'Pay what I owe',
  'How was the game',
  'Not now',
  'See all',
  'Coming soon',
  'Try again',
  'Team of the Week',
  'Your profile',
  'Go Premium',
  'spot',
  'teams',
  'Could not',
];

describe('read at render, never frozen at import (live switch)', () => {
  it('the greeting, the actions and the banner follow the language', async () => {
    expect(homeGreeting('Panos')).toBe('Πάμε για τον επόμενο αγώνα σου, Panos;');
    expect(QUICK_ACTIONS.map((a) => a.label)).toEqual(['Κλείσε γήπεδο', 'Βρες αγώνα', 'Πρωταθλήματα', 'Μπες σε διοργάνωση']);
    expect(bannerSlides(false).map((s) => s.title)).toEqual(['Ομάδα της εβδομάδας', 'Το προφίλ σου', 'Πρωταθλήματα', 'Γίνε Premium']);
    const view = await show(<HomeScreen />, 'light', 1, 1);
    expect(screen.getByTestId('tab-book').props.accessibilityLabel).toBe('Κλείσε γήπεδο');
    await act(() => i18n.changeLanguage('en'));
    expect(screen.getByTestId('tab-book').props.accessibilityLabel).toBe('Book a pitch');
    expect(screen.getByTestId('home-greeting')).toHaveTextContent('Ready for your next game?');
    expect(bannerSlides(false).map((s) => s.title)).toEqual(['Team of the Week', 'Your profile', 'Leagues', 'Go Premium']);
    await view.unmount();
  });
});
