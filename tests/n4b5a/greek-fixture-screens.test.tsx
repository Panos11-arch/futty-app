// N4b-5a: Upcoming fixtures, Previous games, Match found and the fixture
// chat on a Greek phone, light and dark, at 100% and 200%. Team and venue
// names are the server's and stay as they are. English is pinned by
// tests/play/matches.test.tsx and tests/play/fixture-screens.test.tsx.
import '../play/mocks';

import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import FixtureChatScreen from '@/app/fixture-chat';
import FixtureConfirmedScreen from '@/app/fixture-confirmed';
import { PreviousGamesList } from '@/app/previous-games';
import { UpcomingFixturesList } from '@/app/upcoming-fixtures';
import { i18n } from '@/lib/i18n';
import type { Fixture } from '@/lib/fixtures';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { expectGreek } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

const params = globalThis as { mockSearchParams?: Record<string, string> };
let mockFixtures: Record<string, unknown>;
let mockCaptainOf = new Set<string>();
let mockUnscored: Record<string, unknown>;
let mockLinks: Record<string, unknown>;
const mockGetFixture = jest.fn();
const mockListMessages = jest.fn();
const mockTables: Record<string, { data: unknown; error: unknown }> = {};

jest.mock('@/lib/supabase', () => {
  const channel = { on: () => channel, subscribe: () => channel };
  const from = (table: string) => {
    const result = () => mockTables[table] ?? { data: null, error: null };
    const query = {
      select: () => query,
      eq: () => query,
      in: () => query,
      maybeSingle: () => Promise.resolve(result()),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return query;
  };
  return { supabase: { channel: () => channel, removeChannel: jest.fn(), from } };
});
jest.mock('@/lib/realtime', () => ({ useRealtimeChannelName: (name: string) => name }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/moderation', () => ({ submitReport: jest.fn(() => Promise.resolve({ error: null })) }));
jest.mock('@/lib/use-fixtures', () => ({
  useMyFixtures: () => ({ ...mockFixtures, reload: jest.fn() }),
  useMyCaptainTeamIds: () => mockCaptainOf,
}));
jest.mock('@/lib/use-my-bookings', () => ({ useMyUnscoredBookings: () => ({ ...mockUnscored, reload: jest.fn() }) }));
jest.mock('@/lib/match/use-match-result', () => ({ useMatchLinks: () => ({ ...mockLinks, reload: jest.fn() }) }));
jest.mock('@/lib/use-venues', () => ({
  useVenues: () => ({ status: 'ready', venues: [{ id: 'v1', name: 'Arena', city: 'Nicosia' }], cities: [], reload: jest.fn() }),
}));
jest.mock('@/lib/fixtures', () => ({
  ...jest.requireActual('@/lib/fixtures'),
  getFixture: (...args: unknown[]) => mockGetFixture(...args),
  listFixtureMessages: (...args: unknown[]) => mockListMessages(...args),
  sendFixtureMessage: jest.fn(),
  submitFixtureScore: jest.fn(),
  resolveUnscheduledFixture: jest.fn(),
}));
jest.mock('@/lib/booking-actions', () => ({ logBookingResult: jest.fn(), cancelBooking: jest.fn() }));
jest.mock('@/components/match/fixture-score-entry', () => ({ FixtureScoreEntry: () => null }));
jest.mock('@/components/popup-modal', () => {
  const { View, Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    PopupModal: ({ title, footer, children }: { title: string; footer: React.ReactNode; children: React.ReactNode }) => (
      <View testID="popup">
        <Text>{title}</Text>
        {children}
        {footer}
      </View>
    ),
  };
});

const LONG = 'Kato Polemidia United Football Club';

const fixture = (over: Partial<Fixture> = {}): Fixture => ({
  id: 'f1',
  league_id: 'L1',
  division_name: null,
  home_team_id: 'home',
  away_team_id: 'away',
  venue_id: null,
  scheduled_day: null,
  scheduled_time: null,
  status: 'unscheduled',
  score_attempts: 0,
  score_locked: false,
  created_at: '2026-11-01T10:00:00Z',
  home_score: null,
  away_score: null,
  home_team: { id: 'home', name: LONG },
  away_team: { id: 'away', name: 'Lions' },
  venue: null,
  ...over,
});

const booking = {
  id: 'b1',
  venue_id: 'v1',
  booking_day: '2026-11-10',
  start_time: '19:00:00',
  end_time: '20:00:00',
  pitches: 1,
  capacity: 10,
  format: '5-a-side',
};

beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-11-17T12:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
});
afterAll(async () => {
  jest.useRealTimers();
  await i18n.changeLanguage('en');
});

beforeEach(async () => {
  jest.clearAllMocks();
  mockCaptainOf = new Set(['home']);
  mockFixtures = { status: 'ready', fixtures: [] };
  mockUnscored = { status: 'ready', bookings: [] };
  mockLinks = { status: 'ready', links: { byBookingId: new Map(), byLeagueFixtureId: new Map() } };
  await i18n.changeLanguage('el');
});

describe.each(CASES)('Upcoming fixtures in English too, %s, %s', (scheme, _label, slider, phone) => {
  it('long names and Unknown team wrap, never cut', async () => {
    await i18n.changeLanguage('en');
    mockFixtures = { status: 'ready', fixtures: [fixture({ away_team: null })] };
    await show(<UpcomingFixturesList />, scheme, slider, phone);
    expectNotCut(LONG);
    expectNotCut('Unknown team');
  });
});

describe.each(CASES)('fixture screens in Greek, %s, %s', (scheme, _label, slider, phone) => {
  it('Upcoming fixtures: not yet scheduled, proposed, a team unknown, locked; the captain’s buttons', async () => {
    mockFixtures = {
      status: 'ready',
      fixtures: [
        fixture(),
        fixture({ id: 'f2', status: 'proposed', away_team: null }),
        fixture({ id: 'f3', status: 'agreed', scheduled_day: '2026-11-20', scheduled_time: '19:00:00', score_locked: true }),
        fixture({ id: 'f4', status: 'agreed' }),
      ],
    };
    await show(<UpcomingFixturesList />, scheme, slider, phone);
    expectGreek([
      'Δεν έχει οριστεί ακόμα',
      'Προτάθηκε',
      'αναμονή για τους αρχηγούς',
      'Άγνωστη ομάδα',
      'γήπεδο: θα οριστεί',
      'Ημερομηνία: θα οριστεί',
      'Δεν συμφωνήθηκε σκορ μετά από 3 προσπάθειες. Κλειδώθηκε.',
      'Εύρεση αντιπάλου',
      'Συνομιλία αρχηγών',
      'Ορισμός αποτελέσματος',
      'εναντίον',
      'Έναρξη 19:00',
    ]);
    // Names wrap between words, never cut (Anghelo, 9 December): «Άγνωστη ομάδα» too.
    expectNotCut(LONG);
    expectNotCut('Άγνωστη ομάδα');
    expectNotCut('γήπεδο: θα οριστεί');
    expectNotCut('Ημερομηνία: θα οριστεί');
    await fireEvent.press(screen.getAllByText('Εύρεση αντιπάλου')[0]);
    expect(router.push).toHaveBeenCalledWith('/matchmaking');
  });

  it('Upcoming fixtures: empty and a load error', async () => {
    await show(<UpcomingFixturesList />, scheme, slider, phone);
    expectGreek(['Δεν υπάρχουν επόμενοι αγώνες.']);
    mockFixtures = { status: 'error', message: 'offline' };
    await show(<UpcomingFixturesList />, scheme, slider, phone);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση των αγώνων πρωταθλήματος.', 'Δοκίμασε ξανά']);
  });

  it('Previous games: a game with a match, one to log by hand, all caught up, and errors', async () => {
    mockUnscored = { status: 'ready', bookings: [booking, { ...booking, id: 'b2', booking_day: '2026-11-12', venue_id: 'gone' }] };
    mockLinks = { status: 'ready', links: { byBookingId: new Map([['b2', 'm2']]), byLeagueFixtureId: new Map() } };
    await show(<PreviousGamesList />, scheme, slider, phone);
    expectGreek(['Γήπεδο κράτησης', 'καταχώρισε ή έλεγξε το αποτέλεσμα', 'Καταχώρισε ή έλεγξε το αποτέλεσμα', 'Καταχώρισε αποτέλεσμα', 'Ακύρωσε την κράτηση']);
    await fireEvent.press(screen.getByTestId('previous-games-row'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/match/[id]', params: { id: 'm2' } });
    mockUnscored = { status: 'ready', bookings: [] };
    await show(<PreviousGamesList />, scheme, slider, phone);
    expectGreek(['Δεν έμεινε κάτι να καταχωρίσεις. Είσαι ενημερωμένος/η.']);
    mockUnscored = { status: 'error', message: 'x' };
    mockLinks = { status: 'error', message: 'x' };
    await show(<PreviousGamesList />, scheme, slider, phone);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση των αγώνων σου που περιμένουν σκορ.', 'Δεν ήταν δυνατή η φόρτωση των αγώνων σου.']);
  });

  it('Match found: a league fixture, a booking, and a missing one', async () => {
    params.mockSearchParams = { kind: 'league', id: 'f1' };
    mockGetFixture.mockResolvedValue({ data: fixture({ away_team: null, status: 'agreed' }), error: null });
    await show(<FixtureConfirmedScreen />, scheme, slider, phone);
    await screen.findByText(LONG);
    expectGreek(['Βρέθηκε αγώνας', 'Δες την κράτηση', 'Φιλοξενούμενοι', 'εναντίον']);
    expectNotCut(LONG);
    params.mockSearchParams = { kind: 'booking', id: 'b1' };
    mockTables.venue_bookings = { data: { venue_id: 'v1', booking_day: '2026-11-20', start_time: '19:00:00', format: '5-a-side' }, error: null };
    mockTables.venues = { data: { name: 'Arena', city: 'Nicosia' }, error: null };
    await show(<FixtureConfirmedScreen />, scheme, slider, phone);
    await screen.findByText('Το γήπεδο κλείστηκε');
    params.mockSearchParams = { kind: 'league', id: '' };
    await show(<FixtureConfirmedScreen />, scheme, slider, phone);
    await screen.findByText('Λείπει η κράτηση.');
  });

  it('the fixture chat: the title, no messages yet', async () => {
    params.mockSearchParams = { fixtureId: 'f1' };
    mockGetFixture.mockResolvedValue({ data: fixture({ away_team: null }), error: null });
    mockListMessages.mockResolvedValue({ data: [], error: null });
    await show(<FixtureChatScreen />, scheme, slider, phone);
    await screen.findByText(`${LONG} - Άγνωστη ομάδα`);
    expectGreek(['Δεν υπάρχουν μηνύματα ακόμα.']);
  });
});
