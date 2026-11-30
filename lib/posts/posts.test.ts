import { FunctionsHttpError } from '@supabase/supabase-js';

import {
  AUDIENCE_LABEL,
  COMMENT_MAX,
  FLAG_CATEGORY_WORDS,
  POST_MAX,
  addComment,
  agreeGuidelines,
  commentProblem,
  createPost,
  deleteComment,
  deletePost,
  fetchComments,
  fetchPostLikers,
  fetchPostDefaults,
  fetchPostsEnabled,
  fetchShareableMatches,
  getPost,
  postErrorMessage,
  postProblem,
  toggleLike,
} from './posts';

const mockRpc = jest.fn();
const mockInvoke = jest.fn();
const mockSingle = jest.fn();
const mockSelect = jest.fn(() => ({ single: mockSingle }));
const mockFrom = jest.fn((_table: string) => ({ select: mockSelect }));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    from: (t: string) => mockFrom(t),
  },
}));

function httpError(body: unknown) {
  return new FunctionsHttpError(new Response(JSON.stringify(body), { status: 422 }));
}

beforeEach(() => jest.clearAllMocks());

describe('the error lines (exact text)', () => {
  it.each([
    ['harassment', 'harassment'],
    ['hate', 'hate'],
    ['sexual', 'sexual content'],
    ['threat', 'a threat'],
    ['self_harm', 'self-harm'],
    ['child_safety', 'child safety'],
    ['private_info', 'private information'],
    ['spam', 'spam'],
  ])('text_flagged %s', (category, words) => {
    expect(postErrorMessage('text_flagged', category)).toBe(`This post can't be published: it looks like ${words}`);
  });

  it('covers all 8 categories', () => {
    expect(Object.keys(FLAG_CATEGORY_WORDS).sort()).toEqual(
      ['child_safety', 'harassment', 'hate', 'private_info', 'self_harm', 'sexual', 'spam', 'threat'].sort(),
    );
  });

  it('a flagged comment says comment', () => {
    expect(postErrorMessage('text_flagged', 'spam', 'comment')).toBe(
      "This comment can't be published: it looks like spam",
    );
  });

  it('an unknown category still refuses without naming one', () => {
    expect(postErrorMessage('text_flagged', 'other')).toBe("This post can't be published.");
  });

  it('photo, check and daily limit', () => {
    expect(postErrorMessage('photo_flagged')).toBe("This photo can't be posted.");
    expect(postErrorMessage('check_unavailable')).toBe("Couldn't post right now, try again.");
    expect(postErrorMessage('daily_limit')).toBe("You've posted a lot today. Try again tomorrow.");
  });

  it('every other code is one line of at most 10 words', () => {
    const codes = [
      'account_suspended', 'account_banned', 'date_of_birth_required', 'too_young', 'guidelines_required',
      'posts_disabled', 'post_not_found', 'community_mismatch', 'followers_only', 'audience_not_allowed',
      'invalid_audience', 'city_required', 'match_not_shareable', 'post_empty', 'body_too_long', 'comment_length',
      'photo_missing', 'invalid_photos', 'minor_photos_refused', 'upload_failed', 'not_yours', 'something else',
    ];
    for (const code of codes) {
      const line = postErrorMessage(code);
      expect(line).not.toContain('\n');
      expect(line.split(' ').length).toBeLessThanOrEqual(10);
    }
    expect(postErrorMessage('post_not_found')).toBe("This post isn't available.");
    expect(postErrorMessage('xyz')).toBe('Something went wrong. Try again.');
  });
});

describe('length checks', () => {
  it('a post needs text, a photo or a result, and at most 1000 characters', () => {
    expect(POST_MAX).toBe(1000);
    expect(postProblem({ body: '  ', photos: 0, matchId: null })).toBe('post_empty');
    expect(postProblem({ body: 'Hi', photos: 0, matchId: null })).toBeNull();
    expect(postProblem({ body: '', photos: 1, matchId: null })).toBeNull();
    expect(postProblem({ body: '', photos: 0, matchId: 'm1' })).toBeNull();
    expect(postProblem({ body: 'x'.repeat(1000), photos: 0, matchId: null })).toBeNull();
    expect(postProblem({ body: 'x'.repeat(1001), photos: 0, matchId: null })).toBe('body_too_long');
  });

  it('a comment is 1 to 500 characters after trimming', () => {
    expect(COMMENT_MAX).toBe(500);
    expect(commentProblem('   ')).toBe('comment_length');
    expect(commentProblem('ok')).toBeNull();
    expect(commentProblem(` ${'x'.repeat(500)} `)).toBeNull();
    expect(commentProblem('x'.repeat(501))).toBe('comment_length');
  });

  it('audience labels', () => {
    expect(AUDIENCE_LABEL).toEqual({ everyone: 'Everyone', followers: 'Followers', city: 'My city' });
  });
});

describe('the launch switch', () => {
  it('reads posts_enabled from app_rules', async () => {
    mockSingle.mockResolvedValue({ data: { posts_enabled: true }, error: null });
    await expect(fetchPostsEnabled()).resolves.toBe(true);
    expect(mockFrom).toHaveBeenCalledWith('app_rules');
    expect(mockSelect).toHaveBeenCalledWith('posts_enabled');
  });

  it('off when the server says false, errors or throws', async () => {
    mockSingle.mockResolvedValueOnce({ data: { posts_enabled: false }, error: null });
    await expect(fetchPostsEnabled()).resolves.toBe(false);
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    await expect(fetchPostsEnabled()).resolves.toBe(false);
    mockSingle.mockRejectedValueOnce(new Error('boom'));
    await expect(fetchPostsEnabled()).resolves.toBe(false);
    mockSingle.mockResolvedValueOnce({ data: { posts_enabled: 'yes' }, error: null });
    await expect(fetchPostsEnabled()).resolves.toBe(false);
  });
});

describe('server calls', () => {
  it('my_post_defaults', async () => {
    const d = { audiences: ['followers', 'everyone'], defaultAudience: 'followers', photos: false, agreed: true, guidelinesVersion: 2 };
    mockRpc.mockResolvedValue({ data: d, error: null });
    await expect(fetchPostDefaults()).resolves.toEqual({ data: d, error: null });
    expect(mockRpc).toHaveBeenCalledWith('my_post_defaults');
    mockRpc.mockResolvedValue({ data: null, error: { message: 'posts_disabled' } });
    await expect(fetchPostDefaults()).resolves.toEqual({ data: null, error: 'posts_disabled' });
  });

  it('agree_guidelines', async () => {
    mockRpc.mockResolvedValue({ data: 1, error: null });
    await expect(agreeGuidelines()).resolves.toEqual({ error: null });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'posts_disabled' } });
    await expect(agreeGuidelines()).resolves.toEqual({ error: "Couldn't save. Try again." });
  });

  it('createPost sends the post to community-post', async () => {
    mockInvoke.mockResolvedValue({ data: { post_id: 'p9' }, error: null });
    const out = await createPost({ body: ' Hello ', audience: 'followers', matchId: 'm1', photoPaths: ['pending/u/a.jpg'] });
    expect(out).toEqual({ postId: 'p9', error: null });
    expect(mockInvoke).toHaveBeenCalledWith('community-post', {
      body: { kind: 'post', body: 'Hello', audience: 'followers', match_id: 'm1', photo_paths: ['pending/u/a.jpg'] },
    });
  });

  it('createPost turns a refusal into its line', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError({ error: 'text_flagged', category: 'threat' }) });
    await expect(createPost({ body: 'x', audience: 'everyone', matchId: null, photoPaths: [] })).resolves.toEqual({
      postId: null,
      error: "This post can't be published: it looks like a threat",
    });
    mockInvoke.mockResolvedValue({ data: null, error: httpError({ error: 'check_unavailable' }) });
    await expect(createPost({ body: 'x', audience: 'everyone', matchId: null, photoPaths: [] })).resolves.toEqual({
      postId: null,
      error: "Couldn't post right now, try again.",
    });
  });

  it('createPost: a network failure is the check line', async () => {
    mockInvoke.mockRejectedValue(new Error('offline'));
    await expect(createPost({ body: 'x', audience: 'everyone', matchId: null, photoPaths: [] })).resolves.toEqual({
      postId: null,
      error: 'Something went wrong. Try again.',
    });
  });

  it('addComment', async () => {
    mockInvoke.mockResolvedValue({ data: { comment_id: 'c1' }, error: null });
    await expect(addComment('p1', ' Nice ')).resolves.toEqual({ commentId: 'c1', error: null });
    expect(mockInvoke).toHaveBeenCalledWith('community-post', { body: { kind: 'comment', post_id: 'p1', body: 'Nice' } });
    mockInvoke.mockResolvedValue({ data: null, error: httpError({ error: 'daily_limit' }) });
    await expect(addComment('p1', 'x')).resolves.toEqual({
      commentId: null,
      error: "You've posted a lot today. Try again tomorrow.",
    });
    mockInvoke.mockResolvedValue({ data: null, error: httpError({ error: 'text_flagged', category: 'hate' }) });
    await expect(addComment('p1', 'x')).resolves.toEqual({
      commentId: null,
      error: "This comment can't be published: it looks like hate",
    });
  });

  it('toggleLike', async () => {
    mockRpc.mockResolvedValue({ data: { liked: true, likeCount: 3 }, error: null });
    await expect(toggleLike('p1')).resolves.toEqual({ data: { liked: true, likeCount: 3 }, error: null });
    expect(mockRpc).toHaveBeenCalledWith('toggle_like', { p_post_id: 'p1' });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'account_suspended' } });
    const out = await toggleLike('p1');
    expect(out.data).toBeNull();
    expect(out.error).toBe(postErrorMessage('account_suspended'));
  });

  it('deletePost and deleteComment', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await expect(deletePost('p1')).resolves.toEqual({ error: null });
    expect(mockRpc).toHaveBeenCalledWith('delete_post', { p_post_id: 'p1' });
    await expect(deleteComment('c1')).resolves.toEqual({ error: null });
    expect(mockRpc).toHaveBeenCalledWith('delete_comment', { p_comment_id: 'c1' });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_yours' } });
    await expect(deletePost('p1')).resolves.toEqual({ error: postErrorMessage('not_yours') });
  });

  it('getPost: found, not available, or an error', async () => {
    mockRpc.mockResolvedValueOnce({ data: { id: 'p1' }, error: null });
    await expect(getPost('p1')).resolves.toEqual({ status: 'ready', post: { id: 'p1' } });
    expect(mockRpc).toHaveBeenCalledWith('get_post', { p_post_id: 'p1' });
    for (const message of ['post_not_found', 'posts_disabled']) {
      mockRpc.mockResolvedValueOnce({ data: null, error: { message } });
      await expect(getPost('p1')).resolves.toEqual({ status: 'unavailable' });
    }
    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(getPost('p1')).resolves.toEqual({ status: 'unavailable' });
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    await expect(getPost('p1')).resolves.toEqual({ status: 'error' });
  });

  it('fetchComments pages after the last one', async () => {
    mockRpc.mockResolvedValue({ data: [{ id: 'c1' }], error: null });
    await expect(fetchComments('p1')).resolves.toEqual({ data: [{ id: 'c1' }], error: null });
    expect(mockRpc).toHaveBeenLastCalledWith('post_comments_page', {
      p_post_id: 'p1', p_after_at: null, p_after_id: null, p_limit: 30,
    });
    await fetchComments('p1', { at: '2026-11-29T10:00:00Z', id: 'c1' });
    expect(mockRpc).toHaveBeenLastCalledWith('post_comments_page', {
      p_post_id: 'p1', p_after_at: '2026-11-29T10:00:00Z', p_after_id: 'c1', p_limit: 30,
    });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'post_not_found' } });
    await expect(fetchComments('p1')).resolves.toEqual({ data: null, error: 'post_not_found' });
  });

  it('fetchShareableMatches', async () => {
    mockRpc.mockResolvedValue({ data: [{ match_id: 'm1' }], error: null });
    await expect(fetchShareableMatches()).resolves.toEqual({ data: [{ match_id: 'm1' }], error: null });
    expect(mockRpc).toHaveBeenCalledWith('my_shareable_matches');
  });
});

// S22: who liked a post, exactly as post_likers returns them (it already
// leaves out blocked players, the other age community and deleted accounts).
describe('fetchPostLikers', () => {
  it('returns the server’s rows as they are', async () => {
    const rows = [
      { profile_id: 'a', name: 'Ann', avatar_style: 'initials', avatar_kit_colour: null, avatar_number: null, avatar_illustration: null, avatar_player: null },
      { profile_id: 'b', name: 'Bea', avatar_style: 'kit', avatar_kit_colour: 'kitRed', avatar_number: 9, avatar_illustration: null, avatar_player: null },
    ];
    mockRpc.mockResolvedValue({ data: rows, error: null });
    await expect(fetchPostLikers('p1')).resolves.toEqual({ data: rows, error: null });
    expect(mockRpc).toHaveBeenLastCalledWith('post_likers', { p_post_id: 'p1' });
  });

  it('none: an empty list', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await expect(fetchPostLikers('p1')).resolves.toEqual({ data: [], error: null });
  });

  it('an error returns its code', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'post_not_found' } });
    await expect(fetchPostLikers('p1')).resolves.toEqual({ data: null, error: 'post_not_found' });
  });
});
