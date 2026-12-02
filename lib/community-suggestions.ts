// R2: how many search suggestions fit between the Community search field and
// the keyboard. On a tall phone all of them (the list scrolls by itself); on
// a small one only whole rows that fit, so none hides behind the keyboard.
// Submitting always shows every result.

/** The suggestion list at its tallest: five rows and its padding. */
const LIST_MAX = 316;
const ROW = 60;
/** The list's padding and its two headings. */
const CHROME = 72;

export function suggestionRows(space: number): number {
  if (space <= 0 || space >= LIST_MAX) return Infinity;
  return Math.max(1, Math.floor((space - CHROME) / ROW));
}

/** Players and teams share the rows; a kind with too few leaves its rows to the other. */
export function fitSuggestions<P, T>(players: P[], teams: T[], rows: number): [P[], T[]] {
  if (players.length + teams.length <= rows) return [players, teams];
  const forTeams = Math.min(teams.length, Math.max(Math.floor(rows / 2), rows - players.length));
  return [players.slice(0, rows - forTeams), teams.slice(0, forTeams)];
}
