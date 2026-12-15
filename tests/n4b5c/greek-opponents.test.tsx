// N4b-5c: finding an opponent on a Greek phone, light and dark, at 100% and
// 200% (the app's slider and the phone's text size): Matchmaking, Find me an
// opponent, Browse teams and its filters, the challenge sheet, Looking for
// games and the "You've been matched" card. Team and venue names are sample
// data. Days and times come from the dates helpers (N4b-0); the booking
// lines from lib/booking-* (wayLine, the slot label) are N4b-4's and stay
// English until then. English is pinned word for word by tests/opponent/*
// and tests/play/matches.test.tsx.
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import MatchmakingScreen from '@/app/matchmaking';
import { BrowseFilterSheet } from '@/components/match/opponent/browse-filter-sheet';
import { BrowseTeamsView } from '@/components/match/opponent/browse-teams-view';
import { ChallengeSheet } from '@/components/match/opponent/challenge-sheet';
import { FindOpponentView, type FindOpponentViewProps } from '@/components/match/opponent/find-opponent-view';
import { LookingForGamesSection } from '@/components/match/opponent/looking-for-games-section';
import { OpponentOfferCard } from '@/components/match/opponent/opponent-offer-card';
import { i18n } from '@/lib/i18n';
import type { LookingTeam, OpponentOffer } from '@/lib/match/opponent';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { expectGreek } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

const NBSP = String.fromCharCode(160);
const mockFetchLooking = jest.fn();
const mockTeamLevel = jest.fn();
const mockFixtures = jest.fn();
const mockProposals = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});
jest.mock('@/lib/use-venues', () => ({
  useVenues: () => ({ status: 'ready', venues: [{ id: 'v1', name: 'Arena', city: 'Limassol', surface: null, is_live: true }], reload: jest.fn() }),
}));
jest.mock('@/lib/use-fixtures', () => ({
  useMyFixtures: () => mockFixtures(),
  useMyCaptainTeamIds: () => new Set(['t-mine']),
}));
jest.mock('@/lib/fixtures', () => ({
  ...jest.requireActual('@/lib/fixtures'),
  listFixtureProposals: (...a: unknown[]) => mockProposals(...a),
}));
jest.mock('@/lib/search-suggestions', () => ({
  ...jest.requireActual('@/lib/search-suggestions'),
  useSearchSuggestions: () => ({ status: 'idle', teams: [], players: [], venues: [], query: '' }),
}));
jest.mock('@/lib/match/opponent', () => ({
  ...jest.requireActual('@/lib/match/opponent'),
  fetchLookingForGames: (...a: unknown[]) => mockFetchLooking(...a),
  fetchCityCentres: () => Promise.resolve(['Limassol']),
  fetchTeamLevel: (...a: unknown[]) => mockTeamLevel(...a),
  setLookingForGames: () => Promise.resolve({ ok: true }),
}));

beforeAll(async () => {
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});
beforeEach(() => {
  mockFetchLooking.mockResolvedValue({
    team_id: 't1',
    enabled: true,
    formats: ['5-a-side'],
    cities: ['Limassol'],
    venue_ids: [],
    days: [1, 3],
    time_from: '18:00:00',
    time_to: '24:00:00',
  });
  mockTeamLevel.mockResolvedValue({ level: 5, provisional: true });
  mockProposals.mockResolvedValue({ data: [] });
  mockFixtures.mockReturnValue({
    status: 'ready',
    reload: jest.fn(),
    fixtures: [
      {
        id: 'f1',
        status: 'unscheduled',
        home_team_id: 't-mine',
        away_team_id: 't-them',
        home_team: { name: 'Lions' },
        away_team: { name: 'Olympiakos Lefkosias' },
      },
    ],
  });
});

/** The words this step moved out of the opponent and matchmaking files. */
const ENGLISH =
  /\b(Try again|Close|Decline|Accept|Pay now|Pay for|Your share|Losers pay|Level|Power ranking|form|When|Where|You accepted|Both captains|YOU'VE BEEN MATCHED|Answer within|per player|hold|provisional|Pick a booking|No half pitch|You don't have|Looking for someone|Find a match|Searching|Captain a team|Make a team|Play as|Find opponent|Change|Stop looking|Offer out|Still looking|Posted publicly|Post it publicly|Widen|Opponent found|Open booking|Book a pitch|Search teams|Any team|No team is looking|Clear filters|Refresh|Challenged|Challenge|View team|Your booking|Filter|See results|Reset|Format|Area|Day|Level from|Level to|Looking for games|Edit|Save|Formats|Cities|Venues|Days|Time|Mon|Tue|Wed|Thu|Fri|Sat|Sun|Any day|Pick a date|Within the next|Kickoff time|Which pitch|Propose|They proposed|Agree|Could not load|Not scheduled|Schedule|Nothing to schedule|vs|Unknown team|Open)\b/;

const lookingTeam = (extra: Partial<LookingTeam> = {}): LookingTeam => ({
  team_id: 'tb',
  name: 'Olympiakos Lefkosias',
  city: 'Limassol',
  kit_colour: null,
  level: 5.5,
  provisional: false,
  rank: 3,
  formats: ['5-a-side'],
  days: [1, 3],
  time_from: '18:00:00',
  time_to: '22:00:00',
  ...extra,
});

const booking = {
  booking_id: 'b1',
  venue_name: 'Arena',
  booking_day: '2026-12-03',
  start_time: '20:00:00',
  end_time: '21:00:00',
  format: '5-a-side',
  pitch_label: 'Pitch 2',
  kind: 'half',
  side: 'a',
  can_publish_opposition: true,
} as unknown as FindOpponentViewProps['selected'] & object;

function findProps(extra: Partial<FindOpponentViewProps> = {}): FindOpponentViewProps {
  const noop = jest.fn();
  return {
    bookings: { status: 'ready', data: [booking] },
    selectedId: 'b1',
    selected: booking,
    status: { status: 'ready', data: { status: 'exhausted', booking_id: 'b1', level_band: 1 } },
    busy: false,
    error: null,
    posted: false,
    canChange: true,
    refreshing: false,
    onRefresh: noop,
    onRetry: noop,
    onSelect: noop,
    onChange: noop,
    onStart: noop,
    onWiden: noop,
    onPost: noop,
    onStop: noop,
    onChangePlayAs: noop,
    onOpenOffer: noop,
    onOpenBooking: noop,
    onBook: noop,
    onFindMatch: noop,
    playAs: null,
    playAsTeamId: null,
    onSelectPlayAs: noop,
    onPlayAsStart: noop,
    onMakeTeam: noop,
    ...extra,
  };
}

function offer(extra: Partial<OpponentOffer> = {}): OpponentOffer {
  return {
    id: 'o1',
    status: 'open',
    expires_at: new Date(Date.parse('2026-12-01T17:00:00Z') + 59 * 60_000 + 30_000).toISOString(),
    my_side: 'b',
    booking_id: 'b1',
    kickoff_at: '2026-12-03T18:00:00Z',
    format: '5-a-side',
    losers_pay: true,
    venue_name: 'Arena',
    pitch_names: ['Pitch 2'],
    team_a: { id: 'ta', name: 'Lions', kit_colour: null, city: 'Limassol', level: 6.2, provisional: false, rank: 14 },
    team_b: { id: 'tb', name: 'Olympiakos Lefkosias', kit_colour: null, city: null, level: 6.8, provisional: true, rank: 9 },
    other_form: ['W', 'D', 'L'],
    other_members: [],
    your_share: { kind: 'losers_pay_hold', amount_cents: 960 },
    your_share_all: { kind: 'captain_total', amount_cents: 4550 },
    a_accepted: false,
    b_accepted: false,
    can_answer: true,
    ...extra,
  };
}

const NOW = Date.parse('2026-12-01T17:00:00Z');
/** The booking's own lines (N4b-4) and the server's names stay as they are. */
const BOOKING_LINES = [/You pay|whole pitch is held|unpaid spots/];

describe.each(CASES)('%s, %s', (scheme, _label, slider, phone) => {
  it('Matchmaking: the fixture to schedule and the wizard', async () => {
    await show(<MatchmakingScreen />, scheme, slider, phone);
    expect(await screen.findByText('Αγώνας με Olympiakos Lefkosias')).toBeTruthy();
    expectGreek(ENGLISH, ['Δεν έχει προγραμματιστεί ακόμα', 'Προγραμμάτισε']);
    expectNotCut('Αγώνας με Olympiakos Lefkosias');
    await fireEvent.press(screen.getByTestId('matchmaking-fixture-f1'));
    expect(await screen.findByText('Διάλεξε ημερομηνία')).toBeTruthy();
    expectGreek(ENGLISH, ['Μέσα στις επόμενες 7 ημέρες.', 'Ημερομηνία', 'Συνέχεια']);
  });

  it('Find me an opponent: none left, with Widen and Post it publicly', async () => {
    await show(<FindOpponentView {...findProps()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Ψάχνουμε ακόμα ομάδα στο επίπεδό σου.', 'Δημοσίευσέ το', 'Διεύρυνση σε ±2', 'Σταμάτα την αναζήτηση', 'Αλλαγή'], [/·/]);
  });

  it('Find me an opponent: matched, «Βρέθηκε αντίπαλη ομάδα» whole at every size', async () => {
    await show(
      <FindOpponentView {...findProps({ status: { status: 'ready', data: { status: 'matched', booking_id: 'b1' } } })} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Βρέθηκε αντίπαλη ομάδα', 'Άνοιξε την κράτηση'], [/·/]);
    expectNotCut('Βρέθηκε αντίπαλη ομάδα');
  });

  it('Find me an opponent: searching, Play as and the empty list', async () => {
    await show(
      <FindOpponentView {...findProps({ status: { status: 'ready', data: { status: 'searching', booking_id: 'b1' } } })} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Αναζήτηση', '5x5'], [/·/]);
    await show(
      <FindOpponentView
        {...findProps({
          status: { status: 'ready', data: { status: 'none', booking_id: 'b1' } },
          playAs: { status: 'ready', data: [{ team_id: 't1', name: 'Lions', is_default: true }] as never },
          playAsTeamId: 't1',
        })}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Παίζεις ως', 'Βρες αντίπαλο']);
    await show(<FindOpponentView {...findProps({ selectedId: null, selected: null, bookings: { status: 'ready', data: [] } })} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Δεν έχεις μισό γήπεδο που ψάχνει αντίπαλο.', 'Ψάχνεις αγώνα άλλων; Δες τη λίστα αγώνων.', 'Κλείσε γήπεδο', 'Βρες αγώνα']);
  });

  it('Browse teams: the list, the filter chip (selected) and the team line in pills', async () => {
    await show(
      <BrowseTeamsView
        teams={{ status: 'ready', data: [lookingTeam({ provisional: true })] }}
        filters={{ format: '5-a-side', day: 1 }}
        challenged={new Set()}
        refreshing={false}
        onRefresh={jest.fn()}
        onRetry={jest.fn()}
        onOpenFilters={jest.fn()}
        onClearFilters={jest.fn()}
        onOpenTeam={jest.fn()}
        onOpenSearchedTeam={jest.fn()}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['5x5 | Δευ', 'Λεμεσός', 'Επίπεδο 5,5 προσωρινό', 'Αναζήτηση ομάδων']);
    expect(screen.getByTestId('browse-teams-filters').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    // The row's name and fact pills keep their one line (FactPill, components/booking,
    // N4b-4's): unchanged here, listed in the PR.
  });

  it('Browse teams: no team looking, with Clear filters', async () => {
    await show(
      <BrowseTeamsView
        teams={{ status: 'ready', data: [] }}
        filters={{ city: 'Limassol' }}
        challenged={new Set()}
        refreshing={false}
        onRefresh={jest.fn()}
        onRetry={jest.fn()}
        onOpenFilters={jest.fn()}
        onClearFilters={jest.fn()}
        onOpenTeam={jest.fn()}
        onOpenSearchedTeam={jest.fn()}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Καμία ομάδα δεν ψάχνει αγώνα.', 'Καθάρισε τα φίλτρα']);
  });

  it('the filter sheet: Greek sections, days and formats; the picked day is selected', async () => {
    await show(
      <BrowseFilterSheet visible onClose={jest.fn()} value={{ day: 2 }} cities={['Limassol']} onApply={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Φίλτρα', 'Δες αποτελέσματα', 'Επαναφορά', 'Μορφή', 'Περιοχή', 'Ημέρα', 'Επίπεδο από', 'Επίπεδο έως', '5x5', 'Λεμεσός', 'Τρί']);
    expect(screen.getByTestId('browse-teams-day-2').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
  });

  it('the challenge sheet: Your booking, Play as and Challenge', async () => {
    await show(
      <ChallengeSheet
        visible
        team={lookingTeam()}
        onClose={jest.fn()}
        bookings={[booking as never]}
        bookingId="b1"
        onSelectBooking={jest.fn()}
        playAs={{ status: 'ready', data: [{ team_id: 't1', name: 'Lions' }, { team_id: 't2', name: 'Tigers' }] as never }}
        playAsTeamId="t1"
        onSelectPlayAs={jest.fn()}
        busy={false}
        error={null}
        onChallenge={jest.fn()}
        onViewTeam={jest.fn()}
        onBook={jest.fn()}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Η κράτησή σου', 'Παίζεις ως', 'Προκάλεσε', 'Δες την ομάδα'], [/·/]);
    expectNotCut('Olympiakos Lefkosias');
  });

  it('Looking for games: the saved line, the level and Edit', async () => {
    await show(<LookingForGamesSection teamId="t1" />, scheme, slider, phone);
    expect(await screen.findByText('5x5 · Δευ, Τετ · 18:00–24:00')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Επίπεδο 5,0 προσωρινό')).toBeTruthy());
    expectGreek(ENGLISH, ['Αναζήτηση αγώνων', 'Επεξεργασία']);
    await fireEvent.press(screen.getByTestId('team-looking-for-games-edit'));
    expectGreek(ENGLISH, ['Μορφές', 'Πόλεις', 'Γήπεδα', 'Ημέρες', 'Ώρα', 'Αποθήκευση'], [/^(Any time|Morning|Afternoon|Evening|Specific)/]);
    expect(screen.getByTestId('team-looking-day-1').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
  });

  it('the offer card: Losers pay, both ways to pay and the server’s amount in Greek', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    await show(
      <OpponentOfferCard
        state={{ status: 'ready', data: offer() }}
        now={NOW}
        busy={false}
        error={null}
        waiting={false}
        onRetry={jest.fn()}
        onDecline={jest.fn()}
        onAccept={jest.fn()}
        onPay={jest.fn()}
        onOpenTeam={jest.fn()}
        onClose={jest.fn()}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(
      ENGLISH,
      [
        'ΒΡΕΘΗΚΕ ΑΝΤΙΠΑΛΗ ΟΜΑΔΑ',
        'Απάντησε μέσα σε 60 λεπτά',
        'Πληρωμή για όλους',
        'Πληρωμή μόνο για μένα',
        'Το μερίδιό σου',
        `Δέσμευση 9,60${NBSP}€`,
        'Αποδέξου: Πληρώνουν οι χαμένοι',
        'Απόρριψη',
        'Πρέπει να αποδεχτούν και οι δύο αρχηγοί',
        'Φόρμα: Lions',
      ],
      BOOKING_LINES,
    );
    expectNotCut(`Δέσμευση 9,60${NBSP}€`);
    expectNotCut('Απάντησε μέσα σε 60 λεπτά');
    expectNotCut('ΒΡΕΘΗΚΕ ΑΝΤΙΠΑΛΗ ΟΜΑΔΑ');
    await fireEvent.press(screen.getByTestId('opponent-offer-way-pay-all'));
    expect(screen.getByText(`45,50${NBSP}€`)).toBeTruthy();
    jest.restoreAllMocks();
  });

  it('the offer card: agreed and closed', async () => {
    await show(
      <OpponentOfferCard
        state={{ status: 'ready', data: offer({ status: 'agreed', can_answer: false }) }}
        now={NOW}
        busy={false}
        error={null}
        waiting={false}
        onRetry={jest.fn()}
        onDecline={jest.fn()}
        onAccept={jest.fn()}
        onPay={jest.fn()}
        onOpenTeam={jest.fn()}
        onClose={jest.fn()}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Πληρωμή τώρα']);
    await show(
      <OpponentOfferCard
        state={{ status: 'error', message: 'Αυτή η πρόταση έκλεισε.' }}
        now={NOW}
        busy={false}
        error={null}
        waiting={false}
        onRetry={jest.fn()}
        onDecline={jest.fn()}
        onAccept={jest.fn()}
        onPay={jest.fn()}
        onOpenTeam={jest.fn()}
        onClose={jest.fn()}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Κλείσιμο', 'Δοκίμασε ξανά']);
  });
});
