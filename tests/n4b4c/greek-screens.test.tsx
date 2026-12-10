// N4b-4c: paying on a Greek phone. The checkout (the ways to pay, cash, a
// held booking, an error), Pay my share (card and cash), the screen after
// paying (invites and publishing), Payments (credit, activity, filters, an
// empty filter, an error), a booking's payments, Debt and credit (debts,
// payments to finish, credit, and nothing owed), Add credit (the venue
// picker, the amounts, the summary), payment methods and the post-match
// offers. The Greek words are there, no English is left but the fixtures'
// names (user and server data) and brand names, and nothing that matters is
// cut, at 100% and 200% (the app's slider and the phone's text size), light
// and dark. English is pinned word for word by each component's own tests in
// components/booking, components/offers and tests/account.
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { Modal } from 'react-native';

import PaymentMethodsScreen from '@/app/account/payments/methods';
import { AddCredit, type AddCreditProps } from '@/components/booking/add-credit';
import { AfterPayView, type AfterPayViewProps } from '@/components/booking/after-pay-view';
import { BookingPaymentsView } from '@/components/booking/booking-payments-view';
import { CheckoutView, type CheckoutViewProps } from '@/components/booking/checkout-view';
import { OwedView, type OwedViewProps } from '@/components/booking/owed-view';
import { PayShareView, type PayShareViewProps } from '@/components/booking/pay-share-view';
import { PaymentsView, type PaymentsViewProps } from '@/components/booking/payments-view';
import { PostMatchOffers } from '@/components/offers/post-match-offers';
import { loadWithFile } from '@/components/ui/test-utils';
import type { BookingDetailData } from '@/lib/booking-detail';
import { bookerDetail } from '@/lib/booking-detail.fixtures';
import { v2Fixture } from '@/lib/booking-opposition.fixtures';
import type { PayShareData } from '@/lib/booking-search';
import { detailFixture } from '@/lib/booking-search.fixtures';
import { checkoutDataFixture, pitchesFixture } from '@/lib/booking-v2.fixtures';
import type { CreditOptions } from '@/lib/credit-purchase';
import { i18n } from '@/lib/i18n';
import type { ActivityItem, ActivityState, BookingPayments, PaymentsOverview } from '@/lib/payments-activity';
import { primeRules } from '@/lib/rules.fixtures';
import type { Owed, VenueCredit } from '@/lib/use-owed';
import { englishLeft } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

loadWithFile(Modal, Image, PostMatchOffers);

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
}));
jest.mock('@stripe/stripe-react-native', () => ({
  CustomerSheet: { initialize: jest.fn(async () => ({})), present: jest.fn(async () => ({})) },
}));
jest.mock('@/lib/payments', () => ({
  createSetupIntent: jest.fn(async () => ({
    data: { customerId: 'cus_1', ephemeralKey: 'ek_1', setupIntentClientSecret: 'seti_1' },
    error: null,
  })),
}));
jest.mock('@/lib/saved-cards', () => ({
  ...jest.requireActual('@/lib/saved-cards'),
  fetchSavedCards: jest.fn(async () => ({
    cards: [
      { id: 'pm_1', brand: 'visa', last4: '4242', expMonth: 8, expYear: 2028 },
      { id: 'pm_2', brand: 'other', last4: '5555', expMonth: 12, expYear: 2030 },
    ],
  })),
}));
const mockCreditOptions: { current: CreditOptions } = { current: null as unknown as CreditOptions };
jest.mock('@/lib/credit-purchase', () => ({
  ...jest.requireActual('@/lib/credit-purchase'),
  useCreditOptions: () => ({ state: { status: 'ready', data: mockCreditOptions.current }, reload: jest.fn() }),
  fetchCreditVenues: jest.fn(async () => [
    { venue_id: 'v1', venue_name: 'Nuevo Campo', city: 'Limassol', available_cents: 1860 },
    { venue_id: 'v2', venue_name: 'Lefkothea', city: null, available_cents: 0 },
  ]),
}));
const wrap = {
  id: 'i1',
  name: 'Lunch wrap',
  description: null,
  offer_text: 'Wrap and a drink after your match',
  price_cents: 400,
  offer_price_cents: 300,
  photo_path: null,
};
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (fn: string) =>
      Promise.resolve(
        fn === 'post_match_offers'
          ? { data: [wrap], error: null }
          : fn === 'open_post_match_offer'
            ? { data: { code: '4821', redeemed_at: null, offer: wrap }, error: null }
            : { data: null, error: { message: 'refused' } },
      ),
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
  },
}));
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

const NBSP = ' ';
const eur = (text: string) => `${text}${NBSP}€`;

/** User data, server data and brand names a Greek screen may show in Latin letters. */
const NAMES = [
  'Kamares Sports Centre',
  'Artificial grass',
  'Pitch 2',
  'Pitch 3',
  'Alpha Arena',
  'E2E Arena',
  'Nuevo Campo',
  'Lefkothea',
  'Limassol',
  'Lunch wrap',
  'Wrap and a drink after your match',
  'Dimitris',
  'Andreas',
  'Maria',
  'Nikos',
  'Lions',
  'Eleni',
  'Futty',
  'Visa',
  // Avatar initials of the names above (Alpha Arena, E2E Arena, Nuevo Campo, Lefkothea).
  'AA',
  'EA',
  'NC',
  'LE',
];

const expectGreek = (...words: string[]) => {
  for (const word of words) expect(screen.getAllByText(word).length).toBeGreaterThan(0);
};

const now = new Date('2026-11-23T08:00:00Z');

function checkoutProps(over: Partial<CheckoutViewProps> = {}): CheckoutViewProps {
  return {
    venueName: 'Kamares Sports Centre',
    quote: { status: 'ready', data: checkoutDataFixture() },
    pitches: { status: 'ready', data: pitchesFixture() },
    onRetry: jest.fn(),
    onPay: jest.fn(),
    paying: false,
    error: null,
    bookingHeld: false,
    now,
    ...over,
  };
}

function payShareProps(data: Partial<PayShareData> = {}): PayShareViewProps {
  return {
    data: {
      status: 'ready',
      data: { detail: detailFixture(), blocked: false, cancellation: { fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 }, ...data },
    },
    onRetry: jest.fn(),
    onPay: jest.fn(),
    paying: false,
    error: null,
    now: new Date('2026-11-16T08:00:00Z'),
  };
}

const openHalf = v2Fixture({ sides: [v2Fixture().sides[0]], opposition: { found: false, open: true, invited: 0 } });
function afterPayProps(detail: BookingDetailData): AfterPayViewProps {
  return {
    state: { status: 'ready', data: detail },
    onRetry: jest.fn(),
    onInviteFriend: jest.fn(async () => null),
    onShare: jest.fn(),
    onSearchTeams: jest.fn(async () => []),
    onInviteOpposition: jest.fn(async () => null),
    onPublishOpposition: jest.fn(async () => null),
    onPublishGame: jest.fn(async () => null),
    onDone: jest.fn(),
    now,
  };
}

const overview: PaymentsOverview = {
  total_credit_cents: 2340,
  venue_count: 2,
  venues: [
    { venue_id: 'v1', venue_name: 'E2E Arena', available_cents: 1860, on_hold_cents: 4000, soonest_expires_at: '2027-03-14T08:00:00Z', soonest_expiring_cents: 500, credits: [] },
    { venue_id: 'v2', venue_name: 'Nuevo Campo', available_cents: 480, soonest_expires_at: '2027-05-02T08:00:00Z', soonest_expiring_cents: 480, credits: [] },
  ],
};
function item(id: string, over: Partial<ActivityItem>): ActivityItem {
  return {
    id,
    kind: 'share_card',
    at: '2026-11-30T15:40:00Z',
    venue_id: 'v1',
    venue_name: 'E2E Arena',
    booking_id: 'b1',
    booking_day: '2026-11-30',
    start_time: '16:00:00',
    format: '5-a-side',
    amount_cents: -680,
    method: 'card',
    status: 'paid',
    counts: true,
    ...over,
  };
}
const items: ActivityItem[] = [
  item('a1', {}),
  item('a2', { status: 'held', counts: false }),
  item('a5', { kind: 'credit_returned', method: 'credit', amount_cents: 380 }),
  item('a8', { kind: 'credit_issued', method: 'credit', source: 'format_switch', amount_cents: 100 }),
  item('a11', { kind: 'top_up', amount_cents: -150, joined_players: 8, capacity: 10, status: 'pending', counts: false }),
  item('a15', { kind: 'debt', method: null, reason: 'unpaid_share', status: 'owed', counts: false }),
];
const ready = (list: ActivityItem[]): ActivityState => ({ status: 'ready', items: list, more: false, loadingMore: false, moreFailed: false });

const owed: Owed = {
  blocked: true,
  debt_cents: 1360,
  debts: [
    { debt_id: 'd1', owed_to: 'venue', venue_id: 'v1', venue_name: 'Nuevo Campo', booking_id: 'b1', amount_cents: 680, reason: 'unpaid_share', created_at: '2026-11-10T20:00:00Z' },
    { debt_id: 'd2', owed_to: 'futty', venue_id: null, venue_name: null, booking_id: 'b2', amount_cents: 680, reason: 'cancellation_fee', created_at: '2026-11-11T20:00:00Z' },
  ],
  payments: [
    { kind: 'card_failed', booking_id: 'b3', share_id: null, venue_name: 'Lefkothea', booking_day: '2026-11-14', start_time: '19:00:00', amount_cents: 6000 },
    { kind: 'cash_unpaid', booking_id: 'b4', share_id: 's4', venue_name: 'Nuevo Campo', booking_day: '2026-11-11', start_time: '20:00:00', amount_cents: 600 },
  ],
} as Owed;
const credit: VenueCredit[] = [
  { venue_id: 'v1', venue_name: 'Nuevo Campo', available_cents: 1100, credits: [{ credit_id: 'c1', remaining_cents: 1100, expires_at: '2027-03-01T10:00:00Z' }] },
];

function paymentsProps(over: Partial<PaymentsViewProps> = {}): PaymentsViewProps {
  return {
    overview: { status: 'ready', data: overview },
    owed,
    activity: ready(items),
    filter: 'all',
    onFilter: jest.fn(),
    onLoadMore: jest.fn(),
    onRetryOverview: jest.fn(),
    onRetryActivity: jest.fn(),
    onRefresh: jest.fn(),
    refreshing: false,
    onOpenBooking: jest.fn(),
    onCards: jest.fn(),
    onPayOwed: jest.fn(),
    onBook: jest.fn(),
    addCredit: true,
    onAddCredit: jest.fn(),
    now: new Date('2026-11-30T16:00:00Z'),
    ...over,
  };
}

const bookingPayments: BookingPayments = {
  booking_id: 'b1',
  venue_id: 'v1',
  venue_name: 'Alpha Arena',
  booking_day: '2026-11-30',
  start_time: '16:00:00',
  format: '5-a-side',
  lines: [
    { kind: 'share', amount_cents: 680, method: 'card', status: 'paid', at: '2026-11-30T14:00:00Z', joined_players: null, capacity: null, reason: null, counts_in_total: true, sign: 1 },
    { kind: 'top_up', amount_cents: 150, method: 'card', status: 'pending', at: '2026-11-30T18:00:00Z', joined_players: 8, capacity: 10, reason: null, counts_in_total: false, sign: 1 },
    { kind: 'refund', amount_cents: 380, method: 'card', status: 'refunded', at: '2026-11-30T19:00:00Z', joined_players: null, capacity: null, reason: null, counts_in_total: true, sign: -1 },
  ],
  total_paid_cents: 300,
  held_cents: 680,
  short_game: true,
};

function owedProps(over: Partial<OwedViewProps> = {}): OwedViewProps {
  return {
    owed: { status: 'ready', data: owed },
    credit: { status: 'ready', data: credit },
    onRetryOwed: jest.fn(),
    onRetryCredit: jest.fn(),
    onPay: jest.fn(),
    payingKey: null,
    message: null,
    ...over,
  };
}

function creditOptions(over: Partial<CreditOptions> = {}): CreditOptions {
  return {
    enabled: true,
    min_cents: 1000,
    max_cents: 20000,
    presets: [1000, 2000, 5000, 10000],
    expires_on: '2027-12-05',
    in_debt: false,
    owed_cents: 0,
    venue: { venue_id: 'v1', venue_name: 'Nuevo Campo', is_demo: false, sells_credit: true, available_cents: 1860 },
    ...over,
  };
}
const addCreditProps = (venueId: string | null): AddCreditProps => ({
  venueId,
  sheet: { init: jest.fn(async () => ({})), present: jest.fn(async () => ({})) },
  onPayOwed: jest.fn(),
  onDone: jest.fn(),
});

beforeEach(async () => {
  mockLanguage = 'el';
  await i18n.changeLanguage('el');
  primeRules();
  mockCreditOptions.current = creditOptions();
});
afterAll(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

describe.each(CASES)('Paying in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('the checkout: pitch, the ways to pay, the price and Pay', async () => {
    await show(<CheckoutView {...checkoutProps()} />, scheme, slider, phoneScale);
    expectGreek('Γήπεδο', 'Όλο το γήπεδο', 'Τρόπος πληρωμής', 'Πληρωμή για όλους', 'Πληρωμή μόνο για μένα', '5x5', '60 λεπ.');
    expect(screen.getByText('Διάλεξε τρόπο πληρωμής')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(screen.getAllByText(/^Πληρωμή \d/).length).toBeGreaterThan(0);
    expectNotCut('Πληρωμή για όλους');
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('the checkout: a held booking and a Pay error', async () => {
    await show(
      <CheckoutView {...checkoutProps({ bookingHeld: true, error: 'Ο χρόνος για την κράτηση έληξε. Διάλεξε ξανά.' })} />,
      scheme,
      slider,
      phoneScale,
    );
    expect(screen.getByText('Ο χρόνος για την κράτηση έληξε. Διάλεξε ξανά.')).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('the checkout cannot load', async () => {
    await show(
      <CheckoutView {...checkoutProps({ quote: { status: 'error', message: 'Δεν βρέθηκε αυτή η κράτηση.' } })} />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Δοκίμασε ξανά');
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('Pay my share: the price lines and the cash choice', async () => {
    await show(<PayShareView {...payShareProps()} />, scheme, slider, phoneScale);
    expectGreek('Το μερίδιό σου στο γήπεδο', 'Χρέωση υπηρεσίας', 'Σύνολο');
    expect(englishLeft(NAMES)).toEqual([]);
    const cash = screen.queryByText('Πλήρωσε το γήπεδο με μετρητά επί τόπου');
    if (cash) {
      expectNotCut('Πλήρωσε το γήπεδο με μετρητά επί τόπου');
      await fireEvent.press(cash);
      expectGreek('Με κάρτα τώρα');
      expect(englishLeft(NAMES)).toEqual([]);
    }
  });

  it('after paying: invites, publishing and Go to booking', async () => {
    await show(<AfterPayView {...afterPayProps(bookerDetail({ v2: openHalf }))} />, scheme, slider, phoneScale);
    expectGreek('Δημοσίευση αγώνα', 'Κάλεσε αντίπαλη ομάδα', 'Στείλε προσκλήσεις', 'Πήγαινε στην κράτηση');
    expectNotCut('Πήγαινε στην κράτηση');
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('Payments: credit, the owed line, credit by venue and the activity', async () => {
    await show(<PaymentsView {...paymentsProps()} />, scheme, slider, phoneScale);
    expectGreek('Η πίστωσή σου', 'Κάρτες', 'Πρόσθεσε πίστωση', 'Πίστωση ανά γήπεδο', 'Κινήσεις', 'Όλα', 'Οφειλές', 'Πληρωμή');
    expectGreek('Το μερίδιό σου', 'Δέσμευση στην κάρτα', 'Η πίστωση επέστρεψε', 'Αλλαγή σε 6x6: έγινε πίστωση', 'Χρεώνεται 2 ώρες μετά τον αγώνα');
    expect(screen.getByText(`${eur('40,00')} σε αναμονή`)).toBeTruthy();
    expectNotCut(eur('23,40'));
    expect(screen.getByLabelText('Η πίστωσή σου, 23 ευρώ και 40 λεπτά')).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('Payments: an empty filter, and the activity cannot load', async () => {
    await show(<PaymentsView {...paymentsProps({ filter: 'card', activity: ready([]) })} />, scheme, slider, phoneScale);
    expectGreek('Δεν υπάρχουν ακόμα πληρωμές με κάρτα.');
    expect(englishLeft(NAMES)).toEqual([]);
    await screen.unmount();
    await show(
      <PaymentsView {...paymentsProps({ activity: { ...ready([]), status: 'error' }, overview: { status: 'error', message: 'x' } })} />,
      scheme,
      slider,
      phoneScale,
    );
    expect(screen.getAllByText('Δεν ήταν δυνατή η φόρτωση των πληρωμών σου.').length).toBe(2);
    expect(englishLeft([...NAMES, 'x'])).toEqual([]);
  });

  it('a booking\'s payments: lines, total, held, the short game and the receipt', async () => {
    await show(
      <BookingPaymentsView
        state={{ status: 'ready', data: bookingPayments }}
        onRetry={jest.fn()}
        onReceipt={jest.fn()}
        onOpenBooking={jest.fn()}
        onBack={jest.fn()}
      />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Σύνολο που πληρώθηκε', 'Απόδειξη', 'Άνοιξε την κράτηση', 'Συμπλήρωση: Έπαιξαν 8 από 10', 'Επιστροφή χρημάτων', '5x5');
    expect(screen.getByText(`${eur('6,80')} σε δέσμευση στην κάρτα σου`)).toBeTruthy();
    expectNotCut(`-${eur('3,80')}`);
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('Debt and credit: debts, payments to finish and credit', async () => {
    await show(<OwedView {...owedProps()} />, scheme, slider, phoneScale);
    expectGreek('Τι χρωστάς', `Χρωστάς ${eur('13,60')}`, 'Πληρωμές προς ολοκλήρωση', 'Η πίστωσή σου', 'Άλλαξε κάρτα');
    expectGreek('Το μερίδιό σου δεν πληρώθηκε ποτέ', 'Χρέωση ακύρωσης για όλη την ομάδα', `Δέσμευση: ${eur('60,00')}`);
    expectNotCut(`Χρωστάς ${eur('13,60')}`);
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('Debt and credit: nothing owed, no credit', async () => {
    await show(
      <OwedView
        {...owedProps({
          owed: { status: 'ready', data: { ...owed, blocked: false, debt_cents: 0, debts: [], payments: [] } },
          credit: { status: 'ready', data: [] },
        })}
      />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Δεν χρωστάς τίποτα.', 'Δεν έχεις πίστωση αυτή τη στιγμή.');
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('Add credit at a venue: the amounts and the summary', async () => {
    await show(<AddCredit {...addCreditProps('v1')} />, scheme, slider, phoneScale);
    expectGreek('Ποσό', 'Άλλο ποσό', 'Διάλεξε ποσό', `Από ${eur('10,00')} έως ${eur('200,00')}`);
    await fireEvent.press(screen.getByTestId('add-credit-preset-2000'));
    expectGreek(`Πίστωση ${eur('20,00')} στο Nuevo Campo`, 'Ισχύει μόνο σε αυτό το γήπεδο', `Πληρωμή ${eur('20,00')}`);
    expectNotCut(`Πίστωση ${eur('20,00')} στο Nuevo Campo`);
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('Add credit from Payments: the venue picker', async () => {
    mockCreditOptions.current = creditOptions({ venue: null });
    await show(<AddCredit {...addCreditProps(null)} />, scheme, slider, phoneScale);
    await waitFor(() => expect(screen.getByText('Lefkothea')).toBeTruthy());
    expectGreek('Διάλεξε γήπεδο');
    expect(screen.getByLabelText(`Nuevo Campo, η πίστωσή σου 18 ευρώ και 60 λεπτά`)).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('payment methods', async () => {
    await show(<PaymentMethodsScreen />, scheme, slider, phoneScale);
    await waitFor(() => expect(screen.getByText('Visa •••• 4242')).toBeTruthy());
    expectGreek('Κάρτα •••• 5555', 'Λήγει 08/28', 'Διαχείριση τρόπων πληρωμής');
    expect(screen.getByLabelText('Visa με τελευταία ψηφία 4242, Λήγει 08/28')).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('post-match offers and a code', async () => {
    await show(<PostMatchOffers matchId="m1" />, scheme, slider, phoneScale);
    await waitFor(() => expect(screen.getByText('Προσφορές μετά τον αγώνα')).toBeTruthy());
    expect(screen.getByLabelText(`αρχική τιμή ${eur('4,00')}`)).toBeTruthy();
    await fireEvent.press(screen.getByText('Πάρε κωδικό'));
    await waitFor(() => expect(screen.getByText('Μία χρήση, ισχύει μέχρι τα μεσάνυχτα της ημέρας του αγώνα.')).toBeTruthy());
    expect(screen.getByLabelText('Κωδικός 4 8 2 1')).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });
});
