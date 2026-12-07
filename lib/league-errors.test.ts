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

  // R4e: create_team refuses a name another team has (case and spacing folded).
  it('team_name_taken: the name already exists', () => {
    expect(describeLeagueError(err('team_name_taken'))).toBe('This team name already exists.');
  });

  // Premium to play (Panos, 7 December).
  it('squad_not_premium: every player needs Premium', () => {
    expect(describeLeagueError(err('squad_not_premium'))).toBe('Every player in the squad needs Premium.');
  });

  it('premium_required_to_join_team: the team plays in a league', () => {
    expect(describeLeagueError(err('premium_required_to_join_team'))).toBe(
      'This team plays in a league. You need Premium to join it.',
    );
  });

  it('league_format_closed: 9 and 11-a-side are coming soon', () => {
    expect(describeLeagueError(err('league_format_closed'))).toBe('These leagues are coming soon.');
  });

  it('Team Premium is gone: its old code is no longer a line of its own', () => {
    expect(describeLeagueError(err('team_premium_required'))).toBe('team_premium_required');
  });
});
