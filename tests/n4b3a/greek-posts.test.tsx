// N4b-3a: New post, a post and its comments, and the Guidelines in Greek:
// titles, buttons, VoiceOver words and refusals. Greek words present, no
// community English left, light and dark, at 100% and 200% (slider and
// phone), nothing cut. English is pinned by tests/community's own tests.
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import CommunityGuidelinesScreen from '@/app/community-guidelines';
import NewPostScreen, { cameraDenied, photoDenied } from '@/app/post/new';
import PostScreen from '@/app/post/[id]';
import { i18n } from '@/lib/i18n';
import type { Post, PostComment, PostDefaults } from '@/lib/posts/posts';
import { textWidth } from '@/tests/font-metrics';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

import { englishLeft } from './greek-check';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
// The screen's title as it sets it (Stack.Screen), recorded on each render.
const mockTitles: string[] = [];
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: { Screen: ({ options }: { options?: { title?: string } }) => (options?.title ? mockTitles.push(options.title) && null : null) },
  useLocalSearchParams: () => (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams ?? {},
  useFocusEffect: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: ({ children }: { children: ReactNode }) => <View>{children}</View>, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));

const mockDefaults = jest.fn();
const mockShareable = jest.fn();
const mockPick = jest.fn();
const mockGetPost = jest.fn();
const mockComments = jest.fn();
const mockAgree = jest.fn();
jest.mock('@/lib/posts/posts', () => ({
  ...jest.requireActual('@/lib/posts/posts'),
  fetchPostDefaults: () => mockDefaults(),
  fetchShareableMatches: () => mockShareable(),
  createPost: jest.fn(),
  getPost: (...a: unknown[]) => mockGetPost(...a),
  fetchComments: (...a: unknown[]) => mockComments(...a),
  agreeGuidelines: () => mockAgree(),
}));
jest.mock('@/lib/posts/photos', () => ({
  pickPhotos: (...a: unknown[]) => mockPick(...a),
  preparePhoto: jest.fn(),
  uploadPendingPhoto: jest.fn(),
  signedPhotoUrls: async () => [],
}));
jest.mock('@/lib/posts/guidelines-gate', () => ({ requestGuidelines: jest.fn(), settleGuidelines: jest.fn() }));
jest.mock('@/lib/posts/post-invites', () => ({
  ...jest.requireActual('@/lib/posts/post-invites'),
  fetchInviteFriends: () => new Promise(() => {}),
}));
jest.mock('@/lib/invite-links', () => ({ shareFuttyInvite: jest.fn() }));
jest.mock('@/lib/moderation', () => ({ reportContent: jest.fn(), submitReport: jest.fn(), blockUser: jest.fn() }));
jest.mock('@/lib/use-friends', () => ({
  useProfileCard: () => ({ state: { status: 'loading' }, reload: jest.fn(), setCard: jest.fn() }),
}));

const ADULT: PostDefaults = {
  audiences: ['everyone', 'followers', 'city'],
  defaultAudience: 'everyone',
  photos: true,
  agreed: true,
  guidelinesVersion: 1,
};

const POST: Post = {
  id: 'p1',
  authorId: 'u-anna',
  authorName: 'Anna Michael',
  body: 'Great game tonight',
  audience: 'city',
  matchId: null,
  photoPaths: [],
  likeCount: 2,
  commentCount: 1,
  liked: false,
  mine: true,
  hidden: true,
  createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
};

const COMMENT: PostComment = {
  id: 'c1',
  author_id: 'u-bo',
  author_name: 'Bo Christou',
  body: 'Well played',
  mine: false,
  hidden: false,
  created_at: new Date(Date.now() - 20 * 60_000).toISOString(),
};

beforeEach(async () => {
  jest.clearAllMocks();
  mockTitles.length = 0;
  (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { id: 'p1' };
  mockDefaults.mockResolvedValue({ data: ADULT, error: null });
  mockShareable.mockResolvedValue({ data: [], error: null });
  mockGetPost.mockResolvedValue({ status: 'ready', post: POST });
  mockComments.mockResolvedValue({ data: [COMMENT], error: null });
  mockAgree.mockResolvedValue({ error: null });
  await act(() => i18n.changeLanguage('el'));
});
afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

describe.each(CASES)('%s, %s', (scheme, _label, slider, phoneScale) => {
  const showIt = (ui: React.ReactElement) => show(ui, scheme, slider, phoneScale);

  it('New post in Greek', async () => {
    const view = await showIt(<NewPostScreen />);
    await screen.findByTestId('post-composer-input');
    expect(mockTitles.at(-1)).toBe('Νέα ανάρτηση');
    for (const button of ['Τράβηξε φωτογραφία', 'Διάλεξε φωτογραφία', 'Κοινοποίησε αποτέλεσμα', 'Κάλεσε φίλους', 'Δημοσίευσε']) {
      expect(screen.getByRole('button', { name: button })).toBeTruthy();
      expectNotCut(button);
    }
    expect(screen.getByText('Ποιος τη βλέπει')).toBeTruthy();
    for (const chip of ['Όλοι', 'Ακόλουθοι', 'Η πόλη μου']) expect(screen.getByText(chip)).toBeTruthy();
    expect(screen.getByLabelText('Ανάρτηση')).toBeTruthy();
    expect(screen.getByTestId('post-composer-input').props.accessibilityHint ?? '').not.toMatch(/characters/);
    expect(englishLeft()).toEqual([]);

    // Share result: the player's matches, none yet.
    await fireEvent.press(screen.getByRole('button', { name: 'Κοινοποίησε αποτέλεσμα' }));
    expect(await screen.findByText('Δεν υπάρχουν ακόμα επιβεβαιωμένοι αγώνες.')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await view.unmount();
  });

  it('New post: photos refused and posts switched off', async () => {
    mockPick.mockResolvedValue({ status: 'denied' });
    const view = await showIt(<NewPostScreen />);
    await screen.findByTestId('post-composer-input');
    await fireEvent.press(screen.getByRole('button', { name: 'Τράβηξε φωτογραφία' }));
    expect(await screen.findByText(cameraDenied())).toBeTruthy();
    expect(cameraDenied()).toBe('Επίτρεψε την κάμερα στις Ρυθμίσεις για να τραβήξεις φωτογραφίες.');
    await fireEvent.press(screen.getByRole('button', { name: 'Διάλεξε φωτογραφία' }));
    expect(await screen.findByText(photoDenied())).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await view.unmount();

    mockDefaults.mockResolvedValue({ data: null, error: 'posts_disabled' });
    const off = await showIt(<NewPostScreen />);
    expect(await screen.findByText('Οι αναρτήσεις είναι κλειστές τώρα. Δοκίμασε αργότερα.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Πήγαινε πίσω' })).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await off.unmount();
  });

  it('a post and its comments in Greek', async () => {
    const view = await showIt(<PostScreen />);
    expect(await screen.findByText('Well played')).toBeTruthy();
    expect(mockTitles.at(-1)).toBe('Ανάρτηση');
    expect(screen.getByText('Κρυμμένη όσο την ελέγχουμε.')).toBeTruthy();
    expect(screen.getByText('Η πόλη μου · 3 ημ')).toBeTruthy();
    expect(screen.getByText('20 λ')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Κάλεσε φίλους' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Στείλε' })).toBeTruthy();
    expect(screen.getByLabelText('Σχόλιο')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Περισσότερα για το σχόλιο: Bo Christou' })).toBeTruthy();
    // Players' words are never translated.
    expect(screen.getByText('Great game tonight')).toBeTruthy();
    // Names keep the one-line limit they already had in English (not changed here).
    for (const words of ['Κάλεσε φίλους', 'Στείλε', 'Κρυμμένη όσο την ελέγχουμε.']) expectNotCut(words);
    expect(englishLeft()).toEqual([]);
    await view.unmount();
  });

  it('a post that is gone, and comments that did not load', async () => {
    mockGetPost.mockResolvedValueOnce({ status: 'unavailable' });
    const view = await showIt(<PostScreen />);
    expect(await screen.findByText('Αυτή η ανάρτηση δεν είναι διαθέσιμη.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Πίσω' })).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await view.unmount();

    mockComments.mockResolvedValueOnce({ data: [], error: null });
    const empty = await showIt(<PostScreen />);
    expect(await screen.findByText('Δεν υπάρχουν σχόλια ακόμα.')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await empty.unmount();
  });

  it('the Guidelines and I agree', async () => {
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = {};
    const view = await showIt(<CommunityGuidelinesScreen />);
    expect(mockTitles.at(-1)).toBe('Κανόνες');
    for (const heading of ['Σεβασμός', 'Καθαρό περιεχόμενο', 'Σεβασμός ιδιωτικότητας', 'Κάτω των 18', 'Ασφάλεια παιδιών', 'Παραβάσεις']) {
      expect(screen.getByText(heading)).toBeTruthy();
      expectNotCut(heading);
    }
    // The longer lines from the 8 December fixes wrap in full at every size.
    for (const line of [
      'Συζήτα για το ποδόσφαιρο· μην επιτίθεσαι σε ανθρώπους.',
      'Μη μοιράζεσαι το τηλέφωνο, τη διεύθυνση ή φωτογραφία άλλων χωρίς τη συγκατάθεσή τους.',
      'Οι ανήλικοι και οι ενήλικες δεν βλέπουν ποτέ ο ένας τις αναρτήσεις του άλλου.',
    ]) {
      expect(screen.getByText(line)).toBeTruthy();
      expectNotCut(line);
    }
    for (const start of [/^Ανάφερέ το από την εφαρμογή ή στείλε email στο \S+@\S+\.$/, /^Για ένσταση, στείλε email στο \S+@\S+\.$/]) {
      const node = screen.getByText(start);
      expect(node.props.numberOfLines ?? 0).toBe(0);
      expect(node.props.ellipsizeMode).toBeUndefined();
    }
    expect(screen.getByText('Εξετάζουμε κάθε αναφορά μέσα σε 24 ώρες.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Συμφωνώ' })).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    mockAgree.mockResolvedValueOnce({ error: 'Δεν αποθηκεύτηκε. Δοκίμασε ξανά.' });
    await fireEvent.press(screen.getByRole('button', { name: 'Συμφωνώ' }));
    await waitFor(() => expect(screen.getByText('Δεν αποθηκεύτηκε. Δοκίμασε ξανά.')).toBeTruthy());
    await view.unmount();
  });
});

describe('a live switch on an open screen', () => {
  it('Greek, then English on the next render, without reloading the file', async () => {
    const view = await show(<CommunityGuidelinesScreen />, 'light', 1, 1);
    expect(screen.getByText('Σεβασμός')).toBeTruthy();
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(screen.getByText('Be respectful')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I agree' })).toBeTruthy();
    expect(mockTitles.at(-1)).toBe('Guidelines');
    await view.unmount();
  });
});

// The guidelines title is the native header's. On Android it follows the
// phone's text size and is one line, cut with "…" when too wide; at 200%
// «Κανόνες κοινότητας» would be cut, so the title stays «Κανόνες» (Anghelo,
// 8 December). Pinned: no wider than the English «Guidelines» at the same size.
describe('the guidelines header title', () => {
  it('is no wider in Greek than in English', async () => {
    const family = 'Inter_600SemiBold';
    const greek = i18n.t('community.guidelines.title', { lng: 'el' });
    expect(greek).toBe('Κανόνες');
    expect(textWidth(greek, family, 17)).toBeLessThanOrEqual(textWidth(i18n.t('community.guidelines.title', { lng: 'en' }), family, 17));
  });
});
