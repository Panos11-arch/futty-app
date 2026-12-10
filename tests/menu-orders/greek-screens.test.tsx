// P3b on a Greek phone: the menu upload, the vending-machine menu and its
// bar, Order sent, the order on the booking, the venue's Orders today and
// the Book tab's card. The Greek words are there and no English is left but
// data (what the venue typed, names, pitches) and brand names.
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { BookingOrders } from '@/components/booking/booking-orders';
import { loadWithFile } from '@/components/ui/test-utils';
import { MenuReadSection } from '@/components/venue/menu-read-section';
import { OrderMenuView, ReadOnlyMenuView } from '@/components/venue/menu-machine';
import { OrderFoodCard } from '@/components/venue/order-food-card';
import { OrderSentView } from '@/components/venue/order-sent-view';
import { OrdersView } from '@/components/venue/orders-view';
import { i18n } from '@/lib/i18n';
import type { MyOrder, OrderMenu, StaffOrder } from '@/lib/venue-orders';
import { englishLeft } from '@/tests/n4b2/english-left';

loadWithFile(OrderMenuView);

const mockRpc = jest.fn();
const mockInvoke = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    storage: { from: () => ({ upload: () => Promise.resolve({ data: {}, error: null }) }) },
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'eeeeeeee-0000-4000-8000-000000000001' }));
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation(() => ({ arrayBuffer: () => Promise.resolve('jpeg bytes') })),
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: {} }));
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

/** Data, not words: the venue's items, names, pitches, the file, brand names. */
const DATA = [
  'menu-photo.jpg',
  'PDF', // the same word in Greek («Ανέβασε φωτογραφία ή PDF»)
  'Water 500 ml',
  'Frappé',
  'Keo beer',
  'Halloumi wrap',
  'Drinks',
  'Food',
  'Demo Arena',
  'Pitch 2',
  'Andreas K.',
  'FUTTY BAR',
  'Stripe',
];

const NBSP = ' ';
const eur = (text: string) => `${text}${NBSP}€`;

function expectGreek(lines: string[]) {
  for (const line of lines) expect(screen.getAllByText(line).length).toBeGreaterThan(0);
  expect(englishLeft(DATA)).toEqual([]);
}

async function settle() {
  for (let i = 0; i < 4; i += 1) await act(async () => {});
}

const items: OrderMenu['items'] = [
  { id: 'water', name: 'Water 500 ml', category: 'Drinks', description: null, price_cents: 100, photo_path: null, dietary_tags: null, is_alcohol: false, orderable: true },
  { id: 'keo', name: 'Keo beer', category: 'Drinks', description: null, price_cents: 400, photo_path: null, dietary_tags: null, is_alcohol: true, orderable: false },
];
const menu: OrderMenu = {
  booking_id: 'b1',
  venue_id: 'v1',
  venue_name: 'Demo Arena',
  can_order_before_kickoff: true,
  can_order_after_match: true,
  reason: null,
  items,
};
const base = {
  id: 'o1',
  booking_id: 'b1',
  venue_id: 'v1',
  timing: 'after_match' as const,
  status: 'paid' as const,
  items_cents: 500,
  service_fee_cents: 33,
  total_cents: 533,
  created_at: '2026-12-12T09:00:00Z',
  paid_at: '2026-12-12T09:00:00Z',
  done_at: null,
  cancelled_at: null,
  refund_reason: null,
  refund_cents: 0,
  refund_state: null,
  items: [
    { name: 'Water 500 ml', price_cents: 100, quantity: 2 },
    { name: 'Frappé', price_cents: 300, quantity: 1 },
  ],
};
const moments = {
  free_until: '2026-12-12T09:42:00.000Z',
  fee_until: '2026-12-12T10:00:00.000Z',
  fee_cents: 50,
  card_back_cents: 483,
  credit_back_cents: 0,
};

beforeEach(async () => {
  mockLanguage = 'el';
  await i18n.changeLanguage('el');
  mockRpc.mockReset();
  mockInvoke.mockReset();
});
afterEach(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

describe('P3b in Greek', () => {
  it('the menu upload, its drafts and a partly published menu', async () => {
    mockInvoke.mockResolvedValue({
      data: { drafts: [{ name: 'Water 500 ml', category: 'Drinks', priceCents: 100 }, { name: 'Frappé', category: 'Drinks', priceCents: 300 }], readsToday: 1, limit: 10 },
      error: null,
    });
    mockRpc
      .mockResolvedValueOnce({ data: 'a', error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'item_name_taken' } });
    await render(<MenuReadSection venueId="3f0c1a52-9a7e-4a55-8b1e-0d6c2f1e9a10" onPublished={jest.fn()} pick={() => Promise.resolve('file:///cache/menu-photo.jpg')} />);
    expectGreek(['Ανέβασε φωτογραφία ή PDF του μενού σου', 'Φωτογραφία', 'Προσθήκη είδους']);
    await fireEvent.press(screen.getByText('Φωτογραφία'));
    await screen.findByTestId('menu-read-file');
    expectGreek([
      'menu-photo.jpg · Βρέθηκαν 2 είδη',
      'Ανέβασε άλλη φωτογραφία ή PDF',
      'Έλεγξε κάθε όνομα και τιμή. Οι παίκτες δεν βλέπουν τίποτα πριν τη δημοσίευση.',
      'Αλκοόλ',
      'Δημοσίευση μενού',
    ]);
    await fireEvent.press(screen.getByText('Δημοσίευση μενού'));
    expect(await screen.findByText('Δημοσιεύτηκαν 1 από 2. Διόρθωσε αυτό και δημοσίευσε ξανά.')).toBeTruthy();
    expect(englishLeft(DATA)).toEqual([]);
  });

  it('the vending machine and its bar, with the server’s amounts in Greek', async () => {
    const quote = { booking_id: 'b1', venue_id: 'v1', timing: 'after_match' as const, lines: [], items_cents: 500, service_fee_cents: 33, total_cents: 533, cancellation_moments: moments };
    await render(
      <OrderMenuView
        state={{ status: 'ready', menu }}
        subtitle="Demo Arena · Pitch 2, Σάβ 12 Δεκ 18:00"
        basket={{ water: 2 }}
        timing="after_match"
        quote={{ status: 'ready', quote }}
        paying={false}
        payError={null}
        onAdd={jest.fn()}
        onTake={jest.fn()}
        onTiming={jest.fn()}
        onPay={jest.fn()}
        onRetry={jest.fn()}
      />,
    );
    expectGreek([
      'Πάτησε για προσθήκη',
      'Παραγγελία στο μπαρ',
      'Πότε να έρθει',
      'Πριν την έναρξη',
      'Μετά τον αγώνα',
      `2 είδη ${eur('5,00')} + χρέωση υπηρεσίας ${eur('0,33')}`,
      `Πληρωμή ${eur('5,33')} · μετά τον αγώνα`,
    ]);
  });

  it('nothing picked, and the read-only menu', async () => {
    await render(
      <OrderMenuView
        state={{ status: 'ready', menu }}
        subtitle={null}
        basket={{}}
        timing="after_match"
        quote={{ status: 'idle' }}
        paying={false}
        payError={null}
        onAdd={jest.fn()}
        onTake={jest.fn()}
        onTiming={jest.fn()}
        onPay={jest.fn()}
        onRetry={jest.fn()}
      />,
    );
    expectGreek(['Πάτησε κάτι για να το προσθέσεις']);
    await render(<ReadOnlyMenuView items={items} />);
    expectGreek(['Μπορείς να παραγγείλεις εδώ με κράτηση εκείνη τη μέρα.']);
  });

  it('Order sent', async () => {
    await render(
      <OrderSentView
        state={{ status: 'ready', order: base, intro: null, cancelLine: null }}
        onBooking={jest.fn()}
        onRetry={jest.fn()}
      />,
    );
    expectGreek(['Η παραγγελία στάλθηκε', '2 × Water 500 ml', `${eur('1,00')} το ένα`, 'Χρέωση υπηρεσίας', 'Πληρώθηκαν στην εφαρμογή', eur('5,33'), 'Δες την κράτηση']);
  });

  it('the order on the booking and its Cancel order', async () => {
    const mine: MyOrder = { ...base, cancellation_moments: moments };
    mockRpc.mockResolvedValue({ data: [mine], error: null });
    await render(<BookingOrders bookingId="b1" kickoffAt="2026-12-12T16:00:00.000Z" now={new Date('2026-12-12T09:00:00Z')} />);
    await settle();
    expectGreek([
      'Φαγητό και ποτά',
      'Παραγγελία για μετά τον αγώνα',
      'Η ακύρωση ακολουθεί την κράτηση: δωρεάν έως 11:42. Αν ακυρωθεί ο αγώνας, η παραγγελία επιστρέφεται.',
      'Ακύρωση παραγγελίας',
    ]);
    await fireEvent.press(screen.getByText('Ακύρωση παραγγελίας'));
    expectGreek([`Παίρνεις πίσω ${eur('5,33')} στην κάρτα σου.`, 'Ναι, ακύρωση παραγγελίας']);
  });

  it('the venue’s Orders today and the refund confirm', async () => {
    const order: StaffOrder = { ...base, player_name: 'Andreas K.', pitch: 'Pitch 2', start_time: '18:00', paid_out: false };
    mockRpc.mockImplementation((fn: string) =>
      Promise.resolve(
        fn === 'venue_orders_for_day'
          ? { data: { day: '2026-12-12', new_count: 2, orders: [order] }, error: null }
          : { data: { bookings: [{ id: 'b1', start_time: '18:00:00', end_time: '19:00:00', format: '5-a-side' }] }, error: null },
      ),
    );
    await render(<OrdersView venueId="v1" now={new Date('2026-12-12T15:00:00Z')} />);
    await settle();
    expectGreek([
      'Παραγγελίες · σήμερα',
      '2 νέες',
      'Pitch 2 · μετά τον αγώνα',
      'Andreas K. · 5x5 στις 18:00',
      `${eur('5,00')} πληρώθηκαν στην εφαρμογή`,
      'Σήμανση ως ολοκληρωμένη',
      'Επιστροφή παραγγελίας',
    ]);
    await fireEvent.press(screen.getByText('Επιστροφή παραγγελίας'));
    expectGreek([
      `Το άτομο παίρνει πίσω ${eur('5,33')}. Το γήπεδό σου πληρώνει τη χρέωση Stripe από την επόμενη εκκαθάριση.`,
    ]);
  });

  it('the Book tab’s card', async () => {
    await render(<OrderFoodCard games={[{ bookingId: 'b1', start: '18:00' }]} onMenu={jest.fn()} />);
    expectGreek(['Φαγητό και ποτά για τον αγώνα σου', 'Παράγγειλε τώρα για πριν ή μετά τον αγώνα σου', 'Μενού']);
  });
});
