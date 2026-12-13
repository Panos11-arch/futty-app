// N4b-0: the English list. Every file in app/, components/ and lib/ that
// still has words on screen (or words VoiceOver reads) written in its code
// rather than in lib/i18n's words files, grouped by the N4b step that moves
// them, with a count. It doesn't fail on the counts yet: each later N4b step
// brings its own area to 0. Run it on its own to print the list:
//   npx jest tests/english-list --silent=false
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { AREAS, areaOf, ENGLISH_ON_PURPOSE, NOT_LISTED, type Area } from '@/tests/english-areas';
import { LEGAL_DOCUMENTS, N4B_1B_FILES } from '@/tests/n4b1b/files';
import { N4B_3B_FILES } from '@/tests/n4b3b/files';
import { N4B_4A_FILES } from '@/tests/n4b4a/files';
import { N4B_4B_FILES } from '@/tests/n4b4b/files';
import { N4B_4C_FILES } from '@/tests/n4b4c/files';
import { N4B_5A_FILES } from '@/tests/n4b5a/files';
import { N4B_5B_ADMIN_ONLY, N4B_5B_FILES } from '@/tests/n4b5b/files';
import { N4B_5C_FILES } from '@/tests/n4b5c/files';
import { N4B_5D_FILES } from '@/tests/n4b5d/files';
import { N4B_6A_FILES } from '@/tests/n4b6a/files';
import { N4B_6B_FILES } from '@/tests/n4b6b/files';
import { N4B_6C_FILES } from '@/tests/n4b6c/files';
import { expand, ROOT, spokenStringsIn, type Found } from '@/tests/words-source';

/** N4b-1a: never words on screen, as in lib/i18n/words-guard.test.ts's
 *  NOT_ON_SCREEN: a developer's error, a class name, the support email's
 *  English subject, lib/biometrics' method ids and a storage key. */
const NOT_WORDS = new Set([
  'useAuth must be used inside an <AuthProvider>.',
  'useAppLock must be used inside an <AppLockProvider>.',
  'EmailTakenError',
  'Futty account',
  'Face ID',
  'Touch ID',
  'face unlock',
  'futty.age-range.asked. x',
  // N4b-1b: the child safety email's subject (English for support, my
  // call), the Premium app icon's id, a development build's console warning.
  'Child safety',
  // N4b-1b: DocEmailLink's mailto link, not words.
  'mailto: x x',
  '?subject= x',
  'Premium',
  "Personal Premium: the store's price ( x ) differs from app_rules.premium_price_label ( x ). Fix App Store Connect or the rule.",
  // N4b-3b: the values Edit profile saves (shown through positionLabel,
  // footLabel, cityLabel and genderLabel), the server's title for a deleted
  // account (N4c), a realtime event and Follow Futty's sites (names).
  'Goalkeeper',
  'Defender',
  'Midfielder',
  'Forward',
  'Left',
  'Right',
  'Both',
  'Nicosia',
  'Limassol',
  'Larnaca',
  'Paphos',
  'Male',
  'Female',
  'Other',
  'Prefer not to say',
  'Former player',
  'INSERT',
  'Instagram',
  'Facebook',
  // N4b-5a: a realtime event, lib/match/result's Cyprus ISO string and the
  // read-error log's labels, as in the words guard's NOT_ON_SCREEN.
  'x - x - x T x : x : x',
  'open result matches',
  'match links',
  // N4b-6a: the day calendar's testID for a half hour.
  'cell- x - x',
  // N4b-5b: a Cyprus day read at noon UTC, a pin's key, cache keys, testID
  // prefixes, the knockout's slot codes and a developer's error, as in the
  // words guard's NOT_ON_SCREEN.
  'x T12:00:00Z',
  'league: x : x',
  'squads| x',
  'competition-stat- x - x',
  'x -tournament- x',
  'QF1',
  'QF2',
  'QF3',
  'QF4',
  'SF1',
  'SF2',
  'is_app_admin failed',
  // N4b-6b: the Insights screen's and card's load keys.
  'insights| x | x',
  'insights-email| x',
  'insights-card| x | x',
  // N4b-6c: load keys, the reviews' route, and the country a maps search
  // adds to the address (read by the maps app, never shown).
  'venue-reviews: x',
  'weekly-email| x',
  'venue-coordinates: x',
  '/venue-reviews/ x',
  'Cyprus',
  // N4b-5c: a form result code (lib/match/form) and the profile summary's
  // cache keys (lib/match/use-profile-summary), as in the words guard.
  'L_forfeit',
  'summary| x',
  'season| x | x',
  'recent| x | x',
  'venues| x | x',
  // N4b-4a: the stored values of a post's skill level and position wanted
  // (shown through bookSearch.skillLevels and push.codes.position), and the
  // day calendar's column ids (its testIDs; the weekdays shown come from
  // Intl, re-check 12 December).
  'Beginner',
  'Casual',
  'Intermediate',
  'Advanced',
  'Elite',
  'Striker',
  'Mo',
  'Tu',
  'We',
  'Th',
  'Fr',
  'Sa',
  'Su',
  // N4b-4b: load keys (a venue's extras, Play as's teams) and the Live
  // Activity's name (the server's pushes use the same), not words.
  'extras: x',
  'play-as: x',
  'NextGame',
  // N4b-4c: card brands (Stripe's names, the same in every language) and
  // booking-checkout's stand-in codes when the server sent none: a code,
  // never shown (payErrorLine turns it into booking.errors.fallback).
  'Visa',
  'Mastercard',
  'American Express',
  'Diners Club',
  'Discover',
  'UnionPay',
  'Something went wrong.',
  'Could not create the booking.',
]);

/** Not words: a ${...} alone, a key, a share link, markup, a code like "FC". */
function isWord(f: Found): boolean {
  if (NOT_WORDS.has(f.text)) return false;
  const text = f.text.replace(/\bx\b/g, '').trim();
  if (!/\p{L}/u.test(text)) return false;
  if (/^[a-z][A-Za-z]*(\.[A-Za-z_]+)+\.?$/.test(text)) return false; // an i18n key
  if (/^[a-z][A-Za-z]*(\.[A-Za-z_]+)*\.\s?x(\s?[A-Z])?$/.test(f.text)) return false; // a key built from a list
  if (/^M\s*-?\d/.test(text)) return false; // an SVG path
  if (/^Futty( Premium| Support)?$/.test(text)) return false; // names, not words
  if (/^[a-z-]+$/.test(text) || /^[a-z][\w-]*- ?$/.test(text)) return false; // an id or testID prefix
  if (/^<|="|:\/\/|^[\w+]+:/.test(text)) return false; // markup, links
  if (/^[A-Z]{1,4}(-[A-Z]{2,3})?$/.test(text)) return false; // FC, GB-ENG, UTC
  if (/^[A-Z][a-z]+\/[A-Z]/.test(text)) return false; // a time zone (Asia/Nicosia)
  if (/^[a-z_]+=eq\.$/.test(text)) return false; // N4b-2: a realtime filter (profile_id=eq.${id})
  if (/^[a-z]+\/.*\.jpg$/.test(text)) return false; // a photo's storage path (N4b-3a)
  if (/needs an |did not load|takes integer cents|^Missing Supabase credentials|^Not a Cyprus day and time/.test(text)) return false; // a developer's error
  if (/\.(png|jpe?g|pdf|csv)$/.test(text)) return false; // a file name (N4b-5d)
  if (/^[A-Z]\d{1,2}$/.test(text)) return false; // a Dream Team slot id: S1, B2 (N4b-5d)
  return true;
}

type Row = { file: string; area: Area; count: number };

function englishList(): Row[] {
  return ['app', 'components', 'lib']
    .flatMap((dir) => expand(dir))
    .map((file) => file.replace(/\\/g, '/'))
    .filter((file) => !NOT_LISTED.some((p) => p.test(file)))
    // N4b-1b: bilingual legal document, checked against futty.app by tests/site/site-matches-app.test.tsx.
    .filter((file) => !LEGAL_DOCUMENTS.some((doc) => doc.file === file))
    // CLEAN: English on purpose, each with its reason.
    .filter((file) => !ENGLISH_ON_PURPOSE.some((e) => e.file === file))
    .map((file) => ({ file, area: areaOf(file), count: spokenStringsIn(file).filter(isWord).length }))
    .filter((row) => row.count > 0);
}

describe('the English list', () => {
  const rows = englishList();

  it('prints every file still showing English, by N4b area', () => {
    const lines = AREAS.map((area) => {
      const inArea = rows.filter((r) => r.area === area).sort((a, b) => b.count - a.count);
      const total = inArea.reduce((sum, r) => sum + r.count, 0);
      return [`${area}: ${inArea.length} files, ${total} strings`, ...inArea.map((r) => `  ${r.count}\t${r.file}`)].join('\n');
    });
    // eslint-disable-next-line no-console
    console.log(`English list (N4b-0)\n\n${lines.join('\n\n')}`);
    expect(rows.length).toBeGreaterThan(0);
  });

  it('components/ui (N4b-0) is done: no English left', () => {
    expect(rows.filter((r) => r.area === 'N4b-0 components/ui')).toEqual([]);
  });

  it('the screens already translated stay at 0', () => {
    const done = [
      'app/account/settings/index.tsx',
      'app/account/help.tsx',
      'components/venue/review-item.tsx',
      'components/match/efek-card.tsx',
      'components/ui/status-pill.tsx',
      'components/ui/result-icon.tsx',
      // N4b-1a: sign in and sign-up.
      'app/sign-in.tsx',
      'app/forgot-password.tsx',
      'app/reset-password.tsx',
      'app/confirm-email.tsx',
      'app/choose-username.tsx',
      'app/date-of-birth.tsx',
      'app/age-locked.tsx',
      'app/modal.tsx',
      'components/auth-form.tsx',
      'components/date-of-birth-field.tsx',
      'components/phone-field.tsx',
      'components/lock-screen.tsx',
      'components/popup-modal.tsx',
      'components/wizard-modal.tsx',
      'lib/auth.tsx',
      'lib/auth-errors.ts',
      'lib/auth-fields.ts',
      'lib/auth-providers.ts',
      'lib/age.ts',
      'lib/declared-age-range.ts',
      'lib/username.ts',
      'lib/password.ts',
      'lib/biometrics.ts',
      'lib/app-lock.tsx',
      'lib/countries.ts',
      // N4b-5d: Futty Games, Dream Team, Team of the Week and ads.
      ...N4B_5D_FILES,
    ];
    expect(rows.filter((r) => done.includes(r.file))).toEqual([]);
  });

  it('N4b-2 (Home and the Notifications inbox) is done: no English left', () => {
    expect(rows.filter((r) => r.area === 'N4b-2 Home and Notifications')).toEqual([]);
  });

  // N4b-3a: Community and posts. guidelines.ts stays listed for the Terms'
  // own English and Greek (lib/terms.ts, lib/terms-el.ts), moderation-admin.ts
  // for founders' admin (decision E).
  it('N4b-3a is done: Community and posts show no English', () => {
    const done = [
      'app/(tabs)/community.tsx',
      'app/post/new.tsx',
      'app/post/[id].tsx',
      'app/community-guidelines.tsx',
      'components/community/community-band.tsx',
      'components/community/contacts-section.tsx',
      'components/community/content-menu.tsx',
      'components/community/feed-list.tsx',
      'components/community/find-players.tsx',
      'components/community/follow-suggestions.tsx',
      'components/community/follow-toggle.tsx',
      'components/community/invite-friends-sheet.tsx',
      'components/community/likers-sheet.tsx',
      'components/community/match-result-card.tsx',
      'components/community/new-sheet.tsx',
      'components/community/new-team-sheet.tsx',
      'components/community/post-card.tsx',
      'components/community/post-photos.tsx',
      'components/community/post-report-sheet.tsx',
      'components/community/result-share.tsx',
      'components/community/search-layer.tsx',
      'components/community/shared-result.tsx',
      'components/community/squad-post-card.tsx',
      'components/community/suggestion-card.tsx',
      'components/community/teams-list.tsx',
      'lib/community-feed.ts',
      'lib/posts/posts.ts',
      'lib/posts/post-invites.ts',
      'lib/posts/photos.ts',
    ];
    expect(rows.filter((r) => done.includes(r.file))).toEqual([]);
    expect(rows.filter((r) => r.file.startsWith('components/community/'))).toEqual([]);
  });

  // N4b-5a: match pages, scores and game feedback. app/match/leaderboards.tsx
  // moved with N4b-5c (below), and lib/match/log-score-mock.ts is test
  // sample data (tests/n4b5a/files.ts).
  it('N4b-5a is done: match pages, scores and game feedback show no English', () => {
    expect(rows.filter((r) => N4B_5A_FILES.includes(r.file))).toEqual([]);
    expect(N4B_5A_FILES).not.toContain('app/match/leaderboards.tsx');
  });

  // N4b-5c: teams, opponents, levels, rankings and stats, leaderboards.tsx
  // included. The area keeps only the two test sample data files.
  it('N4b-5c is done: teams, opponents, levels, rankings and stats show no English', () => {
    expect(rows.filter((r) => N4B_5C_FILES.includes(r.file))).toEqual([]);
    expect(N4B_5C_FILES).toContain('app/match/leaderboards.tsx');
    expect(rows.filter((r) => r.area === 'N4b-5 Games, leagues and matches').map((r) => r.file).sort()).toEqual([
      'lib/match/log-score-mock.ts',
      'lib/match/mock.ts',
    ]);
  });

  it('N4b-6a (the venue day board and Bookings list) is done: no English left', () => {
    expect(rows.filter((r) => N4B_6A_FILES.includes(r.file))).toEqual([]);
    // Every file it names is a venue file of the English list's own.
    expect(N4B_6A_FILES.filter((file) => areaOf(file) !== 'N4b-6 Venues')).toEqual([]);
  });

  // N4b-5b: leagues, tournaments and events. The founders' tournament admin
  // parts stay English (decision E) and are no longer listed.
  it('N4b-5b is done: leagues, tournaments and events show no English', () => {
    expect(rows.filter((r) => N4B_5B_FILES.includes(r.file))).toEqual([]);
    expect(rows.filter((r) => N4B_5B_ADMIN_ONLY.includes(r.file))).toEqual([]);
    expect(N4B_5B_FILES.filter((f) => N4B_5B_ADMIN_ONLY.includes(f))).toEqual([]);
  });

  // N4b-6b: the revenue and payouts CSV files (lib/money/revenue-csv.ts and
  // payouts-csv.ts) keep their English headers for accountants (Dimitris,
  // 9 December); they aren't screens.
  it('N4b-6b (venue money and customers) is done: no English left', () => {
    expect(rows.filter((r) => N4B_6B_FILES.includes(r.file))).toEqual([]);
    expect(N4B_6B_FILES.filter((file) => areaOf(file) !== 'N4b-6 Venues')).toEqual([]);
  });

  // N4b-6c: venue setup, the training slots and the venue page. With 6a and
  // 6b, the whole venues area shows no English.
  it('N4b-6c (venue setup and the venue page) is done: no English left', () => {
    expect(rows.filter((r) => N4B_6C_FILES.includes(r.file))).toEqual([]);
    expect(N4B_6C_FILES.filter((file) => areaOf(file) !== 'N4b-6 Venues')).toEqual([]);
    expect(rows.filter((r) => r.area === 'N4b-6 Venues')).toEqual([]);
  });

  // N4b-4a: finding a game and booking. The booking screen (4b) and paying
  // (4c) are still to come in the same area.
  it('N4b-4a (finding a game and booking) is done: no English left', () => {
    expect(rows.filter((r) => N4B_4A_FILES.includes(r.file))).toEqual([]);
    // lib/saved-searches.ts (the Account list's) and lib/use-venues.ts (a
    // venue rule's) sit in other areas; both had no English already.
    expect(N4B_4A_FILES.filter((file) => areaOf(file) !== 'N4b-4 Booking and payments')).toEqual([
      'lib/saved-searches.ts',
      'lib/use-venues.ts',
    ]);
  });

  // N4b-4b: the booking screen and what it opens. Paying (4c) is still to
  // come in the same area; the lock-screen Live Activity waits for N4c.
  it('N4b-4b (the booking screen) is done: no English left', () => {
    expect(rows.filter((r) => N4B_4B_FILES.includes(r.file))).toEqual([]);
    expect(N4B_4B_FILES.filter((file) => areaOf(file) !== 'N4b-4 Booking and payments')).toEqual([]);
  });

  // N4b-4c: paying, credit and debts. With it the whole Booking and payments
  // area is done but the lock-screen Live Activity, which waits for N4c
  // (Dimitris, 10 December).
  it('N4b-4c (paying, credit and debts) is done: no English left', () => {
    expect(rows.filter((r) => N4B_4C_FILES.includes(r.file))).toEqual([]);
    expect(N4B_4C_FILES.filter((file) => areaOf(file) !== 'N4b-4 Booking and payments')).toEqual([]);
    expect(rows.filter((r) => r.area === 'N4b-4 Booking and payments').map((r) => r.file)).toEqual([
      'lib/next-game-activity.ios.tsx',
    ]);
  });

  it('N4b-1 (sign in and Account) is done: no English left', () => {
    expect(rows.filter((r) => r.area === 'N4b-1 Sign in and Account')).toEqual([]);
    expect(rows.filter((r) => N4B_1B_FILES.includes(r.file))).toEqual([]);
  });

  // N4b-1b: the legal documents are left out of the list by name only, each
  // with its Greek; a new reading screen (one that shows DocScreen) must have
  // its words in the words files or be one of them.
  it('every legal document left out has its Greek, and only those are left out', () => {
    for (const { file, greek } of LEGAL_DOCUMENTS) {
      expect(expand(file)).toEqual([file]);
      if (greek.includes('/')) expect(expand(greek)).toEqual([greek]);
      else expect(readFileSync(join(ROOT, file), 'utf8')).toContain(greek);
    }
    expect(LEGAL_DOCUMENTS.map((d) => d.file).sort()).toEqual(['app/account/privacy-policy.tsx', 'lib/terms-el.ts', 'lib/terms.ts']);
  });

  it('every reading screen is translated or a legal document with its Greek', () => {
    const readingScreens = ['app', 'components']
      .flatMap((dir) => expand(dir))
      .map((file) => file.replace(/\\/g, '/'))
      .filter((file) => file !== 'components/doc-screen.tsx' && !NOT_LISTED.some((p) => p.test(file)))
      .filter((file) => /\bDocScreen\b/.test(readFileSync(join(ROOT, file), 'utf8')));
    expect(readingScreens.sort()).toEqual(expect.arrayContaining(['app/account/help.tsx', 'app/account/terms.tsx']));
    // A reading screen still showing English that isn't a legal document with its Greek fails here.
    expect(readingScreens.filter((file) => rows.some((r) => r.file === file))).toEqual([]);
  });

  // N4b-3b: profiles, messages, Futty AI, friends and Scan. 3a's two files
  // (the Terms' own words, founders' admin) are English on purpose (CLEAN).
  it('N4b-3b is done: profiles, messages, Futty AI, friends and Scan show no English', () => {
    expect(rows.filter((r) => N4B_3B_FILES.includes(r.file))).toEqual([]);
    expect(rows.filter((r) => r.area === 'N4b-3 Community and profiles')).toEqual([]);
  });

  it('lists each file that is English on purpose with its reason, and only files that exist', () => {
    expect(ENGLISH_ON_PURPOSE.map((e) => e.file).sort()).toEqual(['lib/posts/guidelines.ts', 'lib/posts/moderation-admin.ts']);
    for (const { file, why } of ENGLISH_ON_PURPOSE) {
      expect(expand(file)).toEqual([file]);
      expect(why).toBeTruthy();
      // Still English: otherwise it belongs back in the list.
      expect(spokenStringsIn(file).filter(isWord).length).toBeGreaterThan(0);
    }
  });

  it('N4b-shared is done: only the e2e guard (test-only, stays English) is Unassigned', () => {
    expect(rows.filter((r) => r.area === 'Unassigned').map((r) => r.file)).toEqual(['lib/e2e-guard.ts']);
  });

  it('places files in the right area', () => {
    expect(areaOf('app/book.tsx')).toBe('N4b-4 Booking and payments');
    expect(areaOf('app/(tabs)/index.tsx')).toBe('N4b-2 Home and Notifications');
    expect(areaOf('app/(tabs)/community.tsx')).toBe('N4b-3 Community and profiles');
    expect(areaOf('app/(tabs)/leagues/index.tsx')).toBe('N4b-5 Games, leagues and matches');
    expect(areaOf('app/venue-dashboard.tsx')).toBe('N4b-6 Venues');
    expect(areaOf('app/sign-in.tsx')).toBe('N4b-1 Sign in and Account');
    expect(areaOf('lib/something-new.ts')).toBe('Unassigned');
  });

  it('counts the words VoiceOver reads, not ids', () => {
    expect(isWord({ where: '', text: 'Close', prop: 'accessibilityLabel', element: '' })).toBe(true);
    expect(isWord({ where: '', text: 'ui.close', prop: '', element: '' })).toBe(false);
    expect(isWord({ where: '', text: 'GB-ENG', prop: '', element: '' })).toBe(false);
    expect(isWord({ where: '', text: 'x per player', prop: '', element: '' })).toBe(true);
  });
});
