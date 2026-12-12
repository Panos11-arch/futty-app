// N4b-5a: the match page, After the game and How was the game? on a Greek
// phone, light and dark, at 100% and 200%: titles, section titles, loading
// errors with Try again, and long names never cut. English is pinned by
// tests/match/*-screen.test.tsx and tests/r4c/match-page.test.tsx.
import '../navigation/mocks';

import { fireEvent, screen } from '@testing-library/react-native';

import AfterGameScreen from '@/app/match/after-game';
import GameFeedbackScreen from '@/app/match/game-feedback';
import MatchScreen from '@/app/match/[id]';
import { i18n } from '@/lib/i18n';
import { mockMatchLog } from '@/lib/match/log-score-mock';
import { mockMatchPage, mockPagePlayer, mockResultMatch, mockRoster } from '@/lib/match/mock';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { expectGreek } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

const LONG_A = 'Kato Polemidia United Football Club';
const LONG_B = 'Agios Athanasios Athletic';

jest.mock('expo-router', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => false },
    // The header's title, drawn so the test can read it.
    Stack: { Screen: ({ options }: { options?: { title?: string } }) => (options?.title ? <Text testID="header-title">{options.title}</Text> : null) },
    useLocalSearchParams: () => ({ id: 'm1' }),
    useFocusEffect: () => {},
  };
});
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));

let mockResult: Record<string, unknown>;
// P4b: a La Rouleta game's row is tested in tests/match/match-page-screen.test.tsx.
jest.mock('@/lib/match/use-match-la-rouleta', () => ({ useMatchLaRouleta: () => null }));
jest.mock('@/lib/match/use-match-result', () => ({ useResultMatch: () => ({ ...mockResult, reload: jest.fn() }) }));
let mockPage: Record<string, unknown>;
jest.mock('@/lib/match/use-match-page', () => ({
  useMatchPage: () => ({ ...mockPage, reload: jest.fn() }),
  useMatchRoster: () => ({ status: 'ready', roster: jest.requireActual<typeof import('@/lib/match/mock')>('@/lib/match/mock').mockRoster(), reload: jest.fn() }),
  useFormationPresets: () => ({ status: 'ready', formations: ['1-2-1'], reload: jest.fn() }),
}));
let mockLog: Record<string, unknown>;
let mockFeedback: Record<string, unknown>;
jest.mock('@/lib/match/use-match-log', () => ({
  useMatchLog: () => ({ ...mockLog, reload: jest.fn() }),
  useGameFeedbackStatus: () => ({ ...mockFeedback, reload: jest.fn() }),
}));
jest.mock('@/lib/match/levels-api', () => ({ setMatchCompetitive: jest.fn(), balanceMatchTeams: jest.fn() }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('@/lib/use-fixtures', () => ({ useMyCaptainTeamIds: () => new Set<string>() }));
jest.mock('@/lib/match/use-share-cards', () => ({ useHatTrickCard: () => null, useVenueInstagram: () => null }));
jest.mock('@/lib/match/score-check-api', () => ({ respondToMatchScore: jest.fn() }));
jest.mock('@/lib/match/page-api', () => ({ castMotmVote: jest.fn(), setMatchLineup: jest.fn() }));
jest.mock('@/lib/match/log-score-api', () => ({ logMatchResult: jest.fn(), setMatchStats: jest.fn(), getMatchLog: jest.fn() }));
jest.mock('@/lib/match/game-feedback-api', () => ({ submitGameFeedback: jest.fn(), dismissGameFeedback: jest.fn() }));
jest.mock('@/lib/match/match-stage', () => ({ getMatchKnockout: () => Promise.resolve({ knockout: false, error: null }) }));
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());
jest.mock('@/components/offers/post-match-offers', () => ({ PostMatchOffers: () => null }));

const page = () =>
  mockMatchPage({
    sides: [
      { side: 'a', label: LONG_A, teamId: 't-a', score: 2 },
      { side: 'b', label: LONG_B, teamId: 't-b', score: 1 },
    ],
    goals: [{ side: 'a', scorer: mockPagePlayer('p-me'), assist: null }],
    ratings: [{ ...mockPagePlayer('p-booker'), side: 'a', rating: 8.2 }],
  });

beforeEach(async () => {
  mockResult = {
    status: 'ready',
    match: mockResultMatch({ status: 'confirmed', scores: [2, 1], submission: { response: 'accepted' } }),
    viewerId: 'booker',
  };
  mockPage = { status: 'ready', page: page() };
  mockLog = { status: 'ready', log: mockMatchLog({ canLog: false }) };
  mockFeedback = { status: 'ready', feedback: { due: true, venue_name: 'Nuevo Campo' } };
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

describe.each(CASES)('match screens in Greek, %s, %s', (scheme, _label, slider, phone) => {
  it('the match page: title, every section title, game type and share; names never cut', async () => {
    await show(<MatchScreen />, scheme, slider, phone);
    expectGreek([
      'Αγώνας',
      'Σκόρερ',
      'Αστέρι του αγώνα',
      'Βαθμολογίες παικτών',
      'Συνθέσεις',
      'Είδος αγώνα',
      'Κοινοποίηση',
      'Me Player, 1',
      'Andreas Booker, Kato Polemidia United Football Club, βαθμολογία 8,2',
    ]);
    expectNotCut(LONG_A);
    expectNotCut(LONG_B);
  });

  it('the match page: before the score, a captain may log it from a time; the hero says why there is no score', async () => {
    mockResult = { ...mockResult, match: mockResultMatch({ status: 'played' }) };
    mockPage = { status: 'ready', page: mockMatchPage({ status: 'played' }) };
    mockLog = { status: 'ready', log: mockMatchLog({ canLog: false, logOpensLocal: '21:00' }) };
    await show(<MatchScreen />, scheme, slider, phone);
    // components/match/balance-teams (its button) isn't one of this step's files: English for now.
    expectGreek(['Καταχώρισε το σκορ από τις 21:00', 'Αναμονή για το αποτέλεσμα', 'Ισορροπία ομάδων'], ['Balance teams']);
  });

  it('the match page: a load error says so with Try again; no match says not found', async () => {
    mockResult = { status: 'error', message: 'x' };
    await show(<MatchScreen />, scheme, slider, phone);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση του αγώνα.', 'Δοκίμασε ξανά']);
    mockResult = { status: 'ready', match: null, viewerId: 'me' };
    mockPage = { status: 'ready', page: null };
    await show(<MatchScreen />, scheme, slider, phone);
    expectGreek(['Ο αγώνας δεν βρέθηκε']);
  });

  it('the match page: a section that fails to load says which, in Greek', async () => {
    mockPage = { status: 'error', message: 'x' };
    await show(<MatchScreen />, scheme, slider, phone);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση των σκόρερ.', 'Δεν ήταν δυνατή η φόρτωση του αστεριού του αγώνα.', 'Δεν ήταν δυνατή η φόρτωση των συνθέσεων.']);
  });

  it('After the game: the title, the vote heading, and nothing to add', async () => {
    mockPage = { status: 'ready', page: mockMatchPage() };
    mockLog = { status: 'ready', log: mockMatchLog({ canLog: false }) };
    await show(<AfterGameScreen />, scheme, slider, phone);
    expectGreek(['Μετά τον αγώνα']);
    mockPage = { status: 'ready', page: mockMatchPage({ status: 'played' }) };
    await show(<AfterGameScreen />, scheme, slider, phone);
    expectGreek(['Μετά τον αγώνα', 'Δεν υπάρχει κάτι να προσθέσεις σε αυτόν τον αγώνα.', 'Άνοιξε τον αγώνα']);
    mockLog = { status: 'error', message: 'x' };
    await show(<AfterGameScreen />, scheme, slider, phone);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση του αγώνα.', 'Δοκίμασε ξανά']);
  });

  it('How was the game?: the title, nothing to rate, and a load error', async () => {
    await show(<GameFeedbackScreen />, scheme, slider, phone);
    expectGreek(['Πώς ήταν ο αγώνας;', 'Nuevo Campo']);
    mockFeedback = { status: 'ready', feedback: { due: false, venue_name: 'Nuevo Campo' } };
    await show(<GameFeedbackScreen />, scheme, slider, phone);
    expectGreek(['Δεν υπάρχει κάτι να βαθμολογήσεις σε αυτόν τον αγώνα.', 'Άνοιξε τον αγώνα']);
    mockFeedback = { status: 'error', message: 'x' };
    await show(<GameFeedbackScreen />, scheme, slider, phone);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση του αγώνα.', 'Δοκίμασε ξανά']);
    mockFeedback = { status: 'ready', feedback: null };
    await show(<GameFeedbackScreen />, scheme, slider, phone);
    expectGreek(['Ο αγώνας δεν βρέθηκε']);
  });
});

// Android bug hunt 12 Dec, bugs 18 and 30: a pickup's stored «Bibs» and
// «Non-bibs», and its «5-a-side» format, read in Greek; the stray «Έπαιξες»
// line is gone.
describe('the match page of a pickup in Greek (bug hunt 12 Dec)', () => {
  it('the sides read «Σαλιάρες» / «Χωρίς σαλιάρες» and the format «5x5»; no English and no «Έπαιξες»', async () => {
    mockPage = { status: 'ready', page: mockMatchPage() };
    await show(<MatchScreen />, 'light', 1, 1);
    const facts = [0, 1, 2, 3].map((i) => screen.getByTestId(`match-hero-facts-${i}`).props.accessibilityLabel);
    expect(facts[3]).toBe('5x5');
    expect(screen.getByTestId('match-hero')).toHaveTextContent(/Σαλιάρες.*Χωρίς σαλιάρες/);
    expect(screen.getByLabelText('Σαλιάρες 2, Χωρίς σαλιάρες 1')).toBeTruthy();
    expect(screen.queryByText(/^(Bibs|Non-bibs|5-a-side)$/)).toBeNull();
    expect(screen.queryByText('Έπαιξες')).toBeNull();
    expect(screen.queryByTestId('match-you-played')).toBeNull();
  });
});

describe('After the game: voting for the star of the match', () => {
  it('a player who played sees «Αστέρι του αγώνα» and picks someone', async () => {
    mockPage = { status: 'ready', page: mockMatchPage() };
    mockLog = { status: 'ready', log: mockMatchLog({ canLog: false }) };
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-15T10:00:00.000Z'));
    await show(<AfterGameScreen />, 'light', 1, 1);
    expect(screen.getByRole('header', { name: 'Αστέρι του αγώνα' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('nominee-p-booker'));
    expect(screen.getByText('Ψήφισε: Andreas Booker')).toBeTruthy();
    expect(mockRoster().length).toBeGreaterThan(0);
    jest.restoreAllMocks();
  });
});
