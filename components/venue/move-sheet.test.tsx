import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { MoveSheet, type MoveSheetProps } from '@/components/venue/move-sheet';
import type { FormatChange, MoveCheck, MoveSlot } from '@/lib/booking-move';
import { i18n } from '@/lib/i18n';
import { EXAMPLE_E, EXAMPLE_G } from '@/lib/venue-move.fixtures';
import { appBooking, PITCH_1, PITCH_2, walkIn } from '@/lib/venue-today.fixtures';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

// The Move sheet (spec 13, "Moving bookings, refunds until kickoff and phone
// numbers", section 3): opened by a drop on the day calendar (straight to
// old → new) or by Move on the booking (day, time and pitch pickers).
// «Κάλεσε τον διοργανωτή» with the booker's number from the server, and Save.
// The server checks every slot and makes the move; a refusal is its reason
// in words.

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../../tests/r4c/scale').windowDimensionsMock(),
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

const FROM: MoveSlot = { day: '2026-12-20', start_time: '18:00:00', end_time: '19:00:00', pitch_ids: ['p1'], pitches: 'Pitch 1' };
const TO: MoveSlot = { day: '2026-12-20', start_time: '19:00:00', end_time: '20:00:00', pitch_ids: ['p2'], pitches: 'Pitch 2' };

function answer(ok: boolean, reason: MoveCheck['reason'] = null, to: MoveSlot = TO, change: FormatChange | null = null) {
  return { data: { ok, reason, booking_id: 'b-app', from: FROM, to, format_change: change } };
}

const COMBO: MoveSlot = { day: '2026-12-20', start_time: '19:00:00', end_time: '20:00:00', pitch_ids: ['p1', 'p2'], pitches: 'Pitch 1 + Pitch 2' };
/** A 5 v 5 the booker paid for everyone (examples E and G). */
const PAID_ALL = appBooking({ payment_mode: 'pay_all', joined: 10, unpaid: 0, cash_to_tick: 0 });

function props(overrides: Partial<MoveSheetProps> = {}): MoveSheetProps {
  return {
    visible: true,
    onClose: jest.fn(),
    booking: appBooking(),
    day: '2026-12-20',
    today: '2026-12-13',
    pitches: [PITCH_1, PITCH_2],
    initial: { day: '2026-12-20', start: '19:00', pitchIds: ['p2'] },
    check: jest.fn(async () => answer(true)),
    move: jest.fn(async () => ({ data: { booking_id: 'b-app', move_id: 'm1', from: FROM, to: TO } })),
    loadPhone: jest.fn(async () => ({ name: 'Nikos Georgiou', phone: '+35799123456' })),
    loadCombinations: jest.fn(async () => [
      { pitch_ids: ['p1', 'p2'], format: '5-a-side' },
      { pitch_ids: ['p1', 'p2'], format: '7-a-side' },
    ]),
    onMoved: jest.fn(),
    ...overrides,
  };
}

async function settle() {
  for (let i = 0; i < 4; i += 1) await act(async () => {});
}

async function draw(p: MoveSheetProps = props()) {
  await render(<MoveSheet {...p} />);
  await settle();
  return p;
}

const save = () => screen.getByTestId('move-save');
const saveDisabled = () => save().props.accessibilityState?.disabled === true;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('MoveSheet from a drop', () => {
  it('asks the server about the slot, then shows now → new as facts', async () => {
    const p = await draw();
    expect(p.check).toHaveBeenCalledWith('b-app', '2026-12-20', '19:00', ['p2'], null);
    expect(screen.getByText('Move booking')).toBeTruthy();
    const from = screen.getByTestId('move-from');
    expect(within(from).getByText('Now')).toBeTruthy();
    expect(within(from).getByText('Sun 20 Dec')).toBeTruthy();
    expect(within(from).getByText('18:00–19:00')).toBeTruthy();
    expect(within(from).getByText('Pitch 1')).toBeTruthy();
    const to = screen.getByTestId('move-to');
    expect(within(to).getByText('New')).toBeTruthy();
    expect(within(to).getByText('19:00–20:00')).toBeTruthy();
    expect(within(to).getByText('Pitch 2')).toBeTruthy();
    expect(screen.getByText('Free to move here')).toBeTruthy();
    expect(saveDisabled()).toBe(false);
  });

  it('Save moves it with ids, the day and the time only, then tells the dashboard', async () => {
    const p = await draw();
    await fireEvent.press(save());
    expect(p.move).toHaveBeenCalledWith('b-app', '2026-12-20', '19:00', ['p2'], null);
    expect(p.onMoved).toHaveBeenCalled();
  });

  it('a refused slot shows the server’s reason and Save waits', async () => {
    await draw(props({ check: jest.fn(async () => answer(false, 'too_far_ahead')) }));
    expect(within(screen.getByTestId('move-reason')).getByText('Too far ahead for this booking')).toBeTruthy();
    expect(saveDisabled()).toBe(true);
  });

  it('refused on Save (someone took it meanwhile): the reason, and the sheet stays', async () => {
    const p = await draw(props({ move: jest.fn(async () => ({ reason: 'slot_taken' })) }));
    await fireEvent.press(save());
    expect(within(screen.getByTestId('move-reason')).getByText('That time is already booked')).toBeTruthy();
    expect(p.onMoved).not.toHaveBeenCalled();
    expect(p.onClose).not.toHaveBeenCalled();
  });

  // Retest 14 December (#530): the booker's card payment is only held.
  it('payment_not_taken_yet on the check: when the payment is taken, the server’s time as sent', async () => {
    const held = { data: { ...answer(false, 'payment_not_taken_yet').data, payment_taken_at: '18:15' } };
    await draw(props({ check: jest.fn(async () => held) }));
    expect(within(screen.getByTestId('move-reason')).getByText('The payment is taken at 18:15. Try again after that.')).toBeTruthy();
    expect(saveDisabled()).toBe(true);
  });

  it('payment_not_taken_yet on Save: the time from the refusal’s detail', async () => {
    const p = await draw(props({ move: jest.fn(async () => ({ reason: 'payment_not_taken_yet', detail: '18:15' })) }));
    await fireEvent.press(save());
    expect(within(screen.getByTestId('move-reason')).getByText('The payment is taken at 18:15. Try again after that.')).toBeTruthy();
    expect(p.onMoved).not.toHaveBeenCalled();
  });

  it.each(CASES)('payment_not_taken_yet in Greek, %s, %s: the sentence and its time are never cut', async (scheme, _label, slider, phoneScale) => {
    await i18n.changeLanguage('el');
    const held = { data: { ...answer(false, 'payment_not_taken_yet').data, payment_taken_at: '18:15' } };
    await show(<MoveSheet {...props({ check: jest.fn(async () => held) })} />, scheme, slider, phoneScale);
    await settle();
    expectNotCut('Η πληρωμή χρεώνεται στις 18:15. Δοκίμασε ξανά μετά.');
  });

  it('a failed check says so in one line', async () => {
    await draw(props({ check: jest.fn(async () => ({ reason: 'fetch failed' })) }));
    expect(within(screen.getByTestId('move-reason')).getByText('Couldn’t move it. Try again.')).toBeTruthy();
  });
});

describe('MoveSheet from the Move button', () => {
  const fromButton = (o: Partial<MoveSheetProps> = {}) => props({ initial: null, ...o });

  it('starts on the booking’s own slot, selected, and asks nothing until something changes', async () => {
    const p = await draw(fromButton());
    expect(screen.getByTestId('move-time-18:00').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByTestId('move-pitch-p1').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByTestId('move-day')).toHaveTextContent(/Sun 20 Dec/);
    expect(p.check).not.toHaveBeenCalled();
    expect(saveDisabled()).toBe(true);
  });

  it('picking a time and a pitch asks about that slot; the picked chips are filled', async () => {
    const p = await draw(fromButton());
    await fireEvent.press(screen.getByTestId('move-time-19:00'));
    await settle();
    expect(p.check).toHaveBeenLastCalledWith('b-app', '2026-12-20', '19:00', ['p1'], null);
    await fireEvent.press(screen.getByTestId('move-pitch-p2'));
    await settle();
    expect(p.check).toHaveBeenLastCalledWith('b-app', '2026-12-20', '19:00', ['p2'], null);
    expect(screen.getByTestId('move-time-19:00').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByTestId('move-pitch-p2').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByTestId('move-pitch-p1').props.accessibilityState?.selected).toBe(false);
    expect(saveDisabled()).toBe(false);
  });

  it('offers the venue’s combinations for the format', async () => {
    const p = await draw(fromButton());
    expect(p.loadCombinations).toHaveBeenCalled();
    expect(screen.getByTestId('move-pitch-p1+p2')).toHaveTextContent('Pitch 1 + Pitch 2');
  });

  it('another day from the day picker', async () => {
    const p = await draw(fromButton());
    await fireEvent.press(screen.getByTestId('move-day'));
    const picker = screen.getByTestId('move-day-picker');
    await act(async () => {
      picker.props.onChange({ type: 'set' }, new Date(2026, 11, 22, 12));
    });
    await settle();
    expect(p.check).toHaveBeenLastCalledWith('b-app', '2026-12-22', '18:00', ['p1'], null);
  });

  it('a walk-in moves the same way', async () => {
    const p = await draw(fromButton({ booking: walkIn() }));
    expect(screen.getByTestId('move-time-20:00').props.accessibilityState?.selected).toBe(true);
    await fireEvent.press(screen.getByTestId('move-time-21:00'));
    await settle();
    expect(p.check).toHaveBeenLastCalledWith('b-walk', '2026-12-20', '21:00', ['p2'], null);
  });
});

describe('MoveSheet: another format (spec 13 section 4)', () => {
  const fromButton = (o: Partial<MoveSheetProps> = {}) => props({ initial: null, booking: PAID_ALL, ...o });

  it('offers the venue’s formats; the booking’s own is filled and announced', async () => {
    await draw(fromButton());
    expect(screen.getByText('Format')).toBeTruthy();
    expect(screen.getByTestId('move-format-5-a-side').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByTestId('move-format-7-a-side').props.accessibilityState?.selected).toBe(false);
  });

  it('picking 7-a-side offers what takes it and asks the server with that format', async () => {
    const p = await draw(fromButton());
    await fireEvent.press(screen.getByTestId('move-format-7-a-side'));
    await settle();
    expect(screen.getByTestId('move-format-7-a-side').props.accessibilityState?.selected).toBe(true);
    expect(screen.queryByTestId('move-pitch-p1')).toBeNull();
    expect(screen.getByTestId('move-pitch-p2')).toBeTruthy();
    expect(screen.getByTestId('move-pitch-p1+p2')).toBeTruthy();
    // Pitch 1 doesn't take it: the first choice is picked.
    expect(screen.getByTestId('move-pitch-p2').props.accessibilityState?.selected).toBe(true);
    expect(p.check).toHaveBeenLastCalledWith('b-app', '2026-12-20', '18:00', ['p2'], '7-a-side');
    await fireEvent.press(screen.getByTestId('move-pitch-p1+p2'));
    await settle();
    expect(p.check).toHaveBeenLastCalledWith('b-app', '2026-12-20', '18:00', ['p1', 'p2'], '7-a-side');
  });

  it('back to its own format sends none: the server takes the pitches’ own', async () => {
    const p = await draw(fromButton());
    await fireEvent.press(screen.getByTestId('move-format-7-a-side'));
    await settle();
    await fireEvent.press(screen.getByTestId('move-format-5-a-side'));
    await settle();
    expect(p.check).toHaveBeenLastCalledWith('b-app', '2026-12-20', '18:00', ['p2'], null);
  });

  it('worked example E: the booker will be charged €41.80, as the server says', async () => {
    const check = jest.fn(async () => answer(true, null, COMBO, EXAMPLE_E));
    const p = await draw(fromButton({ check }));
    await fireEvent.press(screen.getByTestId('move-format-7-a-side'));
    await settle();
    const box = screen.getByTestId('move-format-change');
    expect(within(box).getByText('5-a-side')).toBeTruthy();
    expect(within(box).getByText('7-a-side')).toBeTruthy();
    expect(within(box).getByText('The booker will be charged €41.80')).toBeTruthy();
    expect(within(box).getByText('Pitch price difference: €40.00')).toBeTruthy();
    expect(within(box).getByText('4 more people × €0.45')).toBeTruthy();
    expect(within(box).getByText('Paid in total: €106.30')).toBeTruthy();
    expect(within(box).getByText('Venue gets: €99.30')).toBeTruthy();
    expect(within(box).getByText('The booking moves once the booker pays')).toBeTruthy();
    await fireEvent.press(save());
    expect(p.move).toHaveBeenCalledWith('b-app', '2026-12-20', '18:00', ['p2'], '7-a-side');
  });

  it('worked example G: €40.00 back to the booker, the fee stays', async () => {
    const seven = appBooking({ payment_mode: 'pay_all', format: '7-a-side', capacity: 14, pitch_ids: ['p1', 'p2'] });
    const check = jest.fn(async () => answer(true, null, TO, EXAMPLE_G));
    await draw(fromButton({ booking: seven, check }));
    await fireEvent.press(screen.getByTestId('move-format-5-a-side'));
    await settle();
    const box = screen.getByTestId('move-format-change');
    expect(within(box).getByText('€40.00 back to the booker')).toBeTruthy();
    expect(within(box).getByText('The service fee stays as paid')).toBeTruthy();
    expect(within(box).getByText('Venue gets: €59.50')).toBeTruthy();
    expect(within(box).queryByText('The booking moves once the booker pays')).toBeNull();
  });

  it('shows only the server’s numbers: nothing is worked out in the app', async () => {
    const odd = { ...EXAMPLE_E, charge_cents: 1234, total_paid_cents: 1, venue_gets_cents: 2 };
    await draw(fromButton({ check: jest.fn(async () => answer(true, null, COMBO, odd)) }));
    await fireEvent.press(screen.getByTestId('move-format-7-a-side'));
    await settle();
    expect(screen.getByText('The booker will be charged €12.34')).toBeTruthy();
    expect(screen.getByText('Paid in total: €0.01')).toBeTruthy();
    expect(screen.getByText('Venue gets: €0.02')).toBeTruthy();
  });

  it('a bigger format waits for the booker: the dashboard gets awaiting_payment', async () => {
    const result = { booking_id: 'b-app', move_id: 'fm1', status: 'awaiting_payment' as const, pay_by: '2026-12-13T16:15:00Z', from: FROM, to: COMBO, format_change: EXAMPLE_E };
    const p = await draw(fromButton({ check: jest.fn(async () => answer(true, null, COMBO, EXAMPLE_E)), move: jest.fn(async () => ({ data: result })) }));
    await fireEvent.press(screen.getByTestId('move-format-7-a-side'));
    await settle();
    await fireEvent.press(save());
    expect(p.onMoved).toHaveBeenCalledWith(result);
  });

  it('a refusal shows its reason and no amounts', async () => {
    await draw(fromButton({ check: jest.fn(async () => answer(false, 'remove_players_first', TO, EXAMPLE_G)) }));
    await fireEvent.press(screen.getByTestId('move-format-7-a-side'));
    await settle();
    expect(within(screen.getByTestId('move-reason')).getByText('The booker must remove players first')).toBeTruthy();
    expect(screen.queryByTestId('move-format-change')).toBeNull();
    expect(saveDisabled()).toBe(true);
  });

  it('worked example H: a 5 v 5 where each player pays can’t become a 7 v 7', async () => {
    await i18n.changeLanguage('el');
    const each = appBooking({ payment_mode: 'each_pays_own_spot' });
    const p = await draw(fromButton({ booking: each, check: jest.fn(async () => answer(false, 'same_format_only', COMBO)) }));
    await fireEvent.press(screen.getByTestId('move-format-7-a-side'));
    await settle();
    expect(p.check).toHaveBeenLastCalledWith('b-app', '2026-12-20', '18:00', ['p2'], '7-a-side');
    expect(
      within(screen.getByTestId('move-reason')).getByText('Αυτή η κράτηση μπορεί να μετακινηθεί μόνο στην ίδια μορφή'),
    ).toBeTruthy();
    expect(saveDisabled()).toBe(true);
  });

  it('a drop on a pitch of another format: the server picks it, and its chip is filled', async () => {
    const fivesOnly = { ...PITCH_2, formats: ['7-a-side'] };
    const check = jest.fn(async () => answer(true, null, TO, EXAMPLE_E));
    const p = await draw(props({ booking: PAID_ALL, pitches: [PITCH_1, fivesOnly], check }));
    expect(p.check).toHaveBeenCalledWith('b-app', '2026-12-20', '19:00', ['p2'], null);
    expect(screen.getByTestId('move-format-7-a-side').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByText('The booker will be charged €41.80')).toBeTruthy();
    await fireEvent.press(save());
    expect(p.move).toHaveBeenCalledWith('b-app', '2026-12-20', '19:00', ['p2'], null);
  });

  it('in Greek, as the step words it', async () => {
    await i18n.changeLanguage('el');
    await draw(fromButton({ check: jest.fn(async () => answer(true, null, COMBO, EXAMPLE_E)) }));
    expect(screen.getByText('Μορφή')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('move-format-7-a-side'));
    await settle();
    expect(screen.getByText('Ο διοργανωτής θα χρεωθεί 41,80\u00a0€')).toBeTruthy();
    expect(screen.getByText('4 άτομα ακόμα × 0,45\u00a0€')).toBeTruthy();
    expect(screen.getByText('Η κράτηση μετακινείται μόλις πληρώσει ο διοργανωτής')).toBeTruthy();
  });
});

// Android retest, 14 December (B6, b6-move-sheet-*-200): at 200% «Τώρα/Νέα»
// sat below the fold, behind the pinned «Αποθήκευση». Now → new and the
// server's answer come first, above the pickers; Νέα keeps its place while
// it is checked. B6/B7: the «Ώρα» row started at 07:00 and never showed
// the chosen time.
describe('MoveSheet: what you save comes first (retest 14 December)', () => {
  const fromButton = (o: Partial<MoveSheetProps> = {}) => props({ initial: null, ...o });
  const { layoutEvent } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');

  /** Where each testID first shows in the rendered tree, top to bottom. */
  function order(...ids: string[]) {
    const json = JSON.stringify(screen.toJSON());
    return ids.map((id) => json.indexOf(`"testID":"${id}"`));
  }

  it('Τώρα, Νέα and the answer sit above the day, time and pitch pickers', async () => {
    await draw();
    const [from, to, reason, day, pitch] = order('move-from', 'move-to', 'move-reason-slot', 'move-day', 'move-pitch-p1');
    expect(from).toBeGreaterThanOrEqual(0);
    expect(from).toBeLessThan(to);
    expect(to).toBeLessThan(reason);
    expect(reason).toBeLessThan(day);
    expect(day).toBeLessThan(pitch);
  });

  it('from the Move button, Τώρα and Νέα show at once: the booking’s own slot, nothing asked', async () => {
    const p = await draw(fromButton());
    const from = screen.getByTestId('move-from');
    expect(within(from).getByText('Sun 20 Dec')).toBeTruthy();
    expect(within(from).getByText('18:00–19:00')).toBeTruthy();
    expect(within(from).getByText('Pitch 1')).toBeTruthy();
    const to = screen.getByTestId('move-to');
    expect(within(to).getByText('18:00–19:00')).toBeTruthy();
    expect(within(to).getByText('Pitch 1')).toBeTruthy();
    expect(p.check).not.toHaveBeenCalled();
  });

  it('while the server is asked, Νέα shows the picked slot; then the server’s', async () => {
    let reply: (value: ReturnType<typeof answer>) => void = () => {};
    const check = jest.fn(() => new Promise<ReturnType<typeof answer>>((resolve) => (reply = resolve)));
    await draw(fromButton({ check }));
    await fireEvent.press(screen.getByTestId('move-time-19:00'));
    await fireEvent.press(screen.getByTestId('move-pitch-p2'));
    await settle();
    const to = () => screen.getByTestId('move-to');
    expect(within(to()).getByText('19:00')).toBeTruthy();
    expect(within(to()).getByText('Pitch 2')).toBeTruthy();
    await act(async () => reply(answer(true)));
    await settle();
    expect(within(to()).getByText('19:00–20:00')).toBeTruthy();
  });

  // Bug hunt 15 December (venue 4): after picking 16:00, «Νέα» and «Αυτή η
  // ώρα είναι ήδη κλεισμένη» stayed on 16:30 until the server answered.
  it('a new pick shows in Νέα at once, with Checking…, and the last pick’s refusal goes', async () => {
    const replies: ((value: ReturnType<typeof answer>) => void)[] = [];
    const check = jest.fn(() => new Promise<ReturnType<typeof answer>>((resolve) => replies.push(resolve)));
    await draw(fromButton({ check }));
    await fireEvent.press(screen.getByTestId('move-time-16:30'));
    await act(async () => replies[0](answer(false, 'slot_taken', { ...TO, start_time: '16:30:00', end_time: '17:30:00' })));
    await settle();
    expect(screen.getByTestId('move-reason')).toHaveTextContent('That time is already booked');
    // Pick 16:00: the server hasn't answered yet.
    await fireEvent.press(screen.getByTestId('move-time-16:00'));
    const to = screen.getByTestId('move-to');
    expect(within(to).getByText('16:00')).toBeTruthy();
    expect(within(to).queryByText('16:30–17:30')).toBeNull();
    expect(screen.queryByTestId('move-reason')).toBeNull();
    expect(within(screen.getByTestId('move-reason-slot')).getByText('Checking…')).toBeTruthy();
    expect(saveDisabled()).toBe(true);
    // Back to 16:30: its answer is known, and shows again without asking.
    await fireEvent.press(screen.getByTestId('move-time-16:30'));
    await settle();
    expect(screen.getByTestId('move-reason')).toHaveTextContent('That time is already booked');
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('the answer’s slot holds one line, so no gap opens above Day', async () => {
    const { typeSpec } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    await draw(fromButton());
    expect(screen.getByTestId('move-reason-slot')).toHaveStyle({ minHeight: typeSpec.body.line });
  });

  it('Νέα keeps at least Τώρα’s height, so nothing under it moves when the answer comes', async () => {
    await draw(fromButton());
    await act(async () => {
      fireEvent(screen.getByTestId('move-from'), 'layout', layoutEvent(320, 132));
    });
    expect(screen.getByTestId('move-to')).toHaveStyle({ minHeight: 132 });
  });

  describe('the time row shows the chosen time', () => {
    const { ScrollView } = jest.requireActual<typeof import('react-native')>('react-native');
    const scrollTo = (ScrollView.prototype as unknown as { scrollTo: jest.Mock }).scrollTo;
    const CHIP = 80;
    const GAP = 8;

    /** Lays the row out 300 wide, each chip 80 wide with an 8 gap. */
    async function layOut() {
      await act(async () => {
        fireEvent(screen.getByTestId('move-times'), 'layout', layoutEvent(300, 44));
      });
      const slots = screen.getAllByTestId(/^move-time-slot-/);
      await act(async () => {
        slots.forEach((slot, i) =>
          fireEvent(slot, 'layout', { nativeEvent: { layout: { x: i * (CHIP + GAP), y: 0, width: CHIP, height: 44 } } }),
        );
      });
    }

    beforeEach(() => scrollTo.mockClear());

    it('opens on 18:00 in view, not on 07:00', async () => {
      await draw(fromButton());
      await layOut();
      // 18:00 is the 23rd half hour from 07:00: at 22 × 88 = 1936.
      expect(scrollTo).toHaveBeenLastCalledWith({ x: 1936 - 16, animated: false });
    });

    it('tapping a time already in view scrolls nothing', async () => {
      await draw(fromButton());
      await layOut();
      scrollTo.mockClear();
      await fireEvent.press(screen.getByTestId('move-time-18:30'));
      await settle();
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('a drop on 21:00 opens on 21:00', async () => {
      await draw(props({ initial: { day: '2026-12-20', start: '21:00', pitchIds: ['p2'] } }));
      await layOut();
      expect(scrollTo).toHaveBeenLastCalledWith({ x: 28 * 88 - 16, animated: false });
    });
  });
});

describe('Call the booker', () => {
  it('calls the number the server gave, read when the sheet opens', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const p = await draw();
    expect(p.loadPhone).toHaveBeenCalledTimes(1);
    const call = screen.getByTestId('move-call-booker');
    expect(call).toHaveTextContent('Call the booker');
    expect(call.props.accessibilityLabel).toBe('Call Nikos Georgiou');
    await fireEvent.press(call);
    expect(open).toHaveBeenCalledWith('tel:+35799123456');
  });

  it('no button without a number', async () => {
    await draw(props({ loadPhone: jest.fn(async () => null) }));
    expect(screen.queryByTestId('move-call-booker')).toBeNull();
  });
});

describe('MoveSheet in Greek', () => {
  it('the words, the reasons and the call button', async () => {
    await i18n.changeLanguage('el');
    await draw(props({ check: jest.fn(async () => answer(false, 'same_format_only')) }));
    expect(screen.getByText('Μετακίνηση κράτησης')).toBeTruthy();
    expect(screen.getByText('Τώρα')).toBeTruthy();
    expect(screen.getByText('Νέα')).toBeTruthy();
    expect(screen.getAllByText('Κυρ 20 Δεκ')).toHaveLength(2);
    expect(screen.getByText('Αυτή η κράτηση μπορεί να μετακινηθεί μόνο στην ίδια μορφή')).toBeTruthy();
    expect(screen.getByText('Κάλεσε τον διοργανωτή')).toBeTruthy();
    expect(screen.getByText('Αποθήκευση')).toBeTruthy();
  });
});

describe.each(CASES)('MoveSheet %s, %s', (scheme, _label, slider, phone) => {
  it.each(['en', 'el'] as const)('%s: times, days and pitches are never cut', async (lang) => {
    await i18n.changeLanguage(lang);
    await show(<MoveSheet {...props()} />, scheme, slider, phone);
    await settle();
    for (const text of ['18:00–19:00', '19:00–20:00', 'Pitch 1', 'Pitch 2']) expectNotCut(text);
    expectNotCut(lang === 'el' ? 'Κάλεσε τον διοργανωτή' : 'Call the booker');
    expect(screen.getByTestId('move-reason-slot')).toBeTruthy();
  });

  it.each(['en', 'el'] as const)('%s: a format change’s amounts are never cut', async (lang) => {
    await i18n.changeLanguage(lang);
    const check = jest.fn(async () => answer(true, null, COMBO, EXAMPLE_E));
    await show(<MoveSheet {...props({ booking: PAID_ALL, check })} />, scheme, slider, phone);
    await settle();
    const el = lang === 'el';
    for (const text of [
      el ? 'Ο διοργανωτής θα χρεωθεί 41,80\u00a0€' : 'The booker will be charged €41.80',
      el ? 'Σύνολο πληρωμής: 106,30\u00a0€' : 'Paid in total: €106.30',
      el ? 'Το γήπεδο παίρνει: 99,30\u00a0€' : 'Venue gets: €99.30',
      el ? '7x7' : '7-a-side',
    ]) {
      expectNotCut(text);
    }
  });
});
