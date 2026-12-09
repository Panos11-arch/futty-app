// N4b-6a: the venue day board and the Bookings list, whose words live in
// lib/i18n's words files (the "venueToday" key group). The words guard
// (lib/i18n/words-guard.test.ts) keeps English out of them, and the English
// list (tests/english-list.test.ts) keeps them at 0.
export const N4B_6A_FILES = [
  'app/venue-dashboard.tsx',
  'app/venue-bookings.tsx',
  'components/venue/booking-sheet.tsx',
  'components/venue/mark-sheet.tsx',
  'components/venue/walk-in-sheet.tsx',
  'components/venue/clash-sheet.tsx',
  'components/venue/block-sheet.tsx',
  'components/venue/bookings-list-view.tsx',
  'components/venue/day-calendar.tsx',
  'components/venue/day-marks.tsx',
  'components/venue/need-players-section.tsx',
  'components/venue/player-requests-section.tsx',
  'components/venue/offer-redeem-section.tsx',
  'components/venue/weather-nudges.tsx',
  'components/venue/weather-strip.tsx',
  'components/venue/venue-screen.tsx',
  'lib/venue-today.ts',
  'lib/weather.ts',
  'lib/use-weather.ts',
  'lib/post-match-offers.ts',
];
