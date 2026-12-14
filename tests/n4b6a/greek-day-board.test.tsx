// N4b-6a: the venue dashboard's Today screen and the Bookings screen on a
// Greek phone: the sections, the night hero (the day, the date, the day's
// counts), Block and Flag conditions, the calendar, a booking with no pitch,
// the bad-forecast nudge, Payouts, 6x6 on 5x5 pitches, Venue players and
// Venue setup; a staff-only screen and a venue not yet linked. The Greek
// words are there, no English is left but the fixtures' names, and nothing
// that matters is cut, at 100% and 200% (the app's slider and the phone's
// text size), light and dark. English is pinned word for word by
// tests/venue/venue-dashboard-screen.test.tsx.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Modal } from 'react-native';

import VenueBookingsScreen from '@/app/venue-bookings';
import VenueDashboardScreen from '@/app/venue-dashboard';
import { loadWithFile } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import { cyprusToday } from '@/lib/venue-today';
import { appBooking, dayBoard, walkIn } from '@/lib/venue-today.fixtures';
import { ATTRIBUTION, CALM_FORECAST } from '@/lib/weather.fixtures';
import { englishLeft } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

loadWithFile(Modal, VenueDashboardScreen);

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

const mockTables: Record<string, unknown[]> = {};
const mockRpcData: Record<string, unknown> = {};
jest.mock('@/lib/supabase', () => {
  const builder = (table: string) => {
    const query: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'in', 'or', 'gte', 'order']) query[method] = () => query;
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: mockTables[table] ?? [], error: null }).then(resolve);
    return query;
  };
  return {
    supabase: {
      from: (table: string) => builder(table),
      rpc: (name: string) => Promise.resolve({ data: mockRpcData[name] ?? null, error: null }),
      functions: { invoke: jest.fn(async () => ({ data: null, error: null })) },
    },
  };
});
// Early morning in Cyprus, so no slot of today's calendar has passed yet.
jest.mock('@/lib/venue-today', () => ({
  ...jest.requireActual<typeof import('@/lib/venue-today')>('@/lib/venue-today'),
  cyprusNow: () => '06:00',
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'staff1' } }) }));
let mockRole = 'venue_owner';
let mockProfileStatus = 'ready';
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ status: mockProfileStatus, profile: { id: 'staff1', role: mockRole }, reload: jest.fn() }),
}));
let mockNudges: unknown = null;
jest.mock('@/lib/use-weather', () => ({ useWeatherNudges: () => ({ nudges: mockNudges, reload: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('expo-image', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { Image: View };
});
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-router', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), replace: jest.fn() },
    useFocusEffect: jest.fn(),
    useLocalSearchParams: () => ({ venueId: 'v1' }),
    Redirect: () => null,
    Stack: {
      Screen: ({ options }: { options: { title?: string } }) => {
        (globalThis as { mockTitle?: string }).mockTitle = options.title;
        return createElement('View', null);
      },
    },
  };
});
let mockOwned: Record<string, unknown> = { status: 'ready', venue: { id: 'v1', name: 'Nuevo Campo' } };
jest.mock('@/lib/use-owned-venue', () => ({ useOwnedVenue: () => ({ state: mockOwned, reload: jest.fn() }) }));
// Other steps' parts of the dashboard, with their own words and tests: N4b-6b
// and 6c (setup checklist, this week's insights, training slots), and the
// already-translated cash hand-back, cancellation policy and reviews.
jest.mock('@/components/venue/setup-checklist', () => ({ SetupChecklist: () => null }));
jest.mock('@/components/venue/insights-card', () => ({ InsightsCard: () => null }));
jest.mock('@/components/venue/training-slots-section', () => ({ TrainingSlotsSection: () => null }));
jest.mock('@/components/venue/cash-hand-back-section', () => ({ CashHandBackSection: () => null }));
jest.mock('@/components/venue/cancellation-policy-row', () => ({ CancellationPolicyRow: () => null }));
jest.mock('@/components/venue/venue-reviews-card', () => ({ VenueReviewsCard: () => null }));
jest.mock('@/components/venue/bookings-list-view', () => ({ BookingsListView: () => null }));

/** The fixtures' names, and the venue circle's initials ("NC"): data, not words. */
const DATA = ['Nuevo Campo', 'Nikos Georgiou', 'Andreas', 'Pitch 1', 'Pitch 2', 'Stripe', 'Apple Weather', 'Futty', 'NC'];

beforeEach(async () => {
  mockLanguage = 'el';
  await i18n.changeLanguage('el');
  mockRole = 'venue_owner';
  mockProfileStatus = 'ready';
  mockNudges = null;
  mockOwned = { status: 'ready', venue: { id: 'v1', name: 'Nuevo Campo' } };
  mockTables.venues = [{ id: 'v1', name: 'Nuevo Campo', base_pitches: 2, allows_6v6_on_5s: false, offers_venue_players: true }];
  mockRpcData.venue_day_board = dayBoard({
    day: cyprusToday(),
    bookings: [appBooking(), walkIn(), walkIn({ id: 'b-old', pitch_ids: [], start_time: '12:00:00', end_time: '13:00:00' })],
    blocks: [{ id: 'blk', pitch_id: 'p2', starts_at: '09:00:00', ends_at: '10:00:00', reason: null }],
    flags: [{ id: 'f1', pitch_id: null, starts_at: '18:00:00', ends_at: '20:00:00', note: null }],
  });
  mockRpcData.venue_open_player_requests = [];
});
afterEach(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

/** Places that are one line by design, unchanged here: the calendar booking
 *  box's conditions line. Listed in the PR. */
const ONE_LINE = new Set(['Οι συνθήκες ίσως είναι ακατάλληλες']);

function expectGreek(lines: string[]) {
  for (const line of lines) {
    expect(screen.getAllByText(line).length).toBeGreaterThan(0);
    if (!ONE_LINE.has(line)) expectNotCut(line);
  }
  expect(englishLeft(DATA)).toEqual([]);
}

describe('the Today screen in Greek', () => {
  it.each(CASES)('%s, %s: every section, the day and its counts, the calendar, the settings', async (scheme, _l, slider, phone) => {
    const forecast = { ...CALM_FORECAST, wind_kmh: 45, warnings: ['wind' as const] };
    mockNudges = { attribution: ATTRIBUTION, slots: [{ day: cyprusToday(), start: '18:00', end: '19:00', booking_id: 'b-app', pitch_ids: ['p1'], forecast }] };
    await show(<VenueDashboardScreen />, scheme, slider, phone);
    await screen.findByTestId('booking-b-walk');
    await act(async () => {});
    expectGreek([
      'Οικονομικά',
      'Κρατήσεις',
      'Πελάτες',
      'Οφειλές',
      'Πιστώσεις',
      'Σήμερα',
      '2 γήπεδα',
      '3 κρατήσεις',
      'Αποκλεισμός',
      'Δήλωσε κακές συνθήκες',
      'Κακή πρόγνωση',
      'Άνεμος 45 χλμ/ώ',
      'Κλειστό για νέες κρατήσεις',
      'Οι συνθήκες ίσως είναι ακατάλληλες',
      'Χωρίς γήπεδο',
      '12:00–13:00 · Andreas',
      'Επί τόπου · Πληρώθηκε με μετρητά · 45,50 €',
      'Εκκαθαρίσεις',
      'Ρύθμιση Stripe, εκκαθαρίσεις και τι πλήρωσε κάθε κράτηση',
      '6x6 σε γήπεδα 5x5',
      'Δεν επιτρέπεται',
      'Επιτρέπεται',
      'Παίκτες του γηπέδου',
      'Προσφέρουμε παίκτες',
      'Ρυθμίσεις γηπέδου',
      'Ωράριο λειτουργίας',
      'Κλειστές ημέρες',
      'Τιμές',
      'Μία τιμή ανά ώρα για κάθε μορφή αγώνα',
      'Γήπεδα',
      'Φωτογραφίες',
      'Παροχές',
      'Επικοινωνία',
      'Φαγητό και ποτό',
      'Εξαργύρωση προσφοράς',
    ]);
    expect(screen.getByLabelText('Προηγούμενη μέρα')).toBeTruthy();
    expect(screen.getByLabelText('Επόμενη μέρα')).toBeTruthy();
    expect(screen.getByLabelText('Προσφέρουμε παίκτες')).toBeTruthy();
  });

  it('one pitch and one booking: the singular, then another day with its date and Back to today', async () => {
    mockRpcData.venue_day_board = dayBoard({ day: cyprusToday(), pitches: [dayBoard().pitches[0]], bookings: [walkIn({ pitch_ids: ['p1'] })] });
    await show(<VenueDashboardScreen />, 'light', 1, 1);
    await screen.findByTestId('booking-b-walk');
    expectGreek(['1 γήπεδο', '1 κράτηση']);
    await fireEvent.press(screen.getByTestId('venue-dashboard-next-day'));
    await act(async () => {});
    expectGreek(['Αύριο', 'Πίσω στο σήμερα']);
  });

  it('not a venue owner, and no venue linked yet', async () => {
    mockRole = 'player';
    await show(<VenueDashboardScreen />, 'dark', 2, 1);
    expectGreek(['Αυτή η οθόνη είναι μόνο για λογαριασμούς ιδιοκτητών γηπέδων.']);
    mockRole = 'venue_owner';
    mockTables.venues = [];
    await show(<VenueDashboardScreen />, 'light', 1, 2);
    await act(async () => {});
    expectGreek(['Ζήτησε από το Futty να συνδέσει το γήπεδό σου.']);
  });
});

describe('the Bookings screen in Greek', () => {
  it.each(CASES)('%s, %s: its title with the venue’s name', async (scheme, _l, slider, phone) => {
    await show(<VenueBookingsScreen />, scheme, slider, phone);
    expect((globalThis as { mockTitle?: string }).mockTitle).toBe('Κρατήσεις · Nuevo Campo');
  });
});
