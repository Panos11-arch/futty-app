// N4b-5b: the leagues, tournaments and events files whose words live in
// lib/i18n's words files (the "leagues" key group). The words guard
// (lib/i18n/words-guard.test.ts) keeps English out of them, and the English
// list (tests/english-list.test.ts) keeps them at 0.
// Left out: the founders' tournament admin sheets and form
// (components/competition/tournament/admin-*), which only app/admin/tournaments
// opens, stay English (decision E); tests/english-areas.ts no longer lists them.
export const N4B_5B_FILES = [
  'app/(tabs)/leagues/index.tsx',
  'app/(tabs)/leagues/[id].tsx',
  'app/(tabs)/leagues/coming-soon.tsx',
  'app/(tabs)/leagues/tournament/[id].tsx',
  'app/events.tsx',
  'components/competition/competition-header.tsx',
  'components/competition/dropdown-button.tsx',
  'components/competition/info-line.tsx',
  'components/competition/match-card.tsx',
  'components/competition/matches-tab.tsx',
  'components/competition/option-sheet.tsx',
  'components/competition/overview-tab.tsx',
  'components/competition/pill-tabs.tsx',
  'components/competition/player-stats-tab.tsx',
  'components/competition/power-tab.tsx',
  'components/competition/score-pill.tsx',
  'components/competition/standings-tab.tsx',
  'components/competition/stats-tab.tsx',
  'components/competition/team-link.tsx',
  'components/competition/tournament/entry-pay.tsx',
  'components/competition/tournament/fixture-row.tsx',
  'components/competition/tournament/group-standings.tsx',
  'components/competition/tournament/kit-team-link.tsx',
  'components/competition/tournament/knockout-tab.tsx',
  'components/competition/tournament/registration-sheet.tsx',
  'components/competition/tournament/tournament-matches-tab.tsx',
  'components/competition/tournament/tournament-overview.tsx',
  'components/match/competition-row.tsx',
  'components/match/league-sections.tsx',
  'components/match/leagues-tab.tsx',
  'lib/events.ts',
  'lib/featured-event.ts',
  'lib/league-errors.ts',
  'lib/leagues.ts',
  'lib/match/competition-api.ts',
  // Added (Anghelo, 9 December): unassigned in the split list, 2 strings; the
  // Matches tab's pill and area, so it matches the league page.
  'lib/match/day-fixtures.ts',
  'lib/match/league-directory.ts',
  'lib/match/tournament-api.ts',
  'lib/match/tournament-errors.ts',
  'lib/match/tournament-form.ts',
  'lib/match/use-competition-pins.ts',
  'lib/match/use-tournament.ts',
  'lib/tournament-entry.ts',
  'lib/use-featured-event.ts',
  'lib/use-league-teams.ts',
  'lib/use-leagues.ts',
];

/** The founders' tournament admin screens' parts: English (decision E). */
export const N4B_5B_ADMIN_ONLY = [
  'components/competition/tournament/admin-draw-sheet.tsx',
  'components/competition/tournament/admin-fixture-sheet.tsx',
  'components/competition/tournament/admin-groups-sheet.tsx',
  'components/competition/tournament/admin-squad-sheet.tsx',
  'components/competition/tournament/admin-tournament-form.tsx',
];
