// N4b-5c: the teams, opponents, levels, rankings and stats files whose words
// live in lib/i18n's words files (the "stats" key group). The words guard
// (lib/i18n/words-guard.test.ts) keeps English out of them, and the English
// list (tests/english-list.test.ts) keeps them at 0.
// Left out: lib/match/mock.ts and lib/match/log-score-mock.ts are test sample
// data, never on screen (as in N4b-5a).

/** Teams, the Team tab, levels and the small match parts 5a left. */
export const N4B_5C_TEAMS = [
  'app/(tabs)/team.tsx',
  'app/team-profile.tsx',
  'app/starting-level.tsx',
  'components/match/balance-teams.tsx',
  'components/match/form-chips.tsx',
  'components/match/name-links.tsx',
  'components/match/pitch.tsx',
  'components/match/player-level.tsx',
  'components/match/result-circle.tsx',
  'lib/match/level-errors.ts',
  'lib/match/levels.ts',
  'lib/teams.ts',
  'lib/use-my-teams.ts',
  'lib/team-kit.ts',
  'lib/xp-tier.ts',
  // Added, not in the split list (Anghelo, 9 December).
  'components/match/team-power-ranking.tsx',
  'components/match/starting-level-form.tsx',
  'lib/match/form.ts',
];

/** Finding an opponent, offers and matchmaking. */
export const N4B_5C_OPPONENTS = [
  'app/matchmaking.tsx',
  'app/browse-teams.tsx',
  'components/match/opponent/browse-filter-sheet.tsx',
  'components/match/opponent/browse-teams-view.tsx',
  'components/match/opponent/challenge-sheet.tsx',
  'components/match/opponent/find-opponent-view.tsx',
  'components/match/opponent/looking-for-games-section.tsx',
  'components/match/opponent/looking-for-games-sheet.tsx',
  'components/match/opponent/opponent-offer-card.tsx',
  'components/match/opponent/opponent-offer-popup.tsx',
  'lib/match/opponent.ts',
  // Added, not in the split list (Anghelo, 9 December).
  'lib/match/use-opponent-offer-popup.ts',
];

/** Profiles, streaks, the Leagues Matches tab and Played venues. */
export const N4B_5C_PROFILE = [
  'components/match/profile-my-teams.tsx',
  'components/match/profile-people-places.tsx',
  'components/match/profile-recent-games.tsx',
  'components/match/profile-season-card.tsx',
  'components/match/profile-top.tsx',
  'components/match/teammates-list.tsx',
  'components/match/follow-button.tsx',
  'components/match/recent-matches.tsx',
  'components/stats/streak-badge-art.tsx',
  'components/stats/streak-badges.tsx',
  'components/stats/streak-card.tsx',
  'lib/match/profile-api.ts',
  'lib/match/profile-summary-api.ts',
  'lib/match/use-profile-summary.ts',
  'lib/use-recent-results.ts',
  'lib/stats/streaks.ts',
  'lib/stats/use-streak.ts',
  // Added, not in the split list (Anghelo, 9 December).
  'components/match/matches-tab.tsx',
  'components/match/matches-filter-sheet.tsx',
  'components/match/venues-list.tsx',
  'components/match/player-match-sections.tsx',
  'components/match/night-header.tsx',
];

/** Rankings, leaderboards, season stats and Team of the Week's words. */
export const N4B_5C_RANKINGS = [
  'app/match/leaderboards.tsx',
  'components/match/season-stats.tsx',
  'components/match/head-to-head.tsx',
  'components/match/leaderboard-list.tsx',
  'components/match/power-ranking-list.tsx',
  'components/match/rankings-header.tsx',
  'components/match/rankings-sheets.tsx',
  'lib/match/power-ranking-api.ts',
  'lib/match/stats-api.ts',
  // Added, not in the split list (Anghelo, 9 December).
  'components/match/rating-badge.tsx',
];

export const N4B_5C_FILES = [...N4B_5C_TEAMS, ...N4B_5C_OPPONENTS, ...N4B_5C_PROFILE, ...N4B_5C_RANKINGS];
