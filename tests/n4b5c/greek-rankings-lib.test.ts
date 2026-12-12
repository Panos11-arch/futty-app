// N4b-5c: the rankings and stats words from lib/ and the rankings parts on a
// Greek phone: stats-api's captions, week range, slot labels, stat lines and
// Player of the week line (Team of the Week, N4b-5d, shows them), the power
// ranking's lines, the leaderboard values, the season tiles and the "how"
// sheets. Each is read when shown, so a language switch changes it at once.
// English is pinned word for word by lib/match/stats-api.test.ts,
// lib/match/power-ranking-api.test.ts and the components' own tests.
import { boardValue } from '@/components/match/leaderboard-list';
import { formatChipLabel } from '@/components/match/rankings-header';
import { HOW_IT_WORKS, HOW_ITS_PICKED } from '@/components/match/rankings-sheets';
import { levelLine, playerTiles, teamRecordTiles, teamTiles } from '@/components/match/season-stats';
import { i18n } from '@/lib/i18n';
import {
  breakdownLine,
  categoryLabel,
  expectedLine,
  formatChange,
  rankMove,
  spokenResult,
} from '@/lib/match/power-ranking-api';
import {
  formatRating,
  kindLabel,
  playerOfTheWeekLine,
  scopeCaption,
  SLOT_LABELS,
  statLine,
  weekRangeLabel,
  type LeaderboardRow,
  type PlayerSeasonStats,
  type TeamSeasonStats,
} from '@/lib/match/stats-api';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const GREEK = /[Ͱ-Ͽ]/;

const pick = (over: Partial<{ goals: number; assists: number; clean_sheets: number }>) => ({
  goals: 0,
  assists: 0,
  clean_sheets: 0,
  ...over,
});

const player: PlayerSeasonStats = {
  appearances: 12,
  won: 7,
  drawn: 2,
  lost: 3,
  win_pct: 58,
  goals: 9,
  assists: 4,
  motm: 2,
  average_rating: 7.46,
  rated_matches: 8,
  level_start: 3,
  level_end: 3.4,
};

const team: TeamSeasonStats = {
  played: 10,
  won: 6,
  drawn: 1,
  lost: 3,
  win_pct: 60,
  goals_for: 31,
  goals_against: 20,
  clean_sheets: 2,
  longest_win_run: 1,
  motm: 0,
  average_rating: null,
};

const leader = (over: Partial<LeaderboardRow>): LeaderboardRow => ({
  profile_id: 'p',
  name: 'Eleni',
  appearances: 4,
  goals: 1,
  motm: 1,
  win_pct: 75,
  rank: 1,
  ...over,
});

describe('rankings and stats words on a Greek phone', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('el');
  });
  afterAll(async () => {
    await i18n.changeLanguage('en');
  });

  it('Team of the Week: kind, caption with the Greek format, slot names', () => {
    expect(kindLabel('general')).toBe('Γενική');
    expect(kindLabel('league')).toBe('Πρωτάθλημα');
    expect(scopeCaption({ kind: 'general', format: '7-a-side' })).toBe('7x7 · αγώνες εκτός πρωταθλήματος');
    expect(scopeCaption({ kind: 'league', format: '5-a-side' })).toBe('5x5 · αγώνες πρωταθλήματος');
    expect(SLOT_LABELS).toEqual({ gk: 'Τέρμα', def: 'Άμυνα', mid: 'Κέντρο', fwd: 'Επίθεση' });
  });

  it('the week range in Greek months, Monday to Sunday', () => {
    expect(weekRangeLabel('2026-11-16')).toBe('16–22 Νοε');
    expect(weekRangeLabel('2026-11-30')).toBe('30 Νοε – 6 Δεκ');
  });

  it('stat lines and the Player of the week line, with Greek plurals', () => {
    expect(statLine(pick({ goals: 2, assists: 3 }))).toBe('2 Γκ · 3 Ασ');
    expect(statLine(pick({ goals: 1 }))).toBe('1 Γκ');
    expect(statLine(pick({ assists: 1 }))).toBe('1 Ασ');
    expect(statLine(pick({ clean_sheets: 1 }))).toBe('1 ανέπαφη εστία');
    expect(statLine(pick({ clean_sheets: 2 }))).toBe('2 ανέπαφες εστίες');
    expect(statLine(pick({}))).toBe('');
    expect(playerOfTheWeekLine({ games: 2, goals: 4, assists: 1 })).toBe('2 αγώνες · 4 γκολ, 1 ασίστ');
    expect(playerOfTheWeekLine({ games: 1, goals: 1, assists: 0 })).toBe('1 αγώνας · 1 γκολ');
    expect(playerOfTheWeekLine({ games: 3, goals: 0, assists: 2 })).toBe('3 αγώνες · 2 ασίστ');
    expect(playerOfTheWeekLine({ games: 1, goals: 0, assists: 0 })).toBe('1 αγώνας');
    expect(formatRating(8.44)).toBe('8,4');
  });

  it('the power ranking: moves, categories, breakdown, expected chance, results', () => {
    expect(rankMove(null).spoken).toBe('νέα');
    expect(rankMove(0).spoken).toBe('χωρίς αλλαγή');
    expect(rankMove(2)).toEqual({ direction: 'up', label: '▲2', spoken: 'άνοδος 2' });
    expect(rankMove(-1)).toEqual({ direction: 'down', label: '▼1', spoken: 'πτώση 1' });
    expect(categoryLabel('non_league')).toBe('Εκτός πρωταθλήματος');
    expect(categoryLabel('tournament_knockout')).toBe('Νοκ άουτ');
    expect(categoryLabel('something_else')).toBe('Αγώνας');
    const game = { opponent_name: 'Limassol Lions', goals_for: 3, goals_against: 2, category: 'league' };
    expect(breakdownLine({ ...game, result: 'W' })).toBe('Νίκη επί Limassol Lions 3 : 2 · Πρωτάθλημα');
    expect(breakdownLine({ ...game, result: 'L' })).toBe('Ήττα από Limassol Lions 3 : 2 · Πρωτάθλημα');
    expect(breakdownLine({ ...game, result: 'D' })).toBe('Ισοπαλία με Limassol Lions 3 : 2 · Πρωτάθλημα');
    expect(expectedLine(0.48)).toBe('Αναμενόμενο ποσοστό νίκης 48%');
    expect(['W', 'D', 'L'].map((r) => spokenResult(r as 'W'))).toEqual(['νίκη', 'ισοπαλία', 'ήττα']);
    expect(formatChange(20.84)).toBe('+20,8');
  });

  it('leaderboard values with Greek plurals', () => {
    expect(boardValue(leader({ goals: 1 }), 'goals')).toBe('1 γκολ');
    expect(boardValue(leader({ goals: 12 }), 'goals')).toBe('12 γκολ');
    expect(boardValue(leader({ motm: 1 }), 'motm')).toBe('1 βραβείο');
    expect(boardValue(leader({ motm: 3 }), 'motm')).toBe('3 βραβεία');
    expect(boardValue(leader({}), 'win_rate')).toBe('75%');
  });

  it('season tiles, the record letters (spoken in full) and the level line', () => {
    expect(playerTiles(player).map((t) => t.label)).toEqual([
      'Αγώνες',
      'Ποσοστό νικών',
      'Ν-Ι-Η',
      'Γκολ',
      'Ασίστ',
      'Αστέρι του αγώνα',
      'Μέση βαθμολογία',
    ]);
    expect(playerTiles(player).find((t) => t.id === 'Avg rating')?.value).toBe('7,5');
    expect(teamTiles(team).find((t) => t.id === 'Best run')?.value).toBe('1 νίκη');
    expect(teamTiles({ ...team, longest_win_run: 4 }).find((t) => t.id === 'Best run')?.value).toBe('4 νίκες');
    expect(teamRecordTiles(team).map((t) => [t.label, t.spoken])).toEqual([
      ['Α', 'Αγώνες'],
      ['Ν', 'Νίκες'],
      ['Ι', 'Ισοπαλίες'],
      ['Η', 'Ήττες'],
    ]);
    expect(levelLine(player, 'year')).toBe('Επίπεδο από 3,0 σε 3,4 φέτος');
    expect(levelLine(player, 'all')).toBe('Επίπεδο από 3,0 σε 3,4 μέχρι τώρα');
  });

  it('the format chips and the "how" sheets', () => {
    expect(formatChipLabel('5-a-side')).toBe('5x5');
    // Bug hunt 12 Dec (bug 17): every chip reads alike.
    expect(formatChipLabel('9-a-side')).toBe('9x9');
    expect([...HOW_ITS_PICKED, ...HOW_IT_WORKS].every((line) => GREEK.test(line))).toBe(true);
    expect(HOW_ITS_PICKED[0]).toBe('Επιλέγονται μόνο μέλη του Futty Premium');
    expect(HOW_IT_WORKS).toHaveLength(5);
  });
});

describe('a language switch changes the words at once', () => {
  afterAll(async () => {
    await i18n.changeLanguage('en');
  });

  it('English, then Greek, then English again', async () => {
    await i18n.changeLanguage('en');
    expect(SLOT_LABELS.fwd).toBe('Striker');
    expect(HOW_IT_WORKS[0]).toBe('Everyone starts at 1000');
    expect(weekRangeLabel('2026-11-30')).toBe('30 Nov – 6 Dec');
    await i18n.changeLanguage('el');
    expect(SLOT_LABELS.fwd).toBe('Επίθεση');
    expect(HOW_IT_WORKS[0]).toBe('Όλες οι ομάδες ξεκινούν από 1000');
    expect(weekRangeLabel('2026-11-30')).toBe('30 Νοε – 6 Δεκ');
    await i18n.changeLanguage('en');
    expect(kindLabel('general')).toBe('General');
  });
});
