import {
  REASON_HINT,
  actionsFor,
  adminModerate,
  ageLabel,
  fetchModerationItem,
  fetchModerationQueue,
  moderateTarget,
  queueItemTitle,
  type QueueItem,
} from './moderation-admin';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

function item(over: Partial<QueueItem> = {}): QueueItem {
  return {
    target_kind: 'post',
    target_id: 't1',
    source: 'report',
    subject_id: 's1',
    subject_name: 'Ann',
    report_count: 2,
    reasons: ['Spam'],
    urgent: false,
    hidden: false,
    preview: 'Hello',
    oldest_at: '2026-11-29T00:00:00Z',
    age_hours: 3,
    over_12h: false,
    ...over,
  };
}

beforeEach(() => jest.clearAllMocks());

it('the reason hint, word for word', () => {
  expect(REASON_HINT).toBe('Short reason only. No post text or personal details.');
});

it('the queue keeps the server order (urgent first, then oldest)', async () => {
  const rows = [item({ target_id: 'a', urgent: true }), item({ target_id: 'b' })];
  mockRpc.mockResolvedValue({ data: rows, error: null });
  await expect(fetchModerationQueue()).resolves.toEqual({ data: rows, error: null });
  expect(mockRpc).toHaveBeenCalledWith('admin_moderation_queue');
  mockRpc.mockResolvedValue({ data: null, error: { message: 'not_admin' } });
  await expect(fetchModerationQueue()).resolves.toEqual({ data: null, error: 'not_admin' });
});

it('an item', async () => {
  mockRpc.mockResolvedValue({ data: { post: null, reports: [], actions: [] }, error: null });
  await expect(fetchModerationItem('comment', 'c1')).resolves.toEqual({
    data: { post: null, reports: [], actions: [] },
    error: null,
  });
  expect(mockRpc).toHaveBeenCalledWith('admin_moderation_item', { p_target_kind: 'comment', p_target_id: 'c1' });
});

it('the queue kind maps to what admin_moderate takes', () => {
  expect(moderateTarget('post')).toBe('post');
  expect(moderateTarget('comment')).toBe('comment');
  expect(moderateTarget('flag')).toBe('flag');
  expect(moderateTarget('player')).toBe('report');
  expect(moderateTarget('message')).toBe('report');
  // N3b: reviews and the venue's replies are hidden and restored like posts.
  expect(moderateTarget('venue_review')).toBe('venue_review');
  expect(moderateTarget('venue_review_reply')).toBe('venue_review_reply');
});

it('the actions each kind allows', () => {
  expect(actionsFor('post')).toEqual(['remove', 'restore', 'dismiss', 'warn', 'suspend', 'ban', 'lift']);
  expect(actionsFor('comment')).toEqual(['remove', 'restore', 'dismiss', 'warn', 'suspend', 'ban', 'lift']);
  expect(actionsFor('flag')).toEqual(['dismiss', 'warn', 'suspend', 'ban', 'lift']);
  expect(actionsFor('player')).toEqual(['dismiss', 'warn', 'suspend', 'ban', 'lift']);
  expect(actionsFor('venue_review')).toEqual(['remove', 'restore', 'dismiss', 'warn', 'suspend', 'ban', 'lift']);
  expect(actionsFor('venue_review_reply')).toEqual(['remove', 'restore', 'dismiss', 'warn', 'suspend', 'ban', 'lift']);
});

describe('adminModerate', () => {
  it('a reason is required: nothing is sent without one', async () => {
    await expect(adminModerate({ kind: 'post', id: 'p1', subjectId: 's1', action: 'remove', reason: '  ' })).resolves.toEqual({
      error: 'Add a reason.',
    });
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('remove a post', async () => {
    mockRpc.mockResolvedValue({ data: 'a1', error: null });
    await expect(
      adminModerate({ kind: 'post', id: 'p1', subjectId: 's1', action: 'remove', reason: ' Spam ' }),
    ).resolves.toEqual({ error: null });
    expect(mockRpc).toHaveBeenCalledWith('admin_moderate', {
      p_target_kind: 'post', p_target_id: 'p1', p_action: 'remove', p_reason: 'Spam', p_until: null,
    });
  });

  it('N3b: hide a venue review and restore a reply', async () => {
    mockRpc.mockResolvedValue({ data: 'a1', error: null });
    await adminModerate({ kind: 'venue_review', id: 'r1', subjectId: 's1', action: 'remove', reason: 'Hate' });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_moderate', {
      p_target_kind: 'venue_review', p_target_id: 'r1', p_action: 'remove', p_reason: 'Hate', p_until: null,
    });
    await adminModerate({ kind: 'venue_review_reply', id: 'rr1', subjectId: null, action: 'restore', reason: 'Fine' });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_moderate', {
      p_target_kind: 'venue_review_reply', p_target_id: 'rr1', p_action: 'restore', p_reason: 'Fine', p_until: null,
    });
  });

  it('suspend needs an end date and sends it', async () => {
    await expect(
      adminModerate({ kind: 'comment', id: 'c1', subjectId: 's1', action: 'suspend', reason: 'Abuse' }),
    ).resolves.toEqual({ error: 'Pick an end date.' });
    expect(mockRpc).not.toHaveBeenCalled();
    mockRpc.mockResolvedValue({ data: 'a1', error: null });
    await adminModerate({ kind: 'comment', id: 'c1', subjectId: 's1', action: 'suspend', reason: 'Abuse', until: '2026-12-06T10:00:00.000Z' });
    expect(mockRpc).toHaveBeenCalledWith('admin_moderate', {
      p_target_kind: 'comment', p_target_id: 'c1', p_action: 'suspend', p_reason: 'Abuse', p_until: '2026-12-06T10:00:00.000Z',
    });
  });

  it('lift is on the player', async () => {
    mockRpc.mockResolvedValue({ data: 'a1', error: null });
    await adminModerate({ kind: 'post', id: 'p1', subjectId: 's1', action: 'lift', reason: 'Appeal upheld' });
    expect(mockRpc).toHaveBeenCalledWith('admin_moderate', {
      p_target_kind: 'profile', p_target_id: 's1', p_action: 'lift', p_reason: 'Appeal upheld', p_until: null,
    });
  });

  it('a player report: dismiss goes through as a report', async () => {
    mockRpc.mockResolvedValue({ data: 'a1', error: null });
    await adminModerate({ kind: 'player', id: 'x', subjectId: 's1', action: 'dismiss', reason: 'No issue' });
    expect(mockRpc).toHaveBeenCalledWith('admin_moderate', expect.objectContaining({ p_target_kind: 'report', p_target_id: 'x' }));
  });

  it('server refusals are one line', async () => {
    for (const [message, line] of [
      ['until_required', 'Pick an end date.'],
      ['reason_required', 'Add a reason.'],
      ['not_found', 'This item is gone. Go back.'],
      ['invalid_action', "That action doesn't fit this item."],
      ['other', 'Something went wrong. Try again.'],
    ]) {
      mockRpc.mockResolvedValueOnce({ data: null, error: { message } });
      await expect(adminModerate({ kind: 'post', id: 'p1', subjectId: 's1', action: 'ban', reason: 'x' })).resolves.toEqual({
        error: line,
      });
    }
  });
});

it('age and title', () => {
  expect(ageLabel(0)).toBe('<1 h');
  expect(ageLabel(5)).toBe('5 h');
  expect(ageLabel(30)).toBe('1 d 6 h');
  expect(queueItemTitle(item({ target_kind: 'post' }))).toBe('Post');
  expect(queueItemTitle(item({ target_kind: 'comment' }))).toBe('Comment');
  expect(queueItemTitle(item({ target_kind: 'flag', source: 'age_mismatch' }))).toBe('Age check');
  expect(queueItemTitle(item({ target_kind: 'flag', source: 'auto_text' }))).toBe('Text check');
  expect(queueItemTitle(item({ target_kind: 'flag', source: 'auto_image' }))).toBe('Photo check');
  expect(queueItemTitle(item({ target_kind: 'player' }))).toBe('Player');
  expect(queueItemTitle(item({ target_kind: 'fixture_chat' }))).toBe('Fixture chat');
});
