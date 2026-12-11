// N4b-5b: the Leagues tab (the directory, pins and tournaments), the Events
// list and Coming soon on a Greek phone, light and dark, at 100% and 200%
// (the app's slider and the phone's text size). A league row's own name
// (leagues.name) is the server's and shows as stored; a league without one
// gets its Greek name. English is pinned word for word by
// tests/leagues/leagues-screen.test.tsx, tests/events/events-screen.test.tsx
// and tests/leagues/coming-soon.test.tsx.
import '../leagues/mocks';

import { fireEvent, screen, within } from '@testing-library/react-native';

import LeaguesScreen from '@/app/(tabs)/leagues';
import ComingSoonScreen from '@/app/(tabs)/leagues/coming-soon';
import EventsScreen from '@/app/events';
import { i18n } from '@/lib/i18n';
import { cyprusDateKey } from '@/lib/days';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { expectGreek, words } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

const NBSP = String.fromCharCode(160);
const g = globalThis as { mockSearchParams?: Record<string, string> };

let mockTournaments: Record<string, unknown>;
let mockDayFixtures: unknown[] = [];
let mockPins: unknown[] = [];

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/use-rules', () => {
  const { SPEC_RULES } = jest.requireActual<typeof import('@/lib/rules.fixtures')>('@/lib/rules.fixtures');
  return { useRules: () => ({ state: { status: 'ready', rules: SPEC_RULES, fresh: true } }) };
});
jest.mock('@/lib/use-leagues', () => ({
  useLeagues: () => ({
    status: 'ready',
    leagues: [
      { id: 'l1', name: null, format: '5-a-side', scope: 'Limassol', stage: 'signup', parent_league_id: null },
      { id: 'n7', name: 'Nicosia Sevens', format: '7-a-side', scope: 'Nicosia', stage: 'season', parent_league_id: null },
    ],
    reload: jest.fn(),
  }),
}));
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => ({ status: 'ready', teams: [], reload: jest.fn() }) }));
jest.mock('@/lib/match/pins', () => ({
  listPins: () => Promise.resolve({ pins: mockPins, error: null }),
  pinCompetition: () => Promise.resolve({ error: null }),
  unpinCompetition: () => Promise.resolve({ error: null }),
  pinTournament: () => Promise.resolve({ error: null }),
  unpinTournament: () => Promise.resolve({ error: null }),
}));
jest.mock('@/lib/match/use-efek', () => ({ useEfekTournament: () => ({ state: { status: 'ready', data: null }, reload: jest.fn() }) }));
jest.mock('@/lib/match/use-tournament', () => ({
  useTournaments: () => ({ ...mockTournaments, reload: jest.fn(() => Promise.resolve()) }),
}));
let mockRouletas: unknown[] = [];
jest.mock('@/lib/events', () => ({
  ...jest.requireActual('@/lib/events'),
  listOpenLaRouletas: () => Promise.resolve({ rows: mockRouletas, error: null }),
}));
jest.mock('@/lib/match/day-fixtures', () => ({
  ...jest.requireActual('@/lib/match/day-fixtures'),
  listLeagueFixturesOnDay: () => Promise.resolve({ fixtures: mockDayFixtures, error: null }),
}));

const header = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  name: 'Nuevo Campo Cup',
  area: 'Limassol',
  country: 'CY',
  format: '5-a-side',
  status: 'registration',
  signUp: 'open',
  comingSoon: false,
  startDate: '2026-12-06',
  endDate: '2026-12-14',
  venueId: 'v1',
  venueName: 'Nuevo Campo',
  maxTeams: 16,
  teamsCount: 9,
  entryFeeCents: 1200,
  championTeamId: null,
  firstKickoffAt: '2026-12-06T08:00:00Z',
  ...over,
});

beforeAll(async () => {
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  g.mockSearchParams = {};
  mockPins = [{ target_type: 'league', scope: 'limassol', format: '5-a-side' }];
  mockRouletas = [];
  mockTournaments = {
    status: 'ready',
    tournaments: [header(), header({ id: 't2', name: 'Paphos Sevens', status: 'coming_soon', signUp: 'not_open', comingSoon: true, startDate: null })],
  };
});

describe.each(CASES)('in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('the Leagues tab: pinned, the Cyprus Open League, cities and tournaments', async () => {
    await show(<LeaguesScreen />, scheme, slider, phoneScale);
    expect(await screen.findByText('ΚΑΡΦΙΤΣΩΜΕΝΑ (1)')).toBeTruthy();
    expect(screen.getByText('ΟΛΑ')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('leagues-group-tournaments'));
    expectGreek(
      [
        'Αγώνες',
        'Πρωταθλήματα',
        'Πρωτάθλημα Cyprus Open',
        'Όλη η Κύπρος',
        'Έρχεται σύντομα',
        'Λεμεσός',
        'Λευκωσία',
        '5 πρωταθλήματα',
        'Πρωτάθλημα 5x5 Λεμεσού',
        '5x5',
        'Εγγραφές ανοιχτές',
        'Καρφίτσα',
        '2 τουρνουά',
        'Τουρνουά',
      ],
      [/^\d+$/, 'Nicosia Sevens'],
    );
    expect(words()).toContain('Ξεκαρφίτσωσε: Πρωτάθλημα 5x5 Λεμεσού');
    expectNotCut('Πρωτάθλημα 5x5 Λεμεσού');
    // Badges stay in Latin letters in every language.
    expect(screen.getAllByText('CY', { includeHiddenElements: true }).length).toBeGreaterThan(0);
  });

  it('Events: cards, filters and Join', async () => {
    await show(<EventsScreen />, scheme, slider, phoneScale);
    expectGreek(['Αναζήτηση διοργανώσεων', 'Αναζήτηση', 'Μορφή', 'Ημέρα', 'Τύπος', 'Τουρνουά', '5x5', `12${NBSP}€ ανά άτομο`, 'Συμμετοχή', 'Έρχεται σύντομα']);
    expect(words()).toContain('Συμμετοχή: Nuevo Campo Cup');
    expectNotCut('Nuevo Campo Cup');
    await fireEvent.press(screen.getByTestId('events-chip-format'));
    expectGreek(['Όλες οι μορφές']);
  });

  it('Events: the Μορφή filter by player count, «Όλες οι μορφές» first (WORDS-GREEK-GAMES)', async () => {
    mockTournaments = {
      status: 'ready',
      tournaments: [
        header({ id: 'a', format: '11-a-side' }),
        header({ id: 'b', format: '5-a-side' }),
        header({ id: 'c', format: '7-a-side' }),
      ],
    };
    await show(<EventsScreen />, scheme, slider, phoneScale);
    await fireEvent.press(screen.getByTestId('events-chip-format'));
    const rows = screen.getAllByTestId(/^events-format-/).map((r) => r.props.testID);
    expect(rows).toEqual(['events-format-any', 'events-format-5-a-side', 'events-format-7-a-side', 'events-format-11-a-side']);
    expectGreek(['Όλες οι μορφές', '5x5', '7x7', '11x11']);
  });

  it('Events: no team limit (EFEK UK) shows the teams signed up, never «1/null»; a limit «1/8»', async () => {
    mockTournaments = {
      status: 'ready',
      tournaments: [header({ id: 'uk', name: 'EFEK UK', maxTeams: null, teamsCount: 1 }), header({ id: 'eight', maxTeams: 8, teamsCount: 1 })],
    };
    await show(<EventsScreen />, scheme, slider, phoneScale);
    expect(words().some((w) => w.includes('null'))).toBe(false);
    expect(within(screen.getByTestId('events-card-uk')).getByText('1 ομάδα')).toBeTruthy();
    expect(within(screen.getByTestId('events-card-eight')).getByText('1/8')).toBeTruthy();
  });

  it('Events: a public La Rouleta and the Type filter', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-10T10:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
    mockRouletas = [
      {
        booking_id: 'r1',
        venue_id: 'v9',
        venue_name: 'Olympia Pitches',
        day: '2026-12-19',
        start_time: '18:00:00',
        format: '5-a-side',
        team_cents: 6000,
        teams: 2,
        signups_close_at: '2026-12-18T16:00:00Z',
      },
    ];
    await show(<EventsScreen />, scheme, slider, phoneScale);
    await screen.findByTestId('events-card-r1');
    expectGreek(['5x5', '2/4 ομάδες', `60,00${NBSP}€ ανά ομάδα`, 'Οι εγγραφές κλείνουν'], ['La Rouleta', 'Olympia Pitches']);
    expectNotCut('Olympia Pitches');
    await fireEvent.press(screen.getByTestId('events-chip-type'));
    expectGreek(['Όλοι οι τύποι', 'Τουρνουά'], ['La Rouleta']);
    await fireEvent.press(screen.getByTestId('events-type-la-rouleta'));
    expect(screen.queryByTestId('events-card-t1')).toBeNull();
    expect(screen.getByTestId('events-card-r1')).toBeTruthy();
    jest.useRealTimers();
  });

  it('Coming soon: a league and a tournament', async () => {
    g.mockSearchParams = { scope: 'nicosia', format: '5-a-side' };
    await show(<ComingSoonScreen />, scheme, slider, phoneScale);
    expectGreek(['Πρωτάθλημα 5x5 Λευκωσίας', 'Λευκωσία', 'Πρωτάθλημα 5x5', 'Έρχεται σύντομα', 'Αυτό το πρωτάθλημα δεν έχει ξεκινήσει ακόμα.', 'Πίσω στα πρωταθλήματα']);
    expectNotCut('Πρωτάθλημα 5x5 Λευκωσίας');
    await screen.unmount();
    g.mockSearchParams = { kind: 'tournament', name: 'Paphos Sevens', format: '7-a-side', teams: '4' };
    await show(<ComingSoonScreen />, scheme, slider, phoneScale);
    expectGreek(['Τουρνουά 7x7', '4 ομάδες', 'Οι εγγραφές δεν έχουν ανοίξει ακόμα.']);
  });
});

describe.each(CASES)('the Matches tab in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('a played Cyprus Open fixture: «ΤΕΛ» and «Όλη η Κύπρος», as on the league page', async () => {
    g.mockSearchParams = { tab: 'matches' };
    mockDayFixtures = [
      {
        id: 'f1',
        league_id: 'o5',
        scheduled_day: cyprusDateKey(new Date()),
        scheduled_time: '20:00:00',
        status: 'completed',
        home_score: 3,
        away_score: 1,
        forfeit_result: null,
        home_team: { id: 'ta', name: 'Lions' },
        away_team: { id: 'tb', name: 'Tigers' },
        league: { id: 'o5', name: null, format: '5-a-side', scope: 'island-wide', parent_league_id: null },
      },
    ];
    await show(<LeaguesScreen />, scheme, slider, phoneScale);
    await screen.findByTestId('matches-list');
    expect(screen.getByTestId('matches-status-f1')).toHaveTextContent('ΤΕΛ');
    expect(screen.getByTestId('matches-area-league:island-wide:5-a-side').props.accessibilityLabel).toBe('Όλη η Κύπρος');
    expect(screen.getByText('Πρωτάθλημα Cyprus Open 5x5')).toBeTruthy();
    // VoiceOver still says the full word for a played match.
    expect(words().some((w) => w.startsWith('Τελικό'))).toBe(true);
    expectGreek(['ΤΕΛ', 'Όλη η Κύπρος'], [/^\d/, 'Lions', 'Tigers']);
    mockDayFixtures = [];
  });
});

describe('in Greek: empty and error states', () => {
  it('Events: none yet, none found, a load error', async () => {
    mockTournaments = { status: 'ready', tournaments: [] };
    await show(<EventsScreen />, 'light', 1, 1);
    expectGreek(['Δεν υπάρχουν διοργανώσεις ακόμα', 'Δες πρωταθλήματα']);
    await screen.unmount();
    mockTournaments = { status: 'error', message: 'offline' };
    await show(<EventsScreen />, 'dark', 2, 1);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση των διοργανώσεων.', 'Δοκίμασε ξανά']);
    await screen.unmount();
    mockTournaments = { status: 'ready', tournaments: [header()] };
    await show(<EventsScreen />, 'light', 1, 2);
    await fireEvent.changeText(screen.getByTestId('events-search'), 'zzz');
    expectGreek(['Δεν βρέθηκαν διοργανώσεις', 'Καθάρισε τα φίλτρα']);
  });
});
