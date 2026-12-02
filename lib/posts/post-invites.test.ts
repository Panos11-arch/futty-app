import {
  fetchInviteFriends,
  inviteToPost,
  postInviteErrorMessage,
  sendPostInvites,
} from '@/lib/posts/post-invites';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

const row = (id: string, over: Record<string, unknown> = {}) => ({
  profile_id: id,
  name: `Player ${id}`,
  avatar_style: null,
  avatar_kit_colour: null,
  avatar_number: null,
  avatar_illustration: null,
  avatar_player: null,
  level: '6.40',
  invited: false,
  ...over,
});

beforeEach(() => mockRpc.mockReset());

describe('fetchInviteFriends', () => {
  it('a post: reads its friends by id, with numeric levels', async () => {
    mockRpc.mockResolvedValue({ data: [row('a'), row('b', { level: null, invited: true })], error: null });
    const result = await fetchInviteFriends({ postId: 'p1' });
    expect(mockRpc).toHaveBeenCalledWith('post_invite_friends', { p_post_id: 'p1', p_audience: null });
    expect(result).toEqual({
      friends: [
        expect.objectContaining({ profile_id: 'a', level: 6.4, invited: false }),
        expect.objectContaining({ profile_id: 'b', level: null, invited: true }),
      ],
    });
  });

  it('a new post: reads by the audience being written', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    await expect(fetchInviteFriends({ audience: 'city' })).resolves.toEqual({ friends: [] });
    expect(mockRpc).toHaveBeenCalledWith('post_invite_friends', { p_post_id: null, p_audience: 'city' });
  });

  it('no data is an empty list; an error is its code', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await expect(fetchInviteFriends({ postId: 'p1' })).resolves.toEqual({ friends: [] });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_author' } });
    await expect(fetchInviteFriends({ postId: 'p1' })).resolves.toEqual({ error: 'not_author' });
  });
});

describe('inviteToPost', () => {
  it('sends one invite', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await expect(inviteToPost('p1', 'a')).resolves.toEqual({ error: null });
    expect(mockRpc).toHaveBeenCalledWith('invite_to_post', { p_post_id: 'p1', p_profile_id: 'a' });
  });

  it('already invited counts as done (the row shows Invited)', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'already_invited' } });
    await expect(inviteToPost('p1', 'a')).resolves.toEqual({ error: null });
  });

  it('a refusal is its code; a thrown call is network', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'cant_see_post' } });
    await expect(inviteToPost('p1', 'a')).resolves.toEqual({ error: 'cant_see_post' });
    mockRpc.mockRejectedValue(new Error('offline'));
    await expect(inviteToPost('p1', 'a')).resolves.toEqual({ error: 'network' });
  });
});

describe('sendPostInvites', () => {
  it('invites each picked friend once the post exists; a refusal never stops the others', async () => {
    mockRpc
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'cant_see_post' } })
      .mockResolvedValueOnce({ data: null, error: null });
    await expect(sendPostInvites('p1', ['a', 'b', 'c'])).resolves.toEqual({ sent: 2 });
    expect(mockRpc.mock.calls.map((c) => c[1].p_profile_id)).toEqual(['a', 'b', 'c']);
  });

  it('nobody picked: no calls', async () => {
    await expect(sendPostInvites('p1', [])).resolves.toEqual({ sent: 0 });
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

describe('postInviteErrorMessage', () => {
  it.each([
    ['not_friends', 'You’re not friends any more.'],
    ['player_not_available', 'This player isn’t available.'],
    ['cant_see_post', 'They can’t see this post.'],
    ['not_author', 'Only the author can invite.'],
    ['post_not_found', 'This post is gone.'],
    ['network', 'Couldn’t send the invite. Try again.'],
    ['anything', 'Couldn’t send the invite. Try again.'],
  ])('%s: one short line', (code, line) => {
    expect(postInviteErrorMessage(code)).toBe(line);
    expect(line.split(' ').length).toBeLessThanOrEqual(10);
  });
});
