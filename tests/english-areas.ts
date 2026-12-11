// N4b-0: which N4b step moves each file's words into lib/i18n's words files
// (plan of 6 December). The first rule a path matches wins. A file no rule
// matches is "Unassigned": the English list shows it so nothing is forgotten.

export const AREAS = [
  'N4b-0 components/ui',
  'N4b-1 Sign in and Account',
  'N4b-2 Home and Notifications',
  'N4b-3 Community and profiles',
  'N4b-4 Booking and payments',
  'N4b-5 Games, leagues and matches',
  'N4b-6 Venues',
  'Unassigned',
] as const;

export type Area = (typeof AREAS)[number];

/** Never in the list: founders' admin (decision E), the developer screen,
 *  the CSV files for spreadsheets (decision 2) and test data. */
export const NOT_LISTED: RegExp[] = [
  /^app\/admin\//,
  // N4b-5b: the tournament admin sheets and form only app/admin opens.
  /^components\/competition\/tournament\/admin-/,
  /^app\/dev\//,
  /^lib\/money\/(payouts|revenue)-csv\.ts$/,
  /\.fixtures\.ts$/,
  /^components\/ui\/test-utils\.tsx$/,
];

/** English on purpose: listed with the reason, never in the English list
 *  (Anghelo, 10 December, CLEAN), so the list shows only real work. */
export const ENGLISH_ON_PURPOSE: readonly { file: string; why: string }[] = [
  { file: 'lib/posts/moderation-admin.ts', why: "Founders' moderation tool: app/admin stays English (N4b decision E)." },
  { file: 'lib/posts/guidelines.ts', why: "The Terms' English source; its Greek is lib/terms-el.ts." },
];

const RULES: [RegExp, Area][] = [
  [/^components\/ui\//, 'N4b-0 components/ui'],

  // Venues (Dimitris's area): venue pages and the dashboard.
  [/^app\/(venue[-/]|venue\.tsx|my-venues|venue-reviews\/)/, 'N4b-6 Venues'],
  [/^components\/venue\//, 'N4b-6 Venues'],
  [/^lib\/(venue-|use-venue|use-owned-venue|weather|use-weather|post-match-offers|revenue-export|payouts)/, 'N4b-6 Venues'],

  // Booking and payments (Panos's area).
  [/^app\/(book|booking|booking-|my-bookings|squads|squad-posts|join-squad-post|find-opponent|opponent-offer|opposition-invite|losers-pay-leave|next-game|saved-search|account\/payments\/)/, 'N4b-4 Booking and payments'],
  [/^components\/(booking|offers)\//, 'N4b-4 Booking and payments'],
  [/^lib\/(booking|payments|wallet-pay|saved-cards|credit-purchase|use-owed|use-slot-checkout|use-my-bookings|squads|squad-errors|use-squad-posts|find-match|invites|invite\.ts|rules|use-rules|next-game|money\/|use-venues|pitch)/, 'N4b-4 Booking and payments'],

  // Futty Games, leagues, tournaments, fixtures and match screens.
  [/^app\/\(tabs\)\/(leagues|team)/, 'N4b-5 Games, leagues and matches'],
  [/^app\/(games|match|dream-team|p\/\[username\]\/dream|events|fixture-|upcoming-fixtures|previous-games|matchmaking|browse-teams|team-profile|starting-level)/, 'N4b-5 Games, leagues and matches'],
  [/^components\/(games|match|competition|stats|dream-team)\//, 'N4b-5 Games, leagues and matches'],
  [/^components\/(fixture-|booking-result-form)/, 'N4b-5 Games, leagues and matches'],
  [/^lib\/(games|use-games|use-grid-duo|match\/|stats\/|fixtures|use-fixtures|leagues|use-leagues|use-league-teams|league-errors|teams|use-my-teams|team-kit|tournament-entry|events|featured-event|use-featured-event|dream-team|use-dream-team|start-match|friendly-matches|use-friendly-matches|xp-tier|use-recent-results|rewarded-ad|ads)/, 'N4b-5 Games, leagues and matches'],
  [/^components\/ads\//, 'N4b-5 Games, leagues and matches'],

  // Home and the Notifications inbox.
  [/^app\/\(tabs\)\/index\.tsx$/, 'N4b-2 Home and Notifications'],
  [/^app\/notifications\.tsx$/, 'N4b-2 Home and Notifications'],
  [/^components\/(home|notifications)\//, 'N4b-2 Home and Notifications'],
  [/^lib\/(notification|use-notification|notifications|push-|home-banner|calendar\/)/, 'N4b-2 Home and Notifications'],

  // Community, posts, messages, Futty AI, profiles, friends and Scan.
  [/^app\/\(tabs\)\/(community|profile)/, 'N4b-3 Community and profiles'],
  [/^app\/(post|messages|futty-ai|friends|follow-suggestions|player-profile|my-teammates|scan|i\/|p\/|community-guidelines|edit-profile|edit-avatar)/, 'N4b-3 Community and profiles'],
  [/^components\/(community|messages|futty-ai|friends)\//, 'N4b-3 Community and profiles'],
  [/^components\/(add-player-row|section-pill|chip)/, 'N4b-3 Community and profiles'],
  [/^lib\/(community|use-community|posts\/|messages|use-messages|futty-ai|use-futty-ai|friends|use-friends|follow|use-follow|contacts|use-contacts|moderation|use-blocks|player-card|avatar|whatsapp|search-suggestions|use-profile)/, 'N4b-3 Community and profiles'],

  // Sign in, sign-up steps and the rest of Account.
  [/^app\/(sign-in|auth\/|forgot-password|reset-password|confirm-email|choose-username|date-of-birth|age-locked|account\/|premium|modal)/, 'N4b-1 Sign in and Account'],
  [/^components\/(auth-form|date-of-birth-field|phone-field|premium|lock-screen|doc-screen|menu-row|popup-modal|wizard-modal)/, 'N4b-1 Sign in and Account'],
  [/^lib\/(auth|account|age|declared-age-range|username|password|premium|use-premium|biometrics|app-lock|terms|contact|countries|profile-setup)/, 'N4b-1 Sign in and Account'],
];

export function areaOf(file: string): Area {
  return RULES.find(([pattern]) => pattern.test(file))?.[1] ?? 'Unassigned';
}
