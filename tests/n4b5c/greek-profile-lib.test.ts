// N4b-5c: the profile and stats words built in lib/ (profile facts, follows,
// the level line, season tiles, team rows, recent results, streak badges) in
// Greek, read when shown so they follow a language change. Streak badge
// names are the glossary's six tier names. English is pinned word for word by
// lib/match/profile-summary-api.test.ts, lib/stats/streaks.test.ts and
// lib/use-recent-results.test.ts.
import { i18n } from '@/lib/i18n';
import glossary from '@/lib/i18n/greek-glossary.json';
import { publicNamesFrom } from '@/lib/match/profile-api';
import {
  followFacts,
  goalsAssistsLabel,
  levelRightLabel,
  levelRightSpoken,
  profileFacts,
  seasonTiles,
  teamSubtitle,
  venueGamesLabel,
} from '@/lib/match/profile-summary-api';
import { streakBadgeName, weeksLabel, type StreakBadgeKey } from '@/lib/stats/streaks';
import { resultKindLabel } from '@/lib/use-recent-results';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const season = { formats: [], games: 24, wins: 14, goals: 19, assists: 11, motm: 4, avgRating: 7.25, totw: 3, showedUpPct: 92 };

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('profile and stats words in Greek', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('el');
  });

  it('profile facts: position, foot and area in Greek, the handle as it is', () => {
    expect(profileFacts({ username: 'maria', city: 'Limassol', position: 'Midfielder', preferred_foot: 'Right' })).toEqual([
      '@maria',
      'Λεμεσός',
      'Κέντρο',
      'Δεξί πόδι',
    ]);
    expect(profileFacts({ username: null, city: 'Kyrenia', position: null, preferred_foot: 'Both' })).toEqual(['Kyrenia', 'Και τα δύο πόδια']);
  });

  it('follows: «Ακόλουθοι: {count}» in every form (no masculine singular)', () => {
    expect(followFacts({ followers: 1, following: 0 })).toEqual(['Ακόλουθοι: 1', 'Ακολουθεί: 0']);
    expect(followFacts({ followers: 1234, following: 96 })).toEqual(['Ακόλουθοι: 1234', 'Ακολουθεί: 96']);
  });

  it('the level line, shown and spoken, with the decimal comma', () => {
    expect(levelRightLabel(null)).toBe('από 10,0');
    expect(levelRightLabel(0.2)).toBe('από 10,0 · ▲0,2 αυτόν τον μήνα');
    expect(levelRightLabel(-0.34)).toBe('από 10,0 · ▼0,3 αυτόν τον μήνα');
    expect(levelRightSpoken(0.2)).toBe('από 10,0 · άνοδος 0,2 αυτόν τον μήνα');
    expect(levelRightSpoken(-0.34)).toBe('από 10,0 · πτώση 0,3 αυτόν τον μήνα');
    expect(levelRightSpoken(0)).toBe('από 10,0');
  });

  it('season tiles in Greek, the rating with a comma', () => {
    expect(seasonTiles(season).map((t) => [t.label, t.value])).toEqual([
      ['Αγώνες', '24'],
      ['Γκολ', '19'],
      ['Ασίστ', '11'],
      ['Μέση βαθμολογία', '7,3'],
      ['Νίκες', '14'],
      ['Αστέρι του αγώνα', '4'],
      ['Ομάδα της εβδομάδας', '3'],
      ['Παρουσία', '92%'],
    ]);
  });

  it('a team row: the role (glossary) and the area', () => {
    expect(teamSubtitle('captain', 'Limassol')).toBe('Αρχηγός · Λεμεσός');
    expect(teamSubtitle('player', null)).toBe('Μέλος');
    expect(teamSubtitle('substitute', null)).toBe('Αναπληρωματικός/ή');
    expect(teamSubtitle('', null)).toBe('');
  });

  it('games, goals and assists', () => {
    expect(venueGamesLabel(1)).toBe('1 αγώνας');
    expect(venueGamesLabel(9)).toBe('9 αγώνες');
    expect(goalsAssistsLabel(2, 1)).toBe('2 Γκ · 1 Ασ');
    expect(goalsAssistsLabel(0, 0)).toBe('');
  });

  it('a nameless player shows the profile fallback name', () => {
    expect(publicNamesFrom([{ id: 'p1', username: null, full_name: null }]).names.p1).toBe('Μέλος Futty');
  });

  it('what kind of game a recent result was', () => {
    expect(resultKindLabel({ kind: 'league' })).toBe('Πρωτάθλημα');
    expect(resultKindLabel({ kind: 'friendly' })).toBe('Φιλικό');
    expect(resultKindLabel({ kind: 'match', matchKind: 'pickup' })).toBe('Ανοιχτός αγώνας');
    expect(resultKindLabel({ kind: 'match', matchKind: 'named' })).toBe('Αγώνας ομάδων');
  });

  it('weeks, with Greek plurals', () => {
    expect(weeksLabel(1)).toBe('1 εβδομάδα');
    expect(weeksLabel(3)).toBe('3 εβδομάδες');
  });

  it('streak badge names are the glossary’s six tier names', () => {
    const terms = (glossary as { terms: { en: string[]; el: string }[] }).terms;
    const keys: StreakBadgeKey[] = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'champion'];
    const english = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Champion'];
    keys.forEach((key, i) => {
      const term = terms.find((t) => t.en.includes(english[i]));
      expect(streakBadgeName(key, english[i])).toBe(term?.el);
    });
    expect(keys.map((k) => streakBadgeName(k, 'x'))).toEqual(['Χάλκινο', 'Ασημένιο', 'Χρυσό', 'Πλατινένιο', 'Διαμαντένιο', 'Κορυφαίο']);
    // A badge from a newer server keeps the server's own name.
    expect(streakBadgeName('ruby' as StreakBadgeKey, 'Ruby')).toBe('Ruby');
  });
});

describe('a language change', () => {
  it('the same helpers follow it, with no words fixed at import', async () => {
    await i18n.changeLanguage('el');
    expect(weeksLabel(2)).toBe('2 εβδομάδες');
    expect(streakBadgeName('gold', 'Gold')).toBe('Χρυσό');
    await i18n.changeLanguage('en');
    expect(weeksLabel(2)).toBe('2 weeks');
    expect(streakBadgeName('gold', 'Gold')).toBe('Gold');
    expect(followFacts({ followers: 1, following: 2 })).toEqual(['1 follower', '2 following']);
    expect(levelRightSpoken(0.2)).toBe('of 10.0 · up 0.2 this month');
    expect(resultKindLabel({ kind: 'match', matchKind: 'pickup' })).toBe('Pickup game');
  });
});
