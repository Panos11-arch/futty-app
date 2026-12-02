import './mocks';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import PostScreen from '@/app/post/[id]';
import type { Post, PostComment } from '@/lib/posts/posts';

const mockGetPost = jest.fn();
const mockComments = jest.fn();
const mockAddComment = jest.fn();
const mockDeleteComment = jest.fn();
const mockDefaults = jest.fn();
const mockRequestGuidelines = jest.fn();

jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/posts/posts', () => ({
  ...jest.requireActual('@/lib/posts/posts'),
  getPost: (...a: unknown[]) => mockGetPost(...a),
  fetchComments: (...a: unknown[]) => mockComments(...a),
  addComment: (...a: unknown[]) => mockAddComment(...a),
  deleteComment: (...a: unknown[]) => mockDeleteComment(...a),
  fetchPostDefaults: () => mockDefaults(),
}));
jest.mock('@/lib/posts/guidelines-gate', () => ({ requestGuidelines: () => mockRequestGuidelines() }));
jest.mock('@/lib/posts/photos', () => ({ signedPhotoUrls: async () => [] }));
jest.mock('@/lib/moderation', () => ({ reportContent: jest.fn(), submitReport: jest.fn(), blockUser: jest.fn() }));
const mockInviteFriends = jest.fn();
const mockInviteToPost = jest.fn();
jest.mock('@/lib/posts/post-invites', () => ({
  ...jest.requireActual('@/lib/posts/post-invites'),
  fetchInviteFriends: (...a: unknown[]) => mockInviteFriends(...a),
  inviteToPost: (...a: unknown[]) => mockInviteToPost(...a),
}));
jest.mock('@/lib/invite-links', () => ({ shareFuttyInvite: jest.fn() }));
const inviteFriend = (id: string) => ({
  profile_id: id,
  name: `Friend ${id}`,
  avatar_style: null,
  avatar_kit_colour: null,
  avatar_number: null,
  avatar_illustration: null,
  level: 5,
  invited: false,
});

const POST: Post = {
  id: 'p1',
  authorId: 'u-anna',
  authorName: 'Anna',
  body: 'Great game tonight',
  audience: 'followers',
  matchId: null,
  photoPaths: [],
  likeCount: 1,
  commentCount: 1,
  liked: false,
  mine: false,
  hidden: false,
  createdAt: new Date(Date.now() - 3_600_000).toISOString(),
};

function comment(over: Partial<PostComment> = {}): PostComment {
  return {
    id: 'c1',
    author_id: 'u-bo',
    author_name: 'Bo',
    body: 'Well played',
    mine: false,
    hidden: false,
    created_at: new Date(Date.now() - 600_000).toISOString(),
    ...over,
  };
}

const DEFAULTS = { audiences: ['everyone'], defaultAudience: 'everyone', photos: true, agreed: true, guidelinesVersion: 1 };

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { id: 'p1' };
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockGetPost.mockResolvedValue({ status: 'ready', post: POST });
  mockComments.mockResolvedValue({ data: [comment()], error: null });
  mockDefaults.mockResolvedValue({ data: DEFAULTS, error: null });
  mockAddComment.mockResolvedValue({ commentId: 'c2', error: null });
  mockDeleteComment.mockResolvedValue({ error: null });
  mockInviteToPost.mockResolvedValue({ error: null });
});

it('skeleton while loading', async () => {
  mockGetPost.mockReturnValue(new Promise(() => {}));
  await render(<PostScreen />);
  expect(screen.getByTestId('post-skeleton')).toBeTruthy();
});

it('the post and its comments', async () => {
  await render(<PostScreen />);
  expect(await screen.findByText('Great game tonight')).toBeTruthy();
  expect(screen.getByText('Followers · 1 h')).toBeTruthy();
  expect(screen.getByText('Well played')).toBeTruthy();
  expect(mockGetPost).toHaveBeenCalledWith('p1');
});

// S22: from a list, a player opens as the profile sheet; the name works as well as the avatar.
it.each(['post-comment-author-c1', 'post-comment-name-c1'])('a commenter (%s) opens the profile sheet', async (testID) => {
  await render(<PostScreen />);
  (router.push as jest.Mock).mockClear();
  await fireEvent.press(await screen.findByTestId(testID));
  expect(await screen.findByTestId('profile-sheet-sheet')).toBeTruthy();
  expect(router.push).not.toHaveBeenCalled();
});

it('the commenter name is a 1-line button with a label', async () => {
  await render(<PostScreen />);
  const name = await screen.findByTestId('post-comment-name-c1');
  expect(name.props.accessibilityRole).toBe('button');
  expect(name.props.accessibilityLabel).toMatch(/, open profile$/);
});

it('no comments yet: one line', async () => {
  mockComments.mockResolvedValue({ data: [], error: null });
  await render(<PostScreen />);
  expect(await screen.findByText('No comments yet.')).toBeTruthy();
});

describe('a post that is deleted, hidden or not visible', () => {
  it('one line and Back, not an error', async () => {
    mockGetPost.mockResolvedValue({ status: 'unavailable' });
    await render(<PostScreen />);
    expect(await screen.findByText("This post isn't available.")).toBeTruthy();
    expect(screen.queryByText("Couldn't load the post.")).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.back).toHaveBeenCalled();
  });

  it('gone while its comments load: the same line', async () => {
    mockComments.mockResolvedValue({ data: null, error: 'post_not_found' });
    await render(<PostScreen />);
    expect(await screen.findByTestId('post-unavailable')).toBeTruthy();
  });

  it('a link with no post id: the same line', async () => {
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = {};
    mockGetPost.mockResolvedValue({ status: 'unavailable' });
    await render(<PostScreen />);
    expect(await screen.findByText("This post isn't available.")).toBeTruthy();
  });
});

it('a real error: one line and Try again', async () => {
  mockGetPost.mockResolvedValueOnce({ status: 'error' });
  await render(<PostScreen />);
  expect(await screen.findByText("Couldn't load the post.")).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Great game tonight')).toBeTruthy();
});

it('comments that fail: the post stays, with Try again', async () => {
  mockComments.mockResolvedValue({ data: null, error: 'offline' });
  await render(<PostScreen />);
  expect(await screen.findByText("Couldn't load comments.")).toBeTruthy();
  expect(screen.getByText('Great game tonight')).toBeTruthy();
});

it('my post hidden for review says so', async () => {
  mockGetPost.mockResolvedValue({ status: 'ready', post: { ...POST, mine: true, hidden: true } });
  await render(<PostScreen />);
  expect(await screen.findByText('Hidden while we review it.')).toBeTruthy();
});

describe('commenting', () => {
  it('1 to 500 characters: Send is off when empty; the field stops at 500', async () => {
    await render(<PostScreen />);
    const input = await screen.findByTestId('post-comment-input');
    expect(input.props.maxLength).toBe(500);
    await waitFor(() => expect(mockDefaults).toHaveBeenCalled());
    expect(screen.getByTestId('post-comment-send')).toBeDisabled();
    await fireEvent.changeText(input, 'Nice');
    expect(screen.getByTestId('post-comment-send')).toBeEnabled();
  });

  it('sends, clears the box and shows the new thread', async () => {
    mockComments
      .mockResolvedValueOnce({ data: [comment()], error: null })
      .mockResolvedValueOnce({ data: [comment(), comment({ id: 'c2', body: 'Nice', mine: true, author_id: 'me', author_name: 'Me' })], error: null });
    await render(<PostScreen />);
    await fireEvent.changeText(await screen.findByTestId('post-comment-input'), 'Nice');
    await fireEvent.press(screen.getByTestId('post-comment-send'));
    expect(mockAddComment).toHaveBeenCalledWith('p1', 'Nice');
    expect(await screen.findByTestId('post-comment-row-c2')).toBeTruthy();
    expect(screen.getByTestId('post-comment-input').props.value).toBe('');
  });

  it.each([
    ["This comment can't be published: it looks like spam"],
    ["Couldn't post right now, try again."],
    ["You've posted a lot today. Try again tomorrow."],
    ['Only their followers can comment here.'],
  ])('a refusal is its line: %s', async (line) => {
    mockAddComment.mockResolvedValue({ commentId: null, error: line });
    await render(<PostScreen />);
    await fireEvent.changeText(await screen.findByTestId('post-comment-input'), 'x');
    await fireEvent.press(screen.getByTestId('post-comment-send'));
    expect(screen.getByTestId('post-comment-error')).toHaveTextContent(line);
    expect(screen.getByTestId('post-comment-input').props.value).toBe('x');
  });

  it('guidelines first: nothing is sent until they agree', async () => {
    mockDefaults.mockResolvedValue({ data: { ...DEFAULTS, agreed: false }, error: null });
    mockRequestGuidelines.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await render(<PostScreen />);
    await fireEvent.changeText(await screen.findByTestId('post-comment-input'), 'Nice');
    await waitFor(() => expect(screen.getByTestId('post-comment-send')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('post-comment-send'));
    expect(mockAddComment).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('post-comment-send'));
    expect(mockAddComment).toHaveBeenCalledWith('p1', 'Nice');
  });
});

describe('deleting my comment', () => {
  it('asks "Delete this comment?" first, then removes it', async () => {
    mockComments.mockResolvedValue({ data: [comment({ mine: true, author_id: 'me', author_name: 'Me' })], error: null });
    await render(<PostScreen />);
    await fireEvent.press(await screen.findByTestId('comment-menu-c1'));
    await fireEvent.press(screen.getByTestId('comment-menu-c1-delete'));
    const [title, , buttons] = jest.mocked(Alert.alert).mock.calls[0];
    expect(title).toBe('Delete this comment?');
    expect(mockDeleteComment).not.toHaveBeenCalled();
    const del = (buttons as { text: string; onPress?: () => void }[]).find((b) => b.text === 'Delete');
    await act(async () => del?.onPress?.());
    expect(mockDeleteComment).toHaveBeenCalledWith('c1');
    expect(screen.queryByTestId('post-comment-row-c1')).toBeNull();
  });
});

// Invite friends (Panos, 1 December; rules from Dimitris, 2 December): only
// the author invites, from the post's page; Invite sends at once.
describe('Invite friends', () => {
  it('the author: Invite friends opens their friends who can see the post; Invite sends and shows Invited', async () => {
    mockGetPost.mockResolvedValue({ status: 'ready', post: { ...POST, mine: true, authorId: 'me' } });
    mockInviteFriends.mockResolvedValue({ friends: [inviteFriend('f1')] });
    await render(<PostScreen />);
    await fireEvent.press(await screen.findByTestId('post-invite-friends'));
    await screen.findByTestId('post-invite-row-f1');
    expect(mockInviteFriends).toHaveBeenCalledWith({ postId: 'p1' });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('post-invite-f1'));
    });
    expect(mockInviteToPost).toHaveBeenCalledWith('p1', 'f1');
    expect(screen.getByTestId('post-invite-f1')).toHaveTextContent('Invited');
  });

  it('anyone else: no Invite friends', async () => {
    await render(<PostScreen />);
    await screen.findByText('Great game tonight');
    expect(screen.queryByTestId('post-invite-friends')).toBeNull();
  });
});
