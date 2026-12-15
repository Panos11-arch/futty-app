// The Team of the Week area in the language shown (WORDS-GREEK-GAMES,
// Anghelo, 11 December). team_of_the_week.area_name is English, written by
// the server: 'All Cyprus', a league's name ('Season ' || n and 'Division ' || n
// for the leagues the server makes), a venue's city or a venue's name. Until
// the server sends codes instead (CLEAN-NAMES, which removes this matching):
// - all: the words files' All Cyprus;
// - city: area_key is the city in lower case ('limassol'), named by the
//   leagues' city words; a city the app doesn't know stays as sent;
// - league: only the server's own exact names are matched; a name someone
//   typed stays as sent;
// - venue: a venue's name is data.
import { cityLabel } from '@/lib/city-label';
import { t } from '@/lib/i18n';
import type { TeamOfTheWeek } from '@/lib/match/stats-api';

const SEASON = /^Season (\d+)$/;
const DIVISION = /^Division (\d+)$/;

/** Review on PR 543: a division's name in the app's language. The server
 *  names the divisions it makes 'Division ' || n (form_new_division,
 *  20261126230000_match_s10_league_seasons.sql) and sends no number, so the
 *  number is read from exactly that name: «Κατηγορία 1» / "Division 1". Any
 *  other name stays as stored. Shown on the standings (competition-api
 *  re-exports it) and as a Team of the Week area. */
export function divisionName(name: string): string {
  const m = DIVISION.exec(name);
  return m ? t('leagues.page.divisionNumber', { n: Number(m[1]) }) : name;
}

export function totwAreaText(row: Pick<TeamOfTheWeek, 'area' | 'area_key' | 'area_name'>): string {
  switch (row.area) {
    case 'all':
      return t('games.totw.allCyprus');
    case 'city':
      // The one city helper (city names in Greek, 14 December): as sent when it has no words.
      return cityLabel(row.area_name);
    case 'league': {
      const season = SEASON.exec(row.area_name);
      if (season) return t('leagues.page.seasonNumber', { n: Number(season[1]) });
      // Every division the server makes, «Κατηγορία n» (review on PR 543).
      return divisionName(row.area_name);
    }
    default:
      return row.area_name;
  }
}
