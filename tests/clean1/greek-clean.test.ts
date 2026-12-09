// CLEAN-1: the old Greek lines the glossary guard listed, plus «Σύστημα» for
// a football formation (Anghelo, 9 December). Each line keeps its exact new
// Greek here, so the old wording can't come back without a test failing.
import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';
import glossary from '@/lib/i18n/greek-glossary.json';

type Tree = { [key: string]: string | Tree };

const at = (tree: Tree, key: string): string | undefined => {
  const value = key.split('.').reduce<string | Tree | undefined>(
    (node, part) => (node && typeof node === 'object' ? node[part] : undefined),
    tree,
  );
  return typeof value === 'string' ? value : undefined;
};

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

const FIXED: [key: string, greek: string][] = [
  ['notificationSettings.loadFailed', 'Δεν ήταν δυνατή η φόρτωση των ρυθμίσεων ειδοποιήσεων.'],
  ['whatsapp.loadFailed', 'Δεν ήταν δυνατή η φόρτωση των ρυθμίσεων WhatsApp.'],
  ['venueReviews.loadError', 'Δεν ήταν δυνατή η φόρτωση των κριτικών. Δοκίμασε ξανά.'],
  ['nav.savedSearches.loadFailed', 'Δεν ήταν δυνατή η φόρτωση των αποθηκευμένων αναζητήσεών σου.'],
  ['nav.savedSearches.placesFailed', 'Δεν ήταν δυνατή η φόρτωση των περιοχών.'],
  ['nav.card.loadFailed', 'Δεν ήταν δυνατή η φόρτωση της κάρτας σου. Δοκίμασε ξανά.'],
  // The Terms screen keeps the formal voice of the legal texts.
  [
    'account.docs.terms.error',
    'Δεν ήταν δυνατή η φόρτωση των όρων κρατήσεων και πληρωμών. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.',
  ],
  ['efek.loadFailed', 'Δεν ήταν δυνατή η φόρτωση του τουρνουά ΕΦΕΚ.'],
  ['efek.teamLoadFailed', 'Δεν ήταν δυνατή η φόρτωση της ομάδας σου.'],
  ['cancel.venue.loadFailed', 'Δεν ήταν δυνατή η φόρτωση της πολιτικής ακύρωσης.'],
  ['cancel.cash.loadFailed', 'Δεν ήταν δυνατή η φόρτωση των μετρητών για επιστροφή.'],
  ['notifications.types.motm_vote_open', 'Ψηφοφορία για το αστέρι του αγώνα'],
  ['inbox.types.tournament_sub_dropped', 'Τουρνουά: αφαιρέθηκε αναπληρωματικός/ή'],
  ['efek.rulesCaptain', 'Μόνο εσύ, ως αρχηγός, προσκαλείς ή αφαιρείς παίκτες.'],
  ['games.dream.formation', 'Σύστημα'],
  ['match.errors.page.unknown_formation', 'Αυτό το σύστημα δεν είναι διαθέσιμο για αυτόν τον αγώνα.'],
  ['match.errors.page.invalid_position', 'Αυτή η θέση δεν υπάρχει σε αυτό το σύστημα.'],
];

describe('CLEAN-1 Greek', () => {
  it.each(FIXED)('%s reads its new Greek', (key, greek) => {
    expect(at(el as Tree, key)).toBe(greek);
  });

  it.each(FIXED)('%s keeps its English and placeholders', (key) => {
    const english = at(en as Tree, key);
    expect(english).toBeTruthy();
    expect(placeholders(at(el as Tree, key) ?? '')).toEqual(placeholders(english ?? ''));
  });

  it('help.faq.deleteA says «πρωταθλημάτων», not «λιγκών»', () => {
    const greek = at(el as Tree, 'help.faq.deleteA') ?? '';
    expect(greek).toContain('στους πίνακες των πρωταθλημάτων ως «Πρώην παίκτης».');
    expect(greek).not.toMatch(/λ[ιί]γκ/);
  });

  it('no Greek line says «διάταξη» for a formation', () => {
    const lines: string[] = [];
    const walk = (node: Tree) =>
      Object.values(node).forEach((v) => (typeof v === 'string' ? lines.push(v) : walk(v)));
    walk(el as Tree);
    expect(lines.filter((line) => /διάταξ/i.test(line))).toEqual([]);
  });

  it('the glossary has Formation → «Σύστημα», decided by Anghelo on 9 December', () => {
    const term = glossary.terms.find((t) => t.en.includes('Formation'));
    expect(term).toMatchObject({ el: 'Σύστημα', decidedBy: 'Anghelo', date: '9 December 2026' });
  });
});
