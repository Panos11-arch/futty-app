// N4b-4b: the booking screen and what it opens (booking detail, My bookings,
// the next game, opposition invites, leaving a Losers pay game, Gipedo Pano,
// the no-opponent choice, asking the venue for players, publishing posts)
// and the libraries that put their words together, whose words live in
// lib/i18n's words files (the "booking" key group, plus earlier steps' keys
// they share). The words guard (lib/i18n/words-guard.test.ts) keeps English
// out of them, and the English list (tests/english-list.test.ts) keeps them
// at 0.
//
// Left out, on purpose:
//  - lib/rules.ts: its hoursText/minutesText build English plurals for the
//    English Terms (lib/terms.ts), which the guard's "no plural built in
//    code" check would refuse. Its new hoursWords/minutesWords are the
//    booking screens' words (cancel.hours and cancel.minutes).
//  - lib/next-game-activity.ios.tsx: the lock-screen Live Activity's layout
//    runs in the widget extension (no imports) and draws the server's props;
//    its words wait for N4c (Dimitris, 10 December).
// app/my-bookings.tsx and lib/use-my-bookings.ts showed no English already;
// they are listed so none creeps in. components/booking/switch-format.tsx
// (its sheet title now a key) and lib/booking-switch.ts (not changed here:
// dimitris/p2b-wording is changing it) are in the guard since P2.
export const N4B_4B_FILES = [
  'app/booking/[id].tsx',
  'app/booking-after-pay.tsx',
  'app/booking-payment.tsx',
  'app/my-bookings.tsx',
  'app/next-game.tsx',
  'app/opponent-offer.tsx',
  'app/opposition-invite.tsx',
  'app/losers-pay-leave.tsx',
  'components/booking/booking-detail-view.tsx',
  'components/booking/my-bookings-view.tsx',
  'components/booking/next-game-card.tsx',
  'components/booking/post-actions.tsx',
  'components/booking/invite-many.tsx',
  'components/booking/invite-username.tsx',
  'components/booking/request-player-sheet.tsx',
  'components/booking/publish-games.tsx',
  'components/booking/squad-need.tsx',
  'components/booking/opposition-invite-view.tsx',
  'components/booking/losers-pay-leave-view.tsx',
  'components/booking/gipedo-panel.tsx',
  'components/booking/no-opponent-panel.tsx',
  'lib/booking-detail.ts',
  'lib/booking-v2.ts',
  'lib/booking-opposition.ts',
  'lib/booking-losers-pay.ts',
  'lib/booking-gipedo.ts',
  'lib/booking-player-request.ts',
  'lib/booking-posts.ts',
  'lib/booking.ts',
  'lib/next-game.ts',
  'lib/next-game-sync.tsx',
  'lib/use-rules.ts',
  'lib/use-my-bookings.ts',
];
