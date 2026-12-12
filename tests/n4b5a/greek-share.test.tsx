// N4b-5a: sharing a match and rating the game on a Greek phone, light and
// dark, at 100% and 200%. The share cards (components/match/share-card, also
// drawn by Team of the Week, N4b-5d) keep their exports: only their words
// moved. English is pinned by components/match/share-card.test.tsx,
// match-share.test.tsx and game-feedback-card.test.tsx.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { GameFeedbackCard } from '@/components/match/game-feedback-card';
import { MatchShareSheet } from '@/components/match/match-share';
import { HatTrickCard, MotmCard, ResultCard, TotwPlayerCard, TotwTeamCard } from '@/components/match/share-card';
import { i18n } from '@/lib/i18n';
import { mockMatchPage, mockPagePlayer } from '@/lib/match/mock';
import { shareCardData } from '@/lib/match/share-card';

import { CASES, show } from '../r4c/scale';
import { expectGreek } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: { venue: { instagram: null } }, error: null }),
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'me' } } }, error: null }) },
  },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'prof-a1' } }) }));
jest.mock('@/lib/match/log-score-api', () => ({ getMatchLog: () => Promise.resolve({ log: null, error: null }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }) }));
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text, View } = jest.requireActual<typeof import('react-native')>('react-native');
  const actual = jest.requireActual<typeof import('react-native-svg')>('react-native-svg');
  return {
    ...actual,
    __esModule: true,
    default: (props: object) => React.createElement(View, props),
    Text: (props: object) => React.createElement(Text, props),
    G: (props: object) => React.createElement(View, props),
    Path: (props: object) => React.createElement(View, props),
    Rect: (props: object) => React.createElement(View, props),
  };
});
jest.mock('expo-file-system', () => ({ Paths: { cache: { uri: 'file:///cache/' } }, File: class {} }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: () => Promise.resolve(false), shareAsync: jest.fn() }));
const mockSubmit = jest.fn();
jest.mock('@/lib/match/game-feedback-api', () => ({
  submitGameFeedback: (...a: unknown[]) => mockSubmit(...a),
  dismissGameFeedback: jest.fn(),
}));
jest.mock('@/lib/venue-reviews', () => ({
  sendFeedbackComment: jest.fn(),
  fetchMyReviewShowsName: () => Promise.resolve(true),
}));
jest.mock('@/lib/posts/guidelines-gate', () => ({ requestGuidelines: jest.fn() }));
jest.mock('@/lib/match/stats-api', () => ({
  ...jest.requireActual('@/lib/match/stats-api'),
  getPlayerSeasonStats: () => Promise.resolve({ stats: { appearances: 0 }, error: null }),
}));
jest.mock('expo-store-review', () => ({ isAvailableAsync: jest.fn(() => Promise.resolve(false)), requestReview: jest.fn() }));

const VENUE = 'Nuevo Campo Football Centre Strovolos';

beforeEach(async () => {
  mockSubmit.mockReset();
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

const decided = () => mockMatchPage({ motm: [{ ...mockPagePlayer('p-booker'), votes: 2 }] });

describe.each(CASES)('sharing and rating in Greek, %s, %s', (scheme, _label, slider, phone) => {
  it('the share sheet: its title, each card’s button and its spoken title', async () => {
    await show(<MatchShareSheet page={decided()} visible onClose={jest.fn()} />, scheme, slider, phone);
    expectGreek([
      'Κοινοποίηση αγώνα',
      'Κοινοποίησε το αποτέλεσμα',
      'Κάρτα αποτελέσματος',
      'Κοινοποίησε το αστέρι του αγώνα',
      'Κάρτα αστεριού του αγώνα',
    ]);
  });

  it('a share that can’t happen says so in Greek, with Try again', async () => {
    await show(<MatchShareSheet page={decided()} visible onClose={jest.fn()} />, scheme, slider, phone);
    await fireEvent.press(screen.getByTestId('share-result'));
    await screen.findByText('Η κοινοποίηση δεν είναι διαθέσιμη σε αυτό το κινητό.');
    expectGreek(['Δοκίμασε ξανά']);
  });

  it('How was the game?: the question, the stars, the comment, Send and Not now; then thanks', async () => {
    mockSubmit.mockResolvedValue({ googleReviewUrl: 'https://g.page/r/x/review', error: null });
    await show(<GameFeedbackCard matchId="m1" venueName={VENUE} onDone={jest.fn()} testID="gf" />, scheme, slider, phone);
    expectGreek([`Πώς ήταν ο αγώνας στο ${VENUE};`, 'Αστέρια', '1 αστέρι', '5 αστέρια', 'Σχόλιο (προαιρετικό)', 'Στείλε', 'Όχι τώρα']);
    await fireEvent.press(screen.getByTestId('gf-stars-4'));
    await fireEvent.press(screen.getByTestId('gf-send'));
    await screen.findByText('Ευχαριστούμε για τη βαθμολογία σου');
    expectGreek(['Γράψε κριτική στο Google', 'Κλείσιμο']);
  });

  it('a refused answer shows the server’s reason in Greek', async () => {
    mockSubmit.mockResolvedValue({ googleReviewUrl: null, error: { message: 'already_answered' } });
    await show(<GameFeedbackCard matchId="m1" venueName={VENUE} onDone={jest.fn()} testID="gf" />, scheme, slider, phone);
    await fireEvent.press(screen.getByTestId('gf-stars-4'));
    await fireEvent.press(screen.getByTestId('gf-send'));
    await screen.findByText('Έχεις ήδη απαντήσει για αυτόν τον αγώνα.');
    expectGreek(['Κλείσιμο']);
  });
});

describe('the share cards’ artwork in Greek', () => {
  it('result, man of the match, hat-trick and Team of the Week', async () => {
    const data = shareCardData(mockMatchPage({ goals: [{ side: 'a', scorer: mockPagePlayer('p-me'), assist: null }], motm: [{ ...mockPagePlayer('p-booker'), votes: 2 }] }))!;
    await render(<ResultCard data={data} width={120} instagram={null} />);
    expectGreek(['Κλείσε στο Futty', 'Σκόρερ', 'Αστέρι του αγώνα']);
    await render(<MotmCard data={data} width={120} instagram={null} />);
    expectGreek(['Αστέρι του αγώνα', 'Andreas Booker']);
    const hat = { matchId: 'm1', name: 'Me Player', goals: 3, a: { label: 'Bibs', score: 3 }, b: { label: 'Non-bibs', score: 1 }, venue: null, venueId: null, date: 'Σάβ 14 Νοε · 19:00' };
    await render(<HatTrickCard data={hat} width={120} instagram={null} />);
    expectGreek(['Χατ τρικ', '3 γκολ']);
    const week = { format: '7-a-side', week: '16–22 Νοε', area: 'Limassol', venueId: null };
    await render(<TotwPlayerCard data={{ ...week, name: 'Panos Alepis' }} width={120} instagram={null} />);
    expectGreek(['Μπήκα στην ομάδα της εβδομάδας']);
    await render(<TotwTeamCard data={{ ...week, rows: [['Panos Alepis']] }} width={120} instagram={null} />);
    expectGreek(['Ομάδα της εβδομάδας']);
  });

  // Android bug hunt 12 Dec (bug 18): «5-a-side» and «Bibs» stayed English.
  it('a pickup reads «Σαλιάρες» / «Χωρίς σαλιάρες»; Team of the Week cards read «7x7»', async () => {
    const data = shareCardData(mockMatchPage())!;
    await render(<ResultCard data={data} width={120} instagram={null} />);
    expect(screen.getByTestId('card-side-a')).toHaveTextContent('Σαλιάρες');
    expect(screen.getByTestId('card-side-b')).toHaveTextContent('Χωρίς σαλιάρες');
    const week = { format: '7-a-side', week: '16–22 Νοε', area: 'Λεμεσός', venueId: null };
    await render(<TotwPlayerCard data={{ ...week, name: 'Panos Alepis' }} width={120} instagram={null} />);
    expect(screen.getByTestId('card-format')).toHaveTextContent('7x7');
    await render(<TotwTeamCard data={{ ...week, rows: [['Panos Alepis']] }} width={120} instagram={null} />);
    expect(screen.getByTestId('card-format')).toHaveTextContent('7x7');
  });

  it('follow a language change: the same card reads English after a switch', async () => {
    const data = shareCardData(decided())!;
    await render(<MotmCard data={data} width={120} instagram={null} />);
    expect(screen.getAllByText('Αστέρι του αγώνα').length).toBeGreaterThan(0);
    await i18n.changeLanguage('en');
    await waitFor(() => expect(screen.getAllByText('Man of the match').length).toBeGreaterThan(0));
  });
});
