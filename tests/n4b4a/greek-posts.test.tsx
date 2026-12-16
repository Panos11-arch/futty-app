// N4b-4a: the posts list (app/squad-posts.tsx) and joining a post
// (app/join-squad-post.tsx) on a Greek phone: the title and tabs, a players
// post and an opposition post with their facts, Gipedo Pano's and Split's
// money lines, the offer form, the price split and the join button. The Greek
// words are there, no English is left but the fixtures' names, and nothing
// that matters is cut, at 100% and 200%, light and dark. English is pinned by
// tests/squads.
import { fireEvent, screen } from '@testing-library/react-native';

import JoinSquadPostScreen from '@/app/join-squad-post';
import SquadsScreen from '@/app/squad-posts';
import { i18n } from '@/lib/i18n';
import { englishLeft } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

const g = globalThis as { mockTitle?: string; mockSearchParams?: Record<string, string> };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  // The title the screen gives its header.
  Stack: {
    Screen: ({ options }: { options: { title?: string } }) => {
      (globalThis as { mockTitle?: string }).mockTitle = options.title;
      return null;
    },
  },
  useLocalSearchParams: () => (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams ?? {},
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@stripe/stripe-react-native', () => ({
  usePaymentSheet: () => ({ initPaymentSheet: jest.fn(), presentPaymentSheet: jest.fn() }),
}));
jest.mock('@/lib/use-rules', () => ({ useRules: () => undefined }));
jest.mock('@/lib/supabase', () => {
  const query = { select: () => query, eq: () => query, maybeSingle: () => Promise.resolve({ data: null, error: null }) };
  return {
    supabase: {
      rpc: () => ({ maybeSingle: () => Promise.resolve({ data: { share_cents: 680, fee_cents: 80, pitch_cents: 600 } }) }),
      from: () => query,
      functions: { invoke: () => Promise.resolve({}) },
      auth: { getUser: () => Promise.resolve({ data: { user: { id: 'me' } }, error: null }) },
    },
  };
});
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
let mockPosts: Record<string, unknown>;
jest.mock('@/lib/use-squad-posts', () => ({ useSquadPosts: () => ({ ...mockPosts, reload: jest.fn() }) }));
jest.mock('@/lib/use-my-teams', () => ({
  useMyTeams: () => ({ status: 'ready', teams: [{ role: 'captain', team: { id: 'mine', name: 'Eagles' } }] }),
}));
jest.mock('@/lib/squads', () => ({
  ...jest.requireActual('@/lib/squads'),
  getSquadPostPrices: () => Promise.resolve(new Map([['pp1', { share_cents: 680, fee_cents: 80, pitch_cents: 600 }]])),
  getSquadPostBlockNotice: () => Promise.resolve({ title: 'x', body: 'y' }),
}));
jest.mock('@/components/match/head-to-head', () => ({ TeamHeadToHead: () => null }));
jest.mock('@/lib/booking-posts', () => ({
  ...jest.requireActual('@/lib/booking-posts'),
  getBookingPostQuotes: () => Promise.resolve(new Map()),
  fetchPublishableBookings: () => Promise.resolve([]),
}));
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

const NBSP = ' ';
const base = {
  venue_id: 'v1',
  venue_name: 'Arena',
  // City names in Greek (14 December): venues.city as stored, «Λευκωσία (Λακατάμια)» on screen.
  venue_city: 'Nicosia (Lakatamia)',
  scheduled_at: '2099-11-20T18:00:00Z',
  format: '5-a-side',
  level: 'Intermediate',
  posted_by: 'x',
  team_id: null,
  players_needed: 3,
  status: 'open',
  matched_team_id: null,
  venue_booking_id: 'b1',
  created_at: '',
  payment_mode: 'split',
  position_needed: 'Goalkeeper',
  level_needed: 'Gold',
  joined_count: 1,
  joined_by_me: false,
  roster: [
    { profileId: 'p1', name: 'Ann', tier: 'Gold', isHousePlayer: false },
    { profileId: null, name: 'Staff Sam', tier: null, isHousePlayer: true },
  ],
};
const playersPost = { ...base, id: 'pp1', type: 'players' };
const gipedoPost = {
  ...base,
  id: 'op1',
  type: 'opposition',
  team_id: 'their-team',
  team_name: 'Lions',
  team_level: 'Silver',
  payment_mode: 'gipedo_pano',
  players_needed: null,
  position_needed: null,
  roster: [],
};
/** The fixtures' names, plus the name links' VoiceOver words (components/match/name-links.tsx,
 *  N4b-5c's file, translated in open PR #441). */
const NAMES = ['Arena', 'Ann', 'Staff Sam', 'Lions', 'Eagles', 'Futty', ', open profile', ', open team'];

beforeEach(async () => {
  mockLanguage = 'el';
  g.mockSearchParams = {};
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

describe.each(CASES)('the posts list in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('a players post: title, tabs, facts, need, roster and price', async () => {
    mockPosts = { status: 'ready', posts: [playersPost] };
    await show(<SquadsScreen />, scheme, slider, phoneScale);
    await screen.findByText('Τιμή');
    expect(g.mockTitle).toBe('Αναρτήσεις');
    for (const word of ['Χρειάζονται παίκτες', 'Χρειάζεται αντίπαλη ομάδα', '5x5', 'Μεσαίο', 'Πότε', 'Χρειάζονται', 'Ελεύθερες θέσεις']) {
      expect(screen.getAllByText(word).length).toBeGreaterThan(0);
    }
    expect(screen.getByText('«Ζητείται άτομο για τέρμα, επίπεδο Χρυσό ή ανώτερο»')).toBeTruthy();
    expect(screen.getByText(`6,80${NBSP}€ ανά άτομο`)).toBeTruthy();
    expect(screen.getByText('Προσωπικό γηπέδου')).toBeTruthy();
    expect(screen.getByText('Χρυσό')).toBeTruthy();
    expect(screen.getByText('Μπες και πλήρωσε')).toBeTruthy();
    // Each fact pill reads its label and value together.
    expect(screen.getAllByLabelText(/^Πότε: /).length).toBeGreaterThan(0);
    expectNotCut(`6,80${NBSP}€ ανά άτομο`);
    expect(screen.getAllByText('Λευκωσία (Λακατάμια)').length).toBeGreaterThan(0);
    expectNotCut('Λευκωσία (Λακατάμια)');
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('a Gipedo Pano opposition post and its offer form', async () => {
    g.mockSearchParams = { view: 'opposition' };
    mockPosts = { status: 'ready', posts: [gipedoPost] };
    await show(<SquadsScreen />, scheme, slider, phoneScale);
    await screen.findByText('Πρότεινε αγώνα');
    for (const word of ['Πληρώνουν οι χαμένοι', 'Ασημένιο', 'Πού', 'Κατάσταση', 'Ανοιχτή']) expect(screen.getAllByText(word).length).toBeGreaterThan(0);
    expect(screen.getByText('«Ζητείται αντίπαλη ομάδα, επίπεδο Χρυσό»')).toBeTruthy();
    await fireEvent.press(screen.getByText('Πρότεινε αγώνα'));
    const lines = [
      'Πληρώνουν οι χαμένοι: πληρώνει η ομάδα που χάνει. Ισοπαλία, διαφωνία ή χωρίς αποτέλεσμα: 50/50.',
      'Δεσμεύεται η τιμή του γηπέδου μαζί με τη χρέωση υπηρεσίας. Δεν χρεώνεται τίποτα τώρα.',
      'Κάνε τη δέσμευση αμέσως, αλλιώς η πρόταση λήγει.',
    ];
    for (const line of lines) {
      expect(screen.getByText(line)).toBeTruthy();
      expectNotCut(line);
    }
    expect(screen.getByText('Πρότεινε και πλήρωσε')).toBeTruthy();
    expect(screen.getByText('Άκυρο')).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('a split post’s money line, nothing open, and a failed load', async () => {
    g.mockSearchParams = { view: 'opposition' };
    mockPosts = { status: 'ready', posts: [{ ...gipedoPost, payment_mode: 'split' }] };
    await show(<SquadsScreen />, scheme, slider, phoneScale);
    await fireEvent.press(await screen.findByText('Πρότεινε αγώνα'));
    expect(screen.getByText('Μοιρασμένη πληρωμή: κάθε ομάδα πληρώνει το μισό γήπεδο, όποιο κι αν είναι το αποτέλεσμα.')).toBeTruthy();
    mockPosts = { status: 'ready', posts: [] };
    await show(<SquadsScreen />, scheme, slider, phoneScale);
    expect(await screen.findByText('Δεν υπάρχουν ανοιχτοί αγώνες')).toBeTruthy();
    expect(screen.getByText('Βρες αγώνα')).toBeTruthy();
    mockPosts = { status: 'error', message: 'x' };
    await show(<SquadsScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση των αγώνων. Δοκίμασε ξανά.')).toBeTruthy();
    expect(englishLeft([...NAMES, 'x'])).toEqual([]);
  });
});

describe.each(CASES)('joining a post in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('facts, the block notice, spots, the price split and Join and pay', async () => {
    g.mockSearchParams = { postId: 'pp1' };
    mockPosts = { status: 'ready', posts: [playersPost] };
    await show(<JoinSquadPostScreen />, scheme, slider, phoneScale);
    await screen.findByText('Το μερίδιό σου');
    for (const word of ['Μεσαίο', '2 ελεύθερες θέσεις', 'Γήπεδο', 'Χρέωση υπηρεσίας', 'Μπες και πλήρωσε']) {
      expect(screen.getAllByText(word).length).toBeGreaterThan(0);
    }
    expect(screen.getByText('Η κάρτα δεσμεύεται και χρεώνεται μόνο όταν επιβεβαιωθεί ότι ο αγώνας γέμισε.')).toBeTruthy();
    expect(screen.getByText(`6,80${NBSP}€`)).toBeTruthy();
    expectNotCut('Η κάρτα δεσμεύεται και χρεώνεται μόνο όταν επιβεβαιωθεί ότι ο αγώνας γέμισε.');
    expect(screen.getByText('Λευκωσία (Λακατάμια)')).toBeTruthy();
    expectNotCut('Λευκωσία (Λακατάμια)');
    expect(englishLeft([...NAMES, 'x', 'y'])).toEqual([]);
  });

  it('one spot left, and a post that failed to load', async () => {
    g.mockSearchParams = { postId: 'pp1' };
    mockPosts = { status: 'ready', posts: [{ ...playersPost, joined_count: 2 }] };
    await show(<JoinSquadPostScreen />, scheme, slider, phoneScale);
    expect(await screen.findByText('1 ελεύθερη θέση')).toBeTruthy();
    mockPosts = { status: 'error', message: 'x' };
    await show(<JoinSquadPostScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση της ανάρτησης.')).toBeTruthy();
    expect(screen.getByText('Δοκίμασε ξανά')).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });
});
