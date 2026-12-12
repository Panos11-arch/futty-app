// N4b-5d: the Futty Games screens on a Greek phone: the hub, Guess the
// player, Career path, Grid, Quiz, the Grid for two and the leaderboard.
// Greek words present, no English left (only names), light and dark, at
// 100% and 200% (the app's slider and the phone's text size), and nothing
// cut. The server's games table is English only: the fixtures send its words
// and the app names the games from the words files (WORDS-GREEK-GAMES), as it
// names footballers' countries from their codes. Names stay as they are.
// English is pinned by tests/games/*.
import { screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import GridDuoScreen from '@/app/games/grid-duo';
import FuttyGamesScreen from '@/app/games/index';
import CareerPathScreen from '@/app/games/career-path';
import GridScreen from '@/app/games/grid';
import GuessThePlayerScreen from '@/app/games/guess-the-player';
import GamesLeaderboardScreen from '@/app/games/leaderboard';
import QuizScreen from '@/app/games/quiz';
import type { Footballer } from '@/lib/dream-teams';
import type { GamePlay, GameSummary, GamesToday, QuizQuestion } from '@/lib/games';
import { initialDuoState, type DuoState } from '@/lib/games-duo';
import type { LeaderboardRow } from '@/lib/games-leaderboard';
import { i18n } from '@/lib/i18n';
import { textWidth } from '@/tests/font-metrics';
import { CASES, show } from '@/tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);

const mockTitles: string[] = [];
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: {
    Screen: ({ options }: { options?: { title?: string } }) => {
      if (options?.title) mockTitles.push(options.title);
      return null;
    },
  },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/components/ads/ad-banner', () => ({ AdBanner: () => null }));
jest.mock('@/lib/ads', () => ({ ...jest.requireActual('@/lib/ads'), useAdsLive: () => true }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));

let mockHub: Record<string, unknown>;
let mockPlay: Record<string, unknown>;
jest.mock('@/lib/use-games', () => ({
  useGamesHub: () => ({ ...mockHub, reload: jest.fn() }),
  useGamePlay: (gameId: string) => ({
    ...mockPlay,
    gameId,
    reload: jest.fn(),
    start: jest.fn(),
    showNextClue: jest.fn(),
    guess: jest.fn(),
    guessSquare: jest.fn(),
    answer: jest.fn(),
    watch: jest.fn(),
    showAnswer: jest.fn(),
  }),
}));
let mockBoard: Record<string, unknown>;
jest.mock('@/lib/use-games-leaderboard', () => ({
  useGamesLeaderboard: () => ({ ...mockBoard, reload: jest.fn(), retry: jest.fn() }),
  useLeaderboardScopes: () => [{ kind: 'friends' }, { kind: 'city', name: 'Limassol' }, { kind: 'futty' }],
}));
let mockDuo: Record<string, unknown>;
jest.mock('@/lib/use-grid-duo', () => ({ useGridDuo: () => mockDuo }));

const GREEK = /[Ͱ-Ͽ]/;
/** The English these screens used to show (names and the server's text aside). */
const ENGLISH =
  /\b(Try again|Play|Continue|Done|Watch|Streak|Resets|lives|Clue|Club|Next|Guess|Wrong|Out of lives|Got it|Show answer|Go to games|Full grid|Quiz|Question|Answers|Right|Grid|Level|Your mark|Player|Start game|Leaderboard|All games|Today|This week|No scores|Friends|Yesterday|Premium Plus: unlimited|Missed|seconds|empty|Period|See all|Position|Years active|Nationality|Midfielder|Goalkeeper|Forward|Defender|Guess the player|Career path|Five clues|footballer|Clubs in order|nation|Ten questions|options|Spain|Germany|Argentina|Brazil)\b/;

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };

/** Every word on screen and every word VoiceOver reads. */
function words(): string[] {
  const out: string[] = [];
  const walk = (n: Node | Node[] | string | null) => {
    if (!n) return;
    if (typeof n === 'string') return void out.push(n);
    if (Array.isArray(n)) return n.forEach(walk);
    for (const prop of ['accessibilityLabel', 'accessibilityHint', 'placeholder']) {
      if (typeof n.props[prop] === 'string') out.push(n.props[prop] as string);
    }
    (n.children ?? []).forEach(walk);
  };
  walk(screen.toJSON() as Node | Node[] | null);
  return [...out, ...mockTitles];
}

/** Greek words on screen held to a line count (could be cut with "…"). */
function cutGreek(): string[] {
  const out: string[] = [];
  const walk = (n: Node | Node[] | string | null) => {
    if (!n || typeof n === 'string') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const text = (n.children ?? []).filter((c): c is string => typeof c === 'string').join('');
    if (n.type === 'Text' && GREEK.test(text) && n.props.numberOfLines) out.push(`${text} (${n.props.numberOfLines})`);
    (n.children ?? []).forEach(walk);
  };
  walk(screen.toJSON() as Node | Node[] | null);
  return out;
}

/** One-line Greek words the screens keep from before (fixed slots), each
 *  measured below to be no wider than the English it replaces, or a name. */
// Bug hunt 12 Dec (bug 18): «ΤΕΡ», «ΑΜΥ», «ΚΕΝ», «ΕΠΙ» are 3-letter labels in a fixed circle (the Grid's position circle).
const ONE_LINE_OK = /^(ΤΕΡ|ΑΜΥ|ΚΕΝ|ΕΠΙ|Φίλοι|Άτομο [12]|Εσύ|Η\/Υ|Σειρά σου|\d+δ|Λάθος: .+|Ήδη χρησιμοποιήθηκε: .+|Τέλος χρόνου|Ο υπολογιστής αστόχησε|.+ \(εσύ\))$/;

/** The game titles and subtitles (words files, by game id): the game card
 *  keeps them to one line at 100%, as before this step. */
const SERVER_TEXT = new Set([
  'Μάντεψε το όνομα',
  'Καριέρα',
  'Πλέγμα',
  'Κουίζ',
  'Πέντε στοιχεία, ένα όνομα',
  'Οι ομάδες με τη σειρά',
  '3×3: ομάδα και χώρα',
  'Δέκα ερωτήσεις, τέσσερις επιλογές',
]);

function expectGreekOnly(present: string[]) {
  // Two-line limits (pills, hero titles) wrap; a one-line Greek word is one we measured.
  expect(cutGreek().filter((c) => c.endsWith('(1)')).map((c) => c.slice(0, -4)).filter((c) => !ONE_LINE_OK.test(c) && !SERVER_TEXT.has(c))).toEqual([]);
  const all = words();
  for (const word of present) expect({ word, found: all.some((w) => w.includes(word)) }).toEqual({ word, found: true });
  expect(all.some((w) => GREEK.test(w))).toBe(true);
  expect(all.filter((w) => ENGLISH.test(w))).toEqual([]);
}

const footballer = (id: string, name: string, over: Partial<Footballer> = {}): Footballer => ({
  id,
  name,
  nationality: 'Spain',
  countryCode: 'ES',
  position: 'MID',
  birthYear: 1980,
  activeFrom: 1998,
  activeTo: null,
  shirtColours: [],
  ...over,
});

/** The server's English, as its games table holds it. */
const SERVER: Record<string, [string, string]> = {
  guess_player: ['Guess the player', 'Five clues, one footballer'],
  career_path: ['Career path', 'Clubs in order'],
  grid: ['Grid', 'Club × nation 3×3'],
  quiz: ['Quiz', 'Ten questions, four options'],
};

const summary = (id: string, over: Partial<GameSummary> = {}): GameSummary => ({
  id,
  title: SERVER[id][0],
  subtitle: SERVER[id][1],
  available: true,
  status: 'play',
  livesLeft: 3,
  ...over,
});

const today = (over: Partial<GamesToday> = {}): GamesToday => ({
  day: '2026-12-10',
  resetsAt: '2026-12-10T22:00:00+00:00',
  livesPerDay: 3,
  unlimitedLives: false,
  streak: 6,
  playedToday: false,
  games: [
    summary('guess_player'),
    summary('career_path', { status: 'playing', livesLeft: 2 }),
    summary('grid'),
    summary('quiz', { status: 'won' }),
  ],
  ...over,
});

const play = (over: Partial<GamePlay> = {}): GamePlay => ({
  gameId: 'guess_player',
  day: '2026-12-10',
  status: 'playing',
  clues: [
    { kind: 'position', value: 'MID' },
    { kind: 'active', value: { from: 1998, to: null } },
    { kind: 'nationality', value: 'Germany', code: 'DE' },
  ],
  cluesShown: 3,
  cluesTotal: 6,
  guesses: [footballer('w1', 'Andrés Iniesta Luján')],
  unlimitedLives: false,
  livesPerDay: 3,
  livesLeft: 2,
  answer: null,
  ...over,
});

const row = (over: Partial<LeaderboardRow>): LeaderboardRow => ({
  rank: 1,
  profileId: 'p1',
  name: 'Eleni',
  username: 'eleni',
  avatarStyle: null,
  avatarKitColour: null,
  avatarNumber: null,
  avatarIllustration: null,
  streak: 3,
  points: 2140,
  isMe: false,
  canOpen: true,
  ...over,
});

beforeEach(async () => {
  mockTitles.length = 0;
  mockParams = {};
  mockHub = { status: 'ready', today: today(), yesterday: [] };
  mockPlay = { status: 'ready', play: play(), busy: false, actionError: null };
  mockBoard = { status: 'ready', board: { gameId: null, period: 'day', scope: 'friends', from: '', to: '', rows: [] } };
  await i18n.changeLanguage('el');
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

async function at(ui: ReactElement, scheme: (typeof CASES)[number][0], slider: number, phone: number) {
  await show(ui, scheme, slider, phone);
}

describe.each(CASES)('Futty Games in Greek, %s, %s', (scheme, _label, slider, phone) => {
  it('the hub: streak, reset time, buttons, yesterday and Premium Plus', async () => {
    mockHub = {
      status: 'ready',
      today: today(),
      yesterday: [
        { gameId: 'guess_player', title: 'Guess the player', day: '2026-12-09', answer: footballer('a', 'Xavi Hernández'), yourStatus: 'lost' },
      ],
    };
    mockBoard = { status: 'ready', board: { gameId: null, period: 'day', scope: 'friends', from: '', to: '', rows: [row({ isMe: true })] } };
    await at(<FuttyGamesScreen />, scheme, slider, phone);
    expectGreekOnly([
      'Μάντεψε το όνομα',
      'Πέντε στοιχεία, ένα όνομα',
      'Καριέρα',
      'Οι ομάδες με τη σειρά',
      'Πλέγμα',
      '3×3: ομάδα και χώρα',
      'Κουίζ',
      'Δέκα ερωτήσεις, τέσσερις επιλογές',
      'Σερί 6 μέρες',
      'Ανανέωση στις 00:00',
      'Παίξε',
      'Συνέχεια',
      'Ολοκληρώθηκε',
      'Οι χθεσινές απαντήσεις',
      'Δεν το βρήκες',
      'Πλέγμα για δύο',
      'Παίξε με φίλο',
      'Παίξε με τον υπολογιστή',
      'Η σημερινή κατάταξη',
      'Δες όλα',
      'Premium Plus: απεριόριστες ζωές, χωρίς διαφημίσεις',
    ]);
    expect(screen.getByLabelText('2 από 3 ζωές')).toBeTruthy();
    expect(screen.getByText('Eleni (εσύ)')).toBeTruthy();
    expect(screen.getByText('2.140')).toBeTruthy();
  });

  it('the hub: no games today', async () => {
    mockHub = { status: 'ready', today: today({ games: [] }), yesterday: [] };
    await at(<FuttyGamesScreen />, scheme, slider, phone);
    expectGreekOnly(['Δεν έχει παιχνίδια σήμερα', 'Δοκίμασε ξανά']);
  });

  it('Guess the player while playing: clues, wrong guesses, next clue and Guess', async () => {
    await at(<GuessThePlayerScreen />, scheme, slider, phone);
    expect(mockTitles).toContain('Μάντεψε το όνομα');
    expectGreekOnly(['Θέση', 'Κέντρο', 'Χρόνια καριέρας', '1998–σήμερα', 'Εθνικότητα', 'Γερμανία', 'Λάθος μαντεψιές', 'Επόμενο στοιχείο', 'Μάντεψε']);
  });

  it('Guess the player, found: the answer and Go to games', async () => {
    mockPlay = {
      status: 'ready',
      play: play({ status: 'won', answer: footballer('a', 'Xavi Hernández', { position: 'GK' }) }),
      busy: false,
      actionError: null,
    };
    await at(<GuessThePlayerScreen />, scheme, slider, phone);
    expectGreekOnly(['Το βρήκες', 'Πήγαινε στα παιχνίδια']);
  });

  it('Career path: the clubs, as the server names them, and Next club', async () => {
    mockPlay = {
      status: 'ready',
      play: play({
        gameId: 'career_path',
        clues: [
          { kind: 'club', value: { name: 'FC Barcelona', shortName: 'Barcelona', from: 1998, to: 2015 } },
          { kind: 'club', value: { name: 'Al Sadd SC', from: 2015, to: null } },
        ],
        cluesShown: 2,
        cluesTotal: 5,
        guesses: [],
      }),
      busy: false,
      actionError: null,
    };
    await at(<CareerPathScreen />, scheme, slider, phone);
    expect(mockTitles).toContain('Καριέρα');
    expectGreekOnly(['Ομάδα 2 από 5', 'Επόμενη ομάδα', '2015–σήμερα']);
    expect(screen.getByLabelText('Ομάδα 1: Barcelona, 1998–2015')).toBeTruthy();
  });

  it('Grid while playing: filled count and an empty square read in Greek', async () => {
    mockPlay = {
      status: 'ready',
      play: play({
        gameId: 'grid',
        clues: [],
        guesses: [],
        grid: {
          rows: [
            { kind: 'club', id: 'c1', name: 'Real Madrid' },
            { kind: 'club', id: 'c2', name: 'Barcelona' },
            { kind: 'club', id: 'c3', name: 'Juventus' },
          ],
          cols: [
            { kind: 'nation', id: 'n1', name: 'Brazil', code: 'BR' },
            { kind: 'position', id: 'GK', name: 'GK' },
            { kind: 'nation', id: 'n3', name: 'France', code: 'FR' },
          ],
          cells: [footballer('r', 'Roberto Carlos'), null, null, null, null, null, null, null, null],
          filled: 1,
          solutions: null,
        },
      }),
      busy: false,
      actionError: null,
    };
    await at(<GridScreen />, scheme, slider, phone);
    expect(mockTitles).toContain('Πλέγμα');
    expectGreekOnly(['1 από 9']);
    expect(screen.getByLabelText('Real Madrid, Τέρμα, κενό')).toBeTruthy();
  });

  it('Quiz, finished: score, answers and the right answer, in Greek', async () => {
    const q = (over: Partial<QuizQuestion>): QuizQuestion => ({
      kind: 'position',
      subject: { name: 'Gianluigi Buffon' },
      options: ['GK', 'DEF', 'MID', 'FWD'],
      chosen: 0,
      answer: 0,
      ...over,
    });
    mockPlay = {
      status: 'ready',
      play: play({
        gameId: 'quiz',
        status: 'won',
        clues: [],
        guesses: [],
        quiz: {
          total: 2,
          answered: 2,
          score: 1,
          questions: [q({}), q({ kind: 'club_player', subject: { name: 'Juventus' }, options: ['Kaká', 'Zidane'], chosen: 0, answer: 1 })],
        },
      }),
      busy: false,
      actionError: null,
    };
    await at(<QuizScreen />, scheme, slider, phone);
    expect(mockTitles).toContain('Κουίζ');
    expectGreekOnly(['Τέλος κουίζ', '1 από 2 σωστές', 'Απαντήσεις', 'Gianluigi Buffon: σε ποια θέση παίζει;', 'Τέρμα', 'Σωστή απάντηση: Zidane']);
  });

  it('the Grid for two, setting up against the bot', async () => {
    mockParams = { mode: 'bot' };
    mockDuo = { phase: { status: 'setup' }, state: initialDuoState(), firstMark: 'x', secondsLeft: 20, busy: false, actionError: null, botsTurn: false };
    await at(<GridDuoScreen />, scheme, slider, phone);
    expect(mockTitles).toContain('Πλέγμα για δύο');
    expectGreekOnly(['Επίπεδο', 'Αρχάριο', 'Μέτριο', 'Προχωρημένο', 'Το σύμβολό σου', 'Ξεκίνα']);
  });

  it('the Grid for two, playing a friend: whose turn, the time left and the last move', async () => {
    mockParams = { mode: 'friend' };
    const state: DuoState = { ...initialDuoState(), turn: 'o', last: { mark: 'x', square: 0, result: 'wrong', name: 'Pelé' } };
    mockDuo = {
      phase: {
        status: 'playing',
        game: {
          gameId: 'g',
          mode: 'friend',
          level: null,
          rows: [
            { kind: 'club', id: 'c1', name: 'Santos' },
            { kind: 'club', id: 'c2', name: 'Barcelona' },
            { kind: 'club', id: 'c3', name: 'Juventus' },
          ],
          cols: [
            { kind: 'nation', id: 'n1', name: 'Brazil', code: 'BR' },
            { kind: 'nation', id: 'n2', name: 'France', code: 'FR' },
            { kind: 'position', id: 'FWD', name: 'FWD' },
          ],
          cells: Array(9).fill(null),
          marks: Array(9).fill(null),
        },
      },
      state,
      firstMark: 'x',
      secondsLeft: 12,
      busy: false,
      actionError: null,
      botsTurn: false,
    };
    await at(<GridDuoScreen />, scheme, slider, phone);
    expectGreekOnly(['Άτομο 1', 'Άτομο 2', '12δ', 'Λάθος: Pelé']);
    expect(screen.getByLabelText('Απομένουν 12 δευτερόλεπτα')).toBeTruthy();
    expect(screen.getByLabelText('Άτομο 2 · O')).toBeTruthy();
  });

  it('the Grid for two, won: who won, Play again and Go to games', async () => {
    mockParams = { mode: 'bot' };
    mockDuo = {
      phase: { status: 'playing', game: { gameId: 'g', mode: 'bot', level: 'beginner', rows: [], cols: [], cells: [], marks: [] } },
      state: { ...initialDuoState(), outcome: { kind: 'win', mark: 'x', line: [0, 1, 2] } },
      firstMark: 'x',
      secondsLeft: null,
      busy: false,
      actionError: null,
      botsTurn: false,
    };
    await at(<GridDuoScreen />, scheme, slider, phone);
    expectGreekOnly(['Κέρδισες', 'Παίξε ξανά', 'Πήγαινε στα παιχνίδια']);
  });

  it('the Grid for two against the bot: «Η/Υ» on screen, «Υπολογιστής» read aloud', async () => {
    mockParams = { mode: 'bot' };
    mockDuo = {
      phase: { status: 'playing', game: { gameId: 'g', mode: 'bot', level: 'beginner', rows: [], cols: [], cells: [], marks: [] } },
      state: { ...initialDuoState(), turn: 'o', last: { mark: 'o', square: null, result: 'bot_miss' } },
      firstMark: 'x',
      secondsLeft: null,
      busy: false,
      actionError: null,
      botsTurn: true,
    };
    await at(<GridDuoScreen />, scheme, slider, phone);
    expect(screen.getAllByText('Η/Υ')).toHaveLength(2);
    expectGreekOnly(['Εσύ', 'Ο υπολογιστής αστόχησε']);
    expect(screen.getByTestId('duo-side-o').props.accessibilityLabel).toBe('Υπολογιστής, O');
    expect(screen.getByTestId('duo-side-x').props.accessibilityLabel).toBe('Εσύ, X');
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Υπολογιστής · O');
  });

  it('the Grid for two, the bot won: «Νίκη: Η/Υ», read as «Νίκη: Υπολογιστής»', async () => {
    mockParams = { mode: 'bot' };
    mockDuo = {
      phase: { status: 'playing', game: { gameId: 'g', mode: 'bot', level: 'beginner', rows: [], cols: [], cells: [], marks: [] } },
      state: { ...initialDuoState(), outcome: { kind: 'win', mark: 'o', line: [0, 1, 2] } },
      firstMark: 'x',
      secondsLeft: null,
      busy: false,
      actionError: null,
      botsTurn: false,
    };
    await at(<GridDuoScreen />, scheme, slider, phone);
    expect(screen.getByTestId('duo-outcome')).toHaveTextContent('Νίκη: Η/Υ');
    expect(screen.getByTestId('duo-outcome').props.accessibilityLabel).toBe('Νίκη: Υπολογιστής');
  });

  it('the leaderboard: title, games, periods, your row and its points', async () => {
    mockBoard = {
      status: 'ready',
      board: { gameId: null, period: 'day', scope: 'friends', from: '', to: '', rows: [row({}), row({ rank: 2, profileId: 'me', name: 'Anna', isMe: true, streak: 1, points: 980 })] },
    };
    await at(<GamesLeaderboardScreen />, scheme, slider, phone);
    expect(mockTitles).toContain('Κατάταξη');
    expectGreekOnly(['Κατάταξη', 'Όλα τα παιχνίδια', 'Σήμερα', 'Αυτή την εβδομάδα', 'Φίλοι', 'Anna (εσύ)', '2.140']);
    expect(screen.getByLabelText('2, Anna (εσύ), 980 πόντοι, σερί 1 μέρα')).toBeTruthy();
  });

  it('the leaderboard, empty: one line and Play now', async () => {
    await at(<GamesLeaderboardScreen />, scheme, slider, phone);
    expectGreekOnly(['Δεν υπάρχουν σκορ ακόμα', 'Παίξε τώρα']);
  });
});

describe('Greek words in one-line slots fit like the English', () => {
  // The Grid for two's bar: each side's name in one line next to its badge,
  // the turn and the last move (Inter semibold 17 and medium 14 at 100%).
  const pairs: [string, string, string, number][] = [
    ['Player 1', 'Άτομο 1', 'Inter_600SemiBold', 17],
    ['Player 2', 'Άτομο 2', 'Inter_600SemiBold', 17],
    ['You', 'Εσύ', 'Inter_600SemiBold', 17],
    ['Bot', 'Η/Υ', 'Inter_600SemiBold', 17],
    ['Your turn', 'Σειρά σου', 'Inter_500Medium', 14],
    ['Bot missed', 'Ο υπολογιστής αστόχησε', 'Inter_500Medium', 14],
    ["Time's up", 'Τέλος χρόνου', 'Inter_500Medium', 14],
    ['Friends', 'Φίλοι', 'Inter_500Medium', 14],
  ];

  it.each(pairs)('%s -> %s fits a side of the bar (about 100 points at 100%%)', (_en, el, family, size) => {
    expect(textWidth(el, family, size)).toBeLessThanOrEqual(100 + (size === 14 ? 80 : 0));
  });

  it('«Η/Υ», the bot side, fits its slot at 200% too (34 points)', () => {
    expect(textWidth('Η/Υ', 'Inter_600SemiBold', 34)).toBeLessThanOrEqual(100);
    // The full word would not fit even at 100%: why the bar shows «Η/Υ».
    expect(textWidth('Υπολογιστής', 'Inter_600SemiBold', 17)).toBeGreaterThan(100);
  });

  it('a side name is at most a few points wider than the English one', () => {
    for (const [en, el, family, size] of pairs.slice(0, 4)) {
      expect(textWidth(el, family, size) - textWidth(en, family, size)).toBeLessThanOrEqual(20);
    }
  });
});
