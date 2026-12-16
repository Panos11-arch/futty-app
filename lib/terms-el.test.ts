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
    expect(terms).toContain('Κάθε γήπεδο επιλέγει πότε σταματούν οι επιστροφές: στην έναρξη ή 6, 12 ή 24 ώρες πριν από την έναρξη (12 ώρες');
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
    expect(terms).toContain('Το «Πληρώνουν οι χαμένοι» κλείνεται το πολύ 5 ημέρες νωρίτερα.');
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

// Terms brought up to date (Panos, 11 December): the Greek of the new La
// Rouleta, Food and drink orders and Awards sections, and the Premium lines.
const sectionEl = (heading: string, rules = SPEC_RULES) => {
  const found = termsSectionsEl(rules).find((s) => s.heading === heading);
  if (!found) throw new Error(`no section ${heading}`);
  return [...(found.paragraphs ?? []), ...(found.bullets ?? [])];
};

describe('Greek Terms: La Rouleta, orders and awards', () => {
  it('puts the new sections where the English has them', () => {
    const en = termsSections(SPEC_RULES).map((s) => s.heading);
    const el = termsSectionsEl(SPEC_RULES).map((s) => s.heading);
    expect(el[en.indexOf('La Rouleta')]).toBe('La Rouleta');
    expect(el[en.indexOf('Food and drink orders')]).toBe('Παραγγελίες φαγητού και ποτού');
    expect(el[en.indexOf('Awards')]).toBe('Βραβεία');
  });

  it('La Rouleta, at spec 13’s numbers', () => {
    expect(sectionEl('La Rouleta')).toEqual([
      'Σε ένα La Rouleta, 4 ομάδες παίζουν σε δύο γήπεδα ίδιας μορφής, το ένα δίπλα στο άλλο, για δύο ώρες. Κάθε ομάδα παίζει με τις άλλες τρεις, και μετά οι δύο πρώτες παίζουν τον τελικό και οι άλλες δύο τον αγώνα για την τρίτη θέση. Μπορεί να είναι δημόσιο ή ιδιωτικό.',
      'Κάθε ομάδα πληρώνει το ένα τέταρτο της τιμής του γηπέδου για τα δύο γήπεδα και τις δύο ώρες: μισό γήπεδο για καθέναν από τους 4 αγώνες της. Το ποσό της ομάδας μοιράζεται εξίσου στους παίκτες της· τα σεντ που περισσεύουν πάνε στο μερίδιο του αρχηγού. Όλοι οι παίκτες έχουν Premium, οπότε δεν πληρώνουν χρέωση υπηρεσίας για τη δική τους θέση.',
      'Μόνο οι παίκτες Premium μπορούν να κλείσουν ή να μπουν σε ένα La Rouleta. Κάθε ομάδα είναι ομάδα του Futty με αρχηγό, και ένας παίκτης μπορεί να είναι μόνο σε μία ομάδα σε ένα La Rouleta.',
      'Ο αρχηγός μιας ομάδας που της λείπουν παίκτες μπορεί να δημοσιεύσει τις θέσεις που λείπουν. Από αυτή την ανάρτηση μπορούν να μπουν μόνο παίκτες Premium, μέχρι τον αριθμό παικτών της μορφής· παίζουν για αυτή την ομάδα μόνο σε αυτό το La Rouleta και πληρώνουν το ίδιο μερίδιο με έναν συμπαίκτη. Παίκτες πέρα από αυτόν τον αριθμό μπαίνουν μόνο από τα μέλη της ομάδας.',
      'Μια ομάδα μετράει μόλις μπει ο αρχηγός της και αποθηκεύσει κάρτα. Οι εγγραφές κλείνουν 24 ώρες πριν από την έναρξη. Αν υπάρχουν τότε 4 ομάδες, το La Rouleta επιβεβαιώνεται· αν είναι λιγότερες, ακυρώνεται και όλοι παίρνουν πίσω όλα τα χρήματα, εκτός από τα 0,50 € που κρατήθηκαν από παίκτη που είχε ήδη ακυρώσει τη δική του θέση.',
      '30 λεπτά πριν κλείσουν οι εγγραφές, αν λείπουν ακόμα ομάδες, ενημερώνονται όλοι όσοι έχουν γραφτεί. Αρχηγός που ακυρώνει τότε την ομάδα του παίρνει πίσω όλα τα χρήματα για όλη την ομάδα.',
      'Όταν μπαίνετε, αποθηκεύεται η κάρτα σας· δεν δεσμεύεται ακόμα τίποτα. Το μερίδιό σας (το ποσό της ομάδας διαιρεμένο με τον αριθμό παικτών της μορφής) δεσμεύεται στην κάρτα σας 7 ημέρες πριν από την έναρξη, ή αμέσως αν αυτό έχει περάσει. Αν η κάρτα αρνηθεί, ξαναδοκιμάζεται κάθε 6 ώρες. Αν η κάρτα σας δεν έχει δεσμευτεί μέχρι να κλείσουν οι εγγραφές, η θέση σας ελευθερώνεται, δεν χρεώνεται τίποτα και η ομάδα σας εξακολουθεί να μετράει.',
      'Με την επιβεβαίωση, το ποσό της ομάδας μοιράζεται στους παίκτες που έχει τότε, με τα σεντ που περισσεύουν στο μερίδιο του αρχηγού· τόσο χρεώνεται από κάθε δέσμευση και το υπόλοιπο αποδεσμεύεται. Αν μια ομάδα έχει λιγότερους παίκτες από όσους η μορφή, ό,τι αναλογεί σε κάθε παίκτη πάνω από τη δέσμευσή του χρεώνεται 2 ώρες μετά τον αγώνα, όπως στο «Κράτηση και πληρωμή». Στην κάρτα του αρχηγού δεσμεύεται το ποσό της ομάδας 3 ημέρες πριν από την έναρξη και καλύπτει όποια θέση μείνει απλήρωτη.',
      'Μπορείτε να ακυρώσετε τη δική σας θέση με την πολιτική ακύρωσης του γηπέδου, όπως στις «Ακυρώσεις»· ο χρόνος δωρεάν ακύρωσης αρχίζει όταν αποθηκεύετε την κάρτα σας. Αν οφείλονται 0,50 € πριν δεσμευτεί η κάρτα σας, χρεώνονται στην αποθηκευμένη κάρτα σας· αφού δεσμευτεί, κρατούνται από τη δέσμευση και το υπόλοιπο αποδεσμεύεται. Μέχρι την επιβεβαίωση, μόνο ο αρχηγός μπορεί να ακυρώσει όλη την ομάδα.',
      'Μετά την επιβεβαίωση, η ομάδα δεν μπορεί πια να ακυρωθεί. Ένας παίκτης μπορεί ακόμα να ακυρώσει τη δική του θέση: η μοιρασιά μένει ίδια, και θέση που δεν θα πάρει κανείς καλύπτεται από τη δέσμευση του αρχηγού μετά τον αγώνα. Παίκτης που παίρνει μια θέση μετά την επιβεβαίωση πληρώνει το μερίδιο του παίκτη που αντικαθιστά.',
      'Ένα La Rouleta δεν αλλάζει ποτέ μορφή. Τα αποτελέσματά του μετράνε στα επίπεδα, στις κατατάξεις και στα στατιστικά.',
    ]);
  });

  it('La Rouleta follows the rules with no code change', () => {
    const rules = CHANGED_RULES;
    const bullets = sectionEl('La Rouleta', rules);
    expect(bullets[1]).toContain('οπότε πληρώνουν χρέωση υπηρεσίας 0,10 € για τη δική τους θέση.');
    expect(bullets[4]).toContain('Οι εγγραφές κλείνουν 48 ώρες πριν από την έναρξη.');
    expect(bullets[5]).toMatch(/^1 ώρα πριν κλείσουν οι εγγραφές/);
    expect(bullets[6]).toContain('3 ημέρες πριν από την έναρξη');
    expect(bullets[6]).toContain('ξαναδοκιμάζεται κάθε 4 ώρες');
    expect(bullets[7]).toContain('χρεώνεται 3 ώρες μετά τον αγώνα');
    expect(bullets[8]).toContain('Αν οφείλονται 1,50 €');
  });

  it('Food and drink orders', () => {
    expect(sectionEl('Παραγγελίες φαγητού και ποτού')).toEqual([
      'Την ημέρα μιας κράτησης σε ένα γήπεδο, οι παίκτες που έχουν θέση σε αυτή μπορούν να παραγγείλουν από το μενού του γηπέδου μέσα στην εφαρμογή: για πριν από την έναρξη, μέχρι την έναρξη, ή για μετά τον αγώνα, μέχρι 2 ώρες μετά το τέλος του αγώνα και ποτέ μετά τα μεσάνυχτα (ώρα Κύπρου).',
      'Πληρώνετε με κάρτα στην εφαρμογή, στις τιμές του γηπέδου, συν μία χρέωση υπηρεσίας που καλύπτει το κόστος της Stripe για την πληρωμή. Το Futty δεν κρατά τίποτα από αυτή.',
      'Μια παραγγελία ακολουθεί τους κανόνες ακύρωσης της κράτησής της: μέσα σε 1 ώρα από την πληρωμή, και πριν από την προθεσμία του γηπέδου, μπορείτε να την ακυρώσετε και να πάρετε πίσω όλα τα χρήματα· μετά και μέχρι την προθεσμία του γηπέδου, κρατούνται 0,50 € και το υπόλοιπο επιστρέφεται στην κάρτα σας· μετά την προθεσμία του γηπέδου δεν επιστρέφεται τίποτα.',
      'Αν ακυρωθεί ο αγώνας ή η θέση σας σε αυτόν, οι παραγγελίες σας επιστρέφονται ολόκληρες. Αν μια παραγγελία δεν σας φτάσει ποτέ, το γήπεδο μπορεί να την επιστρέψει ολόκληρη, μαζί με τη χρέωση υπηρεσίας, στην κάρτα σας.',
      'Το αλκοόλ μπορεί να φαίνεται στο μενού, αλλά δεν παραγγέλνεται μέσα από την εφαρμογή.',
      'Το γήπεδο πουλά το φαγητό και το ποτό, λαμβάνει την παραγγελία σας και αποφασίζει πώς θα σας τη φέρει. Το μενού, οι τιμές και ό,τι σερβίρεται είναι ευθύνη του γηπέδου.',
    ]);
    expect(sectionEl('Παραγγελίες φαγητού και ποτού', CHANGED_RULES)[2]).toContain(
      'μέσα σε 30 λεπτά από την πληρωμή, και πριν από την προθεσμία του γηπέδου, μπορείτε να την ακυρώσετε και να πάρετε πίσω όλα τα χρήματα· μετά και μέχρι την προθεσμία του γηπέδου, κρατούνται 1,50 €',
    );
  });

  it('Premium and Awards', () => {
    expect(sectionEl('Premium')).toEqual(
      expect.arrayContaining([
        'Μόνο οι παίκτες Premium μπορούν να κλείσουν ή να μπουν σε ένα La Rouleta.',
        'Μόνο οι παίκτες Premium μπορούν να προταθούν ή να κερδίσουν τα βραβεία στα «Βραβεία», και στα τουρνουά EFEK. Το Premium ελέγχεται όταν τελειώνει το τουρνουά ή η σεζόν, ή με τη σημερινή κατάσταση όσο συνεχίζεται· και στις δύο περιπτώσεις, Premium που έληξε λιγότερο από 7 ημέρες πριν εξακολουθεί να μετράει.',
      ]),
    );
    expect(sectionEl('Βραβεία')).toEqual([
      'Κάθε τουρνουά και κάθε σεζόν έχει Αστέρι και Ομάδα του τουρνουά ή της σεζόν, που τα υπολογίζει το Futty από επιβεβαιωμένους αγώνες.',
      'Ένα τουρνουά έχει επίσης το Χρυσό παπούτσι, για τον παίκτη που σκόραρε τα περισσότερα γκολ σε αυτό, και εμφανίζεται όταν τελειώσει. Τα αυτογκόλ και οι νίκες άνευ αγώνα δεν δίνουν γκολ σε κανέναν παίκτη. Αν υπάρχει ισοβαθμία, το παίρνει όποιος έπαιξε λιγότερους αγώνες στο τουρνουά, μετά όποιος έχει περισσότερες ασίστ· αν εξακολουθούν να ισοβαθμούν, το μοιράζονται.',
      'Μόνο οι παίκτες Premium μπορούν να κερδίσουν βραβείο (δείτε «Premium»). Παίκτης χωρίς Premium εξακολουθεί να εμφανίζεται στα αποτελέσματα και στις λίστες, με την ένδειξη «Χωρίς Premium», αλλά δεν μπορεί να κερδίσει: το βραβείο πηγαίνει στον καλύτερο παίκτη με Premium.',
    ]);
  });
});

// Terms update (15 December): the Greek of lib/terms.test.ts's block.
describe('Terms update, 15 December', () => {
  it('sets the minimum age at 14 (spec 05 A2)', () => {
    expect(sectionEl('Ο λογαριασμός σας')[0]).toBe('Πρέπει να είστε τουλάχιστον 14 ετών για να χρησιμοποιείτε το Futty.');
    expect(text()).not.toContain('16 ετών');
  });

  it('says only the card service fee counts when cash isn’t paid yet', () => {
    expect(sectionEl('Ακυρώσεις')).toContain(
      'Αν επιλέξατε μετρητά και δεν τα έχετε πληρώσει ακόμα στο γήπεδο, μετράει μόνο η χρέωση υπηρεσίας που πληρώσατε με κάρτα: επιστρέφει στην κάρτα σας μέσα στον χρόνο δωρεάν ακύρωσης και κρατείται μετά από αυτόν.',
    );
  });

  it('spells out moving and changing a booking', () => {
    const moving = sectionEl('Μετακίνηση και αλλαγή κράτησης');
    expect(moving[0]).toBe(
      'Το γήπεδο μπορεί να μετακινήσει μια κράτηση σε άλλη ώρα ή άλλο γήπεδο της ίδιας μορφής, αφού συμφωνήσει με τον διοργανωτή. Ενημερώνονται όλοι όσοι είναι στην κράτηση. Δεν μετακινούνται χρήματα, και η κράτηση κρατά τους κανόνες ακύρωσής της, μετρημένους από τη νέα ώρα έναρξης.',
    );
    expect(moving[1]).toContain('με πλήρη επιστροφή, μαζί με τη χρέωση υπηρεσίας, όποια κι αν είναι η προθεσμία του γηπέδου');
    expect(moving[3]).toContain('(δείτε «Αλλαγή μορφής»)');
    expect(moving[4]).toContain('συν τη χρέωση υπηρεσίας για κάθε επιπλέον παίκτη');
    expect(moving[5]).toContain('η χρέωση υπηρεσίας μένει όπως πληρώθηκε');
  });

  it('spells out the player’s own switch, from the rules', () => {
    const switching = sectionEl('Αλλαγή μορφής');
    expect(switching[0]).toContain('μέχρι 6 ώρες πριν από την έναρξη (και ακριβώς τότε)');
    expect(switching[3]).toContain('χρεώνεται 2 ώρες μετά τον αγώνα, όπως στο «Κράτηση και πληρωμή»');
    expect(switching[7]).toContain('«Πάγκος» ή «Αφαίρεση»');
    expect(sectionEl('Αλλαγή μορφής', CHANGED_RULES)[0]).toContain('μέχρι 4 ώρες πριν από την έναρξη');
    expect(sectionEl('Αλλαγή μορφής', CHANGED_RULES)[6]).toContain('χρεώνεται 3 ώρες μετά τον αγώνα');
  });
});
