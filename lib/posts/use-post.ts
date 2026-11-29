// S7b: one post with its comments, and the like button. Likes are
// optimistic and roll back on a refusal; everything else waits for the server.
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  addComment,
  COMMENTS_PAGE_SIZE,
  deleteComment,
  deletePost,
  fetchComments,
  getPost,
  isUnavailableCode,
  toggleLike,
  type Post,
  type PostComment,
} from '@/lib/posts/posts';
import { markPostGone } from '@/lib/posts/use-posts';

// ---- Like ---------------------------------------------------------------------------

export function useLike(postId: string, initial: { liked: boolean; count: number }) {
  const [state, setState] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  // A refreshed feed row brings the server's numbers.
  useEffect(() => {
    setState({ liked: initial.liked, count: initial.count });
  }, [initial.liked, initial.count]);

  const toggle = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    const before = state;
    setState({ liked: !before.liked, count: Math.max(0, before.count + (before.liked ? -1 : 1)) });
    const { data, error: refused } = await toggleLike(postId);
    busy.current = false;
    if (refused || !data) {
      setState(before);
      setError(refused);
      return;
    }
    setState({ liked: data.liked, count: data.likeCount });
  }, [postId, state]);

  return { ...state, error, toggle };
}

// ---- A post and its comments -----------------------------------------------------------

export type PostScreenState =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'error' }
  | {
      status: 'ready';
      post: Post;
      comments: PostComment[];
      hasMore: boolean;
      loadingMore: boolean;
      /** A comments page failed; the post still shows. */
      commentsError: boolean;
    };

export function usePost(postId: string) {
  const [state, setState] = useState<PostScreenState>({ status: 'loading' });
  const stateRef = useRef(state);
  stateRef.current = state;
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setState({ status: 'loading' });
    const loaded = await getPost(postId);
    if (id !== requestId.current) return;
    if (loaded.status !== 'ready') {
      setState(loaded);
      return;
    }
    const { data, error } = await fetchComments(postId);
    if (id !== requestId.current) return;
    if (isUnavailableCode(error)) {
      setState({ status: 'unavailable' });
      return;
    }
    setState({
      status: 'ready',
      post: loaded.post,
      comments: data ?? [],
      hasMore: (data?.length ?? 0) >= COMMENTS_PAGE_SIZE,
      loadingMore: false,
      commentsError: !!error,
    });
  }, [postId]);

  useEffect(() => {
    load();
    return () => {
      requestId.current += 1;
    };
  }, [load]);

  const loadMore = useCallback(async () => {
    const s = stateRef.current;
    if (s.status !== 'ready' || !s.hasMore || s.loadingMore) return;
    const last = s.comments[s.comments.length - 1];
    setState({ ...s, loadingMore: true });
    const { data, error } = await fetchComments(postId, last ? { at: last.created_at, id: last.id } : null);
    setState((cur) => {
      if (cur.status !== 'ready') return cur;
      if (error || !data) return { ...cur, loadingMore: false, commentsError: true };
      const seen = new Set(cur.comments.map((c) => c.id));
      return {
        ...cur,
        loadingMore: false,
        commentsError: false,
        comments: [...cur.comments, ...data.filter((c) => !seen.has(c.id))],
        hasMore: data.length >= COMMENTS_PAGE_SIZE,
      };
    });
  }, [postId]);

  /** Sends a comment; on success the thread reloads from the server. Returns an error line or null. */
  const comment = useCallback(
    async (body: string): Promise<string | null> => {
      const { error } = await addComment(postId, body);
      if (error) return error;
      const { data } = await fetchComments(postId);
      setState((cur) =>
        cur.status === 'ready' && data
          ? {
              ...cur,
              comments: data,
              hasMore: data.length >= COMMENTS_PAGE_SIZE,
              post: { ...cur.post, commentCount: cur.post.commentCount + 1 },
            }
          : cur,
      );
      return null;
    },
    [postId],
  );

  const removeComment = useCallback(async (commentId: string): Promise<string | null> => {
    const { error } = await deleteComment(commentId);
    if (error) return error;
    setState((cur) =>
      cur.status === 'ready'
        ? {
            ...cur,
            comments: cur.comments.filter((c) => c.id !== commentId),
            post: { ...cur.post, commentCount: Math.max(0, cur.post.commentCount - 1) },
          }
        : cur,
    );
    return null;
  }, []);

  const removePost = useCallback(async (): Promise<string | null> => {
    const { error } = await deletePost(postId);
    if (error) return error;
    markPostGone(postId);
    return null;
  }, [postId]);

  /** After blocking a commenter: their comments go now. */
  const hideAuthor = useCallback((profileId: string) => {
    setState((cur) =>
      cur.status === 'ready' ? { ...cur, comments: cur.comments.filter((c) => c.author_id !== profileId) } : cur,
    );
  }, []);

  return { state, reload: load, loadMore, comment, removeComment, removePost, hideAuthor };
}
