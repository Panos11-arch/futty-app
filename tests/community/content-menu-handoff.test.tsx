// iOS can't present a sheet while another sheet's Modal is still up, so the
// "..." menu opens the report sheet only once it has gone (onDismissed).
// Same launch blocker as Tina's photo button (1.0.0 (14)).
import './mocks';

import { fireEvent, render, screen } from '@testing-library/react-native';

import { PostCard } from '@/components/community/post-card';
import type { PostFeedItem } from '@/lib/community';

jest.mock('@/components/ui/sheet', () => jest.requireActual('../sheet-stub').sheetStub());
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/posts/posts', () => ({
  ...jest.requireActual('@/lib/posts/posts'),
  fetchPostLikers: jest.fn(async () => ({ data: [], error: null })),
  toggleLike: jest.fn(),
  deletePost: jest.fn(),
}));
jest.mock('@/lib/posts/photos', () => ({ signedPhotoUrls: jest.fn(async () => []) }));
jest.mock('@/lib/match/page-api', () => ({ getMatchPage: jest.fn() }));
jest.mock('@/components/community/result-share', () => ({ ResultShare: () => null }));
jest.mock('@/lib/moderation', () => ({ reportContent: jest.fn(), submitReport: jest.fn(), blockUser: jest.fn() }));
jest.mock('@/lib/posts/use-posts', () => ({ markBlocked: jest.fn(), markPostGone: jest.fn() }));

const item = {
  kind: 'post',
  item_id: 'p1',
  sort_at: new Date().toISOString(),
  actor_kind: 'player',
  actor_id: 'u-anna',
  actor_name: 'Anna',
  mine: false,
  post_body: 'Great game tonight',
  post_audience: 'everyone',
  photo_count: 0,
  shared_match_id: null,
  like_count: 0,
  comment_count: 0,
  liked: false,
} as PostFeedItem;

it('Report: the report sheet opens only once the menu has gone', async () => {
  await render(<PostCard item={item} />);
  await fireEvent.press(screen.getByTestId('post-menu-p1'));
  await fireEvent.press(screen.getByTestId('post-menu-p1-report'));
  expect(screen.queryByTestId('sheet-open:This post')).toBeNull();
  expect(screen.queryByTestId('report-sheet-submit')).toBeNull();
  await fireEvent.press(screen.getByTestId('sheet-dismissed:This post'));
  expect(screen.getByTestId('report-sheet-submit')).toBeTruthy();
});

it('closing the menu opens nothing', async () => {
  await render(<PostCard item={item} />);
  await fireEvent.press(screen.getByTestId('post-menu-p1'));
  await fireEvent.press(screen.getByTestId('sheet-close:This post'));
  await fireEvent.press(screen.getByTestId('sheet-dismissed:This post'));
  expect(screen.queryByTestId('report-sheet-submit')).toBeNull();
});
