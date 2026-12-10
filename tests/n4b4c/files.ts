// N4b-4c: paying, credit and debts, whose words live in lib/i18n's words
// files (the "payments" key group and booking.errors, plus earlier steps'
// keys they share): checkout, Pay my share, after paying, Payments, a
// booking's payments, Debt and credit, Add credit, payment methods, the
// post-match offers, and the libraries that put their words together. The
// words guard (lib/i18n/words-guard.test.ts) keeps English out of them, and
// the English list (tests/english-list.test.ts) keeps them at 0.
//
// Left out, on purpose:
//  - lib/next-game-activity.ios.tsx: the lock-screen Live Activity, for N4c
//    (Dimitris, 10 December; see tests/n4b4b/files.ts).
//  - lib/money/revenue-csv.ts and payouts-csv.ts: the CSV files stay English
//    for accountants (Dimitris, 9 December).
// app/account/payments/transactions.tsx (a redirect), checkout-choice.tsx,
// lib/payments.ts, wallet-pay.ts, use-slot-checkout.ts and money/format.ts
// showed no English already; they are listed so none creeps in.
export const N4B_4C_FILES = [
  'app/account/payments/index.tsx',
  'app/account/payments/add-credit.tsx',
  'app/account/payments/methods.tsx',
  'app/account/payments/owed.tsx',
  'app/account/payments/transactions.tsx',
  'app/account/payments/booking/[id].tsx',
  'components/booking/checkout-view.tsx',
  'components/booking/checkout-parts.tsx',
  'components/booking/checkout-choice.tsx',
  'components/booking/pay-share-view.tsx',
  'components/booking/after-pay-view.tsx',
  'components/booking/payments-view.tsx',
  'components/booking/booking-payments-view.tsx',
  'components/booking/owed-view.tsx',
  'components/booking/add-credit.tsx',
  'components/offers/post-match-offers.tsx',
  'lib/booking-checkout.ts',
  'lib/booking-errors.ts',
  'lib/payments.ts',
  'lib/payments-activity.ts',
  'lib/wallet-pay.ts',
  'lib/saved-cards.ts',
  'lib/credit-purchase.ts',
  'lib/use-owed.ts',
  'lib/use-slot-checkout.ts',
  'lib/money/format.ts',
];
