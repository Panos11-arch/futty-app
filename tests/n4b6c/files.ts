// N4b-6c: venue setup (Pitches, Prices, Opening hours, Closures, Food and
// drink, Amenities, Photos, Contact and the setup card), the recurring
// training slots on the day board, the public venue page (Home, Book and
// Facilities, its photos, map and amenities), Played venues, and the venue
// libraries they read, whose words live in lib/i18n's words files (the
// "venueSetup" and "venuePage" key groups, plus 6a's venueToday keys they
// share). The words guard (lib/i18n/words-guard.test.ts) keeps English out of
// them, and the English list (tests/english-list.test.ts) keeps them at 0.
// The reviews' screens and components were translated in N3b and are in the
// words guard already; lib/venue-reviews.ts joins them here.
export const N4B_6C_FILES = [
  'app/venue/[id].tsx',
  'app/venue-pitches.tsx',
  'app/venue-prices.tsx',
  'app/venue-hours.tsx',
  'app/venue-closures.tsx',
  'app/venue-menu.tsx',
  'app/venue-amenities.tsx',
  'app/venue-photos.tsx',
  'app/venue-contact.tsx',
  'app/my-venues.tsx',
  'components/venue/setup-parts.tsx',
  'components/venue/setup-checklist.tsx',
  'components/venue/pitches-view.tsx',
  'components/venue/pitch-sheet.tsx',
  'components/venue/combination-sheet.tsx',
  'components/venue/prices-view.tsx',
  'components/venue/price-sheet.tsx',
  'components/venue/hours-view.tsx',
  'components/venue/day-hours-sheet.tsx',
  'components/venue/closures-view.tsx',
  'components/venue/closure-sheet.tsx',
  'components/venue/menu-view.tsx',
  'components/venue/menu-item-sheet.tsx',
  'components/venue/amenities-view.tsx',
  'components/venue/photos-view.tsx',
  'components/venue/contact-view.tsx',
  'components/venue/training-slots-section.tsx',
  'components/venue/venue-page-view.tsx',
  'components/venue/venue-home-tab.tsx',
  'components/venue/venue-book-tab.tsx',
  'components/venue/venue-facilities-tab.tsx',
  'components/venue/venue-gallery.tsx',
  'components/venue/venue-mini-map.tsx',
  'components/venue/venue-extras.tsx',
  'lib/venue-setup.ts',
  'lib/venue-media.ts',
  'lib/venue-page.ts',
  'lib/venue-checklist.ts',
  'lib/venue-contact.ts',
  'lib/venue-highlights.ts',
  'lib/venue-location.ts',
  'lib/venue-extras.ts',
  'lib/venue-reviews.ts',
  // Not in the step's list, added with Dimitris's OK (9 December): the
  // owner's venue load, whose one line was the area's last English.
  'lib/use-owned-venue.ts',
];
