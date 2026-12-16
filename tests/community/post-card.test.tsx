import './mocks';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { ContentMenu } from '@/components/community/content-menu';
import { PostCard } from '@/components/community/post-card';
import type { PostFeedItem } from '@/lib/community';
import { haptic } from '@/lib/haptics';

const mockToggleLike = jest.fn();
const mockDeletePost = jest.fn();
const mockSigned = jest.fn();
const mockMatchPage = jest.fn();
const mockReport = jest.fn();
const mockSubmitReport = jest.fn();
const mockBlock = jest.fn();
const mockMarkBlocked = jest.fn();
const mockMarkGone = jest.fn();

jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
const mockLikers = jest.fn();
jest.mock('@/lib/posts/posts', () => ({
  ...jest.requireActual('@/lib/posts/posts'),
  fetchPostLikers: (...a: unknown[]) => mockLikers(...a),
  toggleLike: (...a: unknown[]) => mockToggleLike(...a),
  deletePost: (...a: unknown[]) => mockDeletePost(...a),
}));
jest.mock('@/lib/posts/photos', () => ({ signedPhotoUrls: (...a: unknown[]) => mockSigned(...a) }));
jest.mock('@/lib/match/page-api', () => ({ getMatchPage: (...a: unknown[]) => mockMatchPage(...a) }));
jest.mock('@/components/community/result-share', () => ({ ResultShare: () => null }));
jest.mock('@/lib/moderation', () => ({
  reportContent: (...a: unknown[]) => mockReport(...a),
  submitReport: (...a: unknown[]) => mockSubmitReport(...a),
  blockUser: (...a: unknown[]) => mockBlock(...a),
}));
jest.mock('@/lib/posts/use-posts', () => ({
  markBlocked: (id: string) => mockMarkBlocked(id),
  markPostGone: (id: string) => mockMarkGone(id),
}));

function post(over: Partial<PostFeedItem> = {}): PostFeedItem {
  return {
    kind: 'post',
    item_id: 'p1',
    sort_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    actor_kind: 'player',
    actor_id: 'u-anna',
    actor_name: 'Anna',
    mine: false,
    post_body: 'Great game tonight',
    post_audience: 'everyone',
    photo_count: 0,
    shared_match_id: null,
    like_count: 4,
    comment_count: 2,
    liked: false,
    ...over,
  } as PostFeedItem;
}

/** Presses the given button of the last Alert. */
function alertButton(text: string) {
  const buttons = (jest.mocked(Alert.alert).mock.calls.at(-1)?.[2] ?? []) as { text: string; onPress?: () => void }[];
  return buttons.find((b) => b.text === text);
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockSigned.mockImplementation(async (paths: string[]) => paths.map((p) => `https://signed/${p}`));
  mockReport.mockResolvedValue({ error: null });
  mockSubmitReport.mockResolvedValue({ error: null });
  mockBlock.mockResolvedValue({ error: null });
  mockDeletePost.mockResolvedValue({ error: null });
});

describe('PostCard', () => {
  it('who, who can see it, when, the text, Like and Comment', async () => {
    await render(<PostCard item={post()} />);
    expect(screen.getByText('Anna')).toBeTruthy();
    expect(screen.getByText('Everyone · 2 h')).toBeTruthy();
    expect(screen.getByText('Great game tonight')).toBeTruthy();
    expect(screen.getByText('Like')).toBeTruthy();
    expect(screen.getByTestId('post-like-count-p1')).toHaveTextContent('4');
    expect(screen.getByText('Comment 2')).toBeTruthy();
  });

  it('the name opens their profile', async () => {
    await render(<PostCard item={post()} />);
    await fireEvent.press(screen.getByTestId('feed-actor-p1'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'u-anna' } });
  });

  // S22: Like toggles only; the count is its own button and opens who liked it.
  describe('S22: likers', () => {
    beforeEach(() => {
      mockLikers.mockReset().mockResolvedValue({ data: [{ profile_id: 'u-bea', name: 'Bea' }], error: null });
      mockToggleLike.mockReset().mockResolvedValue({ data: { liked: true, likeCount: 5 }, error: null });
    });

    it('tapping Like toggles the like and never opens the likers', async () => {
      await render(<PostCard item={post()} />);
      await fireEvent.press(screen.getByTestId('post-like-p1'));
      expect(mockToggleLike).toHaveBeenCalledWith('p1');
      expect(mockLikers).not.toHaveBeenCalled();
      expect(screen.queryByText('Likes')).toBeNull();
    });

    it('the count is a 44pt button labelled for VoiceOver and opens the likers sheet', async () => {
      await render(<PostCard item={post({ like_count: 24 })} />);
      const count = screen.getByRole('button', { name: '24 likes. Show who liked' });
      expect(count.props.testID).toBe('post-like-count-p1');
      const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
      expect(flatStyle(count).minHeight).toBeGreaterThanOrEqual(44);
      expect(flatStyle(count).minWidth).toBeGreaterThanOrEqual(44);
      await fireEvent.press(count);
      expect(mockToggleLike).not.toHaveBeenCalled();
      expect(mockLikers).toHaveBeenCalledWith('p1');
      expect(await screen.findByTestId('likers-row-u-bea')).toBeTruthy();
    });

    it('one like reads "1 like"', async () => {
      await render(<PostCard item={post({ like_count: 1 })} />);
      expect(screen.getByRole('button', { name: '1 like. Show who liked' })).toBeTruthy();
    });

    it('no likes: no count', async () => {
      await render(<PostCard item={post({ like_count: 0 })} />);
      expect(screen.queryByTestId('post-like-count-p1')).toBeNull();
      expect(screen.getByText('Like')).toBeTruthy();
    });
  });

  it('the text and Comment open the post', async () => {
    await render(<PostCard item={post()} />);
    await fireEvent.press(screen.getByTestId('post-open-p1'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/post/[id]', params: { id: 'p1' } });
    await fireEvent.press(screen.getByTestId('post-comment-p1'));
    expect(router.push).toHaveBeenCalledTimes(2);
  });

  // Android bug hunt 12 Dec (bug 20): a tap on a post opened the poster's
  // profile. The text and the photos (one target) open the post; only the
  // name line opens the profile.
  it('a photo-only post: the photos open the post', async () => {
    await render(<PostCard item={post({ post_body: null, photo_count: 1 })} />);
    await fireEvent.press(screen.getByTestId('post-open-p1'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/post/[id]', params: { id: 'p1' } });
    expect(screen.getByTestId('post-open-p1').props.accessibilityRole).toBe('button');
  });

  it('like, then tap again to undo', async () => {
    mockToggleLike.mockResolvedValueOnce({ data: { liked: true, likeCount: 5 }, error: null });
    await render(<PostCard item={post()} />);
    await fireEvent.press(screen.getByTestId('post-like-p1'));
    expect(screen.getByText('Liked')).toBeTruthy();
    expect(screen.getByTestId('post-like-count-p1')).toHaveTextContent('5');
    expect(screen.getByTestId('post-like-p1').props.accessibilityState).toMatchObject({ selected: true });
    expect(haptic.tap).toHaveBeenCalled();
    mockToggleLike.mockResolvedValueOnce({ data: { liked: false, likeCount: 4 }, error: null });
    await fireEvent.press(screen.getByTestId('post-like-p1'));
    expect(screen.getByTestId('post-like-count-p1')).toHaveTextContent('4');
  });

  it('a refused like rolls back and says why', async () => {
    mockToggleLike.mockResolvedValue({ data: null, error: 'Your account is suspended. See your notifications.' });
    await render(<PostCard item={post()} />);
    await fireEvent.press(screen.getByTestId('post-like-p1'));
    expect(screen.getByTestId('post-like-count-p1')).toHaveTextContent('4');
    expect(screen.getByText('Your account is suspended. See your notifications.')).toBeTruthy();
  });

  it('photos come only through signed links', async () => {
    await render(<PostCard item={post({ photo_count: 2 })} />);
    await waitFor(() => expect(screen.getByTestId('post-photos-p1-1')).toBeTruthy());
    expect(mockSigned).toHaveBeenCalledWith(['posts/p1/0.jpg', 'posts/p1/1.jpg']);
    expect([screen.getByTestId('post-photos-p1-0').props.source].flat()).toEqual([{ uri: 'https://signed/posts/p1/0.jpg' }]);
  });

  it('a photo the server won\'t sign isn\'t shown', async () => {
    mockSigned.mockResolvedValue([null]);
    await render(<PostCard item={post({ photo_count: 1 })} />);
    await waitFor(() => expect(mockSigned).toHaveBeenCalled());
    expect(screen.queryByTestId('post-photos-p1-0')).toBeNull();
  });

  it('a shared result shows the score and opens the match', async () => {
    mockMatchPage.mockResolvedValue({
      page: {
        forfeit: null,
        sides: [
          { side: 'a', label: 'Kato', teamId: null, score: 3 },
          { side: 'b', label: 'Lions', teamId: null, score: 2 },
        ],
      },
      error: null,
    });
    await render(<PostCard item={post({ shared_match_id: 'm1' })} />);
    expect(await screen.findByText('3 : 2')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('post-result-p1'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/match/[id]', params: { id: 'm1' } });
  });

  it('a shared result that can\'t load leaves the post', async () => {
    mockMatchPage.mockResolvedValue({ page: null, error: null });
    await render(<PostCard item={post({ shared_match_id: 'm1' })} />);
    await waitFor(() => expect(mockMatchPage).toHaveBeenCalled());
    expect(screen.queryByTestId('post-result-p1')).toBeNull();
    expect(screen.getByText('Great game tonight')).toBeTruthy();
  });
});

describe('the "..." menu on someone else\'s post', () => {
  it('Report: pick a reason, Send report', async () => {
    await render(<PostCard item={post()} />);
    await fireEvent.press(screen.getByTestId('post-menu-p1'));
    expect(screen.queryByTestId('post-menu-p1-delete')).toBeNull();
    await fireEvent.press(screen.getByTestId('post-menu-p1-report'));
    // The report sheet opens once the menu has gone (iOS).
    await screen.findByTestId('report-sheet-submit');
    expect(screen.getByTestId('report-sheet-submit')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('report-reason-spam'));
    await fireEvent.press(screen.getByTestId('report-sheet-submit'));
    expect(mockReport).toHaveBeenCalledWith('me', 'post', 'p1', 'Spam');
    expect(haptic.success).toHaveBeenCalled();
  });

  it('a refused report says why and keeps the sheet', async () => {
    mockReport.mockResolvedValue({ error: { message: 'not_found' } });
    await render(<PostCard item={post()} />);
    await fireEvent.press(screen.getByTestId('post-menu-p1'));
    await fireEvent.press(screen.getByTestId('post-menu-p1-report'));
    await screen.findByTestId('report-sheet-submit');
    await fireEvent.press(screen.getByTestId('report-reason-hate'));
    await fireEvent.press(screen.getByTestId('report-sheet-submit'));
    expect(screen.getByTestId('report-sheet-error')).toHaveTextContent("This post isn't available.");
  });

  it('the report sheet opens Child safety', async () => {
    await render(<PostCard item={post()} />);
    await fireEvent.press(screen.getByTestId('post-menu-p1'));
    await fireEvent.press(screen.getByTestId('post-menu-p1-report'));
    await screen.findByTestId('report-sheet-submit');
    await fireEvent.press(screen.getByTestId('report-sheet-child-safety'));
    expect(router.push).toHaveBeenCalledWith('/account/child-safety');
  });

  it('Block asks first, then both disappear everywhere', async () => {
    await render(<PostCard item={post()} />);
    await fireEvent.press(screen.getByTestId('post-menu-p1'));
    await fireEvent.press(screen.getByTestId('post-menu-p1-block'));
    expect(Alert.alert).toHaveBeenCalledWith('Block Anna?', undefined, expect.any(Array));
    expect(mockBlock).not.toHaveBeenCalled();
    await act(async () => alertButton('Block')?.onPress?.());
    expect(mockBlock).toHaveBeenCalledWith('me', 'u-anna');
    expect(mockMarkBlocked).toHaveBeenCalledWith('u-anna');
  });

  it('Block, then Cancel: nothing', async () => {
    await render(<PostCard item={post()} />);
    await fireEvent.press(screen.getByTestId('post-menu-p1'));
    await fireEvent.press(screen.getByTestId('post-menu-p1-block'));
    expect(alertButton('Cancel')?.onPress).toBeUndefined();
    expect(mockBlock).not.toHaveBeenCalled();
  });

  it('a failed block says so', async () => {
    mockBlock.mockResolvedValue({ error: { message: 'x', code: '500' } });
    await render(<PostCard item={post()} />);
    await fireEvent.press(screen.getByTestId('post-menu-p1'));
    await fireEvent.press(screen.getByTestId('post-menu-p1-block'));
    await act(async () => alertButton('Block')?.onPress?.());
    expect(screen.getByText("Couldn't block. Try again.")).toBeTruthy();
    expect(mockMarkBlocked).not.toHaveBeenCalled();
  });
});

describe('deleting my own post', () => {
  it('asks "Delete this post?" with Delete and Cancel', async () => {
    await render(<PostCard item={post({ mine: true })} />);
    await fireEvent.press(screen.getByTestId('post-menu-p1'));
    expect(screen.queryByTestId('post-menu-p1-report')).toBeNull();
    expect(screen.queryByTestId('post-menu-p1-block')).toBeNull();
    await fireEvent.press(screen.getByTestId('post-menu-p1-delete'));
    const [title, message, buttons] = jest.mocked(Alert.alert).mock.calls[0];
    expect(title).toBe('Delete this post?');
    expect(message).toBeUndefined();
    expect((buttons as { text: string }[]).map((b) => b.text)).toEqual(['Cancel', 'Delete']);
    expect(mockDeletePost).not.toHaveBeenCalled();
  });

  it('Cancel keeps it', async () => {
    await render(<PostCard item={post({ mine: true })} />);
    await fireEvent.press(screen.getByTestId('post-menu-p1'));
    await fireEvent.press(screen.getByTestId('post-menu-p1-delete'));
    alertButton('Cancel')?.onPress?.();
    expect(mockDeletePost).not.toHaveBeenCalled();
  });

  it('Delete deletes it and it leaves every feed', async () => {
    const onDeleted = jest.fn();
    await render(<PostCard item={post({ mine: true })} onDeleted={onDeleted} />);
    await fireEvent.press(screen.getByTestId('post-menu-p1'));
    await fireEvent.press(screen.getByTestId('post-menu-p1-delete'));
    await act(async () => alertButton('Delete')?.onPress?.());
    expect(mockDeletePost).toHaveBeenCalledWith('p1');
    expect(mockMarkGone).toHaveBeenCalledWith('p1');
    expect(onDeleted).toHaveBeenCalled();
  });

  it('a refused delete says why', async () => {
    mockDeletePost.mockResolvedValue({ error: "You can't delete this." });
    await render(<PostCard item={post({ mine: true })} />);
    await fireEvent.press(screen.getByTestId('post-menu-p1'));
    await fireEvent.press(screen.getByTestId('post-menu-p1-delete'));
    await act(async () => alertButton('Delete')?.onPress?.());
    expect(screen.getByText("You can't delete this.")).toBeTruthy();
    expect(mockMarkGone).not.toHaveBeenCalled();
  });
});

describe('ContentMenu on a comment and a profile', () => {
  it('my comment: "Delete this comment?"', async () => {
    const onDelete = jest.fn().mockResolvedValue(null);
    await render(
      <ContentMenu testID="m" target={{ kind: 'comment', id: 'c1', authorId: 'me', authorName: 'Me', mine: true }} onDelete={onDelete} />,
    );
    await fireEvent.press(screen.getByTestId('m'));
    await fireEvent.press(screen.getByTestId('m-delete'));
    expect(jest.mocked(Alert.alert).mock.calls[0][0]).toBe('Delete this comment?');
    await act(async () => alertButton('Delete')?.onPress?.());
    expect(onDelete).toHaveBeenCalled();
  });

  it('someone\'s comment: report it as a comment', async () => {
    await render(<ContentMenu testID="m" target={{ kind: 'comment', id: 'c1', authorId: 'u2', authorName: 'Bo', mine: false }} />);
    await fireEvent.press(screen.getByTestId('m'));
    await fireEvent.press(screen.getByTestId('m-report'));
    await screen.findByTestId('report-sheet-submit');
    await fireEvent.press(screen.getByTestId('report-reason-threat'));
    await fireEvent.press(screen.getByTestId('report-sheet-submit'));
    expect(mockReport).toHaveBeenCalledWith('me', 'comment', 'c1', 'Threat');
  });

  it('a profile: report the player, block them', async () => {
    const onBlocked = jest.fn();
    await render(
      <ContentMenu testID="m" target={{ kind: 'player', id: 'u2', authorId: 'u2', authorName: 'Bo', mine: false }} onBlocked={onBlocked} />,
    );
    await fireEvent.press(screen.getByTestId('m'));
    expect(screen.queryByTestId('m-delete')).toBeNull();
    await fireEvent.press(screen.getByTestId('m-report'));
    await screen.findByTestId('report-sheet-submit');
    await fireEvent.press(screen.getByTestId('report-reason-harassment'));
    await fireEvent.press(screen.getByTestId('report-sheet-submit'));
    expect(mockSubmitReport).toHaveBeenCalledWith({ reporterId: 'me', reportedUserId: 'u2', context: 'player', reason: 'Harassment' });
    await fireEvent.press(screen.getByTestId('m'));
    await fireEvent.press(screen.getByTestId('m-block'));
    await act(async () => alertButton('Block')?.onPress?.());
    expect(onBlocked).toHaveBeenCalledWith('u2');
  });

  it('my own profile: no menu at all', async () => {
    await render(<ContentMenu testID="m" target={{ kind: 'player', id: 'me', authorId: 'me', authorName: 'Me', mine: false }} />);
    expect(screen.queryByTestId('m')).toBeNull();
  });

  it('every label is a short verb phrase', async () => {
    await render(<ContentMenu testID="m" target={{ kind: 'post', id: 'p', authorId: 'u2', authorName: 'Bo', mine: false }} />);
    await fireEvent.press(screen.getByTestId('m'));
    for (const label of ['Report post', 'Block Bo']) {
      expect(screen.getByText(label)).toBeTruthy();
      expect(label.split(' ').length).toBeLessThanOrEqual(3);
    }
  });
});
