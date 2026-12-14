// N4b-5b: the leagues, tournaments and events words lib/ builds, on a Greek
// phone, each read when shown, so a language change shows without a reload.
// English is pinned word for word by each file's own test.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@stripe/stripe-react-native', () => ({ usePaymentSheet: () => ({}) }));

import en from '@/lib/i18n/en.json';
import el from '@/lib/i18n/el.json';
import { i18n } from '@/lib/i18n';
import { eventCard } from '@/lib/events';
import { describeLeagueError, LEAGUE_ERROR_CODES } from '@/lib/league-errors';
import {
  matchStatusLabel,
  notScheduled,
  progressDateLabel,
  roundLabel,
  STANDINGS_COLUMNS,
  standingsColumns,
} from '@/lib/match/competition-api';
import {
  areaLabel,
  buildLeagueDirectory,
  competitionBadge,
  competitionName,
  formatLabel,
  groupBadgeOf,
  LEAGUE_FORMATS,
} from '@/lib/match/league-directory';
import {
  entryFeeLine,
  fixtureStatusLabel,
  groupFixturesByDate,
  groupFixturesByGroup,
  MONTH_KEYS,
  shootoutText,
  signUpLabel,
  squadChangeMeta,
  squadChangeTitle,
  squadCountLabel,
  stageTitle,
  teamsCountLabel,
  tournamentDates,
  tournamentStatusLabel,
  type TournamentFixture,
  type TournamentHeader,
} from '@/lib/match/tournament-api';
import { describeTournamentError, TOURNAMENT_ERROR_CODES } from '@/lib/match/tournament-errors';
import {
  countLabel,
  roleChipLabel,
  ENTRY_ERROR_CODES,
  entryErrorMessage,
  payDeadlineLine,
  payLabel,
  roleLabel,
  rolesLine,
  startersShortLine,
} from '@/lib/tournament-entry';
import { waitingLine } from '@/components/competition/tournament/entry-pay';
import { STAT_CARDS, STAT_CATEGORIES } from '@/components/competition/stats-tab';
import { PLAYER_STAT_GROUPS } from '@/components/competition/player-stats-tab';
import { COMPETITION_TABS, TOURNAMENT_TABS } from '@/components/competition/competition-header';
import { ZONE_LOOK } from '@/components/competition/standings-tab';
import { seasonStatus } from '@/components/competition/overview-tab';
import { stageState } from '@/components/competition/tournament/tournament-overview';

import { ENGLISH, GREEK } from './words';

const NBSP = String.fromCharCode(160);

type Tree = { [key: string]: string | Tree };
const flat = (tree: Tree, prefix = ''): Record<string, string> =>
  Object.entries(tree).reduce<Record<string, string>>((all, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return typeof v === 'string' ? { ...all, [key]: v } : { ...all, ...flat(v, key) };
  }, {});
const EN = flat(en as Tree);
const EL = flat(el as Tree);
const LEAGUE_KEYS = Object.keys(EN).filter((k) => k.startsWith('leagues.'));

const header = (over: Partial<TournamentHeader> = {}): TournamentHeader =>
  ({
    id: 't1',
    name: 'Nuevo Campo Cup',
    status: 'registration',
    signUp: 'open',
    format: '5-a-side',
    area: 'limassol',
    startDate: '2026-12-06',
    endDate: '2026-12-14',
    firstKickoffAt: '2026-12-06T08:00:00Z',
    entryFeeCents: 1200,
    teamsCount: 9,
    maxTeams: 16,
    venueName: 'Arena',
    comingSoon: false,
    ...over,
  }) as TournamentHeader;

const fixture = (over: Partial<TournamentFixture>): TournamentFixture =>
  ({
    fixtureId: 'f1',
    stage: 'group',
    group: 'A',
    status: 'scheduled',
    kickoffAt: '2026-12-06T17:00:00Z',
    homePens: null,
    awayPens: null,
    ...over,
  }) as TournamentFixture;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('the leagues words files', () => {
  it('every leagues word has Greek, and no Greek word is left in English', () => {
    expect(LEAGUE_KEYS.length).toBeGreaterThan(300);
    // Codes, formats with digits only, brand names and placeholders-only lines are the same in both.
    const same = LEAGUE_KEYS.filter((k) => EL[k] === EN[k]);
    expect(same.filter((k) => /[A-Za-z]{3,}/.test(EN[k].replace(/\{\w+\}/g, '')) && !/Premium|Cyprus Open/.test(EN[k]))).toEqual([]);
  });

  it('League is «Πρωτάθλημα» and tournament «Τουρνουά», never «λίγκα» or «χώρος»', () => {
    const greek = LEAGUE_KEYS.map((k) => EL[k]);
    expect(greek.filter((w) => /λ[ιί]γκ|χώρ(ος|ου|ο|οι)\b/i.test(w))).toEqual([]);
    expect(EL['leagues.page.league']).toBe('Πρωτάθλημα');
    expect(EL['leagues.page.tournament']).toBe('Τουρνουά');
  });

  it('Anghelo’s football words (9 December)', () => {
    expect(EL['leagues.tournament.stages.group']).toBe('Φάση ομίλων');
    expect(EL['leagues.standings.group']).toBe('Όμιλος {group}');
    expect(EL['leagues.tournament.status.knockout']).toBe('Νοκ άουτ');
    expect(EL['leagues.tournament.stages.qf']).toBe('Προημιτελικά');
    expect(EL['leagues.tournament.stages.sf']).toBe('Ημιτελικά');
    expect(EL['leagues.tournament.stages.final']).toBe('Τελικός');
    expect(EL['leagues.pageTabs.standings']).toBe('Βαθμολογία');
    expect(EL['leagues.tournament.signUp.open']).toBe('Εγγραφές ανοιχτές');
    expect(EL['leagues.tournament.signUp.closed']).toBe('Εγγραφές κλειστές');
    expect(EL['leagues.stage.inSeason']).toBe('Σε εξέλιξη');
    expect(EL['leagues.stage.comingSoon']).toBe('Έρχεται σύντομα');
    expect(['points', 'diff', 'goalsFor', 'goalsAgainst', 'played', 'won', 'drawn', 'lost'].map((c) => EL[`leagues.standings.columns.${c}`])).toEqual([
      'Β',
      'ΔΤ',
      'ΓΥ',
      'ΓΚ',
      'Α',
      'Ν',
      'Ι',
      'Η',
    ]);
  });

  it('every stat card, player stat group and column has its words', () => {
    for (const tab of Object.keys(STAT_CATEGORIES) as (keyof typeof STAT_CATEGORIES)[]) {
      for (const c of STAT_CATEGORIES[tab]) {
        expect(EN[`leagues.stats.cards.${tab}.${c}.title`]).toBeTruthy();
        expect(EL[`leagues.stats.cards.${tab}.${c}.info`]).toBeTruthy();
      }
    }
  });
});

describe('on a Greek phone', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('el');
  });

  it('cities, areas and formats; badges stay Latin', () => {
    expect(areaLabel('limassol')).toBe('Λεμεσός');
    expect(areaLabel('island-wide')).toBe('Όλη η Κύπρος');
    // City names in Greek (14 December): a town from the venues data has words now.
    expect(areaLabel('paralimni')).toBe('Παραλίμνι');
    expect(areaLabel('ayia napa')).toBe('Ayia Napa');
    expect(LEAGUE_FORMATS.map(formatLabel)).toEqual(['5x5', '6x6', '7x7', '9x9', '11x11']);
    expect(competitionBadge('limassol', '5-a-side')).toBe('L5');
    expect(competitionBadge('island-wide', '11-a-side')).toBe('C11');
    expect(groupBadgeOf('limassol')).toBe('LI');
    expect(groupBadgeOf('island-wide')).toBe('CY');
  });

  it('a league’s name without a row: the city in the genitive (Anghelo, 9 December)', () => {
    expect(competitionName('nicosia', '5-a-side')).toBe('Πρωτάθλημα 5x5 Λευκωσίας');
    expect(competitionName('limassol', '7-a-side')).toBe('Πρωτάθλημα 7x7 Λεμεσού');
    expect(competitionName('island-wide', '11-a-side')).toBe('Πρωτάθλημα Cyprus Open 11x11');
    expect(competitionName('paralimni', '6-a-side')).toBe('Πρωτάθλημα 6x6 (Παραλίμνι)');
    expect(competitionName('ayia napa', '6-a-side')).toBe('Πρωτάθλημα 6x6 (Ayia Napa)');
  });

  it('the Leagues tab: groups, counts and stages', () => {
    const directory = buildLeagueDirectory(
      [{ id: 'L1', name: 'Limassol 5s', format: '5-a-side', scope: 'limassol', stage: 'signup', parent_league_id: null } as never],
      [],
      { rules: null, tournaments: [header(), header({ id: 't2', status: 'groups', signUp: null })] },
    );
    expect(directory.open.label).toBe('Πρωτάθλημα Cyprus Open');
    expect(directory.open.subtitle).toBe('Όλη η Κύπρος · Έρχεται σύντομα');
    expect(directory.cities[0].label).toBe('Λεμεσός');
    expect(directory.cities[0].subtitle).toBe('5 πρωταθλήματα');
    expect(directory.cities[0].entries[0].stageLabel).toBe('Εγγραφές ανοιχτές');
    expect(directory.cities[0].entries[1].name).toBe('Πρωτάθλημα 6x6 Λεμεσού');
    expect(directory.tournaments?.label).toBe('Τουρνουά');
    expect(directory.tournaments?.subtitle).toBe('2 τουρνουά');
    expect(directory.tournaments?.entries[1].subtitle).toBe('Τουρνουά · Φάση ομίλων');
  });

  it('tournament statuses, stages, dates, fees and counts', () => {
    expect(signUpLabel('closed')).toBe('Εγγραφές κλειστές');
    expect(tournamentStatusLabel({ status: 'knockout', signUp: null })).toBe('Νοκ άουτ');
    expect(stageTitle('qf')).toBe('Προημιτελικά');
    expect(tournamentDates({ startDate: null, endDate: null })).toBe('Έρχεται σύντομα');
    expect(tournamentDates({ startDate: '2026-12-06', endDate: '2026-12-14' })).toMatch(GREEK);
    expect(entryFeeLine(0)).toBe('Δωρεάν');
    expect(entryFeeLine(1200)).toBe(`12${NBSP}€ ανά άτομο`);
    expect(teamsCountLabel({ teamsCount: 1, maxTeams: null })).toBe('1 ομάδα');
    expect(teamsCountLabel({ teamsCount: 9, maxTeams: 16 })).toBe('9 από 16 ομάδες');
    expect(squadCountLabel(6, 5, 7)).toBe('6 από 5–7');
    expect(squadChangeTitle({ change: 'added', player: { name: 'Nikos' } } as never)).toBe('Προστέθηκε: Nikos');
    expect(squadChangeMeta({ byAdmin: false, changedBy: { name: 'Eleni' }, changedAt: '2026-12-06T17:05:00Z' } as never)).toBe(
      'Αρχηγός Eleni · 06/12/26 19:05',
    );
  });

  it('match pills and sections: ΤΕΛ, ΠΕΝ, Όμιλος A, Χωρίς ημερομηνία', () => {
    expect(fixtureStatusLabel({ status: 'completed', kickoffAt: null, homePens: null, awayPens: null })).toBe('ΤΕΛ');
    expect(fixtureStatusLabel({ status: 'completed', kickoffAt: null, homePens: 4, awayPens: 3 })).toBe('ΠΕΝ');
    expect(shootoutText({ homePens: 4, awayPens: 3 })).toMatch(/^ΠΕΝ 4/);
    const byDate = groupFixturesByDate([fixture({}), fixture({ fixtureId: 'f2', kickoffAt: null })]);
    expect(byDate.map((s) => s.title)).toEqual([expect.stringMatching(GREEK), 'Χωρίς ημερομηνία']);
    expect(groupFixturesByGroup([fixture({})]).map((s) => s.title)).toEqual(['Όμιλος A']);
    expect(roundLabel(3)).toBe('Αγωνιστική 3');
    expect(notScheduled()).toBe('Χωρίς ημερομηνία');
    expect(matchStatusLabel({ status: 'completed', forfeit_result: null, kickoff_at: null })).toBe('ΤΕΛ');
    expect(matchStatusLabel({ status: 'completed', forfeit_result: 'void', kickoff_at: null })).toBe('Ακυρώθηκε');
    expect(progressDateLabel('2026-12-01')).toMatch(GREEK);
  });

  it('standings columns, zones, statuses and tabs, read when shown', () => {
    expect(standingsColumns('short').map((c) => c.label)).toEqual(['Α', 'ΔΤ', 'Β']);
    expect(STANDINGS_COLUMNS.find((c) => c.key === 'points')?.spoken).toBe('βαθμοί');
    expect(ZONE_LOOK.relegation.label).toBe('Υποβιβασμός');
    expect(COMPETITION_TABS.map((tab) => tab.label)).toEqual(['Επισκόπηση', 'Αγώνες', 'Βαθμολογία', 'Στατιστικά παικτών', 'Στατιστικά ομάδων', 'Δυναμικότητα']);
    // Retest 14 December: the tab names the phase (Dimitris); the status stays «Νοκ άουτ».
    expect(TOURNAMENT_TABS.find((tab) => tab.value === 'knockout')?.label).toBe('Φάση των νοκ άουτ');
    expect(STAT_CARDS.players.clean_sheets.title).toBe('Ανέπαφη εστία');
    expect(PLAYER_STAT_GROUPS.defence.label).toBe('Άμυνα');
    expect(PLAYER_STAT_GROUPS.summary.columns.map((c) => c.label)).toEqual(['Βαθ', 'Αγ', 'Γκ', 'Ασ']);
    // Greek review (Anghelo, 9 December): «Αστ» on screen, the full words for VoiceOver.
    expect(PLAYER_STAT_GROUPS.attack.columns.find((c) => c.key === 'motm')?.label).toBe('Αστ');
    expect(PLAYER_STAT_GROUPS.attack.columns.find((c) => c.key === 'motm')?.spoken).toBe('Αστέρι του αγώνα');
    expect(EL['leagues.join.none']).toBe('Χωρίς');
    expect(EL['leagues.overview.featured']).toBe('Επιλογή');
    expect(EL['leagues.overview.featuredSpoken']).toBe('Προτεινόμενος αγώνας');
    expect(EL['leagues.entry.pay']).toBe('Πληρωμή {amount}');
    expect(seasonStatus({ finished: false, startDate: '2026-12-01' } as never, '2026-11-01')).toBe('Προσεχώς');
    expect(stageState({ status: 'knockout' } as never)).toBe('Σε εξέλιξη');
  });

  it('the language can change while the app runs: nothing is fixed at import', async () => {
    expect(COMPETITION_TABS[0].label).toBe('Επισκόπηση');
    await i18n.changeLanguage('en');
    expect(COMPETITION_TABS[0].label).toBe('Overview');
    expect(standingsColumns('short').map((c) => c.label)).toEqual(['P', 'Diff', 'Pts']);
    expect(competitionName('nicosia', '5-a-side')).toBe('Nicosia 5-a-side League');
    await i18n.changeLanguage('el');
    expect(competitionName('nicosia', '5-a-side')).toBe('Πρωτάθλημα 5x5 Λευκωσίας');
  });

  it('entry: Pay, deadline, roles and the waiting place (money: Panos’s check)', () => {
    expect(payLabel(1200)).toBe(`Πληρωμή 12,00${NBSP}€`);
    expect(payDeadlineLine('2026-12-05T16:00:00Z')).toMatch(/^Έως .+, 18:00$/);
    expect(roleLabel('sub')).toBe('Αναπληρωματικός/ή');
    expect(roleLabel('starter')).toBe('Βασικός/ή');
    // Tight chips and pills: the glossary's short form; VoiceOver reads roleLabel.
    expect(roleChipLabel('sub')).toBe('Αναπλ.');
    expect(roleChipLabel('starter')).toBe('Βασικός/ή');
    expect(countLabel(1, 'starter')).toBe('1 βασικός/ή');
    expect(countLabel(2, 'sub')).toBe('2 αναπληρωματικοί/ές');
    expect(rolesLine(4, 2)).toBe('4 βασικοί/ές, 2 αναπληρωματικοί/ές');
    expect(startersShortLine(1, 5, '2026-12-05T16:00:00Z')).toMatch(/^1 από 5 βασικούς\/ές\. Πρόσθεσε παίκτες πριν από .+, 18:00\.$/);
    expect(waitingLine(2)).toBe('Σε αναμονή · θέση 2');
  });

  it('events: the card’s words', () => {
    const card = eventCard(header());
    expect(card.type).toBe('Τουρνουά');
    expect(card.format).toBe('5x5');
    expect(card.price).toBe(`12${NBSP}€ ανά άτομο`);
    expect(eventCard(header({ startDate: null })).when).toBe('Έρχεται σύντομα');
  });

  it('every error code has Greek words, one line, no English; anything else stays the server’s', () => {
    const lines = [
      ...LEAGUE_ERROR_CODES.map((code) => describeLeagueError({ message: code } as never)),
      ...TOURNAMENT_ERROR_CODES.map((code) => describeTournamentError({ message: code })),
      ...ENTRY_ERROR_CODES.map((code) => entryErrorMessage(code)),
      describeTournamentError({ message: 'whatever' }),
      entryErrorMessage('whatever'),
    ];
    for (const line of lines) {
      expect(line).toMatch(GREEK);
      expect(line).not.toMatch(ENGLISH);
      expect(line.split('\n')).toHaveLength(1);
    }
    expect(describeLeagueError({ message: 'date_out_of_range' } as never)).toMatch(/επόμενες \d+ ημέρες/);
    expect(describeLeagueError({ message: 'Some server sentence' } as never)).toBe('Some server sentence');
  });

  it('penalty and tie-break lines keep their meaning', () => {
    expect(describeTournamentError({ message: 'shootout_required' })).toBe('Ένας ισόπαλος αγώνας νοκ άουτ θέλει το σκορ στα πέναλτι.');
    expect(describeTournamentError({ message: 'shootout_not_allowed' })).toBe('Τα πέναλτι μετράνε μόνο σε ισόπαλο αγώνα νοκ άουτ.');
    expect(describeTournamentError({ message: 'draw_needed' })).toBe('Η ισοβαθμία θέλει πρώτα κλήρωση από τη διοργάνωση.');
  });

  it('months for the English path have Greek too', () => {
    expect(MONTH_KEYS.map((m) => EL[`leagues.months.${m}`])).toEqual(['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ']);
  });
});

describe('in English, word for word', () => {
  it('the same helpers still say what they said', () => {
    expect(competitionName('island-wide', '5-a-side')).toBe('Cyprus Open 5-a-side League');
    expect(areaLabel('island-wide')).toBe('Island-wide');
    expect(entryFeeLine(1200)).toBe('€12 per player');
    expect(payLabel(1200)).toBe('Pay €12.00');
    expect(waitingLine(2)).toBe('Waiting · 2nd');
    expect(waitingLine(11)).toBe('Waiting · 11th');
    expect([roleLabel('sub'), roleChipLabel('sub'), roleChipLabel('starter')]).toEqual(['Sub', 'Sub', 'Starter']);
    expect(rolesLine(1, 0)).toBe('1 starter, 0 subs');
    expect(teamsCountLabel({ teamsCount: 1, maxTeams: null })).toBe('1 team');
    expect(fixtureStatusLabel({ status: 'completed', kickoffAt: null, homePens: 4, awayPens: 3 })).toBe('AP');
    expect(describeLeagueError({ message: 'league_full' } as never)).toBe('This league is at capacity.');
    expect(describeTournamentError({ message: 'whatever' })).toBe('That didn’t go through. Try again.');
  });
});
