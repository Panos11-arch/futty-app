import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useLike, usePost } from './use-post';

const mockGetPost = jest.fn();
const mockFetchComments = jest.fn();
const mockAddComment = jest.fn();
const mockDeleteComment = jest.fn();
const mockDeletePost = jest.fn();
const mockToggleLike = jest.fn();
const mockMarkGone = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/posts/posts', () => ({
  ...jest.requireActual('@/lib/posts/posts'),
  getPost: (...a: unknown[]) => mockGetPost(...a),
  fetchComments: (...a: unknown[]) => mockFetchComments(...a),
  addComment: (...a: unknown[]) => mockAddComment(...a),
  deleteComment: (...a: unknown[]) => mockDeleteComment(...a),
  deletePost: (...a: unknown[]) => mockDeletePost(...a),
  toggleLike: (...a: unknown[]) => mockToggleLike(...a),
}));
jest.mock('@/lib/posts/use-posts', () => ({ markPostGone: (id: string) => mockMarkGone(id) }));

const post = { id: 'p1', commentCount: 1, likeCount: 0, liked: false } as never;
const c = (id: string, author = 'a1') => ({ id, author_id: author, body: id, created_at: `2026-11-29T10:0${id.length}:00Z` });

beforeEach(() => jest.clearAllMocks());

describe('useLike', () => {
  it('like then unlike, the count following the server', async () => {
    mockToggleLike.mockResolvedValueOnce({ data: { liked: true, likeCount: 5 }, error: null });
    const { result } = await renderHook(() => useLike('p1', { liked: false, count: 4 }));
    await act(() => result.current.toggle());
    expect(result.current).toMatchObject({ liked: true, count: 5 });
    mockToggleLike.mockResolvedValueOnce({ data: { liked: false, likeCount: 4 }, error: null });
    await act(() => result.current.toggle());
    expect(result.current).toMatchObject({ liked: false, count: 4 });
    expect(mockToggleLike).toHaveBeenCalledWith('p1');
  });

  it('shows at once, and rolls back with the line on a refusal', async () => {
    let resolve: (v: unknown) => void = () => {};
    mockToggleLike.mockReturnValue(new Promise((r) => (resolve = r)));
    const { result } = await renderHook(() => useLike('p1', { liked: false, count: 4 }));
    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = result.current.toggle();
    });
    expect(result.current).toMatchObject({ liked: true, count: 5 });
    await act(async () => {
      resolve({ data: null, error: 'Your account is suspended. See your notifications.' });
      await pending;
    });
    expect(result.current).toMatchObject({ liked: false, count: 4, error: 'Your account is suspended. See your notifications.' });
  });
});

describe('usePost', () => {
  it('loads the post and its comments', async () => {
    mockGetPost.mockResolvedValue({ status: 'ready', post });
    mockFetchComments.mockResolvedValue({ data: [c('c1')], error: null });
    const { result } = await renderHook(() => usePost('p1'));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    expect(result.current.state).toMatchObject({ comments: [c('c1')], hasMore: false, commentsError: false });
  });

  it('a deleted, hidden or not-visible post is unavailable', async () => {
    mockGetPost.mockResolvedValue({ status: 'unavailable' });
    const { result } = await renderHook(() => usePost('p1'));
    await waitFor(() => expect(result.current.state).toEqual({ status: 'unavailable' }));
    expect(mockFetchComments).not.toHaveBeenCalled();
  });

  it('a post that goes away between the two calls is unavailable', async () => {
    mockGetPost.mockResolvedValue({ status: 'ready', post });
    mockFetchComments.mockResolvedValue({ data: null, error: 'post_not_found' });
    const { result } = await renderHook(() => usePost('p1'));
    await waitFor(() => expect(result.current.state).toEqual({ status: 'unavailable' }));
  });

  it('an error, then Try again', async () => {
    mockGetPost.mockResolvedValueOnce({ status: 'error' });
    const { result } = await renderHook(() => usePost('p1'));
    await waitFor(() => expect(result.current.state).toEqual({ status: 'error' }));
    mockGetPost.mockResolvedValueOnce({ status: 'ready', post });
    mockFetchComments.mockResolvedValue({ data: [], error: null });
    await act(() => result.current.reload());
    expect(result.current.state.status).toBe('ready');
  });

  it('comments that fail to load still show the post', async () => {
    mockGetPost.mockResolvedValue({ status: 'ready', post });
    mockFetchComments.mockResolvedValue({ data: null, error: 'offline' });
    const { result } = await renderHook(() => usePost('p1'));
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'ready', commentsError: true, comments: [] }));
  });

  it('a comment is sent, then the thread reloads', async () => {
    mockGetPost.mockResolvedValue({ status: 'ready', post });
    mockFetchComments.mockResolvedValueOnce({ data: [], error: null }).mockResolvedValueOnce({ data: [c('c2')], error: null });
    mockAddComment.mockResolvedValue({ commentId: 'c2', error: null });
    const { result } = await renderHook(() => usePost('p1'));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    let out: string | null = 'x';
    await act(async () => {
      out = await result.current.comment('Nice');
    });
    expect(out).toBeNull();
    expect(mockAddComment).toHaveBeenCalledWith('p1', 'Nice');
    expect(result.current.state).toMatchObject({ comments: [c('c2')], post: { commentCount: 2 } });
  });

  it('a refused comment returns its line and changes nothing', async () => {
    mockGetPost.mockResolvedValue({ status: 'ready', post });
    mockFetchComments.mockResolvedValue({ data: [c('c1')], error: null });
    mockAddComment.mockResolvedValue({ commentId: null, error: "Couldn't post right now, try again." });
    const { result } = await renderHook(() => usePost('p1'));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    let out: string | null = null;
    await act(async () => {
      out = await result.current.comment('x');
    });
    expect(out).toBe("Couldn't post right now, try again.");
    expect(result.current.state).toMatchObject({ comments: [c('c1')] });
  });

  it('delete a comment, delete the post, hide a blocked author', async () => {
    mockGetPost.mockResolvedValue({ status: 'ready', post });
    mockFetchComments.mockResolvedValue({ data: [c('c1', 'a1'), c('c22', 'a2')], error: null });
    mockDeleteComment.mockResolvedValue({ error: null });
    mockDeletePost.mockResolvedValue({ error: null });
    const { result } = await renderHook(() => usePost('p1'));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    await act(async () => {
      await result.current.removeComment('c1');
    });
    expect(result.current.state).toMatchObject({ comments: [c('c22', 'a2')], post: { commentCount: 0 } });
    await act(async () => result.current.hideAuthor('a2'));
    expect(result.current.state).toMatchObject({ comments: [] });
    await act(async () => {
      await result.current.removePost();
    });
    expect(mockMarkGone).toHaveBeenCalledWith('p1');
  });

  it('a refused delete keeps the post in the feeds', async () => {
    mockGetPost.mockResolvedValue({ status: 'ready', post });
    mockFetchComments.mockResolvedValue({ data: [], error: null });
    mockDeletePost.mockResolvedValue({ error: "You can't delete this." });
    const { result } = await renderHook(() => usePost('p1'));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    let out: string | null = null;
    await act(async () => {
      out = await result.current.removePost();
    });
    expect(out).toBe("You can't delete this.");
    expect(mockMarkGone).not.toHaveBeenCalled();
  });

  it('loads more comments after the last one', async () => {
    const page = Array.from({ length: 30 }, (_, i) => ({ ...c(`c${i}`), created_at: `2026-11-29T10:00:${String(i).padStart(2, '0')}Z` }));
    mockGetPost.mockResolvedValue({ status: 'ready', post });
    mockFetchComments.mockResolvedValueOnce({ data: page, error: null }).mockResolvedValueOnce({ data: [c('z')], error: null });
    const { result } = await renderHook(() => usePost('p1'));
    await waitFor(() => expect(result.current.state).toMatchObject({ hasMore: true }));
    await act(() => result.current.loadMore());
    expect(mockFetchComments).toHaveBeenLastCalledWith('p1', { at: '2026-11-29T10:00:29Z', id: 'c29' });
    expect(result.current.state).toMatchObject({ hasMore: false });
  });
});
