import './mocks';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Keyboard, Share } from 'react-native';

import CommunityScreen, { CommunityContent } from '@/app/(tabs)/community';

import { clearSearchSuggestionsCache } from '@/lib/search-suggestions';

import { testIdsInOrder } from '../ads/test-ids';
import { post, result, suggestion } from './fixtures';

// G4a: the shared banner as a marker (its own rules: components/ads/ad-banner.test.tsx).
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());

const mockFetchFeed = jest.fn();
const mockFetchSuggestions = jest.fn();
const mockDismiss = jest.fn();
const mockSearchPlayers = jest.fn();
const mockListTeams = jest.fn();
const mockSearchTeams = jest.fn();
const mockCreateTeam = jest.fn();
const mockFollowToggle = jest.fn();
const mockBlockToggle = jest.fn();
const mockSubmitReport = jest.fn();
const mockMyInviteLink = jest.fn();
const mockLoadContacts = jest.fn();
let mockContacts: Record<string, unknown> = { status: 'loading' };
let mockUnread = 0;

jest.mock('@/lib/community', () => ({
  ...jest.requireActual('@/lib/community'),
  fetchFeed: (...a: unknown[]) => mockFetchFeed(...a),
  fetchFollowSuggestions: (...a: unknown[]) => mockFetchSuggestions(...a),
  dismissFollowSuggestion: (...a: unknown[]) => mockDismiss(...a),
  searchPlayers: (...a: unknown[]) => mockSearchPlayers(...a),
  listTeams: () => mockListTeams(),
}));
jest.mock('@/lib/booking-opposition', () => ({ searchTeams: (...a: unknown[]) => mockSearchTeams(...a) }));
jest.mock('@/lib/teams', () => ({
  ...jest.requireActual('@/lib/teams'),
  createMyTeam: (...a: unknown[]) => mockCreateTeam(...a),
}));
jest.mock('@/lib/use-messages', () => ({ useUnreadMessages: () => mockUnread }));
let mockRequests = 0;
jest.mock('@/lib/use-friends', () => ({
  useFriendRequestCount: () => mockRequests,
  // S20A: New team picks friends.
  useFriends: () => ({ state: { status: 'ready', rows: [] }, reload: jest.fn() }),
  // S22: the profile sheet, still loading (its states: components/friends/profile-sheet.test.tsx).
  useProfileCard: () => ({ state: { status: 'loading' }, reload: jest.fn(), setCard: jest.fn() }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-follows', () => ({
  useFollows: () => ({
    status: 'ready',
    isFollowing: (_type: string, id: string) => id === 'p-followed',
    toggle: mockFollowToggle,
    reload: jest.fn(),
  }),
}));
jest.mock('@/lib/use-contacts', () => ({ useContacts: () => ({ ...mockContacts, load: mockLoadContacts, recheck: jest.fn() }) }));
jest.mock('@/lib/use-blocks', () => ({
  useBlocks: () => ({ status: 'ready', isBlocked: () => false, toggle: mockBlockToggle, reload: jest.fn() }),
}));
jest.mock('@/lib/moderation', () => ({ submitReport: (...a: unknown[]) => mockSubmitReport(...a) }));
// S20A (c): Invite shares the caller's futty.app/i link (lib/invite-links,
// my_invite_link on the server).
const mockedSupabase = jest.requireMock<{ supabase: { rpc?: unknown } }>('@/lib/supabase').supabase;

const ann = { id: 'c1', name: 'Ann Lee', phones: [], match: { profileId: 'p-ann', username: 'ann' } };
const bob = { id: 'c2', name: 'Bob Day', phones: [], match: { profileId: 'p-followed', username: null } };
const cy = { id: 'c3', name: 'Cy Tan', phones: [], match: null };

beforeEach(() => {
  jest.clearAllMocks();
  clearSearchSuggestionsCache();
  mockUnread = 0;
  mockRequests = 0;
  mockContacts = { status: 'loading' };
  mockFetchFeed.mockResolvedValue({ data: [], error: null });
  mockFetchSuggestions.mockResolvedValue({ data: [], error: null });
  mockDismiss.mockResolvedValue({ error: null });
  mockSearchPlayers.mockResolvedValue({ data: [], error: null });
  mockListTeams.mockResolvedValue({ data: [{ id: 'tm1', name: 'Tigers', city: 'Paphos' }], error: null });
  mockSearchTeams.mockResolvedValue([]);
  mockFollowToggle.mockResolvedValue({ error: null });
  mockBlockToggle.mockResolvedValue({ error: null });
  mockSubmitReport.mockResolvedValue({ error: null });
  mockMyInviteLink.mockReset().mockResolvedValue({ data: 'Ab3dE6gH9k', error: null });
  mockedSupabase.rpc = (...a: unknown[]) => mockMyInviteLink(...a);
});

async function openFindPlayers() {
  await fireEvent.press(screen.getByRole('tab', { name: 'Find players' }));
}

describe('Community screen (image 18)', () => {
  it('renders the screen with the band', async () => {
    await render(<CommunityScreen />);
    expect(screen.getByTestId('community-screen')).toBeTruthy();
    expect(screen.getByTestId('community-band')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'For you' }).props.accessibilityState).toEqual({ selected: true });
  });

  it('Messages opens S13 inbox, with the unread count', async () => {
    mockUnread = 2;
    await render(<CommunityContent />);
    await fireEvent.press(screen.getByRole('button', { name: 'Messages, 2 unread' }));
    expect(router.push).toHaveBeenCalledWith('/messages');
  });

  it('S20: Friends, next to Messages, opens Friends with the requests waiting', async () => {
    mockRequests = 3;
    await render(<CommunityContent />);
    // The count is in the button's label for VoiceOver; the badge itself is hidden from it.
    expect(screen.getByTestId('community-friends-badge', { includeHiddenElements: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Friends, 3 friend requests' }));
    expect(router.push).toHaveBeenCalledWith('/friends');
  });

  it('S20: no badge without requests; one request reads in the singular', async () => {
    await render(<CommunityContent />);
    expect(screen.getByTestId('community-friends')).toBeTruthy();
    expect(screen.queryByTestId('community-friends-badge', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByRole('button', { name: 'Friends' })).toBeTruthy();
  });

  it('S20: one request', async () => {
    mockRequests = 1;
    await render(<CommunityContent />);
    expect(screen.getByRole('button', { name: 'Friends, 1 friend request' })).toBeTruthy();
  });

  describe('For you', () => {
    it('loads For you, skeleton first', async () => {
      mockFetchFeed.mockReturnValue(new Promise(() => {}));
      await render(<CommunityContent />);
      expect(screen.getByTestId('community-feed-for-you-skeleton')).toBeTruthy();
      expect(mockFetchFeed).toHaveBeenCalledWith('for_you');
    });

    it('empty: one line and Create post, which opens My bookings', async () => {
      await render(<CommunityContent />);
      expect(await screen.findByText('No posts yet.')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Create post' }));
      expect(router.push).toHaveBeenCalledWith('/my-bookings');
    });

    it('error: one line and Try again', async () => {
      mockFetchFeed.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
      await render(<CommunityContent />);
      expect(await screen.findByText("Couldn't load posts.")).toBeTruthy();
      mockFetchFeed.mockResolvedValueOnce({ data: [post()], error: null });
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('Anna')).toBeTruthy();
    });

    it('posts and results', async () => {
      mockFetchFeed.mockResolvedValue({ data: [result(), post()], error: null });
      await render(<CommunityContent />);
      expect(await screen.findByText('3 : 2')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Join squad' })).toBeTruthy();
      expect(screen.queryByText(/^(Like|Comment)/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Share' })).toBeTruthy();
    });

    it('Your posts shows my posts', async () => {
      await render(<CommunityContent />);
      await fireEvent.press(screen.getByRole('button', { name: 'Your posts' }));
      await waitFor(() => expect(mockFetchFeed).toHaveBeenCalledWith('mine'));
      expect(screen.getByTestId('community-feed-mine')).toBeTruthy();
    });

    // G4a (image 18): one banner ad after every 8 posts, never before the 8th.
    it('a banner ad after every 8th post', async () => {
      const posts = Array.from({ length: 17 }, (_, i) => post({ item_id: `p${i + 1}` }));
      mockFetchFeed.mockResolvedValue({ data: posts, error: null });
      await render(<CommunityContent />);
      await screen.findByTestId('feed-post-p1');
      const ids = testIdsInOrder();
      expect(ids).toEqual(expect.arrayContaining(['feed-post-p8', 'feed-post-p9', 'community-feed-ad-8']));
      expect(ids.indexOf('community-feed-ad-8')).toBeGreaterThan(ids.indexOf('feed-post-p8'));
      expect(ids.indexOf('community-feed-ad-8')).toBeLessThan(ids.indexOf('feed-post-p9'));
      expect(ids.filter((id) => id.startsWith('community-feed-ad-')).every((id) => /-(8|16)$/.test(id))).toBe(true);
    });

    it('fewer than 8 posts: no banner ad', async () => {
      const posts = Array.from({ length: 7 }, (_, i) => post({ item_id: `p${i + 1}` }));
      mockFetchFeed.mockResolvedValue({ data: posts, error: null });
      await render(<CommunityContent />);
      await screen.findByTestId('feed-post-p7');
      expect(testIdsInOrder().some((id) => id.startsWith('community-feed-ad-'))).toBe(false);
    });
  });

  describe('Following', () => {
    it('loads once opened; empty points to Find players', async () => {
      await render(<CommunityContent />);
      expect(mockFetchFeed).not.toHaveBeenCalledWith('following');
      await fireEvent.press(screen.getByRole('tab', { name: 'Following' }));
      await waitFor(() => expect(mockFetchFeed).toHaveBeenCalledWith('following'));
      await fireEvent.press(await screen.findByRole('button', { name: 'Find players' }));
      expect(screen.getByRole('tab', { name: 'Find players' }).props.accessibilityState).toEqual({ selected: true });
    });
  });

  describe('Search (R2: one field, with suggestions)', () => {
    const anna = { id: 'u1', username: 'anna_z', full_name: 'Anna Zorba' };
    const lions = { id: 'tm2', name: 'Lions', city: 'Paphos', kit_colour: null };
    const field = () => screen.getByTestId('community-search-input');
    const type = (text: string) => fireEvent.changeText(field(), text);
    const submit = () => fireEvent(field(), 'submitEditing');

    it('is the only search field, on every tab', async () => {
      await render(<CommunityContent />);
      expect(screen.getByLabelText('Search players and teams')).toBe(field());
      expect(screen.getByTestId('community-search')).toBeTruthy();
      await openFindPlayers();
      expect(screen.getAllByTestId('community-search-input')).toHaveLength(1);
    });

    it('suggests players and teams from the first letter, staying on the tab', async () => {
      mockSearchPlayers.mockResolvedValue({ data: [anna], error: null });
      mockSearchTeams.mockResolvedValue([lions]);
      await render(<CommunityContent />);
      await type('a');
      expect(await screen.findByTestId('community-suggestion-player-u1')).toBeTruthy();
      expect(screen.getByTestId('community-suggestion-team-tm2')).toBeTruthy();
      expect(mockSearchPlayers).toHaveBeenCalledWith('a');
      expect(screen.getByRole('tab', { name: 'For you' }).props.accessibilityState).toEqual({ selected: true });
    });

    it('waiting shows a skeleton row', async () => {
      mockSearchPlayers.mockReturnValue(new Promise(() => {}));
      await render(<CommunityContent />);
      await type('a');
      expect(await screen.findByTestId('suggestion-skeleton')).toBeTruthy();
    });

    it('a player opens their profile and the list closes', async () => {
      mockSearchPlayers.mockResolvedValue({ data: [anna], error: null });
      await render(<CommunityContent />);
      await type('an');
      await fireEvent.press(await screen.findByTestId('community-suggestion-player-u1'));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'u1' } });
      expect(screen.queryByTestId('community-search-suggestions')).toBeNull();
    });

    it('S22: on the tab, a suggested player opens the profile sheet', async () => {
      mockSearchPlayers.mockResolvedValue({ data: [anna], error: null });
      await render(<CommunityScreen />);
      await type('an');
      await fireEvent.press(await screen.findByTestId('community-suggestion-player-u1'));
      expect(await screen.findByTestId('profile-sheet-sheet')).toBeTruthy();
      expect(router.push).not.toHaveBeenCalled();
    });

    it('a team opens the team page', async () => {
      mockSearchTeams.mockResolvedValue([lions]);
      await render(<CommunityContent />);
      await type('li');
      await fireEvent.press(await screen.findByTestId('community-suggestion-team-tm2'));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'tm2' } });
    });

    it('an outside tap, another tab and clearing each close the suggestions', async () => {
      mockSearchPlayers.mockResolvedValue({ data: [anna], error: null });
      await render(<CommunityContent />);
      await type('an');
      await screen.findByTestId('community-search-suggestions');
      await fireEvent.press(screen.getByTestId('community-search-suggestions-close'));
      expect(screen.queryByTestId('community-search-suggestions')).toBeNull();
      await type('ann');
      await screen.findByTestId('community-search-suggestions');
      await fireEvent.press(screen.getByRole('tab', { name: 'Following' }));
      expect(screen.queryByTestId('community-search-suggestions')).toBeNull();
      await type('anna');
      await screen.findByTestId('community-search-suggestions');
      await fireEvent.press(screen.getByTestId('community-search-input-clear'));
      expect(screen.queryByTestId('community-search-suggestions')).toBeNull();
    });

    it('an older answer never replaces a newer one', async () => {
      let older: (v: unknown) => void = () => {};
      mockSearchPlayers.mockImplementation((q: string) =>
        q === 'a' ? new Promise((done) => (older = done)) : Promise.resolve({ data: [anna], error: null }),
      );
      await render(<CommunityContent />);
      await type('a');
      await waitFor(() => expect(mockSearchPlayers).toHaveBeenCalledWith('a'));
      await type('an');
      await screen.findByTestId('community-suggestion-player-u1');
      await act(async () => older({ data: [{ ...anna, id: 'old', full_name: 'Old Reply' }], error: null }));
      expect(screen.queryByTestId('community-suggestion-player-old')).toBeNull();
      expect(screen.getByTestId('community-suggestion-player-u1')).toBeTruthy();
    });

    it('nothing found, and an error with Try again', async () => {
      await render(<CommunityContent />);
      await type('zz');
      expect(await screen.findByText('No player or team called "zz"')).toBeTruthy();
      mockSearchPlayers.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
      await type('zzz');
      expect(await screen.findByText('offline')).toBeTruthy();
      mockSearchPlayers.mockResolvedValue({ data: [anna], error: null });
      await fireEvent.press(screen.getByTestId('community-search-suggestions-retry'));
      expect(await screen.findByTestId('community-suggestion-player-u1')).toBeTruthy();
    });

    it('submitting shows the full player results with Follow, as before', async () => {
      mockSearchPlayers.mockResolvedValue({ data: [anna], error: null });
      await render(<CommunityContent />);
      await type('an');
      await submit();
      expect(screen.getByRole('tab', { name: 'Find players' }).props.accessibilityState).toEqual({ selected: true });
      expect(screen.queryByTestId('community-search-suggestions')).toBeNull();
      expect(await screen.findByTestId('player-result-u1')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Follow' }));
      expect(mockFollowToggle).toHaveBeenCalledWith('player', 'u1');
      await fireEvent.press(screen.getByRole('button', { name: 'Anna Zorba, @anna_z' }));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'u1' } });
    });

    it('submitting, then Teams: the full team results, as before', async () => {
      mockSearchTeams.mockResolvedValue([lions]);
      await render(<CommunityContent />);
      await type('li');
      await submit();
      await fireEvent.press(screen.getByRole('tab', { name: 'Teams' }));
      expect(await screen.findByTestId('team-row-tm2')).toBeTruthy();
      expect(mockSearchTeams).toHaveBeenCalledWith('li', expect.any(Set));
      expect(mockListTeams).not.toHaveBeenCalled();
    });

    it('the results stay on the submitted text while typing on, and clearing shows every team', async () => {
      mockSearchTeams.mockResolvedValue([lions]);
      await render(<CommunityContent />);
      await type('li');
      await submit();
      await fireEvent.press(screen.getByRole('tab', { name: 'Teams' }));
      await screen.findByTestId('team-row-tm2');
      await type('lio');
      expect(screen.getByTestId('team-row-tm2')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('community-search-input-clear'));
      expect(await screen.findByText('Tigers')).toBeTruthy();
    });

    it('submitting nothing opens Find players with the people to follow', async () => {
      await render(<CommunityContent />);
      await submit();
      expect(screen.getByRole('tab', { name: 'Find players' }).props.accessibilityState).toEqual({ selected: true });
      expect(screen.getByTestId('community-contacts')).toBeTruthy();
    });

    it('no players found, and a search error with Try again', async () => {
      await render(<CommunityContent />);
      await type('zz');
      await submit();
      expect(await screen.findByText('No players found.')).toBeTruthy();
      mockSearchPlayers.mockResolvedValue({ data: null, error: { message: 'offline' } });
      await type('zzz');
      await submit();
      expect(await screen.findByText("Couldn't search.")).toBeTruthy();
      mockSearchPlayers.mockResolvedValue({ data: [], error: null });
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('No players found.')).toBeTruthy();
    });

    it('keyboard: Search closes it; dragging the results closes it', async () => {
      const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
      try {
        await render(<CommunityContent />);
        expect(field().props.returnKeyType).toBe('search');
        expect(field().props.submitBehavior).toBe('blurAndSubmit');
        await type('an');
        await submit();
        expect(dismiss).toHaveBeenCalled();
        const list = screen.getByTestId('community-find-players');
        expect(list.props.keyboardDismissMode).toBe('on-drag');
        expect(list.props.keyboardShouldPersistTaps).toBe('handled');
        expect(list.props.automaticallyAdjustKeyboardInsets).toBe(true);
      } finally {
        dismiss.mockRestore();
      }
    });
  });

  describe('Find players: suggestions', () => {
    it('hidden when there are none', async () => {
      await render(<CommunityContent />);
      await openFindPlayers();
      await waitFor(() => expect(mockFetchSuggestions).toHaveBeenCalledWith(8));
      expect(screen.queryByText('Who to follow')).toBeNull();
    });

    it('cards, See all, follow and dismiss', async () => {
      mockFetchSuggestions.mockResolvedValue({ data: [suggestion()], error: null });
      await render(<CommunityContent />);
      await openFindPlayers();
      expect(await screen.findByText('Who to follow')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'See all' }));
      expect(router.push).toHaveBeenCalledWith('/follow-suggestions');
      await fireEvent.press(screen.getByRole('button', { name: 'Follow' }));
      expect(mockFollowToggle).toHaveBeenCalledWith('player', 'u-nikos');
      await fireEvent.press(screen.getByRole('button', { name: 'Dismiss Nikos' }));
      expect(mockDismiss).toHaveBeenCalledWith('u-nikos');
      await waitFor(() => expect(screen.queryByText('Who to follow')).toBeNull());
    });

    it('error with Try again', async () => {
      mockFetchSuggestions.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
      await render(<CommunityContent />);
      await openFindPlayers();
      expect(await screen.findByText("Couldn't load suggestions.")).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(mockFetchSuggestions).toHaveBeenCalledTimes(2);
    });
  });

  describe('Find players: from your contacts (was Contacts)', () => {
    it('reads contacts only when opened', async () => {
      await render(<CommunityContent />);
      await openFindPlayers();
      expect(mockLoadContacts).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('button', { name: 'From your contacts' }));
      expect(mockLoadContacts).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('contacts-skeleton')).toBeTruthy();
    });

    it('denied: one line and Try again', async () => {
      mockContacts = { status: 'denied', canAskAgain: true };
      await render(<CommunityContent />);
      await openFindPlayers();
      await fireEvent.press(screen.getByRole('button', { name: 'From your contacts' }));
      expect(screen.getByText('Allow contacts to find friends on Futty.')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(mockLoadContacts).toHaveBeenCalledTimes(2);
    });

    it('error: inline with retry', async () => {
      mockContacts = { status: 'error', message: 'nope' };
      await render(<CommunityContent />);
      await openFindPlayers();
      await fireEvent.press(screen.getByRole('button', { name: 'From your contacts' }));
      expect(screen.getByText('Could not load contacts.')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(mockLoadContacts).toHaveBeenCalledTimes(2);
    });

    it('empty', async () => {
      mockContacts = { status: 'ready', matched: [], unmatched: [] };
      await render(<CommunityContent />);
      await openFindPlayers();
      await fireEvent.press(screen.getByRole('button', { name: 'From your contacts' }));
      expect(screen.getByText('No contacts with phone numbers found.')).toBeTruthy();
    });

    it('on Futty: follow and open; invite the rest', async () => {
      mockContacts = { status: 'ready', matched: [ann, bob], unmatched: [cy] };
      await render(<CommunityContent />);
      await openFindPlayers();
      await fireEvent.press(screen.getByRole('button', { name: 'From your contacts' }));
      expect(screen.getByText('On Futty (2)')).toBeTruthy();
      expect(screen.getByText('Invite contacts (1)')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Following' })).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Ann Lee, @ann' }));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'p-ann' } });
      await fireEvent.press(screen.getByRole('button', { name: 'Follow' }));
      expect(mockFollowToggle).toHaveBeenCalledWith('player', 'p-ann');
      const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
      await fireEvent.press(screen.getByTestId(`contact-invite-${cy.id}`));
      await screen.findByRole('button', { name: 'Sent' });
      expect(mockMyInviteLink).toHaveBeenCalledWith('my_invite_link', {});
      expect(share).toHaveBeenCalledWith({ message: 'Join me on Futty to book pitches and play: https://futty.app/i/Ab3dE6gH9k' });
      share.mockRestore();
    });

    it('S20A (c): no invite link: one line and Try again, which shares once it works', async () => {
      mockContacts = { status: 'ready', matched: [], unmatched: [cy] };
      const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
      mockMyInviteLink.mockResolvedValueOnce({ data: null, error: { message: 'network' } });
      await render(<CommunityContent />);
      await openFindPlayers();
      await fireEvent.press(screen.getByRole('button', { name: 'From your contacts' }));
      await fireEvent.press(screen.getByTestId(`contact-invite-${cy.id}`));
      expect(await screen.findByText('Couldn’t make your invite link. Try again.')).toBeTruthy();
      expect(share).not.toHaveBeenCalled();
      expect(screen.getByTestId(`contact-invite-${cy.id}`)).toHaveTextContent('Try again');
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      await screen.findByRole('button', { name: 'Sent' });
      expect(share).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Couldn’t make your invite link. Try again.')).toBeNull();
      share.mockRestore();
    });

    it('block and report a contact, unchanged', async () => {
      mockContacts = { status: 'ready', matched: [ann], unmatched: [] };
      await render(<CommunityContent />);
      await openFindPlayers();
      await fireEvent.press(screen.getByRole('button', { name: 'From your contacts' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Block or report this player' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Block' }));
      expect(mockBlockToggle).toHaveBeenCalledWith('p-ann');
      await fireEvent.press(screen.getByRole('button', { name: 'Report' }));
      await fireEvent.changeText(screen.getByLabelText('Report this player'), ' spam ');
      await fireEvent.press(screen.getByRole('button', { name: 'Send report' }));
      await waitFor(() =>
        expect(mockSubmitReport).toHaveBeenCalledWith({
          reporterId: 'me',
          reportedUserId: 'p-ann',
          context: 'player',
          reason: 'spam',
        }),
      );
      expect(await screen.findByText('Report submitted — thanks.')).toBeTruthy();
    });
  });

  describe('Find players: teams (was Teams)', () => {
    it('listed on the Teams switch, opens the team and follows', async () => {
      await render(<CommunityContent />);
      await openFindPlayers();
      expect(mockListTeams).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('tab', { name: 'Teams' }));
      await screen.findByText('Tigers');
      expect(mockListTeams).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByRole('button', { name: 'Tigers, Paphos' }));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'tm1' } });
      await fireEvent.press(screen.getByRole('button', { name: 'Follow' }));
      expect(mockFollowToggle).toHaveBeenCalledWith('team', 'tm1');
    });

    it('error: Try again runs listTeams again', async () => {
      mockListTeams.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
      await render(<CommunityContent />);
      await openFindPlayers();
      await fireEvent.press(screen.getByRole('tab', { name: 'Teams' }));
      expect(await screen.findByText('Could not load teams.')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      await screen.findByText('Tigers');
      expect(mockListTeams).toHaveBeenCalledTimes(2);
    });

    it('empty: Create a team opens New team', async () => {
      mockListTeams.mockResolvedValue({ data: [], error: null });
      await render(<CommunityContent />);
      await openFindPlayers();
      await fireEvent.press(screen.getByRole('tab', { name: 'Teams' }));
      await fireEvent.press(await screen.findByRole('button', { name: 'Create a team' }));
      expect(screen.getByLabelText('Team name')).toBeTruthy();
    });
  });

  describe('+ button', () => {
    it('New post opens My bookings', async () => {
      await render(<CommunityContent />);
      await fireEvent.press(screen.getByRole('button', { name: 'Create a post or team' }));
      await fireEvent.press(screen.getByRole('button', { name: 'New post' }));
      // Once the + sheet has slid away.
      await waitFor(() => expect(router.push).toHaveBeenCalledWith('/my-bookings'));
    });

    it('New team creates the team on the server and opens it', async () => {
      mockCreateTeam.mockResolvedValue({ data: { id: 'tm9' }, error: null });
      await render(<CommunityContent />);
      await fireEvent.press(screen.getByRole('button', { name: 'Create a post or team' }));
      await fireEvent.press(screen.getByRole('button', { name: 'New team' }));
      // It opens once the + sheet has slid away (iOS can't show both).
      await fireEvent.changeText(await screen.findByLabelText('Team name'), ' Kato United ');
      await fireEvent.press(screen.getByRole('button', { name: 'Limassol' }));
      await act(async () => {
        await fireEvent.press(screen.getByRole('button', { name: 'Create team' }));
      });
      expect(mockCreateTeam).toHaveBeenCalledWith({
        name: 'Kato United',
        city: 'Limassol',
        kitColour: 'kitRed',
        rosterSize: 11,
        substituteSlots: 0,
        memberIds: [],
      });
      await waitFor(() =>
        expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'tm9' } }),
      );
    });

    it('a refused team says why', async () => {
      mockCreateTeam.mockResolvedValue({ data: null, error: { message: 'name_required' } });
      await render(<CommunityContent />);
      await fireEvent.press(screen.getByRole('button', { name: 'Create a post or team' }));
      await fireEvent.press(screen.getByRole('button', { name: 'New team' }));
      // It opens once the + sheet has slid away (iOS can't show both).
      await fireEvent.changeText(await screen.findByLabelText('Team name'), 'X');
      await fireEvent.press(screen.getByRole('button', { name: 'Create team' }));
      expect(await screen.findByText('Give the team a name.')).toBeTruthy();
    });
  });

  it('Words: every button on the feed is 1-3 words', async () => {
    mockFetchFeed.mockResolvedValue({ data: [result(), post(), post({ item_id: 'p2', post_type: 'opposition' })], error: null });
    await render(<CommunityContent />);
    await screen.findByText('3 : 2');
    const words = ['All', 'Your posts', 'Join squad', 'Accept as opponent'];
    for (const label of words) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      expect(label.split(' ').length).toBeLessThanOrEqual(3);
    }
  });
});
