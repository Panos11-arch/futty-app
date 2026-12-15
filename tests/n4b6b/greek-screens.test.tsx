// N4b-6b: the venue's money and customer screens on a Greek phone: Money
// (revenue by source, Futty's fee, the exports, price overrides), Payouts
// (each Stripe account state, the money not sent yet, the payouts and one
// payout's sheet), Debts (open, settled and the settle sheet), Credits,
// Customers, one customer (an app player and a walk-in contact), Insights
// (last week, 4 weeks, nothing yet, the weekly email row) and the dashboard's
// Insights card. The Greek words are there, no English is left but the
// fixtures' names, the server's payout labels (N4c) and the amounts
// VoiceOver reads (lib/payments-activity's spokenEuros, N4b-4), and nothing
// that matters is cut, at 100% and 200% (the app's slider and the phone's
// text size), light and dark. English is pinned word for word by each
// component's own tests in components/venue.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Modal } from 'react-native';

import VenueCreditsScreen from '@/app/venue-credits';
import VenueCustomerScreen from '@/app/venue-customer';
import VenueCustomersScreen from '@/app/venue-customers';
import VenueDebtsScreen from '@/app/venue-debts';
import VenueInsightsScreen from '@/app/venue-insights';
import VenueMoneyScreen from '@/app/venue-money';
import VenuePayoutsScreen from '@/app/venue-payouts';
import { loadWithFile } from '@/components/ui/test-utils';
import { CustomerView } from '@/components/venue/customer-view';
import { InsightsCard } from '@/components/venue/insights-card';
import { PayoutsView, type PayoutsViewProps } from '@/components/venue/payouts-view';
import { i18n } from '@/lib/i18n';
import type { PayoutsOverview } from '@/lib/payouts';
import { overview, payoutDetail } from '@/lib/payouts.fixtures';
import { emptyWeek, weeklyKpis } from '@/lib/venue-insights.fixtures';
import {
  contactDetail,
  creditsList,
  customersList,
  debtsList,
  playerDetail,
  revenueScreen,
} from '@/lib/venue-money.fixtures';
import { englishLeft, shownStrings } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

loadWithFile(Modal, PayoutsView);

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({ Paths: { cache: { uri: 'file:///cache/' } }, File: class {} }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: () => Promise.resolve(false), shareAsync: jest.fn() }));
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

// The server: each function's reply by name.
type Reply = { data: unknown; error: { message: string } | null };
const mockReplies: Record<string, (args: Record<string, unknown>) => Reply> = {};
const mockTables: Record<string, unknown[]> = {};
jest.mock('@/lib/supabase', () => {
  const builder = (table: string) => {
    const query: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'in']) query[method] = () => query;
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: mockTables[table] ?? [], error: null }).then(resolve);
    return query;
  };
  return {
    supabase: {
      rpc: (fn: string, args: Record<string, unknown>) =>
        Promise.resolve(mockReplies[fn] ? mockReplies[fn](args) : { data: null, error: { message: 'boom' } }),
      from: (table: string) => builder(table),
      functions: { invoke: jest.fn(async () => ({ data: null, error: null })) },
    },
  };
});
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'owner1' } }) }));
let mockOwned: Record<string, unknown> = { status: 'ready', venue: { id: 'v1', name: 'Nuevo Campo' } };
jest.mock('@/lib/use-owned-venue', () => ({ useOwnedVenue: () => ({ state: mockOwned, reload: jest.fn() }) }));
let mockParams: Record<string, string> = { venueId: 'v1' };
jest.mock('expo-router', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    useLocalSearchParams: () => mockParams,
    useFocusEffect: () => {},
    router: { push: jest.fn() },
    Redirect: () => null,
    Stack: {
      Screen: ({ options }: { options: { title?: string } }) => {
        (globalThis as { mockTitle?: string }).mockTitle = options.title;
        return createElement('View', null);
      },
    },
  };
});

const title = () => (globalThis as { mockTitle?: string }).mockTitle;

/** Data, not words: the fixtures' names, phones, email and pitches, the
 *  server's payout labels (its own words are N4c), Futty's, Stripe's and
 *  the file type's names, the fixtures' formats, and the amounts VoiceOver
 *  reads (lib/payments-activity's spokenEuros, N4b-4's). */
const DATA = [
  'Nuevo Campo on Tuesday 17 Nov at 20:00',
  'Nuevo Campo on Monday 16 Nov at 19:00',
  'Nuevo Campo on Sunday 15 Nov at 18:00',
  'Pitch 2 with a very long name for wrapping',
  'Pitch 1',
  'Maria Georgiou',
  'Nuevo Campo',
  // The venue's and a contact's circle initials.
  'NC',
  'MG',
  'Andreas',
  'Eleni',
  'Nikos',
  'owner@nuevo.cy',
  'Futty',
  'Stripe',
  'CSV',
  'email',
  '5v5',
  'euros',
  'euro',
  'cents',
  'cent',
  'minus',
];

/** Every Greek line is on screen and none is cut; no English is left. */
function expectGreek(lines: string[], data: string[] = []) {
  for (const line of lines) {
    expect(screen.getAllByText(line).length).toBeGreaterThan(0);
    expectNotCut(line);
  }
  expect(englishLeft([...DATA, ...data])).toEqual([]);
}

/** A line built of facts, read as one string (a row's subtitle). */
function expectShown(text: string) {
  expect(shownStrings()).toContain(text);
}

const NBSP = ' ';
const eur = (text: string) => `${text}${NBSP}€`;

async function settle() {
  for (let i = 0; i < 4; i += 1) await act(async () => {});
}

beforeEach(async () => {
  mockLanguage = 'el';
  await i18n.changeLanguage('el');
  for (const key of Object.keys(mockReplies)) delete mockReplies[key];
  for (const key of Object.keys(mockTables)) delete mockTables[key];
  mockOwned = { status: 'ready', venue: { id: 'v1', name: 'Nuevo Campo' } };
  mockParams = { venueId: 'v1' };
  (globalThis as { mockTitle?: string }).mockTitle = undefined;
});
afterEach(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

describe('Money', () => {
  it.each(CASES)('%s, %s: the period, each source, Futty’s fee and the overrides', async (scheme, _l, slider, phone) => {
    mockReplies.venue_revenue = () => ({ data: revenueScreen(), error: null });
    await show(<VenueMoneyScreen />, scheme, slider, phone);
    await settle();
    expect(title()).toBe('Οικονομικά · Nuevo Campo');
    expectGreek([
      'Ημέρα',
      'Εβδομάδα',
      'Μήνας',
      'Τρί 17 Νοε 2026',
      'Σύνολο',
      '42 εγγραφές',
      `Futty ${eur('7,77')}`,
      `Χρέωση Stripe ${eur('3,33')}`,
      'Οι χρεώσεις Futty και Stripe δεν είναι μέρος των εσόδων σου.',
      'Κάρτα μέσω εφαρμογής',
      'Μετρητά μέσω εφαρμογής',
      'Επί τόπου',
      'Τηλέφωνο',
      '2 εγγραφές',
      '1 εγγραφή',
      'Χρέωση Futty · 10 άτομα',
      'Περιλαμβάνεται στην «Κάρτα μέσω εφαρμογής» πιο πάνω. Αφαιρείται από τις εκκαθαρίσεις σου.',
      'Εξαγωγή CSV',
      'Εξαγωγή CSV εκκαθαρίσεων',
      'Αλλαγές τιμής',
    ]);
    expectShown(`Επί τόπου · Τρί 17 Νοε 2026 στις 19:00\nΗ τιμή σου ${eur('60,00')} · χρέωση ${eur('50,00')}`);
    expect(screen.getByLabelText('Προηγούμενη περίοδος')).toBeTruthy();
    expect(screen.getByLabelText('Επόμενη περίοδος')).toBeTruthy();
    expect(screen.getByLabelText('Περίοδος')).toBeTruthy();
    // VoiceOver: the venue's amount (the amount itself is spokenEuros', N4b-4).
    expect(screen.getByLabelText(/^Σύνολο, για το γήπεδο \S/)).toBeTruthy();
    expect(screen.getByLabelText(/^Κάρτα μέσω εφαρμογής, για το γήπεδο \S/)).toBeTruthy();
  });

  it('no overrides, an export refused and a load error', async () => {
    mockReplies.venue_revenue = () => ({ data: revenueScreen({ overrides: [], app_fee: undefined }), error: null });
    mockReplies.venue_payouts_export = () => ({ data: null, error: { message: 'range_too_long' } });
    await show(<VenueMoneyScreen />, 'dark', 2, 1);
    await settle();
    expectGreek(['Κάθε κράτηση επί τόπου και από τηλέφωνο χρεώθηκε με την τιμή σου.']);
    await fireEvent.press(screen.getByText('Εξαγωγή CSV εκκαθαρίσεων'));
    await settle();
    expectGreek(['Διάλεξε διάστημα έως 31 ημέρες.']);

    mockReplies.venue_revenue = () => ({ data: null, error: { message: 'not_venue_staff' } });
    await show(<VenueMoneyScreen />, 'light', 1, 1);
    await settle();
    expectGreek(['Δεν είσαι στο προσωπικό αυτού του γηπέδου.', 'Δοκίμασε ξανά']);
  });
});

describe('Payouts', () => {
  const props = (data: PayoutsOverview, extra: Partial<PayoutsViewProps> = {}): PayoutsViewProps => ({
    state: { status: 'ready', data },
    venueName: 'Nuevo Campo',
    onRetry: jest.fn(),
    onStripe: jest.fn(async () => null),
    onOpenPayout: jest.fn(async () => ({ detail: payoutDetail() })),
    ...extra,
  });

  it.each(CASES)('%s, %s: the money not sent yet, the account and the payouts', async (scheme, _l, slider, phone) => {
    const data = overview({ sending_cents: 5895, waiting_for_balance_cents: 1000, ready_cents: 6000, owed_to_futty_cents: 105 });
    await show(<PayoutsView {...props(data)} />, scheme, slider, phone);
    expectGreek([
      'Δεν έχουν σταλεί ακόμα',
      `${eur('58,95')} στέλνονται στον λογαριασμό σου στο Stripe.`,
      `Χρωστάς στο Futty ${eur('1,05')} (για παράδειγμα τη χρέωση Stripe για μια κράτηση που ακύρωσες). Αφαιρείται από την επόμενη εκκαθάρισή σου.`,
      'Οι εκκαθαρίσεις είναι ενεργές',
      'Άνοιξε τον πίνακα ελέγχου Stripe',
      'Εκκαθαρίσεις',
    ]);
    expectShown('Στάλθηκε στο Stripe · Τρί 17 Νοε, 23:05 · και 1 προηγούμενη κράτηση');
    expectShown('Αναμονή ολοκλήρωσης πληρωμών με κάρτα · Δευ 16 Νοε, 22:00');
  });

  it.each(CASES)('%s, %s: one payout’s sheet, booking by booking', async (scheme, _l, slider, phone) => {
    await show(<PayoutsView {...props(overview())} />, scheme, slider, phone);
    await fireEvent.press(screen.getByTestId('payout-po2'));
    await settle();
    expectGreek([
      `Εκκαθάριση ${eur('58,95')}`,
      'Στάλθηκε στο Stripe · Τρί 17 Νοε, 23:05',
      `Σε αυτή την εκκαθάριση: ${eur('60,00')}`,
      'Πληρωμές παικτών στην εφαρμογή',
      'Χρέωση υπηρεσίας Futty, μετά τη χρέωση Stripe',
      `Χρέωση Futty · 10 άτομα × ${eur('0,05')}`,
      'Τα χρήματά σου από την εφαρμογή',
      'Σου έχουν σταλεί μέχρι τώρα',
      'Επιστροφές σε παίκτες',
      'Χρωστάς στο Futty για αυτή την κράτηση',
      'Κλείσιμο',
    ]);
  });

  it.each(CASES)('%s, %s: before Futty payouts, each row in Greek and never cut', async (scheme, _l, slider, phone) => {
    const data = overview({
      before_payouts: [
        {
          booking_id: 'b9', label: 'Nuevo Campo on Friday 4 Dec at 20:00', venue_cents: 4000,
          booking_day: '2026-12-04', start_time: '20:00:00', venue_name: 'Nuevo Campo',
        },
      ],
    });
    await show(<PayoutsView {...props(data)} />, scheme, slider, phone);
    expectGreek(['Nuevo Campo · Παρ 4 Δεκ · 20:00', 'Πριν από τις εκκαθαρίσεις Futty: δεν στάλθηκε μέσω Futty']);
    expect(screen.queryByText(/Friday|…/)).toBeNull();
  });

  it('every account state, before Futty payouts, and none yet', async () => {
    const states: [PayoutsOverview['account'], string, string | null][] = [
      [{ status: 'not_started', venue_live: true, requirements_due: 0 }, 'Ρύθμιση εκκαθαρίσεων', 'Ρύθμισε εκκαθαρίσεις'],
      [{ status: 'in_progress', venue_live: true, requirements_due: 0 }, 'Ολοκλήρωσε τη ρύθμιση εκκαθαρίσεων', 'Ολοκλήρωσε τη ρύθμιση'],
      [{ status: 'needs_information', venue_live: true, requirements_due: 2 }, 'Το Stripe χρειάζεται περισσότερα στοιχεία', 'Ενημέρωσε στοιχεία'],
      [{ status: 'disconnected', venue_live: true, requirements_due: 0 }, 'Οι εκκαθαρίσεις αποσυνδέθηκαν', null],
      [{ status: 'ready', venue_live: false, requirements_due: 0 }, 'Οι εκκαθαρίσεις ξεκινούν όταν το γήπεδό σου είναι ενεργό', 'Άνοιξε τον πίνακα ελέγχου Stripe'],
    ];
    for (const [account, heading, button] of states) {
      const data = overview({
        account,
        payouts: [],
        payouts_from: null,
        before_payouts: [
          {
            booking_id: 'b9', label: 'Nuevo Campo on Sunday 15 Nov at 18:00', venue_cents: 4000,
            booking_day: '2026-11-15', start_time: '18:00:00', venue_name: 'Nuevo Campo',
          },
        ],
      });
      await show(<PayoutsView {...props(data)} />, 'light', 2, 1);
      expectGreek(
        [
          heading,
          ...(button ? [button] : []),
          'Δεν υπάρχουν εκκαθαρίσεις ακόμα.',
          'Πριν από τις εκκαθαρίσεις Futty',
          'Οι εκκαθαρίσεις Futty δεν έχουν ξεκινήσει: δεν πληρώνονται μέσω Futty.',
          'Πριν από τις εκκαθαρίσεις Futty: δεν στάλθηκε μέσω Futty',
          'Nuevo Campo · Κυρ 15 Νοε · 18:00',
        ],
      );
    }
    await show(
      <PayoutsView {...props(overview())} state={{ status: 'error', message: 'Δεν ήταν δυνατή η φόρτωση των εκκαθαρίσεων. Δοκίμασε ξανά.' }} />,
      'dark',
      1,
      2,
    );
    expectGreek(['Δεν ήταν δυνατή η φόρτωση των εκκαθαρίσεων. Δοκίμασε ξανά.', 'Δοκίμασε ξανά']);
  });

  it('the screen: its title, and a venue not linked yet', async () => {
    mockTables.venues = [];
    await show(<VenuePayoutsScreen />, 'light', 1, 1);
    await settle();
    expect(title()).toBe('Εκκαθαρίσεις');
    expectGreek(['Ζήτησε από το Futty να συνδέσει το γήπεδό σου.']);
  });
});

describe('Debts', () => {
  it.each(CASES)('%s, %s: open and settled debts, and the settle sheet', async (scheme, _l, slider, phone) => {
    mockReplies.venue_debt_list = (args) => ({ data: debtsList(Boolean(args.p_include_settled)), error: null });
    await show(<VenueDebtsScreen />, scheme, slider, phone);
    await settle();
    expect(title()).toBe('Οφειλές · Nuevo Campo');
    expectGreek(['Ανοιχτές', 'Και εξοφλημένες', `Σημείωσε εξόφληση ${eur('6,80')}`]);
    expectShown('Δεν πληρώθηκαν τα μετρητά · αγώνας Κυρ 1 Νοε 2026 στις 19:00');
    await fireEvent.press(screen.getByText('Και εξοφλημένες'));
    await settle();
    expectShown('Απλήρωτο μερίδιο · αγώνας Πέμ 1 Οκτ 2026 στις 20:00\nΕξοφλήθηκε Παρ 2 Οκτ 2026');
    await fireEvent.press(screen.getByText(`Σημείωσε εξόφληση ${eur('6,80')}`));
    await settle();
    expectGreek([
      'Σημείωση εξόφλησης',
      `Andreas: πλήρωσε ${eur('6,80')} στο γήπεδο; Έτσι εξοφλείται η οφειλή.`,
      `Το μερίδιο του Futty, ${eur('0,80')}, αφαιρείται από την επόμενη εκκαθάρισή σου.`,
      'Σημείωσε εξόφληση',
      'Πίσω',
    ]);
  });

  it('nobody owes anything', async () => {
    mockReplies.venue_debt_list = () => ({ data: [], error: null });
    await show(<VenueDebtsScreen />, 'dark', 1, 2);
    await settle();
    expectGreek(['Δεν σου χρωστάνε τίποτα.']);
  });
});

describe('Credits', () => {
  it.each(CASES)('%s, %s: each player’s credit and when it expires', async (scheme, _l, slider, phone) => {
    mockReplies.venue_credit_list = () => ({ data: creditsList(), error: null });
    await show(<VenueCreditsScreen />, scheme, slider, phone);
    await settle();
    expect(title()).toBe('Πιστώσεις · Nuevo Campo');
    expectGreek([
      `${eur('3,00')} · λήγει Παρ 1 Ιαν 2027`,
      `${eur('1,88')} · αγορασμένη · λήγει Κυρ 5 Δεκ 2027`,
    ]);
    expect(screen.getByLabelText(/^Andreas, .*, άνοιγμα καρτέλας πελάτη$/)).toBeTruthy();
  });

  it('no credit yet', async () => {
    mockReplies.venue_credit_list = () => ({ data: [], error: null });
    await show(<VenueCreditsScreen />, 'light', 2, 1);
    await settle();
    expectGreek(['Δεν υπάρχει πίστωση παικτών στο γήπεδό σου.']);
  });
});

describe('Customers', () => {
  it.each(CASES)('%s, %s: app players and walk-in contacts', async (scheme, _l, slider, phone) => {
    mockReplies.venue_customers = () => ({ data: customersList(), error: null });
    await show(<VenueCustomersScreen />, scheme, slider, phone);
    await settle();
    expect(title()).toBe('Πελάτες · Nuevo Campo');
    expectShown(`3 κρατήσεις · χρωστάει ${eur('6,80')} · πίστωση ${eur('12,34')}\nΤελευταία κράτηση Τρί 17 Νοε 2026`);
    expectShown('+35799000001 · 2 κρατήσεις\nΤελευταία κράτηση Τρί 17 Νοε 2026');
    expect(englishLeft(DATA)).toEqual([]);
  });

  it('no customers yet', async () => {
    mockReplies.venue_customers = () => ({ data: [], error: null });
    await show(<VenueCustomersScreen />, 'dark', 2, 1);
    await settle();
    expectGreek(['Δεν υπάρχουν πελάτες ακόμα.']);
  });
});

describe('One customer', () => {
  it.each(CASES)('%s, %s: an app player', async (scheme, _l, slider, phone) => {
    mockParams = { venueId: 'v1', kind: 'player', id: 'u1' };
    mockReplies.venue_customer = () => ({ data: playerDetail(), error: null });
    await show(<VenueCustomerScreen />, scheme, slider, phone);
    await settle();
    expect(title()).toBe('Καρτέλα πελάτη · Nuevo Campo');
    expectGreek([
      'Οφειλή στο γήπεδό σου',
      'Πίστωση στο γήπεδό σου',
      'Απουσίες εδώ: 3',
      'Κρατήσεις',
      'Απουσία',
      'Οφειλές',
      'Πίστωση',
      `${eur('6,80')} · Δεν πληρώθηκαν τα μετρητά · ανοιχτή`,
      'Από Κυρ 1 Νοε 2026',
      `Απομένουν ${eur('3,00')} από ${eur('5,80')} · Λήγει Δευ 1 Νοε 2027`,
      `Απομένουν ${eur('4,00')} από ${eur('5,00')} · Έληξε Πέμ 1 Οκτ 2026`,
      `${eur('1,00')} · Εξαντλήθηκε`,
    ]);
    expectShown(`Έκανε την κράτηση · ${eur('6,80')} με κάρτα, πληρώθηκε`);
    expectShown(`Συμμετοχή · αποχώρησε με πίστωση · ${eur('0,80')} με κάρτα · ${eur('6,00')} μετρητά`);
    expectShown(`Συμμετοχή · ${eur('0,80')} με κάρτα, εκκρεμεί · ${eur('6,00')} μετρητά, δεν εισπράχθηκαν ακόμα`);
    expectShown(`Συμμετοχή · ${eur('0,80')} με κάρτα, πληρώθηκε · ${eur('6,00')} μετρητά, εισπράχθηκαν`);
    expectShown(`${eur('6,00')} · Απλήρωτο μερίδιο · εξοφλήθηκε Παρ 2 Οκτ 2026`);
  });

  it.each(CASES)('%s, %s: a walk-in contact', async (scheme, _l, slider, phone) => {
    mockReplies.venue_customer = () => ({ data: contactDetail(), error: null });
    await show(<CustomerView venueId="v1" kind="contact" id="c1" />, scheme, slider, phone);
    await settle();
    expectShown(`Επί τόπου · η τιμή σου ${eur('60,00')} · χρέωση ${eur('50,00')} · πληρώθηκε με μετρητά`);
    expect(englishLeft(DATA)).toEqual([]);
  });

  it('nothing yet, a customer not found, and a refusal', async () => {
    mockReplies.venue_customer = () => ({ data: playerDetail({ bookings: [], debts: [], credits: [] }), error: null });
    await show(<CustomerView venueId="v1" kind="player" id="u1" />, 'light', 1, 2);
    await settle();
    expectGreek([
      'Δεν υπάρχουν κρατήσεις εδώ ακόμα.',
      'Δεν χρωστούσε ποτέ τίποτα στο γήπεδό σου.',
      'Χωρίς πίστωση στο γήπεδό σου.',
    ]);

    mockParams = { venueId: 'v1' };
    await show(<VenueCustomerScreen />, 'dark', 1, 1);
    expectGreek(['Δεν βρέθηκε αυτή η καρτέλα πελάτη.']);

    mockReplies.venue_customer = () => ({ data: null, error: { message: 'customer_not_found' } });
    await show(<CustomerView venueId="v1" kind="player" id="u9" />, 'dark', 2, 1);
    await settle();
    expectGreek(['Αυτό το άτομο δεν είναι στους πελάτες σου.', 'Δοκίμασε ξανά']);
  });
});

describe('Insights', () => {
  const weeks = (made: boolean) => (args: Record<string, unknown>) => ({
    data: made ? weeklyKpis(String(args.p_week_start)) : emptyWeek(String(args.p_week_start)),
    error: null,
  });

  beforeEach(() => {
    mockReplies.venue_weekly_email_settings = () => ({ data: { email: 'owner@nuevo.cy', weekly_report_on: true }, error: null });
  });

  it.each(CASES)('%s, %s: last week beside the week before', async (scheme, _l, slider, phone) => {
    mockReplies.venue_weekly_kpis = weeks(true);
    await show(<VenueInsightsScreen />, scheme, slider, phone);
    await settle();
    expect(title()).toBe('Στατιστικά · Nuevo Campo');
    expectGreek([
      'Προηγούμενη εβδομάδα',
      '4 εβδομάδες',
      'Η προηγούμενη εβδομάδα, η πριν από αυτή και η αλλαγή.',
      'Κρατήσεις που έγιναν',
      'Παίχτηκαν',
      'Ακυρώθηκαν',
      'Μέσω Futty',
      'Απουσίες',
      'Πληρότητα',
      '0 μον.',
      'Οικονομικά',
      'Κάρτα μέσω εφαρμογής',
      'Οι χρεώσεις Futty και Stripe δεν είναι μέρος των εσόδων σου.',
      'Βαθμολογία',
      '4,6 από 5',
      '18 βαθμολογίες',
      'Ανά ημέρα',
      'Πληρότητα 52%',
      'Πιο γεμάτη',
      'Πιο ήσυχη',
      'Παρασκευή',
      'Κυριακή',
      'Ανά ώρα',
      'Άδειο',
      'Γεμάτο',
      'Ανά γήπεδο',
      'Επικοινωνία και εβδομαδιαίο email',
    ]);
    expect(screen.getByLabelText(/^Πληρότητα ανά ημέρα: Δευτέρα 41%/)).toBeTruthy();
    expect(screen.getByLabelText(/^Κρατήσεις που έγιναν: προηγούμενη εβδομάδα 57, η πριν από αυτή 57, καμία αλλαγή$/)).toBeTruthy();
    expect(screen.getByLabelText('Εβδομαδιαίο email')).toBeTruthy();
    expect(screen.getByLabelText('Πιο γεμάτη: Παρασκευή, πληρότητα 68%')).toBeTruthy();
    expect(screen.getByLabelText('Πιο ήσυχη: Κυριακή, πληρότητα 38%')).toBeTruthy();
  });

  it.each(CASES)('%s, %s: the last 4 weeks', async (scheme, _l, slider, phone) => {
    mockReplies.venue_weekly_kpis = weeks(true);
    await show(<VenueInsightsScreen />, scheme, slider, phone);
    await settle();
    await fireEvent.press(screen.getByText('4 εβδομάδες'));
    expectGreek(['57 κρατήσεις', '52 παίχτηκαν', 'Πληρότητα 52%', '5 απουσίες']);
  });

  it('nothing booked yet, no contact email, and a refusal', async () => {
    mockReplies.venue_weekly_kpis = weeks(false);
    mockReplies.venue_weekly_email_settings = () => ({ data: { email: null, weekly_report_on: false }, error: null });
    await show(<VenueInsightsScreen />, 'light', 2, 1);
    await settle();
    expectGreek([
      'Δεν υπάρχουν ακόμα κρατήσεις σε αυτές τις εβδομάδες.',
      'Άνοιξε τις κρατήσεις',
      'Δεν υπάρχει ακόμα email επικοινωνίας. Πρόσθεσε ένα στην «Επικοινωνία».',
    ]);

    mockReplies.venue_weekly_kpis = () => ({ data: null, error: { message: 'not_found' } });
    await show(<VenueInsightsScreen />, 'dark', 1, 2);
    await settle();
    expectGreek(['Αυτό το γήπεδο δεν είναι συνδεδεμένο με τον λογαριασμό σου.', 'Δοκίμασε ξανά']);
  });
});

describe('the dashboard’s Insights card', () => {
  it.each(CASES)('%s, %s: this week so far beside last week', async (scheme, _l, slider, phone) => {
    mockReplies.venue_weekly_kpis = (args) => ({ data: weeklyKpis(String(args.p_week_start)), error: null });
    await show(<InsightsCard venueId="v1" onOpen={jest.fn()} />, scheme, slider, phone);
    await settle();
    expectGreek(['Στατιστικά', 'Άνοιγμα', 'Αυτή η εβδομάδα μέχρι τώρα και η αλλαγή από την προηγούμενη.', 'Κρατήσεις που έγιναν', 'Σύνολο', 'Πληρότητα']);
    expect(screen.getByLabelText('Άνοιγμα στατιστικών')).toBeTruthy();
    expect(screen.getByLabelText('Πληρότητα: 52%, καμία αλλαγή από την προηγούμενη εβδομάδα')).toBeTruthy();
  });

  it('nothing this week or last', async () => {
    mockReplies.venue_weekly_kpis = (args) => ({ data: emptyWeek(String(args.p_week_start)), error: null });
    await show(<InsightsCard venueId="v1" onOpen={jest.fn()} />, 'dark', 2, 1);
    await settle();
    expectGreek(['Δεν υπάρχουν ακόμα κρατήσεις αυτή ή την προηγούμενη εβδομάδα.']);
  });
});
