// Moving bookings and refunds until kickoff on a Greek phone (spec 13,
// "Moving bookings, refunds until kickoff and phone numbers", sections 2 and
// 3): the policy's «Μέχρι την έναρξη», the Move sheet with a refusal and
// «Κάλεσε τον διοργανωτή», and the booking's moves. Section 4: the Move
// sheet changing format with the server's amounts (worked examples E and
// G), and a booking waiting for the booker to pay («Αναμονή πληρωμής»). The Greek words are
// there, no English is left but the fixtures' names, and nothing that
// matters is cut, at 100% and 200% (the app's slider and the phone's text
// size), light and dark. English is pinned by each component's own tests.
import { act, fireEvent, screen } from '@testing-library/react-native';

import { MoveSection } from '@/components/venue/move-section';
import { MoveSheet } from '@/components/venue/move-sheet';
import { VenueCancellationView } from '@/components/venue/venue-cancellation-view';
import type { FormatChange, MoveSlot } from '@/lib/booking-move';
import { i18n } from '@/lib/i18n';
import type { MoveHistoryRow } from '@/lib/venue-move';
import { EXAMPLE_E, EXAMPLE_G, formatWait } from '@/lib/venue-move.fixtures';
import { appBooking, PITCH_1, PITCH_2 } from '@/lib/venue-today.fixtures';
import { englishLeft } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const React = jest.requireActual<typeof import('react')>('react');
  return { __esModule: true, default: (props: object) => React.createElement(View, props), DateTimePickerAndroid: { open: jest.fn() } };
});

/** Data, not words: the fixtures' pitch and people names, and La Rouleta. */
const DATA = ['Pitch 1', 'Pitch 2', 'Nikos Georgiou', 'Eleni Christou'];

function expectGreek(lines: string[]) {
  for (const line of lines) {
    expect(screen.getAllByText(line).length).toBeGreaterThan(0);
    expectNotCut(line);
  }
  expect(englishLeft(DATA)).toEqual([]);
}

async function settle() {
  for (let i = 0; i < 4; i += 1) await act(async () => {});
}

beforeEach(async () => {
  await i18n.changeLanguage('el');
});
afterEach(async () => {
  await i18n.changeLanguage('en');
});

const FROM: MoveSlot = { day: '2026-12-20', start_time: '18:00:00', end_time: '19:00:00', pitch_ids: ['p1'], pitches: 'Pitch 1' };
const TO: MoveSlot = { day: '2026-12-20', start_time: '19:00:00', end_time: '20:00:00', pitch_ids: ['p2'], pitches: 'Pitch 2' };

const COMBO: MoveSlot = { day: '2026-12-20', start_time: '19:00:00', end_time: '20:00:00', pitch_ids: ['p1', 'p2'], pitches: 'Pitch 1 + Pitch 2' };
const COMBINATIONS = [{ pitch_ids: ['p1', 'p2'], format: '7-a-side' }];

function formatSheet(change: FormatChange, booking = appBooking({ payment_mode: 'pay_all' })) {
  return (
    <MoveSheet
      visible
      onClose={jest.fn()}
      booking={booking}
      day="2026-12-20"
      today="2026-12-13"
      pitches={[PITCH_1, PITCH_2]}
      initial={{ day: '2026-12-20', start: '19:00', pitchIds: ['p1', 'p2'] }}
      check={jest.fn(async () => ({ data: { ok: true, reason: null, booking_id: 'b-app', from: FROM, to: COMBO, format_change: change } }))}
      move={jest.fn()}
      loadPhone={jest.fn(async () => null)}
      loadCombinations={jest.fn(async () => COMBINATIONS)}
      onMoved={jest.fn()}
    />
  );
}

describe.each(CASES)('%s, %s', (scheme, _label, slider, phone) => {
  it('changing format, worked example E: «Ο διοργανωτής θα χρεωθεί 41,80 €»', async () => {
    await show(formatSheet(EXAMPLE_E), scheme, slider, phone);
    await settle();
    expectGreek([
      'Μορφή',
      '5x5',
      '7x7',
      'Ο διοργανωτής θα χρεωθεί 41,80\u00a0€',
      'Διαφορά τιμής γηπέδου: 40,00\u00a0€',
      '4 άτομα ακόμα × 0,45\u00a0€',
      'Σύνολο πληρωμής: 106,30\u00a0€',
      'Το γήπεδο παίρνει: 99,30\u00a0€',
      'Η κράτηση μετακινείται μόλις πληρώσει ο διοργανωτής',
      'Ελεύθερο για μετακίνηση',
    ]);
  });

  it('changing format, worked example G: «Επιστροφή 40,00 € στον διοργανωτή»', async () => {
    const seven = appBooking({ payment_mode: 'pay_all', format: '7-a-side', capacity: 14, pitch_ids: ['p1', 'p2'] });
    await show(formatSheet(EXAMPLE_G, seven), scheme, slider, phone);
    await settle();
    expectGreek([
      'Επιστροφή 40,00\u00a0€ στον διοργανωτή',
      'Η χρέωση υπηρεσίας μένει ως έχει',
      'Σύνολο πληρωμής: 66,30\u00a0€',
      'Το γήπεδο παίρνει: 59,50\u00a0€',
    ]);
  });

  it('a booking waiting for the booker: «Αναμονή πληρωμής» with the deadline', async () => {
    await show(
      <MoveSection
        bookingId="b-app"
        canMove
        pitches={[PITCH_1, PITCH_2]}
        me={null}
        now={new Date('2026-12-13T16:00:00Z')}
        onMove={jest.fn()}
        wait={formatWait()}
        loadHistory={jest.fn(async () => ({ data: [] }))}
      />,
      scheme,
      slider,
      phone,
    );
    await settle();
    expectGreek(['Αναμονή πληρωμής', 'Πληρωμή έως 18:15', '41,80\u00a0€', '7x7', 'Κυρ 20 Δεκ, 19:00, Pitch 1 + Pitch 2']);
  });

  it('the cancellation policy: «Μέχρι την έναρξη», chosen and saved', async () => {
    await show(
      <VenueCancellationView
        state={{
          data: { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 12, refund_cutoff_choices: [0, 6, 12, 24], no_credit_refunds: true },
        }}
        onRetry={jest.fn()}
        onSave={jest.fn(async () => null)}
        now={new Date('2026-12-08T15:42:00Z')}
      />,
      scheme,
      slider,
      phone,
    );
    await fireEvent.press(screen.getByTestId('venue-cancellation-0'));
    await fireEvent.press(screen.getByTestId('venue-cancellation-save'));
    expectGreek(['Μέχρι την έναρξη', 'Χρέωση 0,50 € ανά άτομο έως την έναρξη', 'Αποθηκεύτηκε. Νέες κρατήσεις: επιστροφές έως την έναρξη.']);
  });

  it('the Move sheet: now → new, a refusal, and the call', async () => {
    await show(
      <MoveSheet
        visible
        onClose={jest.fn()}
        booking={appBooking()}
        day="2026-12-20"
        today="2026-12-13"
        pitches={[PITCH_1, PITCH_2]}
        initial={{ day: '2026-12-20', start: '19:00', pitchIds: ['p2'] }}
        check={jest.fn(async () => ({ data: { ok: false, reason: 'too_far_ahead' as const, booking_id: 'b-app', from: FROM, to: TO } }))}
        move={jest.fn()}
        loadPhone={jest.fn(async () => ({ name: 'Nikos Georgiou', phone: '+35799123456' }))}
        loadCombinations={jest.fn(async () => [])}
        onMoved={jest.fn()}
      />,
      scheme,
      slider,
      phone,
    );
    await settle();
    expectGreek([
      'Μετακίνηση κράτησης',
      'Ημέρα',
      'Ώρα',
      'Γήπεδο',
      'Τώρα',
      'Νέα',
      'Κυρ 20 Δεκ',
      '18:00–19:00',
      '19:00–20:00',
      'Πολύ μακριά για αυτή την κράτηση',
      'Κάλεσε τον διοργανωτή',
      'Αποθήκευση',
    ]);
  });

  it('a booking’s Move and its moves', async () => {
    const row: MoveHistoryRow = {
      id: 'm1',
      seq: 1,
      moved_by: 'owner',
      moved_at: '2026-12-13T08:00:00Z',
      from_day: '2026-12-20',
      from_start_time: '18:00:00',
      from_end_time: '19:00:00',
      from_pitch_ids: ['p1'],
      to_day: '2026-12-20',
      to_start_time: '19:00:00',
      to_end_time: '20:00:00',
      to_pitch_ids: ['p2'],
    };
    await show(
      <MoveSection
        bookingId="b1"
        canMove
        pitches={[PITCH_1, PITCH_2]}
        me={{ id: 'owner', name: 'Eleni Christou' }}
        now={new Date('2026-12-13T10:00:00Z')}
        onMove={jest.fn()}
        loadHistory={jest.fn(async () => ({ data: [row] }))}
      />,
      scheme,
      slider,
      phone,
    );
    await settle();
    expectGreek([
      'Μετακίνηση',
      'Μετακινήσεις',
      'Κυρ 20 Δεκ, 18:00, Pitch 1 → Κυρ 20 Δεκ, 19:00, Pitch 2',
      'Μετακίνηση από Eleni Christou, 10:00',
    ]);
    expect(screen.getByLabelText('Μετακίνηση αυτής της κράτησης')).toBeTruthy();
  });
});
