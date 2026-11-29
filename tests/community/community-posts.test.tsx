import './mocks';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { CommunityContent } from '@/app/(tabs)/community';
import type { FeedItem, PostFeedItem } from '@/lib/community';
import { markBlocked, refreshPostsEnabled, resetHiddenForTesting, resetPostsEnabledForTesting } from '@/lib/posts/use-posts';

import { testIdsInOrder } from '../ads/test-ids';
import { post as squadPost, result } from './fixtures';

jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());

const mockFetchFeed = jest.fn();
const mockPostsEnabled = jest.fn();
const mockAdSettings = jest.fn();

jest.mock('@/lib/community', () => ({
  ...jest.requireActual('@/lib/community'),
  fetchFeed: (...a: unknown[]) => mockFetchFeed(...a),
  fetchFollowSuggestions: async () => ({ data: [], error: null }),
  listTeams: async () => ({ data: [], error: null }),
}));
jest.mock('@/lib/posts/posts', () => ({
  ...jest.requireActual('@/lib/posts/posts'),
  fetchPostsEnabled: () => mockPostsEnabled(),
  toggleLike: jest.fn(),
}));
jest.mock('@/lib/ads', () => ({ getAdSettings: () => mockAdSettings() }));
jest.mock('@/lib/posts/photos', () => ({ signedPhotoUrls: async () => [] }));
jest.mock('@/lib/use-messages', () => ({ useUnreadMessages: () => 0 }));
jest.mock('@/lib/use-friends', () => ({
  useFriendRequestCount: () => 0,
  useFriends: () => ({ state: { status: 'ready', rows: [] }, reload: jest.fn() }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-follows', () => ({
  useFollows: () => ({ status: 'ready', isFollowing: () => false, toggle: jest.fn(), reload: jest.fn() }),
}));
jest.mock('@/lib/moderation', () => ({ reportContent: jest.fn(), submitReport: jest.fn(), blockUser: jest.fn() }));

function userPost(id: string, over: Partial<PostFeedItem> = {}): PostFeedItem {
  return {
    kind: 'post',
    item_id: id,
    sort_at: new Date(Date.now() - 3_600_000).toISOString(),
    actor_kind: 'player',
    actor_id: `author-${id}`,
    actor_name: `Author ${id}`,
    mine: false,
    post_body: `Body ${id}`,
    post_audience: 'everyone',
    photo_count: 0,
    shared_match_id: null,
    like_count: 0,
    comment_count: 0,
    liked: false,
    ...over,
  } as PostFeedItem;
}

async function show(postsOn: boolean, items: FeedItem[] = []) {
  mockPostsEnabled.mockResolvedValue(postsOn);
  mockFetchFeed.mockResolvedValue({ data: items, error: null });
  await render(<CommunityContent />);
  await waitFor(() => expect(mockPostsEnabled).toHaveBeenCalled());
  await act(() => refreshPostsEnabled());
}

beforeEach(() => {
  jest.clearAllMocks();
  resetPostsEnabledForTesting();
  resetHiddenForTesting();
  mockAdSettings.mockResolvedValue({ adsAllowed: true, underAge: false });
});

describe('posts switched off (the server says so)', () => {
  it('For you is exactly as before: All and Your posts, no My city', async () => {
    await show(false, [squadPost(), result()]);
    expect(screen.getByTestId('community-chip-all')).toBeTruthy();
    expect(screen.getByTestId('community-chip-your-posts')).toBeTruthy();
    expect(screen.queryByTestId('community-chip-my-city')).toBeNull();
    expect(await screen.findByTestId('feed-post-p1')).toBeTruthy();
    expect(screen.getByTestId('feed-result-m1')).toBeTruthy();
  });

  it('no likes or comments UI anywhere', async () => {
    await show(false, [squadPost(), result()]);
    await screen.findByTestId('feed-post-p1');
    expect(screen.queryByText(/^Like /)).toBeNull();
    expect(screen.queryByText(/^Comment /)).toBeNull();
  });

  it('New post opens My bookings, and there is no composer path or Squad post row', async () => {
    await show(false);
    await fireEvent.press(screen.getByTestId('community-fab'));
    expect(screen.queryByTestId('community-new-squad-post')).toBeNull();
    await fireEvent.press(screen.getByTestId('community-new-post'));
    // Once the + sheet has slid away.
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/my-bookings'));
    expect(router.push).not.toHaveBeenCalledWith('/post/new');
  });

  it('the empty feed\'s Create post opens My bookings', async () => {
    await show(false);
    await fireEvent.press(await screen.findByRole('button', { name: 'Create post' }));
    expect(router.push).toHaveBeenCalledWith('/my-bookings');
  });
});

describe('posts switched on', () => {
  it('For you: All, My city, Your posts', async () => {
    await show(true);
    expect(await screen.findByTestId('community-chip-my-city')).toBeTruthy();
    expect(screen.getByText('My city')).toBeTruthy();
  });

  it('My city loads the server\'s city scope', async () => {
    await show(true);
    await fireEvent.press(await screen.findByTestId('community-chip-my-city'));
    expect(await screen.findByTestId('community-feed-city')).toBeTruthy();
    expect(mockFetchFeed).toHaveBeenCalledWith('city');
  });

  it('Following is still the Following tab', async () => {
    await show(true);
    await fireEvent.press(screen.getByRole('tab', { name: 'Following' }));
    await waitFor(() => expect(mockFetchFeed).toHaveBeenCalledWith('following'));
  });

  it('New post opens the composer; Squad post keeps My bookings', async () => {
    await show(true);
    await fireEvent.press(screen.getByTestId('community-fab'));
    await fireEvent.press(screen.getByTestId('community-new-post'));
    // Each once the + sheet has slid away.
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/post/new'));
    await fireEvent.press(screen.getByTestId('community-fab'));
    await fireEvent.press(await screen.findByTestId('community-new-squad-post'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/my-bookings'));
  });

  it('players\' posts sit among S7\'s squad posts and results', async () => {
    await show(true, [userPost('u1'), squadPost(), result()]);
    expect(await screen.findByTestId('feed-user-post-u1')).toBeTruthy();
    expect(screen.getByText('Body u1')).toBeTruthy();
    expect(screen.getByTestId('feed-post-p1')).toBeTruthy();
    expect(screen.getByTestId('feed-result-m1')).toBeTruthy();
  });

  it('switching off on the server hides My city again', async () => {
    await show(true);
    await fireEvent.press(await screen.findByTestId('community-chip-my-city'));
    mockPostsEnabled.mockResolvedValue(false);
    await act(() => refreshPostsEnabled());
    expect(screen.queryByTestId('community-chip-my-city')).toBeNull();
    expect(await screen.findByTestId('community-feed-for-you')).toBeTruthy();
  });
});

describe('after a block', () => {
  it('the blocked player\'s posts leave the feed at once, and the feed reloads', async () => {
    await show(true, [userPost('u1'), userPost('u2')]);
    expect(await screen.findByTestId('feed-user-post-u1')).toBeTruthy();
    const calls = mockFetchFeed.mock.calls.length;
    await act(async () => markBlocked('author-u1'));
    expect(screen.queryByTestId('feed-user-post-u1')).toBeNull();
    expect(screen.getByTestId('feed-user-post-u2')).toBeTruthy();
    await waitFor(() => expect(mockFetchFeed.mock.calls.length).toBeGreaterThan(calls));
  });
});

describe('ads (G4: never between under-18s\' posts)', () => {
  const eight = Array.from({ length: 9 }, (_, i) => userPost(`u${i}`));

  it('an adult: the banner after every 8 items', async () => {
    await show(true, eight);
    await screen.findByTestId('feed-user-post-u0');
    await waitFor(() => expect(mockAdSettings).toHaveBeenCalled());
    expect(testIdsInOrder()).toContain('community-feed-ad-8');
  });

  it('under 18 (my_ad_settings): no banner next to a post', async () => {
    mockAdSettings.mockResolvedValue({ adsAllowed: true, underAge: true });
    await show(true, eight);
    await screen.findByTestId('feed-user-post-u0');
    await waitFor(() => expect(mockAdSettings).toHaveBeenCalled());
    expect(testIdsInOrder()).not.toContain('community-feed-ad-8');
  });

  it('under 18: S7\'s own content still carries its banner', async () => {
    mockAdSettings.mockResolvedValue({ adsAllowed: true, underAge: true });
    const s7 = Array.from({ length: 9 }, (_, i) => squadPost({ item_id: `s${i}` }));
    await show(true, s7);
    await screen.findByTestId('feed-post-s0');
    await waitFor(() => expect(mockAdSettings).toHaveBeenCalled());
    expect(testIdsInOrder()).toContain('community-feed-ad-8');
  });

  it('unknown age counts as under 18', async () => {
    mockAdSettings.mockResolvedValue(null);
    await show(true, eight);
    await screen.findByTestId('feed-user-post-u0');
    await waitFor(() => expect(mockAdSettings).toHaveBeenCalled());
    expect(testIdsInOrder()).not.toContain('community-feed-ad-8');
  });
});
