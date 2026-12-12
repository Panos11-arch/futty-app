// Reload when the connection comes back (12 December): a feed that couldn't
// load loads again by itself; a feed in view refreshes in place, keeping
// its posts; a feed out of view with its posts stays as it is.
import { render, screen } from '@testing-library/react-native';

import { withTheme } from '@/components/ui/test-utils';

import { FeedList } from './feed-list';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ads/ad-banner', () => ({ AdBanner: () => null }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/posts/use-posts', () => ({
  useHiddenContent: () => ({ version: 0, blockedIds: new Set(), goneIds: new Set() }),
  useUnderAgeViewer: () => false,
}));

let mockReconnects = 0;
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ reconnects: mockReconnects }) }));
let mockFocused = true;
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useIsFocused: () => mockFocused }));

let mockFeed: Record<string, unknown> = { status: 'error', message: 'offline', items: [] };
const mockFeedReload = jest.fn();
const mockFeedRefresh = jest.fn();
jest.mock('@/lib/use-community-feed', () => ({
  useCommunityFeed: () => ({ ...mockFeed, refreshing: false, reload: mockFeedReload, refresh: mockFeedRefresh }),
}));

const empty = { message: 'Nothing yet', action: { label: 'Post', onPress: jest.fn() } };
const list = () => withTheme(<FeedList scope="for_you" testID="feed" empty={empty} />);

beforeEach(() => {
  mockReconnects = 0;
  mockFocused = true;
  mockFeed = { status: 'error', message: 'offline', items: [] };
  mockFeedReload.mockClear();
  mockFeedRefresh.mockClear();
});

it('an error loads again by itself, even out of view', async () => {
  mockFocused = false;
  const view = await render(list());
  expect(screen.getByText('Try again')).toBeTruthy();
  mockReconnects = 1;
  await view.rerender(list());
  expect(mockFeedReload).toHaveBeenCalledTimes(1);
  expect(mockFeedRefresh).not.toHaveBeenCalled();
});

it('a feed in view refreshes in place; out of view it stays', async () => {
  mockFeed = { status: 'ready', items: [], hasMore: false, loadingMore: false };
  const view = await render(list());
  mockReconnects = 1;
  await view.rerender(list());
  expect(mockFeedRefresh).toHaveBeenCalledTimes(1);
  expect(mockFeedReload).not.toHaveBeenCalled();
  mockFocused = false;
  await view.rerender(list());
  mockReconnects = 2;
  await view.rerender(list());
  expect(mockFeedRefresh).toHaveBeenCalledTimes(1);
});
