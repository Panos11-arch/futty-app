// S23b, the words pass for play and social (spec 15, 0.7 "Words and UX
// rules"): every player-facing line in the play and social files follows the
// Words rules. It reads the source (tests/words-source.ts), so a new string in
// these files is checked without anyone adding it here.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, expand, isButton, isHeading, stringsIn, VERBS, wordCount } from './words-source';

/** The files S23b owns (the S23b prompt). Tests, mocks and helpers never reach a screen. */
const FILES = [
  'app/match',
  'app/games',
  'app/dream-team',
  'app/messages',
  'app/post',
  'app/events.tsx',
  'app/matchmaking.tsx',
  'app/squads.tsx',
  'app/squad-posts.tsx',
  'app/join-squad-post.tsx',
  'app/browse-teams.tsx',
  'app/friends.tsx',
  'app/follow-suggestions.tsx',
  'app/my-teammates.tsx',
  'app/player-profile.tsx',
  'app/team-profile.tsx',
  'app/edit-profile.tsx',
  'app/previous-games.tsx',
  'app/upcoming-fixtures.tsx',
  'app/account/activity',
  'components/home',
  'components/match',
  'components/competition',
  'components/community',
  'components/games',
  'components/dream-team',
  'components/friends',
  'components/messages',
  'components/stats',
  'components/ads',
  'components/booking-result-form.tsx',
  'components/add-player-row.tsx',
  'lib/squad-errors.ts',
  'lib/league-errors.ts',
];

const list = (dir: string, re: RegExp) =>
  fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .filter((e) => re.test(e.name))
    .map((e) => `${dir}/${e.name}`);

/** app/(tabs) except its _layout, app/fixture-* and components/fixture-*. */
const MATCHED = [
  ...list('app/(tabs)', /^(?!_layout\.tsx$)/),
  ...list('app', /^fixture-.*\.tsx$/),
  ...list('components', /^fixture-.*\.tsx$/),
];

const SOURCES = [...new Set([...FILES, ...MATCHED].flatMap(expand))];
/** Every English word in lib/i18n/en.json, by key. */
type Tree = { [key: string]: string | Tree };
const flatten = (tree: Tree, prefix = ''): Record<string, string> =>
  Object.entries(tree).reduce<Record<string, string>>((all, [key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...all, [full]: value } : { ...all, ...flatten(value, full) };
  }, {});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const EN_WORDS = flatten(require('../lib/i18n/en.json') as Tree);
const ALL = SOURCES.flatMap(stringsIn);

/** Buttons whose words are the agreed screens' own (README, "Futty App Screens"). */
const SCREEN_BUTTONS: Record<string, string> = {
  'Coming soon': '01-home.jpg',
  'Go to power rankings': '13-competition-page-once-sign-up-opens.jpg',
  'My card': '19-profile.jpg',
  'New team': '19-profile.jpg',
  // Spec 15 names this button ("Buttons say what happens", and "Debt and credit").
  'Pay what I owe': 'spec 15',
  // N3: spec 05 section 17 names "Not now"; the Google pill is the N3 step's (Anghelo, 5 December).
  'Not now': 'spec 05 section 17',
  'Review on Google': 'N3 step, 5 December',
};

/** Lines whose words are the agreed screens' own. Image 17's "Check back here" line was
 *  shortened on 1 December (Panos, TestFlight): tests/words-app.test.ts. */
const SCREEN_LINES: Record<string, string> = {};

/** A button that shows a state, not an action: a toggle that is on, or a
 *  disabled button that says why (spec 15 0.7, place 3). */
const STATE_BUTTONS = new Set(['Following', 'Sent', 'Full', 'Invited']);

/** Headings whose words are the agreed screens' own. */
const SCREEN_HEADINGS: Record<string, string> = {
  // N3: the question's own words (spec 05 section 17).
  'How was the game?': 'spec 05 section 17',
};

describe('S23b words', () => {
  it('reads every S23b file', () => {
    expect(SOURCES).toEqual(
      expect.arrayContaining([
        'app/(tabs)/index.tsx',
        'app/(tabs)/community.tsx',
        'app/player-profile.tsx',
        'app/fixture-chat.tsx',
        'components/fixture-score-form.tsx',
        'components/match/log-score-card.tsx',
        'lib/squad-errors.ts',
        'lib/league-errors.ts',
      ]),
    );
    expect(SOURCES).not.toContain('app/(tabs)/_layout.tsx');
    // N4b-5c: most words now live in lib/i18n/en.json (tests/words-app.test.ts
    // checks their rules there), so fewer are left in these files' code.
    // N4b-4a moved the posts and squad errors' words there too.
    expect(ALL.length).toBeGreaterThan(150);
  });

  it('counts words as spec 15 does', () => {
    expect(wordCount('Log x')).toBe(2);
    expect(wordCount('Pitch 2 · 5-a-side')).toBe(3);
  });

  it('every line on screen is at most 10 words', () => {
    const long = ALL.filter((f) => wordCount(f.text) > 10 && !(f.text in SCREEN_LINES)).map(
      (f) => `${f.where}: ${f.text}`,
    );
    expect(long).toEqual([]);
  });

  it('every button is 1-3 words and starts with a verb', () => {
    const bad = ALL.filter(isButton)
      .filter((f) => !(f.text in SCREEN_BUTTONS) && !STATE_BUTTONS.has(f.text))
      .filter((f) => wordCount(f.text) > 3 || !VERBS.has(f.text.split(/[\s,:]/)[0]))
      .map((f) => `${f.where}: ${f.text}`);
    expect(bad).toEqual([]);
  });

  it('every heading is 1-3 words', () => {
    const bad = ALL.filter(isHeading)
      .filter((f) => !(f.text in SCREEN_HEADINGS))
      .filter((f) => wordCount(f.text) > 3)
      .map((f) => `${f.where}: ${f.text}`);
    expect(bad).toEqual([]);
  });

  it('the screens’ own words are still in the app', () => {
    // N4b-2: Home's words moved into lib/i18n/en.json still count as the app's
    // (tests/words-app.test.ts checks their rules there).
    const texts = new Set([...ALL.map((f) => f.text), ...Object.values(EN_WORDS)]);
    for (const text of [...Object.keys(SCREEN_BUTTONS), ...Object.keys(SCREEN_LINES)]) expect(texts).toContain(text);
  });

  it('a deleted account is always "Former player"', () => {
    const other = ALL.filter((f) => /\b(deleted (user|account|player)|unknown player)\b/i.test(f.text)).map(
      (f) => `${f.where}: ${f.text}`,
    );
    expect(other).toEqual([]);
  });
});
