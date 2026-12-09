// The Greek Terms of use: the same sections as the English, every amount and
// time limit from app_rules, as lib/terms.test.ts checks for the English.
import { CHANGED_RULES, SPEC_RULES } from '@/lib/rules.fixtures';
import { termsSections } from '@/lib/terms';
import { daysTextEl, hoursTextEl, minutesTextEl, monthsTextEl, passedEl, termsSectionsEl } from '@/lib/terms-el';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const text = (rules = SPEC_RULES) =>
  termsSectionsEl(rules)
    .flatMap((s) => [s.heading, ...(s.paragraphs ?? []), ...(s.bullets ?? [])])
    .join('\n');

const shape = (sections: ReturnType<typeof termsSections>) =>
  sections.map((s) => [s.paragraphs?.length ?? 0, s.bullets?.length ?? 0]);

describe('Greek Terms of use', () => {
  it('has the English sections, in order, with as many paragraphs and bullets', () => {
    const en = termsSections(SPEC_RULES);
    const el = termsSectionsEl(SPEC_RULES);
    expect(el).toHaveLength(en.length);
    expect(shape(el)).toEqual(shape(en));
  });

  it('has a Greek heading for every section, each once', () => {
    const headings = termsSectionsEl(SPEC_RULES).map((s) => s.heading);
    expect(new Set(headings).size).toBe(headings.length);
    expect(headings).toEqual(
      expect.arrayContaining(['Χρήματα που οφείλετε', 'Πίστωση στο γήπεδο', 'Check-in', 'Μη εμφάνιση', 'Παίκτες που προτείνει το γήπεδο', 'Βαθμολογίες και επίπεδα', 'Προσφορές μετά τον αγώνα']),
    );
  });

  it('spells out the debt block across every venue and the credit expiry', () => {
    const terms = text();
    expect(terms).toContain('σε κανένα γήπεδο, μέχρι να εξοφληθεί');
    expect(terms).toContain('Η πίστωση λήγει 12 μήνες μετά την έκδοσή της.');
  });

  it('gives spec 13’s fees and windows', () => {
    const terms = text();
    // F1 (decided 4 December): the two fees are equal, so one sentence.
    expect(terms).toContain('Το Futty προσθέτει χρέωση υπηρεσίας 0,45\u00a0€ για κάθε παίκτη, με όποιον τρόπο κι αν πληρώσετε.');
    expect(terms).not.toContain('όταν κάθε παίκτης πληρώνει το δικό του μερίδιο');
    expect(terms).toContain('Οι παίκτες Premium δεν πληρώνουν χρέωση υπηρεσίας για τη δική τους θέση.');
    // P1a (decided 7 December): the venue's cutoff, €0.50, no credit.
    expect(terms).toContain('Κάθε γήπεδο επιλέγει πότε σταματούν οι επιστροφές: 6, 12 ή 24 ώρες πριν από την έναρξη (12 ώρες');
    expect(terms).toContain('Μέσα σε 1 ώρα από την πληρωμή, και πριν από την προθεσμία του γηπέδου');
    expect(terms).toContain(
      'Αφού περάσει 1 ώρα από την πληρωμή και μέχρι την προθεσμία του γηπέδου, κρατούνται 0,50\u00a0€ και το υπόλοιπο σας επιστρέφεται με τον τρόπο που πληρώσατε: ό,τι πληρώσατε με κάρτα επιστρέφει στην κάρτα σας, και ό,τι πληρώσατε με πίστωση επιστρέφει ως πίστωση, με την ίδια ημερομηνία λήξης. Μια ακύρωση που γίνεται ακριβώς την ώρα της προθεσμίας θεωρείται εμπρόθεσμη.',
    );
    expect(terms).toContain('Καμία ακύρωση δεν μετατρέπει τα χρήματά σας σε πίστωση γηπέδου.');
    expect(terms).toContain('Μια κράτηση διατηρεί τους κανόνες ακύρωσης που ίσχυαν όταν έγινε.');
    expect(terms).not.toContain('48 ώρες');
    expect(terms).toContain('μέσα σε 15 λεπτά από την κράτηση');
    expect(terms).toContain('ολόκληρη η τιμή του γηπέδου 3 ημέρες πριν από την έναρξη');
    expect(terms).toContain('συν 0,45\u00a0€ για κάθε παίκτη της κράτησης');
    expect(terms).toContain('Το Γήπεδο πάνω κλείνεται το πολύ 5 ημέρες νωρίτερα.');
    expect(terms).toContain('(10 για 5x5)');
    expect(terms).not.toContain('Gipedo Pano');
    expect(terms).not.toContain('εναντίον');
    expect(terms).toContain('κοστίζει €4.99 τον μήνα');
    expect(terms).toContain('έως 14 ημέρες νωρίτερα αντί για 7 ημέρες');
    expect(terms).toContain('η διαφορά χρεώνεται 2 ώρες μετά τον αγώνα, όπως στο «Κράτηση και πληρωμή»');
  });

  it('follows the rules with no code change', () => {
    const terms = text(CHANGED_RULES);
    expect(terms).toContain('0,90\u00a0€ όταν κάθε παίκτης πληρώνει το δικό του μερίδιο, 0,60\u00a0€ όταν ο διοργανωτής πληρώνει για όλους');
    expect(terms).not.toContain('για κάθε παίκτη, με όποιον τρόπο κι αν πληρώσετε');
    expect(terms).toContain('πληρώνουν χρέωση υπηρεσίας 0,10\u00a0€ για τη δική τους θέση');
    expect(terms).toContain('Μέσα σε 30 λεπτά από την πληρωμή, και πριν από την προθεσμία του γηπέδου');
    expect(terms).toContain('4 ή 8 ώρες πριν από την έναρξη (8 ώρες');
    expect(terms).toContain('Η πίστωση λήγει 6 μήνες');
    expect(terms).toContain('η διαφορά χρεώνεται 3 ώρες μετά τον αγώνα');
    expect(terms).not.toContain('0,45\u00a0€');
    expect(terms).not.toContain('€4.99');
    expect(terms).not.toContain('6 ώρες');
  });

  it('says Premium is needed for leagues and tournaments, not Team Premium (Panos, 7 December)', () => {
    expect(text()).not.toContain('Team Premium');
    expect(text()).toContain('Κάθε παίκτης σε ομάδα πρωταθλήματος ή τουρνουά χρειάζεται Premium, εκτός από τα τουρνουά EFEK.');
  });

  it('has the Greek units, singular and plural', () => {
    expect([hoursTextEl(1), hoursTextEl(6)]).toEqual(['1 ώρα', '6 ώρες']);
    expect([minutesTextEl(1), minutesTextEl(15), minutesTextEl(120)]).toEqual(['1 λεπτό', '15 λεπτά', '2 ώρες']);
  });

  it('says "περάσει" for one hour or one minute and "περάσουν" otherwise (Dimitris, P1a)', () => {
    expect([passedEl(60), passedEl(1)]).toEqual(['περάσει', 'περάσει']);
    expect([passedEl(30), passedEl(120), passedEl(90)]).toEqual(['περάσουν', 'περάσουν', 'περάσουν']);
    expect(text(CHANGED_RULES)).toContain('Αφού περάσουν 30 λεπτά από την πληρωμή και μέχρι την προθεσμία του γηπέδου, κρατούνται 1,50\u00a0€');
    expect([daysTextEl(1), daysTextEl(7)]).toEqual(['1 ημέρα', '7 ημέρες']);
    expect([monthsTextEl(1), monthsTextEl(12)]).toEqual(['1 μήνα', '12 μήνες']);
  });
});
