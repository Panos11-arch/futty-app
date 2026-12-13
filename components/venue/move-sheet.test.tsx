import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { MoveSheet, type MoveSheetProps } from '@/components/venue/move-sheet';
import type { MoveCheck, MoveSlot } from '@/lib/booking-move';
import { i18n } from '@/lib/i18n';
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

function answer(ok: boolean, reason: MoveCheck['reason'] = null, to: MoveSlot = TO) {
  return { data: { ok, reason, booking_id: 'b-app', from: FROM, to } };
}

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
    loadCombinations: jest.fn(async () => [{ pitch_ids: ['p1', 'p2'] }]),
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
    expect(p.check).toHaveBeenCalledWith('b-app', '2026-12-20', '19:00', ['p2']);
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
    expect(p.move).toHaveBeenCalledWith('b-app', '2026-12-20', '19:00', ['p2']);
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
    expect(p.check).toHaveBeenLastCalledWith('b-app', '2026-12-20', '19:00', ['p1']);
    await fireEvent.press(screen.getByTestId('move-pitch-p2'));
    await settle();
    expect(p.check).toHaveBeenLastCalledWith('b-app', '2026-12-20', '19:00', ['p2']);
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
    expect(p.check).toHaveBeenLastCalledWith('b-app', '2026-12-22', '18:00', ['p1']);
  });

  it('a walk-in moves the same way', async () => {
    const p = await draw(fromButton({ booking: walkIn() }));
    expect(screen.getByTestId('move-time-20:00').props.accessibilityState?.selected).toBe(true);
    await fireEvent.press(screen.getByTestId('move-time-21:00'));
    await settle();
    expect(p.check).toHaveBeenLastCalledWith('b-walk', '2026-12-20', '21:00', ['p2']);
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
});
