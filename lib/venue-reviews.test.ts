// N3b: the venue's public reviews from the app's side. The app sends only
// ids, stars and text; the server decides who is "A player", blocks and
// staff. Comments and replies go through review-text; its refusals become
// one line (Community's for flagged text and a check that failed).
const mockRpc = jest.fn();
const mockInvoke = jest.fn();
const mockInsert = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    from: (table: string) => ({ insert: (row: unknown) => mockInsert(table, row) }),
  },
}));
const mockReadFunctionError = jest.fn();
jest.mock('@/lib/edge-functions', () => ({ readFunctionError: (e: unknown) => mockReadFunctionError(e) }));

import {
  deleteReviewReply,
  fetchVenueDashboardReviews,
  fetchMyReviewShowsName,
  fetchVenueReviews,
  reportReview,
  reviewTextErrorMessage,
  saveReviewReply,
  sendFeedbackComment,
  venueReviewsHref,
} from '@/lib/venue-reviews';

beforeEach(() => {
  mockRpc.mockReset();
  mockInvoke.mockReset();
  mockInsert.mockReset();
  mockReadFunctionError.mockReset();
});

function refusedBy(code: string, category?: string) {
  mockInvoke.mockResolvedValue({ data: null, error: new Error('non-2xx') });
  mockReadFunctionError.mockResolvedValue({ message: code, body: { error: code, ...(category ? { category } : {}) } });
}

describe('fetchVenueReviews', () => {
  it('asks the server for one page and keeps what it says', async () => {
    mockRpc.mockResolvedValue({
      data: { can_reply: true, reviews: [{ id: 'r1' }], has_more: true },
      error: null,
    });
    const page = await fetchVenueReviews('v1', '2026-12-01T10:00:00Z', 3);
    expect(mockRpc).toHaveBeenCalledWith('venue_reviews', { p_venue_id: 'v1', p_before: '2026-12-01T10:00:00Z', p_limit: 3 });
    expect(page).toEqual({ can_reply: true, reviews: [{ id: 'r1' }], has_more: true });
  });

  it('anything but a clear true is no reply and no more', async () => {
    mockRpc.mockResolvedValue({ data: { reviews: null }, error: null });
    expect(await fetchVenueReviews('v1', null, 3)).toEqual({ can_reply: false, reviews: [], has_more: false });
  });

  it('a failed load throws one line', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'venue_not_found' } });
    await expect(fetchVenueReviews('v1', null, 3)).rejects.toThrow("Couldn't load reviews. Try again.");
  });
});

describe('fetchVenueDashboardReviews (Panos, 7 December)', () => {
  it('reads the staff list: every review, blocks or not', async () => {
    mockRpc.mockResolvedValue({
      data: { can_reply: true, reviews: [{ id: 'r1', name: null, avatar: null }], has_more: false },
      error: null,
    });
    const page = await fetchVenueDashboardReviews('v1', null, 3);
    expect(mockRpc).toHaveBeenCalledWith('venue_dashboard_reviews', { p_venue_id: 'v1', p_before: null, p_limit: 3 });
    expect(page.reviews[0]).toEqual({ id: 'r1', name: null, avatar: null });
  });

  it('not staff (not_found) or a failed load throws one line', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    await expect(fetchVenueDashboardReviews('v1', null, 3)).rejects.toThrow("Couldn't load reviews. Try again.");
  });
});

describe('venueReviewsHref', () => {
  it('the venue page’s See all, and the dashboard’s', () => {
    expect(venueReviewsHref('v1')).toBe('/venue-reviews/v1');
    expect(venueReviewsHref('v1', 'dashboard')).toEqual({ pathname: '/venue-reviews/[id]', params: { id: 'v1', view: 'dashboard' } });
  });
});

describe('fetchMyReviewShowsName', () => {
  it('the server decides; anything unclear is unknown', async () => {
    mockRpc.mockResolvedValueOnce({ data: false, error: null });
    expect(await fetchMyReviewShowsName()).toBe(false);
    expect(mockRpc).toHaveBeenCalledWith('my_review_shows_name');
    mockRpc.mockResolvedValueOnce({ data: true, error: null });
    expect(await fetchMyReviewShowsName()).toBe(true);
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    expect(await fetchMyReviewShowsName()).toBeNull();
    mockRpc.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchMyReviewShowsName()).toBeNull();
  });
});

describe('sendFeedbackComment', () => {
  it('sends the match, the stars and the trimmed comment to review-text', async () => {
    mockInvoke.mockResolvedValue({ data: { google_review_url: 'https://g.page/r/x' }, error: null });
    expect(await sendFeedbackComment('m1', 4, '  Good pitch  ')).toEqual({ googleReviewUrl: 'https://g.page/r/x', error: null });
    expect(mockInvoke).toHaveBeenCalledWith('review-text', {
      body: { kind: 'feedback', match_id: 'm1', stars: 4, comment: 'Good pitch' },
    });
  });

  it("flagged text: Community's line with what it looks like", async () => {
    refusedBy('text_flagged', 'harassment');
    expect(await sendFeedbackComment('m1', 1, 'x')).toEqual({
      googleReviewUrl: null,
      error: { code: 'text_flagged', message: "This comment can't be published: it looks like harassment" },
    });
  });

  it("the check isn't available: Community's line", async () => {
    refusedBy('check_unavailable');
    expect((await sendFeedbackComment('m1', 1, 'x')).error).toEqual({
      code: 'check_unavailable',
      message: "Couldn't post right now, try again.",
    });
  });

  it("the game's own refusals keep their words", async () => {
    refusedBy('already_answered');
    expect((await sendFeedbackComment('m1', 1, 'x')).error?.message).toBe("You've already answered for this game.");
  });

  it('guidelines not agreed', async () => {
    refusedBy('guidelines_required');
    expect((await sendFeedbackComment('m1', 1, 'x')).error).toEqual({
      code: 'guidelines_required',
      message: 'Agree to the guidelines to post.',
    });
  });

  it('a thrown call is the fallback line', async () => {
    mockInvoke.mockRejectedValue(new Error('offline'));
    expect((await sendFeedbackComment('m1', 1, 'x')).error).toEqual({ code: 'unknown', message: 'Something went wrong. Try again.' });
  });
});

describe('saveReviewReply and deleteReviewReply', () => {
  it('sends the review and the trimmed reply', async () => {
    mockInvoke.mockResolvedValue({ data: { reply_id: 'rr1' }, error: null });
    expect(await saveReviewReply('r1', ' Thanks! ')).toEqual({ error: null });
    expect(mockInvoke).toHaveBeenCalledWith('review-text', { body: { kind: 'reply', review_id: 'r1', body: 'Thanks!' } });
  });

  it.each([
    ['reply_empty', 'Write a reply first.'],
    ['reply_too_long', 'Your reply is too long. Shorten it and save.'],
    ['not_found', "This review isn't available."],
    ['text_flagged', "This comment can't be published."],
  ])('%s: one line', async (code, line) => {
    refusedBy(code);
    expect((await saveReviewReply('r1', 'x')).error).toEqual({ code, message: line });
  });

  it('delete: the review id only', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    expect(await deleteReviewReply('r1')).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('delete_venue_review_reply', { p_review_id: 'r1' });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    expect(await deleteReviewReply('r1')).toBe("This review isn't available.");
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await deleteReviewReply('r1')).toBe("Couldn't delete. Try again.");
  });
});

describe('reportReview', () => {
  it('stores a report with the review or reply id; the server binds who it is about', async () => {
    mockInsert.mockResolvedValue({ error: null });
    expect(await reportReview('me', 'venue_review', 'r1', 'Spam')).toBeNull();
    expect(mockInsert).toHaveBeenCalledWith('reports', {
      reporter_id: 'me',
      reported_user_id: null,
      context: 'venue_review',
      context_id: 'r1',
      reason: 'Spam',
    });
    await reportReview('me', 'venue_review_reply', 'rr1', 'Hate');
    expect(mockInsert).toHaveBeenLastCalledWith('reports', expect.objectContaining({ context: 'venue_review_reply', context_id: 'rr1' }));
  });

  it.each([
    ['not_found', "This review isn't available."],
    ['cannot_report_self', "You can't report this."],
    ['boom', "Couldn't send the report. Try again."],
  ])('%s: one line', async (code, line) => {
    mockInsert.mockResolvedValue({ error: { message: code } });
    expect(await reportReview('me', 'venue_review', 'r1', 'Spam')).toBe(line);
  });
});

describe('reviewTextErrorMessage', () => {
  it('the account checks use Community’s lines', () => {
    expect(reviewTextErrorMessage('account_suspended', null, 'reply')).toBe('Your account is suspended. See your notifications.');
    expect(reviewTextErrorMessage('not_found', null, 'feedback')).toBe("We couldn't find this game.");
  });
});
