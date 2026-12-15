// N4b-5d: the Futty Games, Dream Team and Team of the Week words from lib/,
// on a Greek phone. Names (players, footballers, clubs, nations) stay as the
// server sends them. Every word is read when it's shown, never fixed when a
// file loads, so a language change while the app is open shows at once.
// English is pinned by each file's own tests.
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('react-native-view-shot', () => ({ captureRef: jest.fn(() => Promise.reject(new Error('no view'))) }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));

/* eslint-disable import/first */
import { shareDreamTeam, shareTeamFailed } from '@/lib/dream-team-share';
import {
  dreamErrorMessage,
  type Footballer,
  footballerLine,
  formatTitle,
  positionCode,
  positionName,
  yearsActive,
} from '@/lib/dream-teams';
import {
  CAREER_PATH,
  categoryShortText,
  categoryText,
  clueCountText,
  clueText,
  gameButton,
  gamesErrorMessage,
  GUESS_PLAYER,
  gridFilledText,
  gridSquareLabel,
  lifePending,
  livesText,
  premiumPlusLine,
  type QuizQuestion,
  quizCountText,
  quizOptionText,
  quizQuestionText,
  quizScoreText,
  resetsText,
  rewardUsedText,
  streakText,
  videoFailed,
} from '@/lib/games';
import { BOT_LEVELS, duoErrorMessage, duoMoveText, duoOutcomeSpoken, duoOutcomeText, duoSideName, duoSideSpoken, duoTurnText, duoTurnWho } from '@/lib/games-duo';
import {
  type LeaderboardRow,
  leaderboardErrorMessage,
  periodLabel,
  pointsText,
  rowAccessibilityLabel,
  rowName,
  scopeLabel,
} from '@/lib/games-leaderboard';
import { i18n } from '@/lib/i18n';
/* eslint-enable import/first */

const GREEK = /[Ͱ-Ͽ]/;

const messi: Footballer = {
  id: 'f1',
  name: 'Lionel Messi',
  nationality: 'Argentina',
  position: 'FWD',
  birthYear: 1987,
  activeFrom: 2004,
  activeTo: null,
  shirtColours: [],
};

function row(over: Partial<LeaderboardRow> = {}): LeaderboardRow {
  return {
    rank: 2,
    profileId: 'p1',
    name: 'Eleni',
    username: 'eleni',
    avatarStyle: null,
    avatarKitColour: null,
    avatarNumber: null,
    avatarIllustration: null,
    streak: 0,
    points: 2140,
    isMe: false,
    canOpen: true,
    ...over,
  };
}

const question = (kind: QuizQuestion['kind'], over: Partial<QuizQuestion> = {}): QuizQuestion => ({
  kind,
  subject: { name: 'Lionel Messi' },
  options: ['GK', 'DEF', 'MID', 'FWD'],
  chosen: null,
  answer: null,
  ...over,
});

beforeEach(async () => {
  await i18n.changeLanguage('el');
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

describe('Futty Games words in Greek (lib/games)', () => {
  it('names clues in Greek and keeps the server’s values', () => {
    expect(clueText({ kind: 'position', value: 'GK' })).toEqual({ label: 'Θέση', value: 'Τέρμα' });
    expect(clueText({ kind: 'active', value: { from: 2004, to: null } })).toEqual({ label: 'Χρόνια καριέρας', value: '2004–σήμερα' });
    expect(clueText({ kind: 'born', value: 1987 })).toEqual({ label: 'Γέννηση', value: '1987' });
    expect(clueText({ kind: 'shirt', value: [] }).label).toBe('Χρώματα σημαίας');
    expect(clueText({ kind: 'nationality', value: 'Argentina' })).toEqual({ label: 'Εθνικότητα', value: 'Argentina' });
    expect(clueText({ kind: 'initial', value: 'M' })).toEqual({ label: 'Πρώτο γράμμα', value: 'M' });
    expect(clueText({ kind: 'club', value: { name: 'FC Barcelona', shortName: 'Barcelona', from: 2004, to: 2021 } })).toEqual({
      label: 'Barcelona',
      value: '2004–2021',
    });
  });

  it('counts clues, clubs, squares, questions and lives in Greek', () => {
    expect(clueCountText(GUESS_PLAYER, 2, 6)).toBe('Στοιχείο 2 από 6');
    expect(clueCountText(CAREER_PATH, 3, 9)).toBe('Ομάδα 3 από 9');
    expect(gridFilledText(4)).toBe('4 από 9');
    expect(quizCountText(2, 10)).toBe('Ερώτηση 3 από 10');
    expect(quizScoreText(7, 10)).toBe('7 από 10 σωστές');
    expect(livesText(2, 3)).toBe('2 από 3 ζωές');
    expect(livesText(null, 3)).toBe('Απεριόριστες ζωές');
    expect(rewardUsedText(1, 3)).toBe('1 από 3 σήμερα');
  });

  it('uses Greek plural forms for the streak', () => {
    expect(streakText(1)).toBe('Σερί 1 μέρα');
    expect(streakText(5)).toBe('Σερί 5 μέρες');
  });

  it('says when the day resets, in 24-hour Cyprus time', () => {
    expect(resetsText('2026-12-10T22:00:00Z')).toBe('Ανανέωση στις 00:00');
  });

  it('names positions in full on the Grid and in the Quiz; codes stay codes', () => {
    expect(categoryText({ kind: 'position', id: 'MID', name: 'Midfielder' })).toBe('Κέντρο');
    expect(categoryText({ kind: 'nation', id: 'n1', name: 'Brazil' })).toBe('Brazil');
    // Bug hunt 12 Dec (bug 18): the Grid's position circle has Greek's own short form.
    expect(categoryShortText({ kind: 'position', id: 'DEF', name: 'Defender' })).toBe('ΑΜΥ');
    expect(gridSquareLabel({ kind: 'club', id: 'c', name: 'Real Madrid' }, { kind: 'position', id: 'GK', name: 'GK' }, null)).toBe(
      'Real Madrid, Τέρμα, κενό',
    );
    expect(quizOptionText(question('position'), 3)).toBe('Επίθεση');
    // With no code (a quiz stored before bug hunt 15 Dec), the server's name.
    expect(quizOptionText(question('nationality', { options: ['Argentina'] }), 0)).toBe('Argentina');
  });

  // Bug hunt 15 Dec, bug 12: countries in Greek, from the codes the server sends.
  it('names the countries in Greek: the answers, and the country asked about', () => {
    const q = question('nationality', {
      options: ['Spain', 'Kingdom of the Netherlands', 'Portugal', 'Atlantis'],
      optionCodes: ['ES', 'NL', 'PT', null],
    });
    expect([0, 1, 2, 3].map((i) => quizOptionText(q, i))).toEqual(['Ισπανία', 'Ολλανδία', 'Πορτογαλία', 'Atlantis']);
    expect(quizQuestionText(question('nation_player', { subject: { name: 'Portugal', code: 'PT' } }))).toBe(
      'Πορτογαλία: ποιο από αυτά τα ονόματα είναι από εκεί;',
    );
    // Footballers' names stay as they are.
    expect(quizOptionText(question('nation_player', { options: ['Cristiano Ronaldo'] }), 0)).toBe('Cristiano Ronaldo');
  });

  it('asks every quiz question in Greek with the name as it is', () => {
    const asked = (['nationality', 'position', 'born', 'club', 'first_club', 'nation_player', 'club_player'] as const).map((kind) =>
      quizQuestionText(question(kind)),
    );
    expect(asked).toEqual([
      'Lionel Messi: ποια είναι η εθνικότητα;',
      'Lionel Messi: σε ποια θέση παίζει;',
      'Lionel Messi: πότε γεννήθηκε;',
      'Lionel Messi: σε ποια ομάδα έπαιξε;',
      'Lionel Messi: ποια ήταν η πρώτη ομάδα;',
      'Lionel Messi: ποιο από αυτά τα ονόματα είναι από εκεί;',
      'Ποιο από αυτά τα ονόματα έπαιξε στην ομάδα Lionel Messi;',
    ]);
  });

  it('labels the game buttons in Greek (Continue matches Help’s “Συνέχεια”)', () => {
    expect(gameButton('play').label).toBe('Παίξε');
    expect(gameButton('playing').label).toBe('Συνέχεια');
    expect(gameButton('lost', true).label).toBe('Δες');
    expect(gameButton('lost', true, false).label).toBe('Συνέχεια');
    expect(gameButton('won').label).toBe('Ολοκληρώθηκε');
  });

  it('says every error in one Greek line, naming the real Greek buttons', () => {
    const codes = [
      'already_played',
      'already_guessed',
      'unknown_footballer',
      'no_puzzle',
      'not_started',
      'square_filled',
      'name_on_board',
      'already_answered',
      'daily_limit',
      'game_over',
      'not_out_of_lives',
      'no_ads',
      'too_young',
      'anything else',
    ];
    const lines = codes.map(gamesErrorMessage);
    expect(lines.every((line) => GREEK.test(line))).toBe(true);
    expect(gamesErrorMessage('not_started')).toContain('«Παίξε»');
    expect(gamesErrorMessage('daily_limit')).toContain('«Δείξε την απάντηση»');
    expect(gamesErrorMessage('name_on_board')).toBe('Αυτό το όνομα είναι ήδη στο ταμπλό');
    expect(gamesErrorMessage('boom')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
  });

  it('reads the reward and Premium Plus lines when they’re shown, not when the file loads', async () => {
    expect(videoFailed()).toBe('Δεν υπάρχει βίντεο τώρα. Δοκίμασε αργότερα.');
    expect(lifePending()).toBe('Η ζωή σου έρχεται. Δοκίμασε ξανά.');
    expect(premiumPlusLine()).toBe('Premium Plus: απεριόριστες ζωές, χωρίς διαφημίσεις');
    await i18n.changeLanguage('en');
    expect(videoFailed()).toBe('No video right now. Try again later.');
    expect(premiumPlusLine()).toBe('Premium Plus: unlimited lives, no ads');
    expect(positionName('GK')).toBe('Goalkeeper');
    await i18n.changeLanguage('el');
    expect(lifePending()).toBe('Η ζωή σου έρχεται. Δοκίμασε ξανά.');
    expect(positionName('GK')).toBe('Τέρμα');
  });
});

describe('the Grid for two in Greek (lib/games-duo)', () => {
  it('names the bot levels when read, in the current language', async () => {
    expect(BOT_LEVELS.map((l) => l.label)).toEqual(['Αρχάριο', 'Μέτριο', 'Προχωρημένο']);
    await i18n.changeLanguage('en');
    expect(BOT_LEVELS.map((l) => l.label)).toEqual(['Beginner', 'Medium', 'Advanced']);
  });

  it('names the sides and whose turn it is', () => {
    expect(duoSideName('bot', 'x', 'x')).toBe('Εσύ');
    expect(duoSideName('bot', 'o', 'x')).toBe('Η/Υ');
    expect(duoSideSpoken('bot', 'o', 'x')).toBe('Υπολογιστής');
    expect(duoSideSpoken('bot', 'x', 'x')).toBe('Εσύ');
    expect(duoSideSpoken('friend', 'x', 'o')).toBe('Άτομο 2');
    expect(duoTurnWho('bot', 'o', 'x')).toBe('Η/Υ');
    expect(duoTurnText('bot', 'o', 'x')).toBe('Υπολογιστής · O');
    expect(duoSideName('friend', 'o', 'o')).toBe('Άτομο 1');
    expect(duoSideName('friend', 'x', 'o')).toBe('Άτομο 2');
    expect(duoTurnText('bot', 'x', 'x')).toBe('Σειρά σου · X');
    expect(duoTurnWho('bot', 'x', 'x')).toBe('Σειρά σου');
    expect(duoTurnText('friend', 'x', 'o')).toBe('Άτομο 2 · X');
    expect(duoTurnWho('friend', 'x', 'o')).toBe('Άτομο 2');
  });

  it('says each move and the result in Greek', () => {
    expect(duoMoveText({ mark: 'x', square: 0, result: 'right', name: 'Xavi' })).toBe('X: Xavi');
    expect(duoMoveText({ mark: 'x', square: 0, result: 'wrong', name: 'Xavi' })).toBe('Λάθος: Xavi');
    expect(duoMoveText({ mark: 'x', square: null, result: 'timeout' })).toBe('Τέλος χρόνου');
    expect(duoMoveText({ mark: 'o', square: null, result: 'bot_miss' })).toBe('Ο υπολογιστής αστόχησε');
    expect(duoOutcomeText({ kind: 'draw', reason: 'full' }, 'bot', 'x')).toBe('Ισοπαλία');
    expect(duoOutcomeText({ kind: 'win', mark: 'x', line: [] }, 'bot', 'x')).toBe('Κέρδισες');
    expect(duoOutcomeText({ kind: 'win', mark: 'o', line: [] }, 'bot', 'x')).toBe('Νίκη: Η/Υ');
    expect(duoOutcomeSpoken({ kind: 'win', mark: 'o', line: [] }, 'bot', 'x')).toBe('Νίκη: Υπολογιστής');
    expect(duoOutcomeSpoken({ kind: 'win', mark: 'x', line: [] }, 'friend', 'x')).toBe('Νίκη: Άτομο 1');
    expect(duoOutcomeSpoken({ kind: 'draw', reason: 'full' }, 'bot', 'x')).toBe('Ισοπαλία');
    expect(duoOutcomeText({ kind: 'win', mark: 'x', line: [] }, 'friend', 'x')).toBe('Νίκη: Άτομο 1');
  });

  it('says every error in Greek', () => {
    for (const code of ['no_puzzle', 'square_filled', 'name_on_board', 'game_not_found', 'unknown_footballer', 'no_answer', 'too_young', 'other']) {
      expect(duoErrorMessage(code)).toMatch(GREEK);
    }
  });
});

describe('the leaderboard in Greek (lib/games-leaderboard)', () => {
  it('names scopes and periods; team and city names stay as sent', () => {
    expect(scopeLabel({ kind: 'friends' })).toBe('Φίλοι');
    expect(scopeLabel({ kind: 'futty' })).toBe('Futty');
    expect(scopeLabel({ kind: 'city', name: 'Limassol' })).toBe('Limassol');
    expect(periodLabel('day')).toBe('Σήμερα');
    expect(periodLabel('week')).toBe('Αυτή την εβδομάδα');
  });

  it('writes points with the Greek thousands dot; English keeps the comma', async () => {
    expect(pointsText(2140)).toBe('2.140');
    expect(pointsText(1234567)).toBe('1.234.567');
    expect(pointsText(980)).toBe('980');
    await i18n.changeLanguage('en');
    expect(pointsText(2140)).toBe('2,140');
  });

  it('reads a row to VoiceOver in Greek, with plural days', () => {
    expect(rowName(row({ isMe: true }))).toBe('Eleni (εσύ)');
    expect(rowAccessibilityLabel(row())).toBe('2, Eleni, 2.140 πόντοι');
    expect(rowAccessibilityLabel(row({ streak: 1 }))).toBe('2, Eleni, 2.140 πόντοι, σερί 1 μέρα');
    expect(rowAccessibilityLabel(row({ streak: 4 }))).toBe('2, Eleni, 2.140 πόντοι, σερί 4 μέρες');
  });

  it('says its own errors in Greek and falls back to the games errors', () => {
    expect(leaderboardErrorMessage('not_in_team')).toBe('Έφυγες από αυτή την ομάδα. Διάλεξε άλλη.');
    expect(leaderboardErrorMessage('no_city')).toBe('Πρόσθεσε την πόλη σου στο προφίλ σου.');
    expect(leaderboardErrorMessage('already_played')).toBe('Το έπαιξες σήμερα. Έλα ξανά αύριο.');
  });
});

describe('Dream Team in Greek (lib/dream-teams, lib/dream-team-share)', () => {
  it('titles a team without a gendered possessive; the name stays as it is', () => {
    expect(formatTitle(5, null)).toBe('Η ομάδα σου 5x5');
    expect(formatTitle(7, 'Andreas')).toBe('Andreas: ομάδα 7x7');
    expect(formatTitle(11, null)).toBe('Η ομάδα σου 11x11');
  });

  // Bug hunt 12 Dec (bug 18): the line says the position in full; the codes
  // are Greek's own short forms (the Dream Team pitch's empty slots).
  it('writes years and a footballer’s line; position codes are keys', () => {
    expect(yearsActive(2004, null)).toBe('2004–σήμερα');
    expect(yearsActive(null, 2019)).toBe('Έως 2019');
    expect(yearsActive(2001, 2019)).toBe('2001–2019');
    expect(yearsActive(null, null)).toBeNull();
    expect(yearsActive(2019, 2019)).toBe('2019');
    expect(footballerLine(messi)).toBe('Argentina · Επίθεση · 2004–σήμερα');
    expect(['GK', 'DEF', 'MID', 'FWD'].map((p) => positionCode(p as Footballer['position']))).toEqual(['ΤΕΡ', 'ΑΜΥ', 'ΚΕΝ', 'ΕΠΙ']);
    expect(['GK', 'DEF', 'MID', 'FWD'].map((p) => positionName(p as Footballer['position']))).toEqual([
      'Τέρμα',
      'Άμυνα',
      'Κέντρο',
      'Επίθεση',
    ]);
  });

  it('says errors in Greek', () => {
    expect(dreamErrorMessage('blocked')).toBe('Δεν μπορείς να δεις αυτή την ομάδα.');
    expect(dreamErrorMessage('duplicate_footballer')).toBe('Ένα όνομα υπάρχει δύο φορές. Αφαίρεσε το ένα.');
    expect(dreamErrorMessage('unknown_footballer')).toBe('Ένα όνομα δεν βρέθηκε. Αντικατάστησέ το.');
    expect(dreamErrorMessage('too_young')).toBe('Ο λογαριασμός σου είναι κλειδωμένος. Επικοινώνησε με την υποστήριξη.');
    expect(dreamErrorMessage('x')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
  });

  it('says a failed share in the language shown at the time', async () => {
    const ref = { current: null };
    await expect(shareDreamTeam(ref, null)).resolves.toEqual({ status: 'error', message: 'Η ομάδα σου δεν κοινοποιήθηκε. Δοκίμασε ξανά.' });
    await i18n.changeLanguage('en');
    expect(shareTeamFailed()).toBe("Your team couldn't be shared. Try again.");
  });
});

// Panos, 8 December: players and footballers can be women, so no games
// Greek line may assume a man (ο/του/τον before a name, «ποιος», «άλλον»,
// «παίκτης»). Each quiz question is written in full in el.json, never
// built from an article in code.
describe('games Greek is gender-neutral', () => {
  it('no games.* Greek line gives a person a gendered article or ending', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const el = require('@/lib/i18n/el.json').games as Record<string, unknown>;
    const lines = (node: Record<string, unknown>, at: string): [string, string][] =>
      Object.entries(node).flatMap(([key, value]) =>
        typeof value === 'string' ? [[`${at}${key}`, value] as [string, string]] : lines(value as Record<string, unknown>, `${at}${key}.`),
      );
    const GENDERED = /(^|\s)(ο|η|του|της|τον|την|Ο|Η|Τον|Την)\s+\{|[Ππ]οιος|[Κκ]ανένας|άλλον|\bτον\b|[Ππ]αίκτ/;
    expect(lines(el, 'games.').filter(([, value]) => GENDERED.test(value))).toEqual([]);
  });

  it('a quiz question reads the same for any footballer', () => {
    for (const kind of ['nationality', 'position', 'born', 'club', 'first_club'] as const) {
      expect(i18n.t(`games.quiz.questions.${kind}`, { name: 'Alexia Putellas', lng: 'el' })).toMatch(/^Alexia Putellas: /);
    }
  });
});
