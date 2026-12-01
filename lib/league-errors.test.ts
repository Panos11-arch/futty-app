import type { PostgrestError } from '@supabase/supabase-js';

import { describeLeagueError } from '@/lib/league-errors';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const err = (message: string) => ({ message }) as PostgrestError;

describe('describeLeagueError', () => {
  // log_match_result opens at the match's end (PR #306) and league fixtures
  // 2 hours after kickoff, so the line must not say "after kickoff".
  it('too_early: log the score after the game', () => {
    expect(describeLeagueError(err('too_early'))).toBe('Too early. Log the score after the game.');
    expect(describeLeagueError(err('too_early'))).not.toMatch(/kickoff/i);
  });
});
