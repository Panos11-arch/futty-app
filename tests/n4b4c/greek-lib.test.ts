// N4b-4c: paying's libraries on a Greek phone. Every booking error code,
// Pay's own lines, debts, Add credit, saved cards, the Payments activity, a
// booking's payments and its receipt, the checkout's rules, and the spoken
// amounts read in Greek, with the server's amounts in the Greek look
// («6,45 €», a non-breaking space before €) and Greek plurals. Then the same
// calls in English give the English word for word (each library's own tests
// in lib/ and components/ pin it too), and every key a library builds from a
// list exists in both words files.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { cashSentence, checkoutCancellationLines, debtLine, payLabel, payOwedAction } from '@/components/booking/checkout-parts';
import { heldLine } from '@/components/booking/checkout-view';
import { loadError as paymentsLoadError } from '@/components/booking/payments-view';
import { alreadyBookedLine, holdRanOutLine, payErrorLine } from '@/lib/booking-checkout';
import { daysWords, describeBookingErrorMessage, serverErrorFallback } from '@/lib/booking-errors';
import {
  addedTitle,
  expiresLine,
  limitsLine,
  loadError as creditLoadError,
  owedMessage,
  payError,
  payLabel as creditPayLabel,
  slowCredit,
  startError,
  startErrorMessage,
  summaryTitle,
} from '@/lib/credit-purchase';
import { i18n } from '@/lib/i18n';
import {
  ACTIVITY_FILTERS,
  activityAccessibilityLabel,
  activityAmount,
  activityPill,
  activitySubtitle,
  activityTitle,
  chargedAfterMatch,
  creditExpiryLine,
  heldLabel,
  heldOnCardLabel,
  linePill,
  lineTitle,
  notFoundMessage,
  playedLabel,
  receiptText,
  shortGameSentence,
  spokenEuros,
  spokenHeld,
  venueCountLabel,
  type ActivityItem,
  type BookingPaymentLine,
  type BookingPayments,
} from '@/lib/payments-activity';
import { setCachedRules } from '@/lib/rules';
import { SPEC_RULES } from '@/lib/rules.fixtures';
import { cardExpiry, cardSpoken, cardTitle } from '@/lib/saved-cards';
import {
  cardSavedMessage,
  debtBlockMessage,
  debtReasonLabel,
  describeOwedError,
  holdLabel,
  owedToName,
  paymentActionLabel,
  paymentNotFoundMessage,
  paymentRowSentence,
  paymentSentence,
  paymentSentMessage,
  type Owed,
} from '@/lib/use-owed';

import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

const NBSP = ' ';
/** A Greek amount: «6,45 €». */
const eur = (text: string) => `${text}${NBSP}€`;

type Tree = { [key: string]: string | Tree };
const flat = (tree: Tree, prefix = ''): Record<string, string> =>
  Object.entries(tree).reduce<Record<string, string>>((all, [key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...all, [full]: value } : { ...all, ...flat(value, full) };
  }, {});
const EN = flat(en as Tree);
const EL = flat(el as Tree);

/** Every code booking-errors knows, read from its source (as its own test does). */
const ALL_CODES = [
  ...readFileSync(join(__dirname, '../../lib/booking-errors.ts'), 'utf8').matchAll(/case '([a-z0-9_]+)':/g),
].map((m) => m[1]);

/** Latin words a Greek line may keep: brand and product names. */
const LATIN_OK = ['La Rouleta', 'Futty', 'Premium', 'Stripe', 'Visa'];
const latinLeft = (text: string) =>
  (LATIN_OK.reduce((rest, word) => rest.split(word).join(' '), text).match(/[A-Za-z]{2,}/g) ?? []);

function item(over: Partial<ActivityItem>): ActivityItem {
  return {
    id: 'a1',
    kind: 'share_card',
    at: '2026-12-05T15:40:00Z',
    venue_id: 'v1',
    venue_name: 'Alpha Arena',
    booking_id: 'b1',
    booking_day: '2026-12-05',
    start_time: '18:00',
    format: '5-a-side',
    amount_cents: -680,
    method: 'card',
    status: 'paid',
    counts: true,
    ...over,
  };
}

function paymentLine(over: Partial<BookingPaymentLine>): BookingPaymentLine {
  return {
    kind: 'share',
    amount_cents: 680,
    method: 'card',
    status: 'paid',
    at: '2026-11-30T14:00:00Z',
    joined_players: null,
    capacity: null,
    reason: null,
    counts_in_total: true,
    sign: 1,
    ...over,
  };
}

const owed: Owed = {
  blocked: true,
  debt_cents: 1360,
  debts: [
    { debt_id: 'd1', amount_cents: 680, reason: 'unpaid_share', owed_to: 'venue', venue_id: 'v1', venue_name: 'Nuevo Campo', created_at: '2026-11-30T10:00:00Z' },
  ],
  payments: [],
} as unknown as Owed;

beforeEach(() => {
  mockLanguage = 'el';
  void i18n.changeLanguage('el');
  setCachedRules(SPEC_RULES);
});
afterAll(() => {
  setCachedRules(null);
  void i18n.changeLanguage('en');
});

describe('booking errors in Greek', () => {
  it('reads every code', () => {
    expect(ALL_CODES.length).toBeGreaterThan(100);
  });

  it.each(ALL_CODES)('%s: Greek words, with the rules and without', (code) => {
    const withRules = describeBookingErrorMessage(code, 'Pitch 2');
    expect(withRules).not.toBe(serverErrorFallback());
    expect(latinLeft(withRules.replace('Pitch 2', ''))).toEqual([]);
    setCachedRules(null);
    const without = describeBookingErrorMessage(code);
    expect(latinLeft(without)).toEqual([]);
    // Without the rules, a line has no rule's number (a format like 5x5 is a name).
    expect(without.replace(/\dx\d/g, '')).not.toMatch(/\d/);
  });

  it('a rule\'s number reads with a Greek plural', () => {
    expect(describeBookingErrorMessage('gipedo_too_far_ahead')).toBe('Το «Πληρώνουν οι χαμένοι» κλείνεται μόνο έως 5 μέρες νωρίτερα.');
    expect(describeBookingErrorMessage('losers_pay_too_soon')).toBe(
      'Κλείσε «Πληρώνουν οι χαμένοι» τουλάχιστον 24 ώρες πριν από την έναρξη.',
    );
    expect(describeBookingErrorMessage('beyond_booking_window')).toBe('Πολύ μακριά: έως 7 μέρες, με Premium 14.');
    expect(describeBookingErrorMessage('payment_window_closed')).toBe(
      'Δεν πληρώθηκε μέσα σε 15 λεπτά, οπότε η κράτηση ακυρώθηκε.',
    );
    expect([daysWords(1), daysWords(5)]).toEqual(['1 μέρα', '5 μέρες']);
  });

  it('names the pitch the server sent, or none', () => {
    expect(describeBookingErrorMessage('pitch_not_free', 'Pitch 2')).toBe(
      'Το γήπεδο Pitch 2 δεν είναι πλέον ελεύθερο. Διάλεξε άλλο.',
    );
    expect(describeBookingErrorMessage('pitch_not_free')).toBe('Αυτό το γήπεδο δεν είναι πλέον ελεύθερο. Διάλεξε άλλο.');
  });

  it('button names in a sentence are in «» and match the Greek buttons', () => {
    expect(describeBookingErrorMessage('just_my_spot_removed')).toBe('Διάλεξε «Πληρωμή για όλους» ή «Πληρωμή μόνο για μένα».');
    expect(describeBookingErrorMessage('use_losers_pay_leave')).toContain(`«${EL['booking.detail.leaveGame']}»`);
    expect(describeBookingErrorMessage('use_losers_pay_pull_out')).toContain(`«${EL['booking.detail.pullTeamOut']}»`);
    expect(describeBookingErrorMessage('use_gipedo_pull_out')).toContain(`«${EL['booking.gipedo.pullOut']}»`);
    expect(describeBookingErrorMessage('losers_pay_play_whole_not_available')).toContain(
      `«${EL['booking.opposition.playWhole']}»`,
    );
  });

  it('Dimitris\'s wording (10 Dec)', () => {
    expect(describeBookingErrorMessage('slot_in_past')).toBe('Αυτή η ώρα έχει περάσει. Διάλεξε αργότερη ώρα.');
    expect(describeBookingErrorMessage('gipedo_too_soon')).toMatch(/^Το «Πληρώνουν οι χαμένοι» κλείνεται τουλάχιστον \d+ ώρες πριν\. Διάλεξε αργότερη ώρα\.$/);
    expect(EL['booking.errors.gipedo_too_soon_any']).toBe('Το «Πληρώνουν οι χαμένοι» θέλει να κλειστεί νωρίτερα. Διάλεξε αργότερη ώρα.');
    expect(EL['booking.errors.gipedo_too_far_ahead_any']).toBe('Το «Πληρώνουν οι χαμένοι» δεν κλείνεται τόσες μέρες νωρίτερα.');
    expect(describeBookingErrorMessage('invalid_pitches')).toBe('Δεν υπάρχουν τόσα γήπεδα εδώ.');
    expect(describeBookingErrorMessage('invalid_type')).toBe('Διάλεξε κλειστό ή ανοιχτό γήπεδο.');
    expect(describeBookingErrorMessage('invalid_choice')).toBe('Παίξε τον αγώνα ως κανονική κράτηση ή ακύρωσέ τον δωρεάν.');
    expect(EL['payments.afterPay.playerUsername']).toBe('Όνομα χρήστη');
    // «Επί τόπου» is only the glossary's Walk-in (#461).
    expect(EL['payments.share.cashAtVenue']).toBe('Πλήρωσε με μετρητά στο γήπεδο');
  });

  it('an unknown code is the general line', () => {
    expect(describeBookingErrorMessage('something_new')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
  });

  it('the booker is «το άτομο που έκανε την κράτηση», never a masculine singular', () => {
    expect(describeBookingErrorMessage('cash_not_allowed')).toBe(
      'Τα μετρητά δεν ισχύουν όταν το άτομο που έκανε την κράτηση πληρώνει για όλους.',
    );
    expect(describeBookingErrorMessage('not_captain')).toBe('Μόνο ο/η αρχηγός μιας ομάδας μπορεί να το κάνει αυτό.');
  });
});

describe('Pay\'s own lines in Greek (booking-checkout)', () => {
  it('its short wording, or the shared one', () => {
    expect(payErrorLine('slot_in_past')).toBe('Αυτή η ώρα έχει περάσει. Διάλεξε αργότερη ώρα.');
    expect(payErrorLine('beyond_booking_window')).toBe('Πολύ μακριά για τον λογαριασμό σου. Διάλεξε πιο κοντινή μέρα.');
    expect(payErrorLine('gipedo_too_far_ahead')).toBe('Πολύ μακριά για «Πληρώνουν οι χαμένοι». Διάλεξε πιο κοντινή μέρα.');
    expect(payErrorLine('invalid_players_per_side')).toBe('Το 6x6 δεν προσφέρεται εδώ. Κλείσε 5x5.');
    expect(payErrorLine('mode_required')).toBe(describeBookingErrorMessage('just_my_spot_removed'));
    expect(payErrorLine('venue_closed')).toBe(describeBookingErrorMessage('venue_closed'));
    expect(holdRanOutLine()).toBe('Η προσωρινή κράτηση έληξε. Διάλεξε ξανά.');
  });

  it('a booking already there: the same Greek at 08:00 and 19:00', () => {
    expect(alreadyBookedLine('08:00:00')).toBe('Έχεις ήδη κράτηση εδώ στις 08:00. Δες «Οι κρατήσεις σου».');
    expect(alreadyBookedLine('19:00:00')).toBe('Έχεις ήδη κράτηση εδώ στις 19:00. Δες «Οι κρατήσεις σου».');
  });
});

describe('the checkout in Greek', () => {
  it('the rules sheet, with the server\'s numbers (spec 13: €1.00 kept, 60 minutes, 6 hours)', () => {
    expect(checkoutCancellationLines({ fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 })).toEqual([
      'Ακύρωσε με πλήρη επιστροφή χρημάτων έως 1 ώρα μετά την πληρωμή ή 6 ώρες πριν από την έναρξη, όποιο έρθει πρώτο.',
      `Μετά από αυτό, έως 6 ώρες πριν από την έναρξη, κρατούνται ${eur('1,00')} για κάθε άτομο που πλήρωσες και τα υπόλοιπα γίνονται πίστωση σε αυτό το γήπεδο. Αν πληρώνεις το γήπεδο με μετρητά, κινδυνεύεις να χάσεις μόνο τη χρέωση υπηρεσίας.`,
      // cancel.rules.late, the policy screens' own Greek line (P1b).
      EL['cancel.rules.late'].replace('{cutoff}', '6 ώρες'),
    ]);
    expect(checkoutCancellationLines({ fee_cents: 50, free_minutes: 90, refund_cutoff_hours: 1, no_credit_refunds: true })[1]).toBe(
      `Μετά από αυτό, έως 1 ώρα πριν από την έναρξη, κρατούνται ${eur('0,50')} για κάθε άτομο που πλήρωσες και τα υπόλοιπα επιστρέφουν στην κάρτα σου (η πίστωση που χρησιμοποίησες επιστρέφει στην πίστωσή σου). Αν πληρώνεις το γήπεδο με μετρητά, κρατούνται το πολύ ${eur('0,50')} και το γήπεδο επιστρέφει τα υπόλοιπα.`,
    );
    expect(checkoutCancellationLines({ fee_cents: 50, free_minutes: 90, refund_cutoff_hours: 1 })[0]).toContain('90 λεπτά');
  });

  it('cash, Pay, the debt line and the held line', () => {
    expect(cashSentence(45, 600)).toBe(`Χρέωση ${eur('0,45')} με κάρτα τώρα, ${eur('6,00')} μετρητά στο γήπεδο.`);
    expect(cashSentence(0, 600)).toBe(`Πληρώνεις ${eur('6,00')} με μετρητά στο γήπεδο.`);
    expect(payLabel(680)).toBe(`Πληρωμή ${eur('6,80')}`);
    expect(payLabel(0)).toBe('Κράτηση, αποθήκευση κάρτας');
    expect(debtLine()).toBe('Χρωστάς χρήματα σε γήπεδο. Πλήρωσέ τα πριν κάνεις κράτηση.');
    expect(payOwedAction(() => undefined)?.label).toBe('Πλήρωσε ό,τι χρωστάς');
    expect(heldLine()).toBe('Οι επιλογές κλείδωσαν. Ολοκλήρωσε την πληρωμή μέσα σε 15 λεπτά από την κράτηση.');
    setCachedRules(null);
    expect(heldLine()).toBe('Οι επιλογές κλείδωσαν. Ολοκλήρωσε την πληρωμή σύντομα, αλλιώς η κράτηση ελευθερώνεται.');
  });
});

describe('debts in Greek (use-owed)', () => {
  it('reasons, the Book banner and who it is owed to', () => {
    expect(debtReasonLabel('cancellation_fee')).toBe('Χρέωση ακύρωσης για όλη την ομάδα');
    expect(debtReasonLabel('unknown' as never)).toBe('Απλήρωτο');
    expect(debtBlockMessage(owed)).toBe(`Χρωστάς ${eur('13,60')}. Πλήρωσέ το πριν κάνεις κράτηση.`);
    expect(debtBlockMessage({ ...owed, debt_cents: 0 })).toBe('Χρωστάς χρήματα. Πλήρωσέ τα πριν κάνεις κράτηση.');
    expect(owedToName({ owed_to: 'venue', venue_name: null })).toBe('Το γήπεδο');
    expect(owedToName({ owed_to: 'futty', venue_name: null })).toBe('Futty');
  });

  it('payments to finish: spec 13\'s cash sentences for each mode', () => {
    const cash = { kind: 'cash_unpaid' as const, amount_cents: 600, venue_name: 'Nuevo Campo', is_booker: false, booker_name: 'Andreas' };
    expect(paymentRowSentence({ ...cash, payment_mode: 'each_pays_responsible' } as never)).toBe(
      `Πλήρωσε ${eur('6,00')} με κάρτα τώρα, αλλιώς θα χρεωθεί για τη θέση σου το άτομο που έκανε την κράτηση (Andreas).`,
    );
    expect(paymentRowSentence({ ...cash, payment_mode: 'each_pays_own_spot' } as never)).toBe(
      `Πλήρωσε ${eur('6,00')} με κάρτα τώρα, αλλιώς θα χρωστάς στο γήπεδο Nuevo Campo.`,
    );
    expect(paymentSentence('payment_due')).toBe('Το μερίδιό σου δεν έχει πληρωθεί ακόμα.');
    expect(holdLabel({ kind: 'card_failed', amount_cents: 6000 })).toBe(`Δέσμευση: ${eur('60,00')}`);
    expect(paymentActionLabel({ kind: 'card_failed', amount_cents: 6000 })).toBe('Άλλαξε κάρτα');
    expect(paymentActionLabel({ kind: 'payment_due', amount_cents: 680 })).toBe(`Πληρωμή ${eur('6,80')}`);
    expect(paymentActionLabel({ kind: 'payment_due', amount_cents: null })).toBe('Πληρωμή μεριδίου');
    expect(paymentActionLabel({ kind: 'cash_unpaid', amount_cents: 600 })).toBe(`Πληρωμή ${eur('6,00')} με κάρτα`);
    expect(paymentActionLabel({ kind: 'cash_unpaid', amount_cents: null })).toBe('Πληρωμή με κάρτα');
  });

  it('refusals and what happens next', () => {
    expect(describeOwedError('debt_settled')).toBe('Αυτή η οφειλή έχει ήδη εξοφληθεί.');
    expect(describeOwedError('not_your_booking')).toBe(
      'Μόνο το άτομο που έκανε την κράτηση μπορεί να αλλάξει αυτή την κάρτα εγγύησης.',
    );
    expect(describeOwedError('Unauthorized')).toBe('Η σύνδεσή σου έληξε. Συνδέσου ξανά.');
    expect(describeOwedError('Invalid JSON body')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
    expect(describeOwedError('something_new')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
    expect(paymentSentMessage()).toBe('Η πληρωμή στάλθηκε. Θα ολοκληρωθεί μόλις την επιβεβαιώσει το Stripe.');
    expect(cardSavedMessage()).toBe('Η κάρτα αποθηκεύτηκε. Η εγγύηση θα ξαναγίνει με αυτήν μόλις επιβεβαιώσει το Stripe.');
    expect(paymentNotFoundMessage()).toBe('Δεν βρέθηκε αυτή η πληρωμή.');
  });
});

describe('Add credit in Greek (credit-purchase)', () => {
  it('limits, the summary, Pay and the result', () => {
    expect(limitsLine({ min_cents: 1000, max_cents: 20000 })).toBe(`Από ${eur('10,00')} έως ${eur('200,00')}`);
    expect(summaryTitle(2500, 'Nuevo Campo')).toBe(`Πίστωση ${eur('25,00')} στο Nuevo Campo`);
    expect(addedTitle(2500)).toBe(`Προστέθηκαν ${eur('25,00')}`);
    expect(creditPayLabel(2500)).toBe(`Πληρωμή ${eur('25,00')}`);
    expect(expiresLine('2027-12-05')).toMatch(/^Λήγει 5 Δεκ/);
    expect(owedMessage(680)).toBe(`Χρωστάς ${eur('6,80')}. Πλήρωσέ το πριν κάνεις κράτηση.`);
  });

  it('errors', () => {
    expect(creditLoadError()).toBe('Δεν ήταν δυνατή η φόρτωση της προσθήκης πίστωσης. Δοκίμασε ξανά.');
    expect(startError()).toBe('Δεν ήταν δυνατή η έναρξη της πληρωμής. Δοκίμασε ξανά.');
    expect(payError()).toBe('Η πληρωμή δεν ολοκληρώθηκε. Δοκίμασε ξανά.');
    expect(slowCredit()).toBe('Η πληρωμή σου ολοκληρώθηκε. Η πίστωσή σου θα εμφανιστεί σύντομα.');
    expect(startErrorMessage('venue_not_selling_credit')).toBe('Αυτό το γήπεδο δεν πουλά ακόμα πίστωση.');
    expect(startErrorMessage('something_new')).toBe(startError());
  });
});

describe('saved cards in Greek', () => {
  const card = { id: 'pm_1', brand: 'visa', last4: '4242', expMonth: 8, expYear: 2028 };
  it('a brand stays its name; an unknown one is «Κάρτα»', () => {
    expect(cardTitle(card)).toBe('Visa •••• 4242');
    expect(cardTitle({ ...card, brand: 'other' })).toBe('Κάρτα •••• 4242');
    expect(cardSpoken(card)).toBe('Visa με τελευταία ψηφία 4242');
    expect(cardExpiry(card)).toBe('Λήγει 08/28');
  });
});

describe('Payments in Greek (payments-activity)', () => {
  it('spoken amounts (my call, approved by Dimitris on 10 December)', () => {
    expect(spokenEuros(680)).toBe('6 ευρώ και 80 λεπτά');
    expect(spokenEuros(5400)).toBe('54 ευρώ');
    expect(spokenEuros(100)).toBe('1 ευρώ');
    expect(spokenEuros(80)).toBe('80 λεπτά');
    expect(spokenEuros(1)).toBe('1 λεπτό');
    expect(spokenEuros(101)).toBe('1 ευρώ και 1 λεπτό');
    expect(spokenEuros(-680)).toBe('μείον 6 ευρώ και 80 λεπτά');
    expect(spokenHeld(680)).toBe('6 ευρώ και 80 λεπτά σε δέσμευση');
  });

  it('counts, expiry and the filters', () => {
    expect([venueCountLabel(1), venueCountLabel(2)]).toEqual(['1 γήπεδο', '2 γήπεδα']);
    const venue = { available_cents: 1000, soonest_expires_at: '2027-03-14T10:00:00Z', soonest_expiring_cents: 500 };
    expect(creditExpiryLine(venue)).toMatch(new RegExp(`^${eur('5,00')} λήγουν 14 Μαρ`));
    expect(creditExpiryLine({ ...venue, soonest_expiring_cents: 1000 })).toMatch(/^Λήγει 14 Μαρ/);
    expect(creditExpiryLine({ ...venue, soonest_expires_at: null })).toBe('Όλη σε αναμονή');
    expect(ACTIVITY_FILTERS.map((f) => f.label)).toEqual(['Όλα', 'Πίστωση', 'Κάρτα', 'Οφειλές']);
  });

  it('every kind of row has a Greek title and pill', () => {
    const kinds: ActivityItem['kind'][] = [
      'share_card', 'cash_card', 'credit_spent', 'credit_returned', 'credit_issued', 'credit_added', 'credit_expired',
      'credit_refunded', 'top_up', 'refund', 'unpaid_spots', 'losers_pay', 'debt', 'other_half', 'cancellation_fee',
    ];
    for (const kind of kinds) {
      for (const status of ['paid', 'held', 'pending', 'owed', 'paid_at_venue', 'removed']) {
        const row = item({ kind, status, joined_players: 8, capacity: 10, reason: 'unpaid_share', owed_to: 'futty', venue_name: null });
        expect(latinLeft(activityTitle(row))).toEqual([]);
        expect(latinLeft(activityPill(row).label)).toEqual([]);
        expect(latinLeft(activitySubtitle(row, new Date('2026-12-10T10:00:00Z')))).toEqual([]);
      }
    }
    for (const source of ['player_cancelled', 'booking_cancelled', 'venue_cancelled', 'format_switch', 'purchased'] as const) {
      expect(latinLeft(activityTitle(item({ kind: 'credit_issued', source })))).toEqual([]);
    }
    expect(activityTitle(item({ kind: 'credit_issued', source: 'format_switch' }))).toBe('Αλλαγή σε 6x6: έγινε πίστωση');
    expect(activityPill(item({ kind: 'debt', status: 'paid_at_venue' })).label).toBe('Πληρώθηκε στο γήπεδο');
    expect(playedLabel(8, 10)).toBe('Έπαιξαν 8 από 10');
    expect(chargedAfterMatch()).toBe('Χρεώνεται 2 ώρες μετά τον αγώνα');
  });

  it('a row\'s VoiceOver label: title, place and time, pill, spoken amount', () => {
    const now = new Date('2026-12-05T18:00:00Z');
    expect(activityAccessibilityLabel(item({ amount_cents: 480, kind: 'credit_returned' }), now)).toBe(
      'Η πίστωση επέστρεψε, Alpha Arena · Σήμερα 17:40, Πίστωση, συν 4 ευρώ και 80 λεπτά',
    );
    expect(activityAmount(item({ amount_cents: 480 }))).toBe(`+${eur('4,80')}`);
  });

  it('a booking\'s payments, the held lines, the short game and the receipt', () => {
    expect(lineTitle(paymentLine({ kind: 'top_up', joined_players: 8, capacity: 10 }))).toBe('Συμπλήρωση: Έπαιξαν 8 από 10');
    expect(lineTitle(paymentLine({ kind: 'credit_issued', sign: -1 }))).toBe('Επιστροφή ως πίστωση');
    expect(linePill(paymentLine({}))?.label).toMatch(/^Κάρτα · Δευ 30 Νοε/);
    expect(heldLabel(680)).toBe(`${eur('6,80')} σε δέσμευση`);
    expect(heldOnCardLabel(680)).toBe(`${eur('6,80')} σε δέσμευση στην κάρτα σου`);
    expect(shortGameSentence()).toBe(
      'Αν συμμετέχουν λιγότερα άτομα από όσα προβλέπει η κράτηση, τα άτομα που συμμετείχαν μοιράζονται την πλήρη τιμή του γηπέδου, που χρεώνεται ως συμπλήρωση μετά τον αγώνα.',
    );
    expect(notFoundMessage()).toBe('Δεν βρέθηκε αυτή η κράτηση.');
    expect(paymentsLoadError()).toBe('Δεν ήταν δυνατή η φόρτωση των πληρωμών σου.');
    const payments: BookingPayments = {
      booking_id: 'b1',
      venue_id: 'v1',
      venue_name: 'Alpha Arena',
      booking_day: '2026-11-30',
      start_time: '16:00:00',
      format: '5-a-side',
      lines: [paymentLine({}), paymentLine({ kind: 'refund', amount_cents: 380, sign: -1, counts_in_total: false })],
      total_paid_cents: 680,
      held_cents: 680,
      short_game: false,
    };
    const receipt = receiptText(payments).split('\n');
    expect(receipt[0]).toBe('Απόδειξη Futty');
    expect(receipt).toContain(`Το μερίδιό σου (Κάρτα): ${eur('6,80')}`);
    expect(receipt).toContain(`Σύνολο που πληρώθηκε: ${eur('6,80')}`);
    expect(receipt).toContain(`${eur('6,80')} σε δέσμευση στην κάρτα σου`);
  });
});

describe('English stays word for word', () => {
  beforeEach(() => {
    mockLanguage = 'en';
    void i18n.changeLanguage('en');
  });

  it('the same calls in English', () => {
    expect(describeBookingErrorMessage('pitch_not_free', 'Pitch 2')).toBe('Pitch 2 is no longer free. Pick another.');
    expect(describeBookingErrorMessage('pitch_not_free')).toBe('That pitch is no longer free. Pick another.');
    expect(describeBookingErrorMessage('gipedo_too_far_ahead')).toBe('Losers pay can only be booked up to 5 days ahead.');
    expect(describeBookingErrorMessage('beyond_booking_window')).toBe('Too far ahead: up to 7 days, Premium 14.');
    expect(serverErrorFallback()).toBe('Something went wrong. Try again.');
    expect(alreadyBookedLine('18:00:00')).toBe('You already have an 18:00 booking here. See My bookings.');
    expect(alreadyBookedLine('19:00:00')).toBe('You already have a 19:00 booking here. See My bookings.');
    expect(checkoutCancellationLines({ fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 })[0]).toBe(
      'Cancel for a full refund until 1 hour after paying or 6 hours before kickoff, whichever comes first.',
    );
    expect(cashSentence(45, 600)).toBe('€0.45 fee by card now, €6.00 cash at the venue.');
    expect(payLabel(0)).toBe('Book, save card');
    expect(paymentRowSentence({
      kind: 'cash_unpaid', amount_cents: 600, venue_name: 'Nuevo Campo', is_booker: false, booker_name: 'Andreas', payment_mode: 'each_pays_responsible',
    } as never)).toBe('Pay €6.00 by card now, or Andreas will be charged for your spot.');
    expect([spokenEuros(680), spokenEuros(5400), spokenEuros(80), spokenEuros(1), spokenEuros(101), spokenEuros(-680)]).toEqual([
      '6 euros 80', '54 euros', '80 cents', '1 cent', '1 euro 1', 'minus 6 euros 80',
    ]);
    expect([venueCountLabel(1), venueCountLabel(2)]).toEqual(['1 venue', '2 venues']);
    expect(ACTIVITY_FILTERS.map((f) => f.label)).toEqual(['All', 'Credit', 'Card', 'Owed']);
    expect(cardSpoken({ id: 'pm_1', brand: 'visa', last4: '4242', expMonth: 8, expYear: 2028 })).toBe('Visa ending 4242');
    expect(limitsLine({ min_cents: 1000, max_cents: 20000 })).toBe('From €10.00 to €200.00');
    expect(heldLine()).toBe('Choices fixed. Finish paying within 15 minutes of booking.');
  });
});

describe('keys built from a list', () => {
  it('every key the step\'s files name exists in both words files', () => {
    const files = [
      'lib/booking-errors.ts', 'lib/booking-checkout.ts', 'lib/use-owed.ts', 'lib/credit-purchase.ts', 'lib/saved-cards.ts',
      'lib/payments-activity.ts', 'components/booking/checkout-view.tsx', 'components/booking/checkout-parts.tsx',
      'components/booking/pay-share-view.tsx', 'components/booking/after-pay-view.tsx', 'components/booking/payments-view.tsx',
      'components/booking/booking-payments-view.tsx', 'components/booking/owed-view.tsx', 'components/booking/add-credit.tsx',
      'components/offers/post-match-offers.tsx', 'app/account/payments/methods.tsx',
    ];
    const named = files.flatMap((file) =>
      [...readFileSync(join(__dirname, '../..', file), 'utf8').matchAll(/'((?:payments|booking\.errors)\.[A-Za-z_.]+)'/g)].map((m) => m[1]),
    );
    expect(named.length).toBeGreaterThan(150);
    const plural = (key: string) => [`${key}_one`, `${key}_other`];
    const missing = named.filter((key) => {
      const keys = key in EN ? [key] : plural(key);
      return keys.some((k) => !(k in EN) || !(k in EL));
    });
    expect(missing).toEqual([]);
  });
});
