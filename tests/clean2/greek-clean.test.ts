// CLEAN-2: eight Greek lines that named one person in the masculine singular
// («ανά παίκτη», «τον παίκτη σου», «τον χρήστη») or said «Μπλόκαρε»
// (Anghelo, 10 December). Each keeps its exact new Greek here, so the old
// wording can't come back without a test failing. English is unchanged.
import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';
import { i18n } from '@/lib/i18n';

type Tree = { [key: string]: string | Tree };

const at = (tree: Tree, key: string): string | undefined => {
  const value = key.split('.').reduce<string | Tree | undefined>(
    (node, part) => (node && typeof node === 'object' ? node[part] : undefined),
    tree,
  );
  return typeof value === 'string' ? value : undefined;
};

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

const FIXED: [key: string, greek: string, english: string][] = [
  ['cancel.feePerPlayerUntil', 'Χρέωση ακύρωσης {fee} ανά άτομο έως {time}', '{fee} per player until {time}'],
  [
    'cancel.countdown.cardPayAll',
    'Ακύρωσε μέσα στα επόμενα {time} για επιστροφή χρημάτων, με χρέωση ακύρωσης {fee} ανά άτομο.',
    'Cancel in the next {time} and you get your money back, minus {fee} for each player.',
  ],
  [
    'cancel.countdown.creditPayAll',
    'Ακύρωσε μέσα στα επόμενα {time} και παίρνεις πίστωση στο {venue}, με χρέωση ακύρωσης {fee} ανά άτομο.',
    'Cancel in the next {time} and you get credit at {venue}, minus {fee} for each player.',
  ],
  ['stats.opponent.share.perPlayer', '{amount} ανά άτομο', '{amount} per player'],
  [
    'help.faq.reportA',
    // Panos, 10 December (CLEAN).
    'Πάτα «Αποκλεισμός» ή ανάφερε το περιεχόμενο μέσα στην εφαρμογή. Για κάτι επείγον, στείλε μας email.',
    'Block the user or report the content in the app. For anything urgent, email us.',
  ],
  ['notifications.types.venue_player_accepted', 'Αποδοχή του ατόμου που έστειλες', 'A booker accepts your player'],
  ['notifications.types.venue_player_declined', 'Απόρριψη του ατόμου που έστειλες', 'A booker declines your player'],
  ['notifications.types.venue_player_removed', 'Αφαίρεση του ατόμου που έστειλες', 'A booker removes your player'],
];

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('CLEAN-2 Greek', () => {
  it.each(FIXED)('%s reads its new Greek', (key, greek) => {
    expect(at(el as Tree, key)).toBe(greek);
  });

  it.each(FIXED)('%s keeps its English and placeholders', (key, _greek, english) => {
    expect(at(en as Tree, key)).toBe(english);
    expect(placeholders(at(el as Tree, key) ?? '')).toEqual(placeholders(english));
  });

  it('a Greek phone shows the filled-in lines', async () => {
    await i18n.changeLanguage('el');
    expect(i18n.t('cancel.feePerPlayerUntil', { fee: '0,50 €', time: '13:00' })).toBe(
      'Χρέωση ακύρωσης 0,50 € ανά άτομο έως 13:00',
    );
    expect(i18n.t('stats.opponent.share.perPlayer', { amount: '4,80 €' })).toBe('4,80 € ανά άτομο');
  });

  it('none of the eight says «παίκτη», «χρήστη» or «Μπλόκαρε»', () => {
    for (const [key] of FIXED) expect(at(el as Tree, key)).not.toMatch(/παίκτη|χρήστη|Μπλόκαρ/);
  });
});
