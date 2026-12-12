// Team level on the Team tab (12 December): match-record.md point 6 replaces
// XP with the level, and spec 05 makes a team's level the average of its
// regular players. The server's team_level (S20C) works it out for a format:
// regulars, provisional and one decimal are its rules. The Team tab asks for
// the team's first saved format (Looking for games), as the captain's
// section does (Anghelo, 12 December); no saved format, no level. Both
// reads already exist (team members may read their team's saved formats).
import { useCallback } from 'react';

import { fetchLookingForGames, fetchTeamLevel } from '@/lib/match/opponent';
import { useLoad } from '@/lib/match/use-match-result';

export type TeamLevel = { format: string | null; level: number | null; provisional: boolean };

const NONE: TeamLevel = { format: null, level: null, provisional: false };

export function useTeamLevel(teamId: string) {
  const load = useCallback(async (): Promise<{ value: TeamLevel } | { error: string }> => {
    try {
      const saved = await fetchLookingForGames(teamId);
      const format = saved?.formats[0] ?? null;
      if (!format) return { value: NONE };
      const level = await fetchTeamLevel(teamId, format);
      return { value: { format, level: level?.level ?? null, provisional: level?.provisional ?? false } };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [teamId]);
  return useLoad<TeamLevel>(load, teamId);
}
