// N4b-6b: the venue's money and customer screens (Money, Payouts, Debts,
// Credits, Customers, one customer and Insights), whose words live in
// lib/i18n's words files (the "venueMoney" key group, plus 6a's venueToday
// keys they share). The words guard (lib/i18n/words-guard.test.ts) keeps
// English out of them, and the English list (tests/english-list.test.ts)
// keeps them at 0.
export const N4B_6B_FILES = [
  'app/venue-money.tsx',
  'app/venue-payouts.tsx',
  'app/venue-debts.tsx',
  'app/venue-credits.tsx',
  'app/venue-customers.tsx',
  'app/venue-customer.tsx',
  'app/venue-insights.tsx',
  'components/venue/money-view.tsx',
  'components/venue/payouts-view.tsx',
  'components/venue/debts-view.tsx',
  'components/venue/credits-view.tsx',
  'components/venue/customers-view.tsx',
  'components/venue/customer-view.tsx',
  'components/venue/insights-view.tsx',
  'components/venue/insights-card.tsx',
  'lib/venue-money.ts',
  'lib/payouts.ts',
  'lib/revenue-export.ts',
  'lib/venue-insights.ts',
];
