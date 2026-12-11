import {
  CAREER_PATH,
  clueCountText,
  clueText,
  GAME_ROUTES,
  GUESS_PLAYER,
  gameButton,
  gamesErrorMessage,
  guessGame,
  livesText,
  nextClue,
  startGame,
  fetchGameState,
  fetchGamesToday,
  fetchGamesYesterday,
  resetsText,
  streakText,
  categoryText,
  gameSubtitle,
  gameTitle,
  type Clue,
} from '@/lib/games';
import { i18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
const rpc = supabase.rpc as jest.Mock;

beforeEach(() => rpc.mockReset());

describe('clueText', () => {
  const cases: [Clue, { label: string; value: string }][] = [
    [{ kind: 'position', value: 'FWD' }, { label: 'Position', value: 'Forward' }],
    [{ kind: 'position', value: 'GK' }, { label: 'Position', value: 'Goalkeeper' }],
    [{ kind: 'position', value: 'DEF' }, { label: 'Position', value: 'Defender' }],
    [{ kind: 'position', value: 'MID' }, { label: 'Position', value: 'Midfielder' }],
    [{ kind: 'active', value: { from: 1994, to: 2014 } }, { label: 'Years active', value: '1994–2014' }],
    [{ kind: 'active', value: { from: 2016, to: null } }, { label: 'Years active', value: '2016–now' }],
    [{ kind: 'born', value: 1977 }, { label: 'Born', value: '1977' }],
    [{ kind: 'shirt', value: ['#002395', '#FFFFFF', '#ED2939'] }, { label: 'Flag colours', value: '' }],
    [{ kind: 'nationality', value: 'France' }, { label: 'Nationality', value: 'France' }],
    [{ kind: 'nationality', value: 'France', code: 'FR' }, { label: 'Nationality', value: 'France' }],
    [{ kind: 'nationality', value: 'England', code: 'GB-ENG' }, { label: 'Nationality', value: 'England' }],
    [{ kind: 'nationality', value: 'Atlantis', code: 'ZZ' }, { label: 'Nationality', value: 'Atlantis' }],
    [{ kind: 'initial', value: 'T' }, { label: 'First letter', value: 'T' }],
    // G2 Career path: the club, then its years.
    [{ kind: 'club', value: { name: 'Sample FC', from: 2004, to: 2009 } }, { label: 'Sample FC', value: '2004–2009' }],
    [{ kind: 'club', value: { name: 'Sample FC', from: 2023, to: null } }, { label: 'Sample FC', value: '2023–now' }],
    [{ kind: 'club', value: { name: 'Sample FC', from: null, to: null } }, { label: 'Sample FC', value: '' }],
  ];
  it.each(cases)('%j', (clue, expected) => {
    expect(clueText(clue)).toEqual(expected);
  });
});

describe('countries in Greek, without Intl.DisplayNames (WORDS-GREEK-GAMES)', () => {
  const original = Intl.DisplayNames;
  beforeEach(async () => {
    // @ts-expect-error: removed for this test, as on a phone that lacks it (Hermes on Android).
    delete Intl.DisplayNames;
    await i18n.changeLanguage('el');
  });
  afterEach(async () => {
    Object.defineProperty(Intl, 'DisplayNames', { value: original, configurable: true, writable: true });
    await i18n.changeLanguage('en');
  });

  it('clue 5 names the country from its code', () => {
    expect(clueText({ kind: 'nationality', value: 'Germany', code: 'DE' }).value).toBe('Γερμανία');
    expect(clueText({ kind: 'nationality', value: 'Uruguay', code: 'UY' }).value).toBe('Ουρουγουάη');
    expect(clueText({ kind: 'nationality', value: 'Atlantis', code: 'ZZ' }).value).toBe('Atlantis');
  });

  it('a Grid nation header names the country from its code', () => {
    expect(categoryText({ kind: 'nation', id: 'n1', name: 'Brazil', code: 'BR' })).toBe('Βραζιλία');
    expect(categoryText({ kind: 'nation', id: 'n2', name: 'Croatia', code: null })).toBe('Croatia');
    expect(categoryText({ kind: 'club', id: 'c1', name: 'Real Madrid Club de Fútbol', shortName: 'Real Madrid' })).toBe('Real Madrid');
  });
});

describe('game names and lines in the language shown (WORDS-GREEK-GAMES)', () => {
  const SERVER = [
    { id: 'guess_player', title: 'Guess the player', subtitle: 'Five clues, one footballer' },
    { id: 'career_path', title: 'Career path', subtitle: 'Clubs in order' },
    { id: 'grid', title: 'Grid', subtitle: 'Club × nation 3×3' },
    { id: 'quiz', title: 'Quiz', subtitle: 'Ten questions, four options' },
  ];
  afterEach(() => i18n.changeLanguage('en'));

  it('English: word for word the server’s', () => {
    expect(SERVER.map(gameTitle)).toEqual(SERVER.map((g) => g.title));
    expect(SERVER.map(gameSubtitle)).toEqual(SERVER.map((g) => g.subtitle));
  });

  it('Greek: from the words files, by game id', async () => {
    await i18n.changeLanguage('el');
    expect(SERVER.map(gameTitle)).toEqual(['Μάντεψε το όνομα', 'Καριέρα', 'Πλέγμα', 'Κουίζ']);
    expect(SERVER.map(gameSubtitle)).toEqual([
      'Πέντε στοιχεία, ένα όνομα',
      'Οι ομάδες με τη σειρά',
      'Πλέγμα 3×3: ομάδα και χώρα',
      'Δέκα ερωτήσεις, τέσσερις επιλογές',
    ]);
  });

  it('a game the app doesn’t know yet: the server’s words', async () => {
    await i18n.changeLanguage('el');
    const next = { id: 'penalties', title: 'Penalties', subtitle: 'Five kicks' };
    expect(gameTitle(next)).toBe('Penalties');
    expect(gameSubtitle(next)).toBe('Five kicks');
  });
});

describe('words', () => {
  it('streakText', () => {
    expect(streakText(0)).toBe('Streak 0 days');
    expect(streakText(1)).toBe('Streak 1 day');
    expect(streakText(6)).toBe('Streak 6 days');
  });

  it('livesText', () => {
    expect(livesText(null, 3)).toBe('Unlimited lives');
    expect(livesText(2, 3)).toBe('2 of 3 lives');
    expect(livesText(0, 3)).toBe('0 of 3 lives');
  });

  it('resetsText shows the reset in Cyprus time', () => {
    // Midnight in Cyprus is 22:00 UTC in winter.
    expect(resetsText('2026-12-10T22:00:00+00:00')).toBe('Resets 00:00');
    expect(resetsText('not a date')).toBeNull();
  });

  it('gameButton', () => {
    expect(gameButton('play')).toEqual({ label: 'Play', done: false });
    expect(gameButton('playing')).toEqual({ label: 'Continue', done: false });
    expect(gameButton('won')).toEqual({ label: 'Done', done: true });
    expect(gameButton('lost')).toEqual({ label: 'Done', done: true });
    // G5: a held game (lost, a video still possible) shows Watch.
    expect(gameButton('lost', true)).toEqual({ label: 'Watch', done: false });
    expect(gameButton('won', true)).toEqual({ label: 'Done', done: true });
    expect(gameButton('playing', true)).toEqual({ label: 'Continue', done: false });
    expect(gameButton('lost', false)).toEqual({ label: 'Done', done: true });
    // Ads live (app_rules.ads_live) is the default: as above.
    expect(gameButton('lost', true, true)).toEqual({ label: 'Watch', done: false });
    // Ads switched off: a held game still waits (Show answer is inside), so it opens with Continue.
    expect(gameButton('lost', true, false)).toEqual({ label: 'Continue', done: false });
    expect(gameButton('play', false, false)).toEqual({ label: 'Play', done: false });
    expect(gameButton('lost', false, false)).toEqual({ label: 'Done', done: true });
    expect(gameButton('won', true, false)).toEqual({ label: 'Done', done: true });
  });

  it.each([
    ['already_played', 'You played this today. Come back tomorrow.'],
    ['already_guessed', 'You guessed that player. Pick another.'],
    ['unknown_footballer', 'Player not found. Pick another.'],
    ['no_puzzle', 'No game today. Try again later.'],
    ['not_started', 'Game not started. Tap Play.'],
    ['too_young', 'Your account is locked. Contact support.'],
    ['boom', 'Something went wrong. Try again.'],
  ])('gamesErrorMessage(%s)', (code, line) => {
    const message = gamesErrorMessage(code);
    expect(message).toBe(line);
    expect(message.split(/\s+/).length).toBeLessThanOrEqual(10);
  });
});

describe('server calls', () => {
  it('calls each function with only what it needs, never a time or an answer', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await fetchGamesToday();
    await fetchGamesYesterday();
    await fetchGameState('guess_player');
    await startGame('guess_player');
    await nextClue('guess_player');
    await guessGame('guess_player', 'Q1');
    expect(rpc.mock.calls).toEqual([
      ['games_today', {}],
      ['games_yesterday', {}],
      ['game_state', { p_game_id: 'guess_player' }],
      ['game_start', { p_game_id: 'guess_player' }],
      ['game_next_clue', { p_game_id: 'guess_player' }],
      ['game_guess', { p_game_id: 'guess_player', p_footballer_id: 'Q1' }],
    ]);
  });

  it('returns the data', async () => {
    rpc.mockResolvedValue({ data: { streak: 2 }, error: null });
    await expect(fetchGamesToday()).resolves.toEqual({ data: { streak: 2 }, error: null });
  });

  it('maps a server error to one line', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'already_played' } });
    await expect(startGame('guess_player')).resolves.toEqual({
      data: null,
      error: 'You played this today. Come back tomorrow.',
    });
  });

  it('never throws', async () => {
    rpc.mockRejectedValue(new Error('offline'));
    await expect(fetchGamesToday()).resolves.toEqual({ data: null, error: 'Something went wrong. Try again.' });
  });

  it('yesterday defaults to an empty list', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(fetchGamesYesterday()).resolves.toEqual({ data: [], error: null });
  });
});

describe('the games (G1, G2)', () => {
  it('routes each game to its screen', () => {
    expect(GAME_ROUTES[GUESS_PLAYER]).toBe('/games/guess-the-player');
    expect(GAME_ROUTES[CAREER_PATH]).toBe('/games/career-path');
    expect(CAREER_PATH).toBe('career_path');
    expect(GAME_ROUTES.nope).toBeUndefined();
  });

  it('counts clues for Guess the player and clubs for Career path', () => {
    expect(clueCountText(GUESS_PLAYER, 2, 5)).toBe('Clue 2 of 5');
    expect(clueCountText(CAREER_PATH, 3, 9)).toBe('Club 3 of 9');
  });
});
