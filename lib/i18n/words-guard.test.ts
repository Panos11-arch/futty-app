// N4 words guard. en.json and el.json must hold the same keys, no Greek word
// may be empty, and every {placeholder} must be in both languages. The pilot
// screens (Account › Settings and Help) keep no word in their code: each one
// is a key that exists. Plurals use i18next count forms (key_one/key_other),
// never a plural built in code, since Greek has its own forms.
import fs from 'node:fs';
import path from 'node:path';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

import { GAME_FEEDBACK_ERROR_CODES } from '@/lib/match/game-feedback-errors';
import { MATCH_PAGE_ERROR_CODES } from '@/lib/match/page-errors';
import { MATCH_RESULT_ERROR_CODES } from '@/lib/match/result-errors';
import { NOTIFICATION_GROUPS, NOTIFICATION_TYPES } from '@/lib/notifications';
import { N4B_1B_FILES } from '@/tests/n4b1b/files';
import { N4B_3B_FILES } from '@/tests/n4b3b/files';
import { N4B_4A_FILES } from '@/tests/n4b4a/files';
import { N4B_4B_FILES } from '@/tests/n4b4b/files';
import { N4B_4C_FILES } from '@/tests/n4b4c/files';
import { N4B_5A_FILES } from '@/tests/n4b5a/files';
import { N4B_5B_FILES } from '@/tests/n4b5b/files';
import { N4B_5C_FILES } from '@/tests/n4b5c/files';
import { P4B_FILES } from '@/tests/la-rouleta/files';
import { P3B_FILES } from '@/tests/menu-orders/files';
import { LEAGUE_ERROR_CODES } from '@/lib/league-errors';
import { LEAGUE_FORMATS } from '@/lib/match/league-directory';
import { MONTH_KEYS } from '@/lib/match/tournament-api';
import { TOURNAMENT_ERROR_CODES } from '@/lib/match/tournament-errors';
import { ENTRY_ERROR_CODES } from '@/lib/tournament-entry';
import { N4B_5D_FILES } from '@/tests/n4b5d/files';
import { N4B_6A_FILES } from '@/tests/n4b6a/files';
import { N4B_6B_FILES } from '@/tests/n4b6b/files';
import { N4B_6C_FILES } from '@/tests/n4b6c/files';
import { stringsIn } from '@/tests/words-source';

import el from './el.json';
import en from './en.json';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  return Object.entries(tree).reduce<Record<string, string>>((all, [key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...all, [full]: value } : { ...all, ...flatten(value, full) };
  }, {});
}

const EN = flatten(en as Tree);
const EL = flatten(el as Tree);
// Each name once: a sentence may name a value twice in one language and once
// in the other (N4c-1e: «Το γήπεδο {venue} ακύρωσε…» for "{venue} cancelled your game at {venue}…").
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();

/** The screens N4 moved into the words files, and the shared code they show. */
export const PILOT_FILES = [
  'app/account/settings/index.tsx',
  'app/account/settings/privacy.tsx',
  'app/account/settings/security.tsx',
  'app/account/settings/appearance.tsx',
  'app/account/settings/accessibility.tsx',
  // LANGUAGE (11 December): Settings › Language.
  'components/language-sheet.tsx',
  'app/account/settings/notifications.tsx',
  'app/account/help.tsx',
  'components/notifications/whatsapp-section.tsx',
  'components/follow-futty.tsx',
  // N3b: the venue's public reviews.
  'components/venue/review-item.tsx',
  'components/venue/venue-reviews-section.tsx',
  'components/venue/venue-reviews-card.tsx',
  'components/venue/review-reply-sheet.tsx',
  'components/venue/review-staff-actions.tsx',
  'app/venue-reviews/[id].tsx',
  // E1: the EFEK screens and parts, in both languages from the start.
  'app/(tabs)/leagues/efek/sign-up.tsx',
  'app/(tabs)/leagues/efek/invite.tsx',
  'app/(tabs)/leagues/efek/[teamId].tsx',
  'components/match/efek-card.tsx',
  'components/match/efek-teams.tsx',
  'components/match/efek-header.tsx',
  'components/match/efek-row.tsx',
  'components/notifications/efek-declined-actions.tsx',
  'lib/match/efek-api.ts',
  // N4b-0: components/ui's own words (shared folder, Panos's OK).
  'components/ui/status-pill.tsx',
  'components/ui/line-icon-button.tsx',
  'components/ui/price-breakdown.tsx',
  'components/ui/sticky-action-bar.tsx',
  'components/ui/sheet.tsx',
  'components/ui/skeleton.tsx',
  'components/ui/text-field.tsx',
  'components/ui/flag.tsx',
  'components/ui/venue-card.tsx',
  'components/ui/player-disc.tsx',
  'components/ui/result-icon.tsx',
  'lib/i18n/format.ts',
  // FMT: game formats in the app's language («5x5» in Greek).
  'lib/i18n/game-format.ts',
  // N4b-shared: screen titles, tabs and navigation (shared files, Panos's OK, 7 December).
  'app/_layout.tsx',
  'app/(tabs)/_layout.tsx',
  'app/(tabs)/play.tsx',
  'lib/navigation-a11y.ts',
  'lib/play-segments.ts',
  'lib/saved-searches.ts',
  'lib/invite-links.ts',
  'lib/edge-functions.ts',
  'components/navigation/app-header.tsx',
  'components/navigation/card-button.tsx',
  'components/navigation/card-sheet-frame.tsx',
  'components/navigation/card-qr-full-screen.tsx',
  'components/navigation/my-card-sheet.tsx',
  'components/navigation/player-card-view.tsx',
  // N4b-1a: sign in and sign-up (Panos's and Dimitris's area).
  'app/sign-in.tsx',
  'app/auth/callback.tsx',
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
  'lib/profile-setup-flag.ts',
  // N4b-2: Home and the Notifications inbox.
  'app/(tabs)/index.tsx',
  'app/notifications.tsx',
  'components/home/featured-event.tsx',
  'components/home/futty-games-section.tsx',
  'components/home/game-feedback-section.tsx',
  'components/home/games-needing-players.tsx',
  'components/home/home-banner.tsx',
  'components/home/home-greeting.tsx',
  'components/home/inline-error.tsx',
  'components/home/invite-popup.tsx',
  'components/home/log-score-section.tsx',
  'components/home/owed-banner.tsx',
  'components/home/quick-actions.tsx',
  'components/home/recent-results.tsx',
  'components/home/upcoming-matches.tsx',
  'components/home/when-pill.tsx',
  'components/notifications/invite-actions.tsx',
  'components/notifications/notification-disc.tsx',
  'components/notifications/notification-group.tsx',
  'lib/notification-inbox.ts',
  'lib/notifications.ts',
  'lib/use-notifications.ts',
  'lib/home-banner.ts',
  'lib/calendar/event.ts',
  'lib/calendar/cyprus-time.ts',
  // N4b-3a: Community and posts (lib/posts/guidelines.ts keeps the Terms'
  // own English and Greek; lib/posts/moderation-admin.ts is founders' admin,
  // English by decision E).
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
  // N4b-5d: Futty Games, Dream Team, Team of the Week and ads (tests/n4b5d/files.ts).
  ...N4B_5D_FILES,
  // N4b-5a: match pages, scores and game feedback (tests/n4b5a/files.ts).
  ...N4B_5A_FILES,
  // N4b-5b: leagues, tournaments and events (tests/n4b5b/files.ts).
  ...N4B_5B_FILES,
  // N4b-5c: teams, opponents, levels, rankings and stats (tests/n4b5c/files.ts).
  ...N4B_5C_FILES,
  // P4b: the La Rouleta games page and its parts.
  ...P4B_FILES,
  // P3b: the menu and order screens (tests/menu-orders/files.ts).
  ...P3B_FILES,
  // N4c-1a: a notification's words, built from its values.
  'lib/notification-words.ts',
  // N4b-1b: the rest of Account (tests/n4b1b/files.ts).
  ...N4B_1B_FILES,
  // P2: switching after booking, 7 v 7 -> 5 v 5 included.
  'components/booking/switch-format.tsx',
  'lib/booking-switch.ts',
  // N4b-3b: profiles, messages, Futty AI, friends and Scan.
  ...N4B_3B_FILES,
  // N4b-6a: the venue day board and the Bookings list (tests/n4b6a/files.ts).
  ...N4B_6A_FILES,
  // N4b-6b: the venue's money and customer screens (tests/n4b6b/files.ts).
  ...N4B_6B_FILES,
  // N4b-6c: venue setup, the training slots and the venue page (tests/n4b6c/files.ts).
  ...N4B_6C_FILES,
  // N4b-4a: finding a game and booking (tests/n4b4a/files.ts).
  ...N4B_4A_FILES,
  // N4b-4b: the booking screen and what it opens (tests/n4b4b/files.ts).
  ...N4B_4B_FILES,
  // N4b-4c: paying, credit and debts (tests/n4b4c/files.ts).
  ...N4B_4C_FILES,
  // N4c-3: the server's error and Rules codes and the words the app shows for them.
  'lib/account.ts',
  'lib/premium.ts',
  'app/premium-plan.tsx',
  'lib/futty-ai.ts',
  'lib/match/standings-rules.ts',
  'components/competition/standings-tab.tsx',
  'components/competition/tournament/group-standings.tsx',
  'components/competition/tournament/awards-tab.tsx',
  'components/competition/tournament/golden-boot-list.tsx',
  'app/(tabs)/leagues/tournament/scorers/[id].tsx',
  'lib/match/awards.ts',
];

/** A key built from a list, like `whatsapp.${channel}`: not a word. */
const KEY_TEMPLATE = /^[a-z][A-Za-z]*(\.[A-Za-z_]+)*\.\s?x(\s?[A-Z])?$/;
/** Never on screen: the support email's subject stays English so support can
 *  sort it (my call). */
const NOT_ON_SCREEN = new Set([
  'Futty Support',
  // E1: the WhatsApp and Messages share links, not words.
  'whatsapp://send?text= x',
  'sms:?&body= x',
  // N4b-0: player-disc's testID prefix, not words.
  'player-disc- x',
  // N4b-0: a time zone for Intl.
  'UTC',
  // N4b-shared: the header's wordmark (a name, as the English list treats
  // it) and an invite link's address.
  'Futty',
  'https://futty.app/i/ x',
  // N4b-1a (my call): a developer's error, never shown to a player.
  'useAuth must be used inside an <AuthProvider>.',
  'useAppLock must be used inside an <AppLockProvider>.',
  // N4b-1a: the age-locked support email's subject stays English, like
  // Futty Support above, so support can sort it (my call).
  'Futty account',
  // N4b-1a: lib/biometrics' method names are ids the screens map to words
  // (lock-screen, settings/security); Face ID and Touch ID are Apple's
  // names in every language.
  'Face ID',
  'Touch ID',
  'face unlock',
  // N4b-1a: a storage key, not words.
  'futty.age-range.asked. x',
  // N4b-1a: the support email's address (its subject is above), and a class name.
  'mailto: x ?subject= x',
  'EmailTakenError',
  // N4b-2: lib/calendar/cyprus-time's developer error, never shown to a player.
  'Not a Cyprus day and time: x x',
  // N4b-2: a time zone for Intl, a realtime filter and testID prefixes, not words.
  'Asia/Nicosia',
  'profile_id=eq. x',
  'group- x',
  'item- x',
  'home-game-feedback- x',
  // N4b-3a: a result card's testIDs and the posts' photo storage paths.
  'feed-result-panel- x',
  'feed-result-score- x',
  'feed-result-name-a- x',
  'feed-result-name-b- x',
  'posts/ x .jpg',
  'pending/ x .jpg',
  // N4b-5d: Dream Team slot ids and position codes in lib/dream-teams (the
  // codes on screen are keys: games.positions.*), a dream team's share link,
  // the game tiles' marks ("?", "CP", "#", "Q", "XO", drawn, not words) and a
  // share card's file name.
  'B1',
  'B2',
  'B3',
  'GK',
  'DEF',
  'MID',
  'FWD',
  'https://futty.app/p/ x /dream/ x',
  'CP',
  'Q',
  'XO',
  'futty-totw- x - x .png',
  // N4b-5d: the Grid for two's marks and a leaderboard scope's key.
  'X',
  'O',
  'team- x',
  // N4b-5a: a realtime channel name, a fixture chat's realtime
  // filter, a share card's file name, the QR's error level and the
  // read-error log's labels (never shown).
  'fixture-messages- x',
  'fixture_id=eq. x',
  'futty- x - x .png',
  'M',
  'open result matches',
  'match links',
  // N4b-5b: a Cyprus day read at noon UTC, a pin's key, cache and realtime
  // keys, testID prefixes, the knockout's slot codes (QF1 to SF2 stay codes
  // in every language, my call) and a developer's error, never on screen.
  'x T12:00:00Z',
  'league: x : x',
  'squads| x',
  'league-teams- x',
  'league_id=eq. x',
  'competition-stat- x - x',
  'x -tournament- x',
  'QF1',
  'QF2',
  'QF3',
  'QF4',
  'SF1',
  'SF2',
  'is_app_admin failed',
  // N4b-5c: a form result code (lib/match/form) and the profile summary's
  // cache keys (lib/match/use-profile-summary), never on screen.
  'L_forfeit',
  'summary| x',
  'season| x | x',
  'recent| x | x',
  'venues| x | x',
  // N4b-5a: lib/match/result's Cyprus wall-clock ISO string, not words.
  'x - x - x T x : x : x',
  // N4b-1b: the child safety email's subject stays English, like Futty
  // Support above, so support can sort it (my call); the Premium app icon's
  // id in app.json; and a development build's console warning.
  'Child safety',
  // N4b-1b: DocEmailLink's mailto link, not words.
  'mailto: x x',
  '?subject= x',
  'Premium',
  "Personal Premium: the store's price ( x ) differs from app_rules.premium_price_label ( x ). Fix App Store Connect or the rule.",
  // N4b-3b: the values Edit profile saves (the database checks these English
  // words); the screens show them through lib/player-card's positionLabel,
  // footLabel and cityLabel and edit-profile's genderLabel.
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
  // N4b-3b: the server's title for a deleted account, compared, not shown
  // by the app (the server's own words are N4c).
  'Former player',
  // N4b-3b: busy and cache keys, channel names, a realtime event and filter,
  // a date for Date.parse, a card's link, testID prefixes and the support
  // email's address (its words are in en.json, always English).
  'accept: x',
  'decline: x',
  'message: x',
  'profile-card-team- x',
  'x T00:00:00Z',
  'INSERT',
  'chat- x',
  'receipts- x',
  'conversation_id=eq. x',
  'local- x',
  'u: x',
  'p: x',
  'https://futty.app/p/ x',
  'mailto: x ?subject= x &body= x',
  // N4b-3b: Follow Futty's sites, the same name in every language.
  'Instagram',
  'Facebook',
  // N4b-6a: the day calendar's testID for a half hour, the booking sheet's
  // busy key, the clash sheet's phone link and the forecast cache's key, not words.
  'cell- x - x',
  'tick- x',
  'tel: x',
  'nudges: x',
  // N4b-6b: the Insights screen's and card's load keys, and the CSV files'
  // names (the files stay English for accountants, Dimitris, 9 December).
  'insights| x | x',
  'insights-email| x',
  'insights-card| x | x',
  'futty-revenue- x - x .csv',
  'futty-payouts- x - x .csv',
  // N4b-6c: load keys, the reviews' route, and the country a maps search
  // adds to the address (read by the maps app, never shown).
  'venue-reviews: x',
  'weekly-email| x',
  'venue-coordinates: x',
  '/venue-reviews/ x',
  'Cyprus',
  // N4b-6c: more load keys, a photo's storage path and the maps and website
  // links (lib/venue-page.ts), not words.
  'highlights: x',
  'setup: x',
  'x .jpg',
  'https://maps.apple.com/?q= x &address= x',
  'https://www.google.com/maps/search/?api=1&query= x',
  'https:// x',
  // N4b-4a: load keys, a realtime channel and filter, and the stored values
  // of a post's skill level and position wanted (shown through
  // bookSearch.skillLevels and push.codes.position), not words.
  'count: x',
  'coords: x',
  'town: x',
  'venue: x',
  'soon: x',
  'squad-posts- x',
  'type=eq. x',
  'Beginner',
  'Casual',
  'Intermediate',
  'Advanced',
  'Elite',
  'Striker',
  // N4b-4a: the day calendar's column ids (its testIDs); the weekdays shown
  // come from Intl (re-check, 12 December).
  'Mo',
  'Tu',
  'We',
  'Th',
  'Fr',
  'Sa',
  'Su',
  // N4b-4b: load keys (a venue's extras, Play as's teams), the booking
  // detail's busy keys for a venue player's buttons, and the Live
  // Activity's name (the server's pushes use the same), not words.
  'extras: x',
  'play-as: x',
  'accept- x',
  'decline- x',
  'remove- x',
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
  // N4b-4c: load keys and developers' errors (a caller passed cents that
  // aren't whole), not words.
  'my_booking_payments: x',
  'credit_purchase_options: x',
  'debt: x',
  'spokenEuros takes integer cents',
  'formatEuros takes integer cents',
  'formatEurosPlain takes integer cents',
  'formatEurosInput takes integer cents',
  // Moving bookings (13 December): the day calendar's drag gesture testID, not a word.
  'drag- x',
]);
/** A code, as the English list reads it: CY, GB-ENG, UTC (N4b-1a: the phone
 *  field's countries are codes; their names are in the words files). */
const CODE = /^[A-Z]{1,4}(-[A-Z]{2,3})?$/;

const ROOT = path.resolve(__dirname, '..', '..');
const source = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

describe('the words files', () => {
  it('English and Greek hold exactly the same keys', () => {
    expect(Object.keys(EL).sort()).toEqual(Object.keys(EN).sort());
  });

  it('no word is empty, in either language', () => {
    expect(Object.entries(EL).filter(([, v]) => v.trim() === '').map(([k]) => k)).toEqual([]);
    expect(Object.entries(EN).filter(([, v]) => v.trim() === '').map(([k]) => k)).toEqual([]);
  });

  it('every {placeholder} is in both languages', () => {
    const mismatched = Object.keys(EN).filter(
      (key) => key in EL && placeholders(EN[key]).join() !== placeholders(EL[key]).join(),
    );
    expect(mismatched).toEqual([]);
  });

  it('uses {name} placeholders, never i18next’s {{name}}', () => {
    expect([...Object.values(EN), ...Object.values(EL)].filter((v) => v.includes('{{'))).toEqual([]);
  });

  it('names every notification type the server has, and nothing else', () => {
    const types = Object.keys(EN).filter((k) => k.startsWith('notifications.types.')).map((k) => k.slice(20));
    expect(types.filter((t) => !(NOTIFICATION_TYPES as readonly string[]).includes(t))).toEqual([]);
    expect(NOTIFICATION_GROUPS.map((g) => `notifications.groups.${g.key}`).filter((k) => !(k in EN))).toEqual([]);
    expect('notifications.groups.other' in EN).toBe(true);
  });

  it('every type a player can switch has its words in both languages', () => {
    const grouped = NOTIFICATION_GROUPS.flatMap((g) => g.types);
    expect(grouped).toEqual(expect.arrayContaining(['booking_invite_declined', 'team_invite_declined']));
    expect(grouped.filter((t) => !(`notifications.types.${t}` in EN) || !(`notifications.types.${t}` in EL))).toEqual([]);
  });
});

describe('the pilot screens keep no words in their code', () => {
  it.each(PILOT_FILES)('%s: no word on screen is written in the code', (file) => {
    const words = stringsIn(file)
      .map((f) => f.text)
      // "x" stands for a ${...} value in words-source: a number or a time is not a word.
      .filter(
        (text) =>
          /\p{L}/u.test(text.replace(/\bx\b/g, '')) && !KEY_TEMPLATE.test(text) && !CODE.test(text) && !NOT_ON_SCREEN.has(text),
      );
    expect(words).toEqual([]);
  });

  it.each(PILOT_FILES)('%s: every t() key it names exists', (file) => {
    const keys = [...source(file).matchAll(/\bt\(\s*'([\w.]+)'/g)].map((m) => m[1]);
    // A plural key is named without its count form (t('venueReviews.stars', { count })).
    expect(keys.filter((key) => !(key in EN) && !(`${key}_other` in EN))).toEqual([]);
  });

  it('every key built from a list exists', () => {
    const built = [
      ...['push', 'whatsapp', 'both'].map((c) => `whatsapp.${c}`),
      ...['start', 'end'].map((id) => `notificationSettings.${id}`),
      ...['system', 'light', 'dark'].map((a) => `appearance.${a}`),
      // E1: Invite players' share circles; the EFEK refusals the server and links give.
      ...['instagram', 'whatsapp', 'messages', 'more'].map((target) => `efek.${target}`),
      ...['team_full', 'already_in_efek_team', 'already_on_team', 'efek_running', 'too_many_teams', 'efek_sign_up_only', 'generic'].map(
        (code) => `efek.errors.${code}`,
      ),
      ...['book', 'players', 'leagues', 'report', 'delete', 'always', 'quiet', 'whatsapp', 'phone', 'reset'].flatMap((id) => [
        `help.faq.${id}Q`,
        `help.faq.${id}A`,
      ]),
      // N4b-5a: the codes each match error map has words for, and the
      // viewer's result on a match row (FormResult).
      ...MATCH_RESULT_ERROR_CODES.map((code) => `match.errors.result.${code}`),
      ...MATCH_PAGE_ERROR_CODES.map((code) => `match.errors.page.${code}`),
      ...GAME_FEEDBACK_ERROR_CODES.map((code) => `match.errors.feedback.${code}`),
      ...['W', 'D', 'L', 'L_forfeit'].map((result) => `match.row.you.${result}`),
      // N4b-5b: each leagues error map's codes, the formats, months, cities,
      // statuses, stages, zones, columns and stat cards built from lists.
      ...LEAGUE_ERROR_CODES.map((code) => `leagues.errors.league.${code}`),
      ...TOURNAMENT_ERROR_CODES.filter((code) => !['efek_running', 'too_many_teams', 'efek_sign_up_only', 'squad_not_premium'].includes(code)).map(
        (code) => `leagues.errors.tournament.${code}`,
      ),
      ...ENTRY_ERROR_CODES.map((code) => `leagues.errors.entry.${code}`),
      ...LEAGUE_FORMATS.map((format) => `leagues.formats.${format}`),
      ...MONTH_KEYS.map((month) => `leagues.months.${month}`),
      ...['nicosia', 'limassol', 'larnaca', 'paphos'].flatMap((city) => [`leagues.cities.${city}`, `leagues.citiesOf.${city}`]),
      ...['comingSoon', 'signUpOpen', 'inSeason'].map((stage) => `leagues.stage.${stage}`),
      ...['coming_soon', 'registration', 'groups', 'knockout', 'finished', 'cancelled'].map((s) => `leagues.tournament.status.${s}`),
      ...['not_open', 'open', 'closed'].map((s) => `leagues.tournament.signUp.${s}`),
      ...['group', 'qf', 'sf', 'final'].map((s) => `leagues.tournament.stages.${s}`),
      ...['promotion', 'division_1', 'division_2', 'relegation'].map((z) => `leagues.standings.zones.${z}`),
      ...['played', 'won', 'drawn', 'lost', 'goalsFor', 'goalsAgainst', 'diff', 'points'].flatMap((c) => [
        `leagues.standings.columns.${c}`,
        `leagues.standings.spoken.${c}`,
      ]),
      ...['rating', 'matches', 'goals', 'assists', 'motm', 'cleanSheets', 'goalsConcededPerMatch'].flatMap((c) => [
        `leagues.playerStats.columns.${c}`,
        `leagues.playerStats.spoken.${c}`,
      ]),
      ...['summary', 'attack', 'defence'].map((g) => `leagues.playerStats.groups.${g}`),
      ...['overview', 'matches', 'standings', 'playerStats', 'knockout', 'stats', 'power'].map((tab) => `leagues.pageTabs.${tab}`),
      ...['season', 'tournament'].flatMap((noun) => ['playerOf', 'teamOf', 'whole'].map((card) => `leagues.overview.${card}.${noun}`)),
      // N4b-shared: the invite link lines (lib/invite-links.ts LINES).
      ...['requestSent', 'alreadyRequested', 'requestIncoming', 'alreadyFriends', 'gameInviteSent', 'alreadyInBooking', 'alreadyInvited', 'playerLeftGame', 'linkNotFound', 'ownLink', 'cantAdd'].map(
        (line) => `nav.invite.${line}`,
      ),
    ];
    expect(built.filter((key) => !(key in EN))).toEqual([]);
    // And the files that build them still name the same lists.
    expect(source('app/account/help.tsx')).toContain("['book', 'players', 'leagues', 'report', 'delete', 'always', 'quiet', 'whatsapp', 'phone', 'reset']");
  });
});

describe('plurals', () => {
  const PLURAL = /_(zero|one|two|few|many|other)$/;

  it('a word with a {count} is an i18next plural, with every form each language needs', () => {
    for (const [file, words, lang] of [['en', EN, 'en'], ['el', EL, 'el']] as const) {
      const needed = new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
      const counted = Object.keys(words).filter((k) => placeholders(words[k]).includes('count'));
      expect({ file, notPlural: counted.filter((k) => !PLURAL.test(k)) }).toEqual({ file, notPlural: [] });
      const bases = new Set(Object.keys(words).filter((k) => PLURAL.test(k)).map((k) => k.replace(PLURAL, '')));
      const missing = [...bases].flatMap((base) => needed.filter((c) => !(`${base}_${c}` in words)).map((c) => `${base}_${c}`));
      expect({ file, missing }).toEqual({ file, missing: [] });
    }
  });

  it.each(PILOT_FILES)('%s: builds no plural in code', (file) => {
    const code = source(file);
    const builtPlurals = [
      /[=!]==?\s*1\s*\?/, // n === 1 ? 'game' : 'games'
      /\bplural\(/, // lib/notification-inbox's English plural()
      /\$\{[^}]+\}\s*\w+s\b.*\$\{[^}]+\s*===?\s*1/, // `${n} games` chosen by n
      /\(s\)(?!\s*=>)/, // "game(s)" (N4b-3b: not an arrow function's (s) =>)
      /\?\s*'s'\s*:\s*''/, // n > 1 ? 's' : ''
    ];
    expect(builtPlurals.filter((p) => p.test(code)).map(String)).toEqual([]);
  });

  it('the guard catches a plural built in code', () => {
    expect(/[=!]==?\s*1\s*\?/.test("n === 1 ? 'game' : 'games'")).toBe(true);
    expect(/\?\s*'s'\s*:\s*''/.test("n > 1 ? 's' : ''")).toBe(true);
    // N4b-3b: "game(s)" is caught; an arrow function's (s) => is not.
    const parens = /\(s\)(?!\s*=>)/;
    expect(parens.test("'game(s)'")).toBe(true);
    expect(parens.test('rows.filter((s) => s.id)')).toBe(false);
  });
});
