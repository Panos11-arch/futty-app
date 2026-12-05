import {
  dismissGameFeedback,
  getGameFeedbackStatus,
  getMyGameFeedbackDue,
  submitGameFeedback,
} from '@/lib/match/game-feedback-api';

let mockCalls: [string, unknown][] = [];
let mockAnswers: Record<string, { data: unknown; error: unknown }> = {};

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (fn: string, args: unknown) => {
      mockCalls.push([fn, args]);
      return Promise.resolve(mockAnswers[fn] ?? { data: null, error: null });
    },
  },
}));

beforeEach(() => {
  mockCalls = [];
  mockAnswers = {};
});

describe('game-feedback-api (N3, spec 05 section 17)', () => {
  it("reads Home's cards", async () => {
    const card = { match_id: 'm1', venue_id: 'v1', venue_name: 'Nuevo Campo', ends_at: '2026-12-04T19:00:00Z' };
    mockAnswers.get_my_game_feedback_due = { data: [card], error: null };
    expect(await getMyGameFeedbackDue()).toEqual({ due: [card], error: null });
    expect(mockCalls).toEqual([['get_my_game_feedback_due', undefined]]);

    mockAnswers.get_my_game_feedback_due = { data: null, error: null };
    expect(await getMyGameFeedbackDue()).toEqual({ due: [], error: null });
    mockAnswers.get_my_game_feedback_due = { data: null, error: { message: 'boom' } };
    expect(await getMyGameFeedbackDue()).toEqual({ due: [], error: { message: 'boom' } });
  });

  it("reads one game's status, with no time limit; someone else's game is no status", async () => {
    mockAnswers.get_game_feedback_status = { data: { due: true, venue_name: 'Nuevo Campo' }, error: null };
    expect(await getGameFeedbackStatus('m1')).toEqual({ status: { due: true, venue_name: 'Nuevo Campo' }, error: null });
    expect(mockCalls).toEqual([['get_game_feedback_status', { p_match_id: 'm1' }]]);

    mockAnswers.get_game_feedback_status = { data: null, error: { message: 'not_found' } };
    expect(await getGameFeedbackStatus('m2')).toEqual({ status: null, error: null });
    mockAnswers.get_game_feedback_status = { data: null, error: { message: 'boom' } };
    expect(await getGameFeedbackStatus('m3')).toEqual({ status: null, error: { message: 'boom' } });
  });

  it('sends only the match id, the stars and the comment; returns the Google link', async () => {
    mockAnswers.submit_game_feedback = { data: { google_review_url: 'https://g.page/r/x' }, error: null };
    expect(await submitGameFeedback('m1', 4, 'Good pitch')).toEqual({
      googleReviewUrl: 'https://g.page/r/x',
      error: null,
    });
    expect(mockCalls).toEqual([['submit_game_feedback', { p_match_id: 'm1', p_stars: 4, p_comment: 'Good pitch' }]]);

    mockAnswers.submit_game_feedback = { data: { google_review_url: null }, error: null };
    expect(await submitGameFeedback('m1', 2, '')).toEqual({ googleReviewUrl: null, error: null });
    expect(mockCalls[1]).toEqual(['submit_game_feedback', { p_match_id: 'm1', p_stars: 2, p_comment: null }]);

    mockAnswers.submit_game_feedback = { data: null, error: { message: 'already_answered' } };
    expect(await submitGameFeedback('m1', 5, null)).toEqual({ googleReviewUrl: null, error: { message: 'already_answered' } });
  });

  it('Not now', async () => {
    expect(await dismissGameFeedback('m1')).toEqual({ error: null });
    expect(mockCalls).toEqual([['dismiss_game_feedback', { p_match_id: 'm1' }]]);
    mockAnswers.dismiss_game_feedback = { data: null, error: { message: 'not_played' } };
    expect(await dismissGameFeedback('m1')).toEqual({ error: { message: 'not_played' } });
  });
});
