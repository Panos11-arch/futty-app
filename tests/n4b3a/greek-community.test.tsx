// N4b-3a: the Community tab in Greek: the band, For you with a result, a
// squad post and a player's post, Following, Find players (Who to follow,
// From your contacts, Teams), the + sheet and New team, the "..." menu and
// Report, Likes and Invite friends. Greek words present, no community English
// left, light and dark, at 100% and 200% (slider and phone), nothing cut.
// English is pinned by tests/community and components/community's own tests.
import '../community/mocks';

import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { CommunityContent } from '@/app/(tabs)/community';
import { ContentMenu } from '@/components/community/content-menu';
import { InviteFriendsSheet } from '@/components/community/invite-friends-sheet';
import { LikersSheet } from '@/components/community/likers-sheet';
import { NewSheet } from '@/components/community/new-sheet';
import { NewTeamSheet } from '@/components/community/new-team-sheet';
import { PostCard } from '@/components/community/post-card';
import { REPORT_REASON_IDS, reportReasonSent } from '@/components/community/post-report-sheet';
import { SquadPostCard } from '@/components/community/squad-post-card';
import type { PostFeedItem } from '@/lib/community';
import { i18n } from '@/lib/i18n';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

import { post, result, suggestion } from '../community/fixtures';
import { englishLeft } from './greek-check';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/components/ads/ad-banner', () => ({ AdBanner: () => null }));

const mockFetchFeed = jest.fn();
const mockFetchSuggestions = jest.fn();
const mockSearchPlayers = jest.fn();
const mockListTeams = jest.fn();
const mockReport = jest.fn();
const mockSubmitReport = jest.fn();
const mockLikers = jest.fn();
const mockInviteFriends = jest.fn();
let mockContacts: Record<string, unknown> = { status: 'loading' };
let mockFriends: Record<string, unknown> = { status: 'ready', rows: [] };

jest.mock('@/lib/community', () => ({
  ...jest.requireActual('@/lib/community'),
  fetchFeed: (...a: unknown[]) => mockFetchFeed(...a),
  fetchFollowSuggestions: (...a: unknown[]) => mockFetchSuggestions(...a),
  dismissFollowSuggestion: jest.fn(),
  searchPlayers: (...a: unknown[]) => mockSearchPlayers(...a),
  listTeams: () => mockListTeams(),
}));
jest.mock('@/lib/booking-opposition', () => ({ searchTeams: jest.fn() }));
jest.mock('@/lib/use-messages', () => ({ useUnreadMessages: () => 0 }));
jest.mock('@/lib/use-friends', () => ({
  useFriendRequestCount: () => 2,
  useFriends: () => ({ state: mockFriends, reload: jest.fn() }),
  useProfileCard: () => ({ state: { status: 'loading' }, reload: jest.fn(), setCard: jest.fn() }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-follows', () => ({
  useFollows: () => ({ status: 'ready', isFollowing: () => false, toggle: jest.fn(), reload: jest.fn() }),
}));
jest.mock('@/lib/use-contacts', () => ({ useContacts: () => ({ ...mockContacts, load: jest.fn(), recheck: jest.fn() }) }));
jest.mock('@/lib/use-blocks', () => ({
  useBlocks: () => ({ status: 'ready', isBlocked: () => false, toggle: jest.fn(), reload: jest.fn() }),
}));
jest.mock('@/lib/moderation', () => ({
  reportContent: (...a: unknown[]) => mockReport(...a),
  submitReport: (...a: unknown[]) => mockSubmitReport(...a),
  blockUser: jest.fn(),
}));
jest.mock('@/lib/posts/use-posts', () => ({
  ...jest.requireActual('@/lib/posts/use-posts'),
  usePostsEnabled: () => true,
}));
jest.mock('@/lib/posts/posts', () => ({
  ...jest.requireActual('@/lib/posts/posts'),
  fetchPostLikers: (...a: unknown[]) => mockLikers(...a),
}));
jest.mock('@/lib/posts/post-invites', () => ({
  ...jest.requireActual('@/lib/posts/post-invites'),
  fetchInviteFriends: (...a: unknown[]) => mockInviteFriends(...a),
}));
jest.mock('@/lib/posts/photos', () => ({ signedPhotoUrls: async () => [] }));
jest.mock('@/lib/match/page-api', () => ({ getMatchPage: () => new Promise(() => {}) }));
jest.mock('@/lib/invite-links', () => ({ shareFuttyInvite: jest.fn() }));

function userPost(over: Partial<PostFeedItem> = {}): PostFeedItem {
  return {
    kind: 'post',
    item_id: 'up1',
    sort_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    actor_kind: 'player',
    actor_id: 'u-maria',
    actor_name: 'Maria Georgiou',
    mine: false,
    post_body: 'Καλό παιχνίδι απόψε',
    post_audience: 'followers',
    photo_count: 0,
    shared_match_id: null,
    like_count: 3,
    comment_count: 2,
    liked: false,
    ...over,
  } as PostFeedItem;
}

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockContacts = { status: 'loading' };
  mockFriends = { status: 'ready', rows: [] };
  mockFetchFeed.mockResolvedValue({ data: [result(), post(), userPost()], error: null });
  mockFetchSuggestions.mockResolvedValue({ data: [suggestion()], error: null });
  mockSearchPlayers.mockResolvedValue({ data: [], error: null });
  mockListTeams.mockResolvedValue({ data: [], error: null });
  mockReport.mockResolvedValue({ error: null });
  mockLikers.mockResolvedValue({ data: [{ profile_id: 'u-bo', name: 'Bo Christou' }], error: null });
  mockInviteFriends.mockResolvedValue({
    friends: [{ profile_id: 'f1', name: 'Eleni Pavlou', avatar_style: null, avatar_kit_colour: null, avatar_number: null, avatar_illustration: null, level: 5, invited: false }],
  });
  await act(() => i18n.changeLanguage('el'));
});
afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

describe.each(CASES)('%s, %s', (scheme, _label, slider, phoneScale) => {
  const showIt = (ui: React.ReactElement) => show(ui, scheme, slider, phoneScale);

  it('For you: the band, the chips and the three kinds of card in Greek', async () => {
    const view = await showIt(<CommunityContent />);
    expect(await screen.findByText('Maria Georgiou')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Για σένα' }).props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByRole('tab', { name: 'Ακολουθείς' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Βρες παίκτες' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Φίλοι, 2 αιτήματα φιλίας' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Μηνύματα' })).toBeTruthy();
    expect(screen.getByPlaceholderText('Παίκτες και ομάδες')).toBeTruthy();
    for (const chip of ['Όλα', 'Η πόλη μου', 'Οι αναρτήσεις σου']) expect(screen.getByText(chip)).toBeTruthy();
    // The cards: a result, a squad post and a player's post.
    expect(screen.getByText('Πρωτάθλημα')).toBeTruthy();
    expect(screen.getByText(/^Αποτέλεσμα αγώνα · 2 ώ$/)).toBeTruthy();
    expect(screen.getByText(/^Ψάχνει παίκτες · 4 ώ$/)).toBeTruthy();
    expect(screen.getByText('2 θέσεις')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Μπες στην ομάδα' })).toBeTruthy();
    expect(screen.getByText('Ακόλουθοι · 5 λ')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Μου αρέσει, σύνολο 3' })).toBeTruthy();
    expect(screen.getByText('Σχόλια 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Περισσότερα για την ανάρτηση: Maria Georgiou' })).toBeTruthy();
    // A player's words are never translated.
    expect(screen.getByText('Καλό παιχνίδι απόψε')).toBeTruthy();
    // The card's own words; the name and subtitle line keep the one-line
    // limit actor-row already had in English (not changed here).
    for (const words of ['Μπες στην ομάδα', 'Σχόλια 2', 'Μου αρέσει']) expectNotCut(words);
    expect(englishLeft()).toEqual([]);
    await view.unmount();
  });

  it('For you: empty and error lines', async () => {
    mockFetchFeed.mockResolvedValueOnce({ data: [], error: null });
    const view = await showIt(<CommunityContent />);
    expect(await screen.findByText('Δεν υπάρχουν αναρτήσεις ακόμα.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Φτιάξε ανάρτηση' })).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await view.unmount();

    mockFetchFeed.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    const again = await showIt(<CommunityContent />);
    expect(await screen.findByText('Δεν ήταν δυνατή η φόρτωση των αναρτήσεων.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Δοκίμασε ξανά' })).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await again.unmount();
  });

  it('Find players: Who to follow, From your contacts and Teams', async () => {
    const view = await showIt(<CommunityContent />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Βρες παίκτες' }));
    expect(await screen.findByText('Ποιους να ακολουθήσεις')).toBeTruthy();
    expect(screen.getByText('3 κοινοί αγώνες')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ακολούθησε' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Απόρριψη: Nikos' })).toBeTruthy();
    expect(screen.getByText('Από τις επαφές σου')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Παίκτες' })).toBeTruthy();
    expect(englishLeft()).toEqual([]);

    // Contacts turned off in Settings.
    mockContacts = { status: 'denied', canAskAgain: false, matched: [], unmatched: [] };
    await fireEvent.press(screen.getByText('Από τις επαφές σου'));
    expect(await screen.findByText('Επίτρεψε τις επαφές για να βρεις φίλους στο Futty.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Άνοιξε τις Ρυθμίσεις' })).toBeTruthy();
    expect(englishLeft()).toEqual([]);

    await fireEvent.press(screen.getByRole('tab', { name: 'Ομάδες' }));
    expect(await screen.findByText('Καμία ομάδα ακόμη.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Φτιάξε ομάδα' })).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await view.unmount();
  });

  it('From your contacts: who is on Futty and who to invite', async () => {
    mockContacts = {
      status: 'ready',
      matched: [{ id: 'c1', name: 'Andreas Ioannou', phones: [], match: { profileId: 'p-a', username: 'andreas' } }],
      unmatched: [{ id: 'c2', name: 'Sofia Kyriakou', phones: [] }],
    };
    const view = await showIt(<CommunityContent />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Βρες παίκτες' }));
    await fireEvent.press(await screen.findByText('Από τις επαφές σου'));
    expect(await screen.findByText('Στο Futty (1)')).toBeTruthy();
    expect(screen.getByText('Κάλεσε επαφές (1)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Κάλεσε' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Αποκλεισμός ή αναφορά αυτού του παίκτη' }));
    expect(screen.getByRole('button', { name: 'Αποκλεισμός' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Αναφορά' }));
    expect(screen.getByPlaceholderText('Γιατί αναφέρεις αυτόν τον παίκτη;')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Στείλε αναφορά' })).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await view.unmount();
  });

  it('the + sheet and New team', async () => {
    const view = await showIt(<NewSheet visible postsOn onClose={jest.fn()} onNewTeam={jest.fn()} />);
    for (const row of ['Δημιουργία', 'Νέα ανάρτηση', 'Αναζήτηση παικτών', 'Νέα ομάδα']) expect(screen.getByText(row)).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await view.unmount();

    mockFriends = { status: 'ready', rows: [] };
    const team = await showIt(<NewTeamSheet visible onClose={jest.fn()} />);
    expect(screen.getAllByText('Νέα ομάδα').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Φτιάξε ομάδα' })).toBeTruthy();
    expect(screen.getByText('Πρόσθεσε φίλους')).toBeTruthy();
    expect(screen.getByText('Δεν έχεις φίλους ακόμα.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Βρες φίλους' })).toBeTruthy();
    // Kit colours in Greek; the testIDs keep their English ids.
    expect(screen.getByTestId('new-team-kit-sky')).toHaveTextContent('Γαλάζιο');
    expect(screen.getByLabelText('Φανέλα')).toBeTruthy();
    expectNotCut('Πορτοκαλί');
    expect(englishLeft()).toEqual([]);
    await team.unmount();
  });

  it('the "..." menu and Report: Greek reasons, the English word still sent', async () => {
    const view = await showIt(
      <ContentMenu testID="menu" target={{ kind: 'post', id: 'p1', authorId: 'u-anna', authorName: 'Anna', mine: false }} />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Περισσότερα για την ανάρτηση: Anna' }));
    expect(screen.getByText('Αυτή η ανάρτηση')).toBeTruthy();
    expect(screen.getByText('Αναφορά ανάρτησης')).toBeTruthy();
    expect(screen.getByText('Αποκλεισμός: Anna')).toBeTruthy();
    expect(englishLeft()).toEqual([]);

    await fireEvent.press(screen.getByTestId('menu-report'));
    expect(await screen.findByText('Παρενόχληση')).toBeTruthy();
    expect(screen.getByText('Κάτι άλλο')).toBeTruthy();
    // The reason chip and the Child safety row.
    expect(screen.getAllByText('Ασφάλεια παιδιών')).toHaveLength(2);
    expectNotCut('Σεξουαλικό περιεχόμενο');
    // The reason chips keep their English testIDs.
    expect(screen.getByTestId('report-reason-sexual-content')).toHaveTextContent('Σεξουαλικό περιεχόμενο');
    expect(englishLeft()).toEqual([]);
    await fireEvent.press(screen.getByTestId('report-reason-self-harm'));
    await fireEvent.press(screen.getByTestId('report-sheet-submit'));
    await waitFor(() => expect(mockReport).toHaveBeenCalledWith('me', 'post', 'p1', 'Self-harm'));

    await fireEvent.press(screen.getByRole('button', { name: 'Περισσότερα για την ανάρτηση: Anna' }));
    await fireEvent.press(screen.getByTestId('menu-block'));
    expect(jest.mocked(Alert.alert).mock.calls.at(-1)?.[0]).toBe('Αποκλεισμός: Anna;');
    expect((jest.mocked(Alert.alert).mock.calls.at(-1)?.[2] as { text: string }[]).map((b) => b.text)).toEqual(['Άκυρο', 'Αποκλεισμός']);
    await view.unmount();
  });

  it('my own post: Delete asks in Greek', async () => {
    const view = await showIt(<PostCard item={userPost({ mine: true })} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Περισσότερα για την ανάρτησή σου' }));
    await fireEvent.press(screen.getByText('Διαγραφή ανάρτησης'));
    expect(jest.mocked(Alert.alert).mock.calls.at(-1)?.[0]).toBe('Διαγραφή αυτής της ανάρτησης;');
    expect((jest.mocked(Alert.alert).mock.calls.at(-1)?.[2] as { text: string }[]).map((b) => b.text)).toEqual(['Άκυρο', 'Διαγραφή']);
    await view.unmount();
  });

  it('Likes and the like count', async () => {
    const view = await showIt(<PostCard item={userPost({ liked: true, like_count: 1 })} />);
    expect(screen.getByRole('button', { name: 'Δεν μου αρέσει πια, σύνολο 1' })).toBeTruthy();
    expect(screen.getByText('Σου αρέσει')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '1 «μου αρέσει». Δες σε ποιους άρεσε' }));
    expect(await screen.findByText('Bo Christou')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bo Christou, άνοιγμα προφίλ' })).toBeTruthy();
    expectNotCut('Bo Christou');
    expect(englishLeft()).toEqual([]);
    await view.unmount();

    mockLikers.mockResolvedValueOnce({ data: [], error: null });
    const none = await showIt(<LikersSheet postId="up1" visible onClose={jest.fn()} />);
    expect(await screen.findByText('Κανένα «μου αρέσει» ακόμα.')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await none.unmount();
  });

  it('Invite friends to a post', async () => {
    const view = await showIt(<InviteFriendsSheet visible onClose={jest.fn()} target={{ kind: 'post', postId: 'up1' }} />);
    expect(await screen.findByText('Eleni Pavlou')).toBeTruthy();
    expect(screen.getByText('Κάλεσε φίλους')).toBeTruthy();
    // formatLevel already writes a Greek decimal comma (N4b-0's formatDecimal).
    expect(screen.getByText('Επίπεδο 5,0')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Κάλεσε' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Κοινοποίησε σύνδεσμο' })).toBeTruthy();
    expectNotCut('Eleni Pavlou');
    expect(englishLeft()).toEqual([]);
    await view.unmount();
  });

  it('a squad post looking for opposition, and my own', async () => {
    const view = await showIt(<SquadPostCard item={post({ post_type: 'opposition', spots: null })} />);
    expect(screen.getByRole('button', { name: 'Δέξου ως αντίπαλος' })).toBeTruthy();
    expect(screen.getByText(/^Ψάχνει αντίπαλο · /)).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await view.unmount();
  });
});

describe('Report reasons', () => {
  it('every reason has a Greek chip and sends its English word, as before', async () => {
    expect(REPORT_REASON_IDS.map((id) => reportReasonSent(id))).toEqual([
      'Harassment',
      'Hate',
      'Sexual content',
      'Threat',
      'Self-harm',
      'Child safety',
      'Private information',
      'Spam',
      'Something else',
    ]);
  });
});
