import {
  GAME_FEEDBACK_ERROR_CODES,
  STALE_GAME_FEEDBACK_ERRORS,
  describeGameFeedbackError,
} from '@/lib/match/game-feedback-errors';

describe('describeGameFeedbackError', () => {
  it('has words for every code the server raises', () => {
    expect([...GAME_FEEDBACK_ERROR_CODES].sort()).toEqual(
      ['already_answered', 'comment_too_long', 'demo_not_available', 'invalid_stars', 'not_found', 'not_played', 'too_early'].sort(),
    );
  });

  it('says what happened and what to do, in at most 10 words', () => {
    expect(describeGameFeedbackError({ message: 'comment_too_long' })).toBe('Your comment is too long. Shorten it and send.');
    expect(describeGameFeedbackError({ message: 'already_answered' })).toBe("You've already answered for this game.");
    expect(describeGameFeedbackError({ message: 'anything' })).toBe("That didn't go through. Try again.");
    for (const code of GAME_FEEDBACK_ERROR_CODES) {
      expect(describeGameFeedbackError({ message: code }).split(' ').length).toBeLessThanOrEqual(10);
    }
  });

  it('after these the card closes: the server says the question is gone', () => {
    expect([...STALE_GAME_FEEDBACK_ERRORS].sort()).toEqual(['already_answered', 'demo_not_available', 'not_found', 'not_played']);
  });
});
