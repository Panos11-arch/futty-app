// N4b-1b: the rest of Account whose words live in lib/i18n's words files
// (the "account" and "premium" key groups). The words guard
// (lib/i18n/words-guard.test.ts) keeps English out of them, and the English
// list (tests/english-list.test.ts) keeps them at 0.
export const N4B_1B_FILES = [
  'app/account/index.tsx',
  'app/account/premium.tsx',
  'app/account/saved-searches.tsx',
  'app/account/how-it-works.tsx',
  'app/account/child-safety.tsx',
  'app/account/terms.tsx',
  'app/account/activity/index.tsx',
  'app/account/activity/matches.tsx',
  'app/account/activity/streak.tsx',
  'app/account/activity/teams.tsx',
  'app/premium-plan.tsx',
  'components/premium/plans-view.tsx',
  'components/doc-screen.tsx',
  'components/menu-row.tsx',
  'lib/account.ts',
  'lib/premium.ts',
  'lib/premium-icon.ts',
  'lib/use-premium-player.ts',
  'lib/use-premium-store-price.ts',
  'lib/contact.ts',
];

/** Legal documents kept as their own English and Greek files, word for word
 *  (Anghelo, 8 December; Panos's OK asked in the PR): bilingual legal
 *  document, checked against futty.app by tests/site/site-matches-app.test.tsx.
 *  Each English file names the file or component that holds its Greek. */
export const LEGAL_DOCUMENTS: { file: string; greek: string }[] = [
  { file: 'lib/terms.ts', greek: 'lib/terms-el.ts' },
  { file: 'lib/terms-el.ts', greek: 'lib/terms-el.ts' },
  { file: 'app/account/privacy-policy.tsx', greek: 'function PrivacyPolicyEl' },
];
