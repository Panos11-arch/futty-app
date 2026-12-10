// N4b-4a: finding a game and booking (the Book search and its sheets, Find a
// match, Find opponent's screen, Save a search and the saved searches list,
// the old posts list and joining a post, the search suggestions) and the
// libraries they read, whose words live in lib/i18n's words files (the
// "bookSearch" key group, plus the venue steps' and Community's keys they
// share). The words guard (lib/i18n/words-guard.test.ts) keeps English out of
// them, and the English list (tests/english-list.test.ts) keeps them at 0.
// lib/saved-searches.ts, lib/use-venues.ts and lib/pitch.ts showed no English
// already; they are listed so none creeps in.
export const N4B_4A_FILES = [
  'app/book.tsx',
  'app/find-opponent.tsx',
  'app/saved-search.tsx',
  'app/squads.tsx',
  'app/squad-posts.tsx',
  'app/join-squad-post.tsx',
  'components/booking/book-search/amenities-sheet.tsx',
  'components/booking/book-search/choice-row.tsx',
  'components/booking/book-search/choose-days-sheet.tsx',
  'components/booking/book-search/coming-soon-card.tsx',
  'components/booking/book-search/filter-sheet.tsx',
  'components/booking/book-search/format-sheet.tsx',
  'components/booking/book-search/missing-venue-sheet.tsx',
  'components/booking/book-search/time-sheet.tsx',
  'components/booking/book-search/venue-result-card.tsx',
  'components/booking/book-search/venues-map.tsx',
  'components/booking/book-search/where-picker.tsx',
  'components/booking/find-match/find-match-view.tsx',
  'components/booking/find-match/match-card.tsx',
  'components/booking/find-match/match-filter-sheet.tsx',
  'components/booking/book-search-view.tsx',
  'components/booking/saved-search-form.tsx',
  'components/booking/saved-searches-list.tsx',
  'components/booking/search-suggestions.tsx',
  'lib/booking-search.ts',
  'lib/find-match.ts',
  'lib/saved-searches.ts',
  'lib/squads.ts',
  'lib/squad-errors.ts',
  'lib/use-squad-posts.ts',
  'lib/invites.ts',
  'lib/invite.ts',
  'lib/use-venues.ts',
  'lib/pitch.ts',
];
