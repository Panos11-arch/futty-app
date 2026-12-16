// N4b-4b: the booking screen's libraries on a Greek phone. Each money and
// rules sentence reads in Greek with the server's amounts in the Greek look
// («6,45 €», a non-breaking space before €), the plurals use Greek forms, and
// a key a library builds from a list exists in both words files. Then the
// same calls in English give the English word for word (each library's own
// tests in lib/ pin it too).
import type { CancellationLine, CancellationQuote } from '@/lib/booking-actions';
import {
  calendarMessage,
  cancelledMessage,
  describeOutcome,
  describeQuote,
  describeVenuePlayerAnswerError,
  noticeUnderCancelledTitle,
  paymentDeadlineLabel,
  rosterRow,
  shareText,
  venueNotTakingPlayers,
} from '@/lib/booking-detail';
import { choiceWords, gipedoModeSentence, gipedoStatusLine, pullOutWords, rosterWordsForGipedo, settlementLine } from '@/lib/booking-gipedo';
import { actionTitle, confirmLabel, doneMessage, keepLabel, leaveLines, pullOutLines, type LeaveQuote, type PullOutQuote } from '@/lib/booking-losers-pay';
import { losersPayWholeLine, noOpponentCardLines, payWholeLabel, sideRow, type V2Side } from '@/lib/booking-opposition';
import { describePlayerRequestError } from '@/lib/booking-player-request';
import { joinPriceText, publishGameRow, sideBPriceText, type BookingPostQuote, type PublishableBooking } from '@/lib/booking-posts';
import type { BookingDetail, GipedoDetail } from '@/lib/booking-search';
import {
  checkoutAmountsV2,
  checkoutCancellationLine,
  guaranteeLine,
  KIND_LINES,
  losersPayLine,
  pitchDetails,
  wayLine,
  wayPriceLabel,
  type BookingQuoteV2,
  type CheckoutData,
} from '@/lib/booking-v2';
import { durationLabel } from '@/lib/booking';
import { i18n } from '@/lib/i18n';
import { androidNextGameContent, paidLine, type NextGameProps } from '@/lib/next-game';
import { hoursWords, minutesWords, setCachedRules, type AppRules } from '@/lib/rules';

import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/calendar', () => ({ addBookingToCalendar: jest.fn(), syncBookingInCalendar: jest.fn() }));
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

const NBSP = '\u00a0';
/** A Greek amount: «6,45 €». */
const eur = (text: string) => `${text}${NBSP}€`;

const RULES = {
  refund_choice_hours: 48,
  collection_delay_hours: 2,
  gipedo_opponent_hours: 24,
  refund_cutoff_hours: 6,
} as AppRules;

function line(overrides: Partial<CancellationLine>): CancellationLine {
  return {
    share_id: 's1',
    guarantee_id: null,
    profile_id: 'p1',
    is_booker: false,
    window: 'free',
    action: 'release',
    paid_cents: 0,
    fee_cents: 0,
    credit_used_cents: 0,
    value_cents: 0,
    kept_cents: 0,
    credit_cents: 0,
    refund_cents: 0,
    needs_capture: false,
    stripe_intent_id: null,
    ...overrides,
  };
}

function quote(overrides: Partial<CancellationQuote>): CancellationQuote {
  return {
    booking_id: 'b1',
    scope: 'whole_team',
    kickoff_at: '2026-12-12T18:00:00Z',
    refunds_stop_at: '2026-12-12T12:00:00Z',
    cancels_booking: true,
    lines: [],
    booker_fee: null,
    guarantee_hold_placed: false,
    quote: 'q1',
    ...overrides,
  };
}

const own = line({ is_booker: true, action: 'release', paid_cents: 645, value_cents: 645, refund_cents: 645, stripe_intent_id: 'pi_1' });
const other = (id: string, action: CancellationLine['action']) => line({ share_id: id, action, refund_cents: 500, kept_cents: 100 });

const quoteV2 = {
  whole: {
    pay_all: { pitch_cents: 6000, fee_cents: 100, card_cents: 6100 },
    pay_for_myself: { pitch_cents: 600, fee_cents: 45, card_cents: 645, player_cents: 645, guarantee_cents: 5400 },
    cash: { card_cents: 45, cash_cents: 600, guarantee_cents: 5400 },
  },
  half: {
    available: true,
    side_pitch_cents: 3000,
    pay_all: { pitch_cents: 3000, fee_cents: 100, card_cents: 3100 },
    pay_for_myself: { pitch_cents: 600, fee_cents: 45, card_cents: 645, player_cents: 645, guarantee_cents: 2400 },
    losers_pay: {
      available: true,
      pay_all: { pitch_cents: 6000, fee_cents: 450, card_cents: 6450 },
      pay_for_myself: { pitch_cents: 1200, fee_cents: 90, card_cents: 1290, spot_cents: 1290 },
    },
  },
} as unknown as BookingQuoteV2;
const data: CheckoutData = { quote: quoteV2, credit: null };

const side = (overrides: Partial<V2Side>): V2Side =>
  ({
    side: 'b',
    captain: { id: 'c1', name: 'Eleni' },
    team: { id: 't1', name: 'Lions' },
    state: 'paid',
    payment_mode: 'pay_all',
    ...overrides,
  }) as V2Side;

const gipedo = (overrides: Partial<GipedoDetail>): GipedoDetail =>
  ({
    my_side: 'a',
    team: { id: 't1', name: 'Lions' },
    opponent: { state: 'none', team: null },
    pull_out: null,
    choice_due: false,
    play_normal_cents: null,
    settlement: null,
    ...overrides,
  }) as unknown as GipedoDetail;

const leave = (overrides: Partial<LeaveQuote>): LeaveQuote => ({
  booking_id: 'b1',
  held: true,
  window: 'middle',
  held_cents: 1290,
  capture_cents: 100,
  credit_cents: 0,
  released_cents: 1190,
  ...overrides,
});

const pullOut = (overrides: Partial<PullOutQuote>): PullOutQuote => ({
  booking_id: 'b1',
  kind: 'fee',
  side: 'a',
  payment_mode: 'pay_all',
  players: 5,
  fee_per_player_cents: 100,
  held_cents: 6450,
  capture_cents: 500,
  released_cents: 5950,
  cancels_booking: false,
  cutoff_at: '2026-12-12T12:00:00Z',
  ...overrides,
});

const postQuote = (overrides: Partial<BookingPostQuote>): BookingPostQuote => ({
  post_id: 'p1',
  kind: 'players',
  side: 'a',
  mine: false,
  open: true,
  closes_at: '2026-12-12T18:00:00Z',
  join_cents: 645,
  join_pitch_cents: 600,
  join_fee_cents: 45,
  pay_all_cents: 3100,
  each_pays_cents: 645,
  guarantee_cents: 2400,
  ...overrides,
});

const game = (open_spots: number): PublishableBooking => ({
  booking_id: 'b1',
  venue_name: 'Alpha Arena',
  booking_day: '2026-12-12',
  start_time: '20:00:00',
  end_time: '21:00:00',
  format: '5-a-side',
  pitch_label: null,
  kind: 'whole',
  side: null,
  open_spots,
  players_post_id: null,
  opposition_post_id: null,
  can_publish_players: true,
  can_publish_opposition: false,
});

const props: NextGameProps = {
  bookingId: 'b1',
  venue: 'Alpha Arena',
  pitch: null,
  format: '5-a-side',
  kickoffAt: '2026-12-12T18:00:00Z',
  endsAt: '2026-12-12T19:00:00Z',
  time: '20:00',
  paid: 8,
  spots: 10,
  weather: null,
  status: 'playing',
};

const detail = {
  is_booker: true,
  booking: { status: 'pending_payment', payment_window_ends_at: '2026-12-12T16:15:00Z', booking_day: '2026-12-12', start_time: '20:00:00', end_time: '21:00:00' },
  venue: { name: 'Alpha Arena', address: 'Makariou 1', city: 'Limassol' },
} as unknown as BookingDetail;

type Tree = { [key: string]: string | Tree };
const flat = (tree: Tree, prefix = ''): Record<string, string> =>
  Object.entries(tree).reduce<Record<string, string>>((all, [key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...all, [full]: value } : { ...all, ...flat(value, full) };
  }, {});

beforeEach(() => {
  mockLanguage = 'el';
  void i18n.changeLanguage('el');
  setCachedRules(RULES);
});
afterAll(() => {
  setCachedRules(null);
  void i18n.changeLanguage('en');
});

describe('the booking detail in Greek', () => {
  it('roster rows, the payment deadline, the calendar and sharing', () => {
    const row = rosterRow(
      { share_id: 's1', profile_id: 'p1', is_me: true, is_booker: true, name: 'Eleni', username: null, state: 'cash', amount_cents: 45, cash_cents: 600 } as never,
      true,
    );
    expect(row.subtitle).toBe('Έκανε την κράτηση · Πληρώνει μετρητά στο γήπεδο');
    expect(row.amount).toBe(`${eur('0,45')} + ${eur('6,00')} μετρητά`);
    expect(rosterWordsForGipedo('held')).toBe('Δέσμευση κάρτας για «Πληρώνουν οι χαμένοι»');
    expect(paymentDeadlineLabel(detail)).toBe('Πλήρωσε έως τις 18:15, αλλιώς η κράτηση ελευθερώνεται.');
    expect(calendarMessage('permission_denied')).toBe(
      'Επίτρεψε την πρόσβαση στο ημερολόγιο στις Ρυθμίσεις για να προσθέσεις αυτόν τον αγώνα.',
    );
    expect(shareText(detail)).toMatch(/^Ποδόσφαιρο στο Alpha Arena, .+\. Makariou 1, Λεμεσός$/);
    expect(venueNotTakingPlayers()).toBe('Αυτό το γήπεδο δεν δέχεται νέα άτομα στο Futty αυτή τη στιγμή.');
    expect(describeVenuePlayerAnswerError('offer_closed')).toBe('Η έναρξη πέρασε, οπότε αυτή η πρόταση έκλεισε.');
    expect(describePlayerRequestError('half_pitch')).toBe('Δεν είναι διαθέσιμο σε μισό γήπεδο.');
    expect(describePlayerRequestError('booking_started')).toBe('Αυτός ο αγώνας έχει ήδη αρχίσει.');
  });

  it('the cancel quote: one other player, then three, with the booker fee and the guarantee', () => {
    const one = describeQuote(
      quote({ lines: [own, other('s2', 'refund_choice')], guarantee_hold_cents: 6000 }),
      'Alpha Arena',
    );
    expect(one).toEqual([
      'Η κράτηση ακυρώνεται και το γήπεδο ελευθερώνεται.',
      `Παίρνεις πίσω ${eur('6,45')}. Η κάρτα σου αποδεσμεύεται.`,
      '1 ακόμα άτομο παίρνει πίσω όλα τα χρήματά του. Όποιο άτομο έχει ήδη χρεωθεί διαλέγει επιστροφή στην κάρτα ή πίστωση μέσα σε 48 ώρες.',
      `Η δέσμευση εγγύησης ${eur('60,00')} αποδεσμεύεται.`,
    ]);
    const three = describeQuote(
      quote({
        lines: [own, other('s2', 'keep'), other('s3', 'keep'), other('s4', 'keep')],
        booker_fee: { profile_id: 'p1', players: 3, amount_cents: 300 },
      }),
      'Alpha Arena',
    );
    expect(three.slice(2)).toEqual([
      '3 ακόμα άτομα δεν παίρνουν τίποτα πίσω.',
      `Η ακύρωση για όλη την ομάδα κοστίζει ${eur('3,00')} (3 άτομα που έχουν ήδη χρεωθεί). Χρεώνεται στην κάρτα σου όταν επιβεβαιώσεις. Αν η χρέωση δεν περάσει, η κράτηση ακυρώνεται κανονικά.`,
    ]);
    expect(describeOutcome({ scope: 'my_spot', lines: [line({ action: 'keep', kept_cents: 100 })], guarantee_cents: 0 }, 'Alpha Arena')).toEqual([
      `Δεν επιστρέφεται τίποτα. Κρατούνται ${eur('1,00')}.`,
    ]);
  });

  it('what the screen says once cancelled, said once under the title', () => {
    const failed = cancelledMessage('whole_team', { fee: { amountCents: 300, status: 'failed' } } as never);
    expect(failed).toBe(
      `Η κράτηση ακυρώθηκε. Η χρέωση ${eur('3,00')} δεν πέρασε. Θα δοκιμάζουμε ξανά την κάρτα σου μέχρι την έναρξη. Ό,τι μείνει απλήρωτο τότε γίνεται οφειλή στο Futty, και δεν μπορείς να κλείσεις ή να μπεις σε αγώνα μέχρι να πληρωθεί.`,
    );
    expect(noticeUnderCancelledTitle(failed)).toBe(failed.slice('Η κράτηση ακυρώθηκε. '.length));
    expect(noticeUnderCancelledTitle(cancelledMessage('whole_team', {} as never))).toBeNull();
    expect(cancelledMessage('my_spot', { fee: { amountCents: 300, status: 'paid' } } as never)).toBe(
      `Η θέση σου ακυρώθηκε. Χρεώθηκαν ${eur('3,00')} στην κάρτα σου.`,
    );
  });
});

describe('checkout lines in Greek (booking-v2)', () => {
  it('kinds, ways, prices and price lines', () => {
    expect(KIND_LINES).toEqual({ whole: 'Φέρνεις και τις δύο ομάδες.', half: 'Η αντίπαλη ομάδα πληρώνει το μισό.' });
    expect(wayLine('half', 'pay_all')).toBe('Πληρώνεις τώρα το μισό της ομάδας σου.');
    expect(wayPriceLabel(quoteV2, 'whole', 'pay_for_myself')).toBe(`${eur('6,45')} ανά άτομο`);
    expect(checkoutAmountsV2(data, { kind: 'half', way: 'pay_all', cash: false, credit: false })?.lines.map((l) => l.label)).toEqual([
      'Το μισό της ομάδας σου',
      'Χρέωση υπηρεσίας',
    ]);
    expect(checkoutAmountsV2(data, { kind: 'half', way: 'pay_for_myself', cash: false, credit: false, losersPay: true })?.lines.map((l) => l.label)).toEqual([
      'Το διπλό του μεριδίου σου στο γήπεδο',
      'Χρέωση υπηρεσίας',
    ]);
    expect(pitchDetails({ indoor: false, surface: 'Grass' })).toBe('Εξωτερικό · Grass');
  });

  it('the guarantee, Losers pay and the free hour, with and without the rules', () => {
    expect(guaranteeLine(5400)).toBe(`Δεσμεύουμε ${eur('54,00')} στην κάρτα σου για τις απλήρωτες θέσεις, που χρεώνονται 2 ώρες μετά τον αγώνα.`);
    expect(losersPayLine(quoteV2, 'pay_for_myself')).toBe(
      `Η κάρτα κάθε ατόμου δεσμεύεται για ${eur('12,90')} μέχρι το αποτέλεσμα. Αν η ομάδα σου χάσει, χρεώνεται· αν κερδίσει, αποδεσμεύεται· σε ισοπαλία ή διαφωνία χρεώνεται το μισό. 24 ώρες πριν από την έναρξη, δεσμεύουμε ${eur('12,90')} στην κάρτα σου για κάθε θέση της ομάδας σου που δεν έχει ακόμα δέσμευση.`,
    );
    expect(checkoutCancellationLine({ free_minutes: 60, refund_cutoff_hours: 6 } as never)).toBe(
      'Δωρεάν ακύρωση για 1 ώρα μετά την πληρωμή, αν απομένουν πάνω από 6 ώρες μέχρι την έναρξη.',
    );
    setCachedRules(null);
    expect(guaranteeLine(5400)).toBe(`Δεσμεύουμε ${eur('54,00')} στην κάρτα σου για τις απλήρωτες θέσεις, που χρεώνονται μετά τον αγώνα.`);
  });

  it('hours and minutes take Greek plurals', () => {
    expect([hoursWords(1), hoursWords(6), minutesWords(15), minutesWords(120)]).toEqual(['1 ώρα', '6 ώρες', '15 λεπτά', '2 ώρες']);
    expect([durationLabel(1), durationLabel(1.5), durationLabel(2)]).toEqual(['1 ώρα', "1 ώρα 30'", '2 ώρες']);
  });
});

describe('sides, opposition, Losers pay and Gipedo Pano in Greek', () => {
  it('a side, the no-opponent card and playing the whole pitch', () => {
    expect(sideRow(side({}))).toEqual({ title: 'Ομάδα B · Eleni (Lions)', subtitle: 'Πληρωμή για όλους', pill: 'paid' });
    expect(sideRow(side({ captain: { id: 'c1', name: null } as never, team: null, payment_mode: 'each_pays_responsible' }))).toMatchObject({
      title: 'Ομάδα B · Αρχηγός',
      subtitle: 'Πληρωμή μόνο για μένα',
    });
    const card = noOpponentCardLines({ choose_by: '2026-12-11T18:00:00Z' });
    expect(card.title).toBe('Δεν υπάρχει ακόμα αντίπαλη ομάδα');
    expect(card.deadline).toMatch(/^Διάλεξε έως .+, 20:00$/);
    expect(payWholeLabel(3100)).toBe(`Πλήρωσε ${eur('31,00')} και παίξε`);
    expect(losersPayWholeLine({ losers_pay: true, player_cents: 600, guarantee_cents: 2400 } as never)).toBe(
      `Κάθε άτομο πληρώνει ${eur('6,00')} από τη δέσμευσή του και τα υπόλοιπα αποδεσμεύονται. Δεσμεύουμε ${eur('24,00')} στην κάρτα σου για τις απλήρωτες θέσεις.`,
    );
  });

  it('leaving and pulling out of a Losers pay game', () => {
    expect([actionTitle('leave'), confirmLabel('pull_out', pullOut({ kind: 'cancel_free' })), keepLabel('pull_out')]).toEqual([
      'Αποχώρηση από τον αγώνα',
      'Επιβεβαίωση: δωρεάν ακύρωση',
      'Η ομάδα μου μένει',
    ]);
    expect(leaveLines(leave({ credit_cents: 50, venue_name: 'Alpha Arena' }))).toEqual([
      `Από τη δέσμευσή σου ${eur('12,90')} χρεώνονται ${eur('1,00')}: κρατούνται ${eur('0,50')} και ${eur('0,50')} επιστρέφουν ως πίστωση στο Alpha Arena.`,
      `Τα υπόλοιπα ${eur('11,90')} αποδεσμεύονται.`,
    ]);
    expect(leaveLines(leave({ window: 'late', refund_cutoff_hours: 6 }))[0]).toBe(
      `Από τη δέσμευσή σου ${eur('12,90')} χρεώνονται ${eur('1,00')} και δεν επιστρέφεται τίποτα, γιατί είναι λιγότερο από 6 ώρες πριν από την έναρξη.`,
    );
    expect(pullOutLines(pullOut({}))).toEqual([
      `Από τη δέσμευσή σου χρεώνονται ${eur('5,00')} (${eur('1,00')} × 5 άτομα).`,
      `Τα υπόλοιπα (${eur('59,50')}) αποδεσμεύονται.`,
      'Η άλλη ομάδα κρατά την ώρα και ψάχνει νέα αντίπαλη ομάδα.',
    ]);
    expect(pullOutLines(pullOut({ players: 1 }))[0]).toBe(`Από τη δέσμευσή σου χρεώνονται ${eur('5,00')} (${eur('1,00')} × 1 άτομο).`);
    expect(doneMessage('pull_out', pullOut({ cancels_booking: true }))).toBe('Ο αγώνας σου ακυρώθηκε.');
  });

  it('Gipedo Pano: the mode, the status, pulling out, the choice and the settlement', () => {
    expect(gipedoModeSentence(6450)).toBe(
      `Πληρώνουν οι χαμένοι: η ομάδα που χάνει πληρώνει το γήπεδο. Η κάρτα σου δεσμεύεται για ${eur('64,50')} και δεν χρεώνεται τίποτα τώρα. Μετά τον αγώνα χρεώνεται η δέσμευση της ομάδας που χάνει, σε ισοπαλία, διαφωνία ή χωρίς αποτέλεσμα το ποσό μοιράζεται 50/50, και η δέσμευση της ομάδας που κερδίζει αποδεσμεύεται. Άλλη ομάδα μπορεί να τον δεχτεί έως 24 ώρες πριν από την έναρξη.`,
    );
    expect(gipedoStatusLine(gipedo({ opponent: { state: 'held', team: { name: 'Tigers' } } as never }))).toBe(
      'Lions - Tigers. Και οι δύο κάρτες έχουν δεσμευτεί· η ομάδα που χάνει πληρώνει το γήπεδο.',
    );
    expect(pullOutWords(gipedo({ pull_out: { kind: 'forfeit', cents: 6450, fee_per_player_cents: null } as never }))).toEqual([
      `Η έναρξη απέχει λιγότερο από 6 ώρες, οπότε η ομάδα σου μετράει ως η ομάδα που χάνει: χρεώνονται αμέσως ${eur('64,50')} από τη δέσμευσή σου και η δέσμευση της άλλης ομάδας αποδεσμεύεται.`,
    ]);
    expect(pullOutWords(gipedo({ pull_out: { kind: 'fee', cents: 500, fee_per_player_cents: 100 } as never }))).toEqual([
      `Από τη δέσμευσή σου χρεώνονται ${eur('5,00')} (${eur('1,00')} ανά άτομο) και τα υπόλοιπα αποδεσμεύονται.`,
      'Η κράτηση ακυρώνεται και η δέσμευση της άλλης ομάδας αποδεσμεύεται.',
    ]);
    expect(choiceWords(gipedo({ choice_due: true, play_normal_cents: 3000 }))).toEqual({
      message:
        'Καμία ομάδα δεν δέχτηκε αυτόν τον αγώνα. Παίξε τον ως κανονική κράτηση ή ακύρωσέ τον δωρεάν. Αν δεν διαλέξεις έως 6 ώρες πριν από την έναρξη, ακυρώνεται δωρεάν.',
      playLabel: `Παίξε κανονικά: ${eur('30,00')}`,
      cancelLabel: 'Δωρεάν ακύρωση',
    });
    expect(settlementLine(gipedo({ settlement: { status: 'captured', reason: 'split', capture_cents: 3225 } as never }))).toBe(
      `Μοιρασμένο 50/50: Χρεώθηκαν ${eur('32,25')} από τη δέσμευσή σου.`,
    );
  });
});

describe('posts and the next game in Greek', () => {
  it('post prices and my games to publish', () => {
    expect(joinPriceText(postQuote({ join_cents: 0 }))).toBe('Πληρώνει ο/η αρχηγός');
    expect(joinPriceText(postQuote({}))).toBe(`${eur('6,45')} ανά άτομο`);
    expect(sideBPriceText(postQuote({}))).toBe(`${eur('31,00')} για την ομάδα σου ή ${eur('6,45')} ανά άτομο`);
    expect(publishGameRow(game(1), 'players')?.subtitle).toMatch(/ · 1 ελεύθερη θέση$/);
    expect(publishGameRow(game(3), 'players')?.subtitle).toMatch(/ · 3 ελεύθερες θέσεις$/);
  });

  it('the Android next-game notification', () => {
    expect(paidLine(8, 10)).toBe('8/10 πλήρωσαν');
    expect(androidNextGameContent(props, new Date('2026-12-12T18:30:00Z')).title).toBe('Παίζεται τώρα');
    expect(androidNextGameContent({ ...props, status: 'upcoming' }, new Date('2026-12-12T10:00:00Z'))).toEqual({
      title: 'Επόμενος αγώνας',
      body: 'Alpha Arena · Σήμερα 20:00 · 8/10 πλήρωσαν',
    });
  });
});

describe('English stays word for word', () => {
  beforeEach(() => {
    mockLanguage = 'en';
    void i18n.changeLanguage('en');
  });

  it('the same calls in English', () => {
    expect(describeQuote(quote({ lines: [own, other('s2', 'refund_choice'), other('s3', 'refund')] }), 'Alpha Arena')).toEqual([
      'The booking is cancelled and the pitch is released.',
      'You get €6.45 back. The hold on your card is released.',
      '2 other players get their money back in full. A player whose payment was already taken chooses a card refund or credit within 48 hours.',
    ]);
    expect(cancelledMessage('whole_team', { fee: { amountCents: 300, status: 'processing' } } as never)).toBe(
      'The booking is cancelled. The €3.00 charge is being processed.',
    );
    expect(noticeUnderCancelledTitle('The booking is cancelled. The €3.00 charge is being processed.')).toBe(
      'The €3.00 charge is being processed.',
    );
    expect(KIND_LINES).toEqual({ whole: 'You bring both teams.', half: 'Opponents pay half.' });
    expect(pullOutLines(pullOut({}))[0]).toBe('€5.00 (€1.00 × 5 players) is taken from your hold.');
    expect(publishGameRow(game(1), 'players')?.subtitle).toMatch(/ · 1 open spot$/);
    expect(sideRow(side({}))).toEqual({ title: 'Side B · Eleni (Lions)', subtitle: 'Pays for everyone', pill: 'paid' });
    expect(gipedoStatusLine(gipedo({}))).toBe('Waiting for an opponent. Teams can take it on until 24 hours before kickoff.');
    expect([durationLabel(1), durationLabel(1.5), durationLabel(2)]).toEqual(['1h', '1h 30', '2h']);
    expect(paidLine(8, 10)).toBe('8/10 paid');
  });
});

describe('keys built from a list', () => {
  it('exist in both words files', () => {
    const EN = flat(en as Tree);
    const EL = flat(el as Tree);
    const built = [
      ...['in_app', 'cash', 'cash_paid', 'unpaid', 'covered', 'held'].map((s) => `booking.roster.${s}`),
      ...['added', 'updated', 'permission_denied', 'no_calendar', 'booking_cancelled', 'unavailable'].map((r) => `booking.calendar.${r}`),
      ...['no_empty_spot', 'offer_closed', 'offer_not_open', 'offer_not_found'].map((c) => `booking.venuePlayers.${c}`),
      ...['venue_not_offering_players', 'invalid_players', 'no_empty_spot', 'request_already_open', 'request_not_open', 'request_not_found', 'half_pitch'].map(
        (c) => `booking.playerRequest.${c}`,
      ),
      ...['one', 'oneHalf', 'two'].map((d) => `booking.duration.${d}`),
    ];
    expect(built.filter((key) => !(key in EN) || !(key in EL))).toEqual([]);
  });
});
