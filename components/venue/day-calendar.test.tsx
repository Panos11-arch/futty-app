import 'react-native-gesture-handler/jestSetup';

import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { StyleSheet } from 'react-native';

import { DayCalendar } from '@/components/venue/day-calendar';
import { paletteFor } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import { formatWait } from '@/lib/venue-move.fixtures';
import { appBooking, dayBoard, phoneBooking, PITCH_1, PITCH_2, walkIn } from '@/lib/venue-today.fixtures';

// The day calendar per pitch (spec 05 section 12, item 1; spec 15 "Venue
// dashboard"): every booking, walk-in, block and condition flag, by pitch
// and half hour. Tapping a booking opens it; tapping a free slot adds a
// walk-in there.

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
let mockFontScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 390, height: 844, scale: 3, fontScale: mockFontScale }),
}));
beforeEach(() => {
  mockFontScale = 1;
});
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

/** The board's day (16 November) is tomorrow unless a test says otherwise. */
async function draw(board = dayBoard(), clock = { today: '2026-11-15', now: '12:00' }) {
  const onOpenBooking = jest.fn();
  const onAddAt = jest.fn();
  const onFlagAt = jest.fn();
  const onBlockAt = jest.fn();
  await render(
    <DayCalendar
      board={board}
      clock={clock}
      onOpenBooking={onOpenBooking}
      onAddAt={onAddAt}
      onFlagAt={onFlagAt}
      onBlockAt={onBlockAt}
    />,
  );
  return { onOpenBooking, onAddAt, onFlagAt, onBlockAt };
}

describe('DayCalendar', () => {
  it('shows each pitch as a column', async () => {
    await draw();
    expect(screen.getByText('Pitch 1')).toBeTruthy();
    expect(screen.getByText('Pitch 2')).toBeTruthy();
  });

  it('labels walk-ins and phone bookings, with the amounts the server sent', async () => {
    await draw(dayBoard({ bookings: [appBooking(), walkIn(), phoneBooking()] }));
    // The kind is the block's colour (and the legend), and still read out.
    const walk = screen.getByTestId('booking-b-walk');
    expect(walk.props.accessibilityLabel).toMatch(/^Walk-in, Andreas/);
    expect(walk).toHaveTextContent(/Andreas/);
    // A block's format is the short «5x5» in English too (the sheet keeps «5-a-side»),
    // where the phone measures that it fits on one line.
    await measure(walk, () => 1);
    expect(within(walk).getByTestId('block-line-detail')).toHaveTextContent('20:00–21:00 · 5x5');
    expect(walk).toHaveTextContent(/Paid cash · €45\.50/);
    const phone = screen.getByTestId('booking-b-phone');
    expect(phone.props.accessibilityLabel).toMatch(/^Phone, Maria/);
    expect(phone).toHaveTextContent(/Not paid · €50\.00/);
    const app = screen.getByTestId('booking-b-app');
    expect(app.props.accessibilityLabel).toMatch(/^App, Nikos Georgiou/);
    expect(app).toHaveTextContent(/7 of 10 in · 1 unpaid · 2 cash to tick/);
  });

  it('opens a booking in one tap', async () => {
    const { onOpenBooking } = await draw();
    fireEvent.press(screen.getByTestId('booking-b-walk'));
    expect(onOpenBooking).toHaveBeenCalledWith(walkIn());
  });

  it('adds a walk-in at a free slot in one tap', async () => {
    const { onAddAt } = await draw();
    fireEvent.press(screen.getByTestId('cell-p1-19:30'));
    expect(onAddAt).toHaveBeenCalledWith(PITCH_1, '19:30');
  });

  it('shows a blocked slot as blocked; tapping it offers to remove that block, not a new block or a walk-in', async () => {
    const block = { id: 'blk1', pitch_id: 'p2', starts_at: '09:00:00', ends_at: '10:00:00', reason: null };
    const { onAddAt, onFlagAt, onBlockAt } = await draw(dayBoard({ blocks: [block] }));
    const cell = screen.getByTestId('cell-p2-09:00');
    expect(cell).toHaveTextContent('Blocked');
    expect(cell.props.accessibilityLabel).toBe('Pitch 2, 09:00, blocked. Remove the block');
    await fireEvent.press(cell);
    expect(onBlockAt).toHaveBeenCalledWith(block);
    expect(onFlagAt).not.toHaveBeenCalled();
    expect(onAddAt).not.toHaveBeenCalled();
    expect(screen.getByTestId('cell-p1-09:00')).not.toHaveTextContent('Blocked');
  });

  it('shows a flagged slot and a flagged booking as such; tapping the slot opens Flag for that pitch and time', async () => {
    const flag = { id: 'f1', pitch_id: null, starts_at: '18:00:00', ends_at: '20:00:00', note: null };
    const { onAddAt, onFlagAt } = await draw(dayBoard({ flags: [flag] }));
    const cell = screen.getByTestId('cell-p2-18:00');
    expect(cell).toHaveTextContent('Flagged');
    expect(cell.props.accessibilityLabel).toBe(
      'Pitch 2, 18:00, free, conditions may be unsuitable. Block or flag this slot, or add a walk-in',
    );
    await fireEvent.press(cell);
    expect(onFlagAt).toHaveBeenCalledWith(PITCH_2, '18:00');
    expect(onAddAt).not.toHaveBeenCalled();
    expect(screen.getByTestId('booking-b-app')).toHaveTextContent(/Conditions may be unsuitable/);
    expect(screen.getByTestId('booking-b-walk')).not.toHaveTextContent(/Conditions may be unsuitable/);
  });

  it('a flag on one slot only marks the bookings under it', async () => {
    const flag = { id: 'f1', pitch_id: 'p1', starts_at: '18:00:00', ends_at: '18:30:00', note: null };
    const later = appBooking({ id: 'b-later', start_time: '19:00:00', end_time: '20:00:00' });
    await draw(dayBoard({ flags: [flag], bookings: [appBooking(), later, walkIn({ start_time: '18:00:00', end_time: '19:00:00' })] }));
    expect(screen.getByTestId('booking-b-app')).toHaveTextContent(/Conditions may be unsuitable/);
    expect(screen.getByTestId('booking-b-later')).not.toHaveTextContent(/Conditions may be unsuitable/);
    // Same time, other pitch.
    expect(screen.getByTestId('booking-b-walk')).not.toHaveTextContent(/Conditions may be unsuitable/);
    expect(screen.getByTestId('cell-p2-18:00')).not.toHaveTextContent('Flagged');
    expect(screen.getByTestId('cell-p1-19:00')).not.toHaveTextContent('Flagged');
  });

  it('a closed pitch takes no walk-in', async () => {
    const { onAddAt } = await draw(dayBoard({ pitches: [PITCH_1, { ...PITCH_2, is_open: false }] }));
    expect(screen.getByText('Closed')).toBeTruthy();
    fireEvent.press(screen.getByTestId('cell-p2-09:00'));
    expect(onAddAt).not.toHaveBeenCalled();
  });

  it('never offers a start time that cannot end by midnight: 23:30 takes no walk-in, 23:00 does', async () => {
    const { onAddAt } = await draw(dayBoard({ bookings: [] }));
    const last = screen.getByTestId('cell-p1-23:30');
    expect(last.props.accessibilityLabel).toBe('Pitch 1, 23:30, too late to start a game');
    fireEvent.press(last);
    expect(onAddAt).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId('cell-p1-23:00'));
    expect(onAddAt).toHaveBeenCalledWith(PITCH_1, '23:00');
  });

  it('past slots today take no tap, in Cyprus time; a half hour still running does', async () => {
    const block = { id: 'blk1', pitch_id: 'p2', starts_at: '09:00:00', ends_at: '10:00:00', reason: null };
    const flag = { id: 'f1', pitch_id: 'p2', starts_at: '17:00:00', ends_at: '17:30:00', note: null };
    const { onAddAt, onFlagAt, onBlockAt } = await draw(dayBoard({ blocks: [block], flags: [flag] }), {
      today: '2026-11-16',
      now: '18:10',
    });
    const past = screen.getByTestId('cell-p1-17:30');
    expect(past.props.accessibilityLabel).toBe('Pitch 1, 17:30, past');
    fireEvent.press(past);
    fireEvent.press(screen.getByTestId('cell-p2-09:00'));
    fireEvent.press(screen.getByTestId('cell-p2-17:00'));
    expect(onAddAt).not.toHaveBeenCalled();
    expect(onBlockAt).not.toHaveBeenCalled();
    expect(onFlagAt).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId('cell-p2-18:00'));
    expect(onAddAt).toHaveBeenCalledWith(PITCH_2, '18:00');
  });

  it('every slot of an earlier day is past', async () => {
    const { onAddAt } = await draw(dayBoard({ bookings: [] }), { today: '2026-11-17', now: '06:00' });
    fireEvent.press(screen.getByTestId('cell-p1-23:00'));
    expect(onAddAt).not.toHaveBeenCalled();
  });

  it('a booking that starts before 07:00 is drawn from 07:00 with an earlier-start note', async () => {
    await draw(dayBoard({ bookings: [appBooking({ id: 'b-early', start_time: '06:00:00', end_time: '08:00:00' })] }));
    const early = screen.getByTestId('booking-b-early');
    expect(early).toHaveTextContent(/Earlier start · 06:00–08:00/);
    expect(early).toHaveTextContent(/Earlier start/);
  });

  it('rows grow with large text instead of clipping', async () => {
    await draw();
    expect(screen.getByTestId('cell-p1-19:30')).toHaveStyle({ height: 44 });
    mockFontScale = 2;
    await draw();
    expect(screen.getAllByTestId('cell-p1-19:30').at(-1)).toHaveStyle({ height: 88 });
  });

  it('R5b: rows grow with the app\'s text slider too, not only the phone\'s size', async () => {
    const { withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    await render(
      withTheme(
        <DayCalendar board={dayBoard()} clock={{ today: '2026-11-15', now: '12:00' }} onOpenBooking={jest.fn()} onAddAt={jest.fn()} onFlagAt={jest.fn()} onBlockAt={jest.fn()} />,
        { textScale: 2 },
      ),
    );
    expect(screen.getByTestId('cell-p1-19:30')).toHaveStyle({ height: 88 });
  });

  it('R5b: a long pitch name wraps whole in its header', async () => {
    const long = 'E2E Pitch iOS Indoor Number Two';
    await draw(dayBoard({ pitches: [{ ...PITCH_1, name: long }] }));
    expect(screen.getByText(long).props.numberOfLines).toBeUndefined();
  });

  it('R5b: booked, blocked and flagged slots each have their own look from the tokens', async () => {
    const { lightPalette, radius } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    const block = { id: 'blk1', pitch_id: 'p2', starts_at: '09:00:00', ends_at: '10:00:00', reason: null };
    await draw(dayBoard({ bookings: [appBooking()], blocks: [block] }));
    expect(flatStyle(screen.getByTestId('booking-b-app'))).toMatchObject({ backgroundColor: lightPalette.greenSoft, borderRadius: radius.card });
    expect(flatStyle(screen.getByTestId('cell-p2-09:00')).backgroundColor).toBe(lightPalette.dangerLight);
  });

  it.each([
    ['light', 'lightPalette'],
    ['dark', 'darkPalette'],
  ] as const)('retest 14 December: each kind has its soft role colour (%s), with a legend of three chips', async (appearance, name) => {
    const palette = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme')[name];
    const { withTheme, flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    await render(
      withTheme(
        <DayCalendar
          board={dayBoard({ bookings: [appBooking(), walkIn(), phoneBooking()] })}
          clock={{ today: '2026-11-15', now: '12:00' }}
          onOpenBooking={jest.fn()}
          onAddAt={jest.fn()}
          onFlagAt={jest.fn()}
          onBlockAt={jest.fn()}
        />,
        { appearance },
      ),
    );
    expect(flatStyle(screen.getByTestId('booking-b-app')).backgroundColor).toBe(palette.greenSoft);
    expect(flatStyle(screen.getByTestId('booking-b-walk')).backgroundColor).toBe(palette.warningLight);
    expect(flatStyle(screen.getByTestId('booking-b-phone')).backgroundColor).toBe(palette.infoLight);
    const legend = screen.getByTestId('calendar-legend');
    expect(within(legend).getByText('App')).toBeTruthy();
    expect(within(legend).getByText('Walk-in')).toBeTruthy();
    expect(within(legend).getByText('Phone')).toBeTruthy();
    expect(flatStyle(screen.getByTestId('legend-walk_in')).backgroundColor).toBe(palette.warningLight);
  });

  it('name and status are one line with an ellipsis; line 2 starts with the time and is never cut', async () => {
    await draw(dayBoard({ bookings: [appBooking({ start_time: '11:30:00', end_time: '12:30:00' })] }));
    const block = screen.getByTestId('booking-b-app');
    for (const text of ['Nikos Georgiou', '7 of 10 in · 1 unpaid · 2 cash to tick']) {
      expect(within(block).getByText(text).props.numberOfLines).toBe(1);
    }
    const detail = within(block).getByTestId('block-line-detail');
    expect(detail).toHaveTextContent(/^11:30–12:30/);
    expect(detail.props.numberOfLines).toBeUndefined();
  });

  it('a phone that wraps line 2 onto two lines makes the block plan again: no line cut in half', async () => {
    await draw(dayBoard({ bookings: [appBooking({ start_time: '11:30:00', end_time: '12:00:00' })] }));
    // Half an hour at 100%: the name only (32 points inside).
    expect(within(screen.getByTestId('booking-b-app')).queryByTestId('block-line-detail')).toBeNull();
    mockFontScale = 2;
    await draw(dayBoard({ bookings: [appBooking({ start_time: '11:30:00', end_time: '12:00:00' })] }));
    const block = screen.getAllByTestId('booking-b-app').at(-1)!;
    // At 200% the name and line 2 fit (76 inside: 40 + 36).
    expect(within(block).getByTestId('block-line-detail')).toBeTruthy();
    // The phone wraps every way of writing line 2 onto two lines.
    await measure(block, () => 2);
    // Two lines of line 2 don't fit: it goes, the name stays.
    expect(within(block).queryByTestId('block-line-detail')).toBeNull();
    expect(block).toHaveTextContent('Nikos Georgiou');
  });

  /** The phone lays out the hidden copies of line 2 (beside the block, never
   *  read out): `lines(text)` lines each. */
  async function measure(_block: unknown, lines: (text: string) => number) {
    for (const copy of screen.getAllByTestId(/^line-measure-\d/, { includeHiddenElements: true })) {
      const text = String(copy.props.children);
      await act(async () => {
        fireEvent(copy, 'textLayout', { nativeEvent: { lines: Array.from({ length: lines(text) }, () => ({})) } });
      });
    }
  }

  // Bug hunt 15 December (venue 1): on Android «13:30–14:30 · 5x5» wrapped
  // onto two lines at 100%, the status line was cut, and «2 γήπεδα» never
  // showed. The phone measures each way of writing line 2 first (hidden
  // copies); line 2 is the longest that takes one line.
  it('line 2 is the longest way that fits on one line, as the phone measures it', async () => {
    const two = appBooking({ start_time: '19:30:00', end_time: '21:30:00', pitch_ids: ['p1', 'p2'] });
    await draw(dayBoard({ bookings: [two] }));
    const block = screen.getAllByTestId('booking-b-app')[0];
    // Everything fits on one line on this phone: «2 pitches» shows.
    await measure(block, () => 1);
    expect(within(block).getByTestId('block-line-detail')).toHaveTextContent('19:30–21:30 · 5x5 · 2 pitches');
  });

  it('when the format would wrap, the format goes before the time wraps, and the status line stays whole', async () => {
    await draw(dayBoard({ bookings: [appBooking({ start_time: '13:30:00', end_time: '14:30:00' })] }));
    const block = screen.getByTestId('booking-b-app');
    await measure(block, (text) => (text.includes('·') ? 2 : 1));
    const detail = within(block).getByTestId('block-line-detail');
    expect(detail).toHaveTextContent('13:30–14:30');
    expect(detail).not.toHaveTextContent(/5x5/);
    expect(within(block).getByTestId('block-line-status')).toHaveTextContent('7 of 10 in · 1 unpaid · 2 cash to tick');
  });

  it('the hidden copies take no touch and are never read out; line 2 shows once measured', async () => {
    await draw(dayBoard({ bookings: [appBooking({ start_time: '13:30:00', end_time: '14:30:00' })] }));
    const block = screen.getByTestId('booking-b-app');
    const copies = screen.getAllByTestId(/^line-measure-\d/, { includeHiddenElements: true });
    expect(copies.map((c) => String(c.props.children))).toEqual(['13:30–14:30', '13:30–14:30 · 5x5']);
    // Not part of the block: not in its text, never read out, never touched.
    expect(within(block).queryAllByTestId(/^line-measure/, { includeHiddenElements: true })).toEqual([]);
    const box = screen.getByTestId('line-measure', { includeHiddenElements: true });
    expect(StyleSheet.flatten(box.props.style)).toMatchObject({ position: 'absolute', opacity: 0, top: StyleSheet.flatten(block.props.style).top });
    expect(box.props.accessibilityElementsHidden).toBe(true);
    expect(box.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(box.props.pointerEvents).toBe('none');
    // Until the phone has measured, line 2 holds its place unseen, so it never jumps.
    expect(StyleSheet.flatten(within(block).getByTestId('block-line-detail').props.style).opacity).toBe(0);
    await measure(block, () => 1);
    expect(StyleSheet.flatten(within(block).getByTestId('block-line-detail').props.style).opacity).toBeUndefined();
  });

  it('a half-hour block keeps the name only, never half a line', async () => {
    await draw(dayBoard({ bookings: [walkIn({ start_time: '20:00:00', end_time: '20:30:00' })] }));
    const block = screen.getByTestId('booking-b-walk');
    expect(block).toHaveTextContent('Andreas');
    expect(block).not.toHaveTextContent(/20:00/);
  });

  it('says when no pitches are set up', async () => {
    await draw(dayBoard({ pitches: [], bookings: [] }));
    expect(screen.getByText('No pitches are set up for this venue yet.')).toBeTruthy();
  });
});

// Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
// section 3: long-press a booking, drag it to another half hour or pitch.
// While dragging, the server is asked about the slot under the finger and
// it shows as free or not, with the reason; dropping opens the Move sheet.
// Rows are 44 points and columns 148 at 100%.
describe('DayCalendar: drag to move', () => {
  const FREE = { status: 'ok' as const, check: {} as never };
  const TAKEN = { status: 'refused' as const, reason: 'That time is already booked', check: null };

  async function drawDrag(checkMove = jest.fn(async () => FREE as never)) {
    const onMoveDrop = jest.fn();
    const onDragChange = jest.fn();
    await render(
      <DayCalendar
        board={dayBoard({ day: '2026-11-16' })}
        clock={{ today: '2026-11-15', now: '12:00' }}
        onOpenBooking={jest.fn()}
        onAddAt={jest.fn()}
        onFlagAt={jest.fn()}
        onBlockAt={jest.fn()}
        onMoveDrop={onMoveDrop}
        checkMove={checkMove}
        onDragChange={onDragChange}
      />,
    );
    return { onMoveDrop, onDragChange, checkMove };
  }

  /** Long-press, then move the finger by dx, dy points; optionally lift it.
   *  The finger's place in the block (x, y) and on the screen (absoluteX,
   *  absoluteY), as the native side sends them. fireGestureHandler always
   *  ends the gesture, so a finger still down calls the gesture's own
   *  callbacks, as the native side would. */
  async function drag(id: string, dx: number, dy: number, lift = true) {
    const at = (mx: number, my: number) => ({ x: 10 + mx, y: 10 + my, absoluteX: 100 + mx, absoluteY: 500 + my });
    if (lift) {
      await act(async () => {
        fireGestureHandler(getByGestureTestId(`drag-${id}`), [
          { state: State.BEGAN, ...at(0, 0) },
          { state: State.ACTIVE, ...at(0, 0) },
          { state: State.ACTIVE, ...at(dx, dy) },
          { state: State.END, ...at(dx, dy) },
        ]);
      });
    } else {
      const { handlers } = getByGestureTestId(`drag-${id}`) as unknown as {
        handlers: { onBegin: (e: object) => void; onStart: (e: object) => void; onUpdate: (e: object) => void };
      };
      await act(async () => {
        handlers.onBegin(at(0, 0));
        handlers.onStart(at(0, 0));
        handlers.onUpdate(at(dx, dy));
      });
    }
    await act(async () => {});
  }

  /** Bug hunt 15 December (venue 5): the finger moves during the 400 ms
   *  hold (`during` points down, negative up) before the booking lifts, as
   *  on the Android emulator; then `after` more. Android's translation
   *  starts at the lift, so only the absolute place counts. */
  async function dragWithHold(id: string, grabY: number, during: number, after: number, dx = 0) {
    const { handlers } = getByGestureTestId(`drag-${id}`) as unknown as {
      handlers: { onBegin: (e: object) => void; onStart: (e: object) => void; onUpdate: (e: object) => void };
    };
    await act(async () => {
      handlers.onBegin({ x: 20, y: grabY, absoluteX: 100, absoluteY: 800 });
      // At the lift the block hasn't moved, so the finger is `during` points from where it touched.
      handlers.onStart({ x: 20, y: grabY + during, absoluteX: 100, absoluteY: 800 + during, translationX: 0, translationY: 0 });
      handlers.onUpdate({ x: 20 + dx, y: grabY + during + after, absoluteX: 100 + dx, absoluteY: 800 + during + after, translationX: dx, translationY: after });
    });
    await act(async () => {});
  }

  it.each([1, 2])('at %sx: a walk-in grabbed by its top and dropped with its top at 13:00 lands at 13:00 (bug hunt 15 December)', async (scale) => {
    mockFontScale = scale;
    const row = 44 * scale;
    const late = walkIn({ start_time: '16:00:00', end_time: '17:00:00', pitch_ids: ['p2'], contact_name: 'BH Walkin Cash' });
    const checkMove = jest.fn(async () => FREE as never);
    const onMoveDrop = jest.fn();
    await render(
      <DayCalendar
        board={dayBoard({ day: '2026-11-16', bookings: [late] })}
        clock={{ today: '2026-11-15', now: '12:00' }}
        onOpenBooking={jest.fn()}
        onAddAt={jest.fn()}
        onFlagAt={jest.fn()}
        onBlockAt={jest.fn()}
        onMoveDrop={onMoveDrop}
        checkMove={checkMove}
      />,
    );
    // Six half hours up (16:00 → 13:00): 0.8 of a row during the hold, the rest after it.
    const during = -Math.round(row * 0.8);
    await dragWithHold('b-walk', 4, during, -6 * row - during);
    expect(checkMove).toHaveBeenLastCalledWith(late, { day: '2026-11-16', start: '13:00', pitchIds: ['p2'] });
    const ghost = screen.getByTestId('drag-ghost-p2');
    expect(ghost).toHaveTextContent(/BH Walkin Cash/);
    expect(ghost).toHaveTextContent(/13:00/);
    // Drawn on the 13:00 row: the header's two rows, then twelve half hours from 07:00.
    expect(StyleSheet.flatten(ghost.props.style).top).toBe(row * 2 + 12 * row + 2);
  });

  it.each([
    ['walk-in', 'b-walk', 'warningLight'],
    ['app booking', 'b-app', 'greenSoft'],
  ] as const)('the ghost of a %s takes its own colour, and shows its name', async (_kind, id, fill) => {
    await drawDrag();
    await drag(id, 0, 88, false);
    const pitch = id === 'b-walk' ? 'p2' : 'p1';
    const ghost = screen.getByTestId(`drag-ghost-${pitch}`);
    expect(StyleSheet.flatten(ghost.props.style).backgroundColor).toBe(paletteFor('light')[fill]);
    expect(ghost).toHaveTextContent(id === 'b-walk' ? /Andreas/ : /Nikos Georgiou/);
  });

  it('asks the server about the slot under the finger and shows it free', async () => {
    const { checkMove, onDragChange } = await drawDrag();
    // From Pitch 1 at 18:00, one column right and two rows down: Pitch 2 at 19:00.
    await drag('b-app', 148, 88, false);
    expect(onDragChange).toHaveBeenCalledWith(true);
    expect(checkMove).toHaveBeenLastCalledWith(appBooking(), { day: '2026-11-16', start: '19:00', pitchIds: ['p2'] });
    expect(screen.getByTestId('drag-status')).toHaveTextContent('Free to move here');
    expect(screen.getByTestId('drag-ghost-p2')).toBeTruthy();
    expect(screen.getByTestId('drag-ghost-p2')).toHaveTextContent(/19:00/);
  });

  it('a refused slot shows the server’s reason, on the refused colour', async () => {
    await drawDrag(jest.fn(async () => TAKEN as never));
    await drag('b-app', 0, 88, false);
    expect(screen.getByTestId('drag-status')).toHaveTextContent('That time is already booked');
    expect(StyleSheet.flatten(screen.getByTestId('drag-ghost-p1').props.style).backgroundColor).toBe(paletteFor('light').dangerLight);
  });

  it('dropping opens the Move sheet with that slot, and the drag ends', async () => {
    const { onMoveDrop, onDragChange } = await drawDrag();
    await drag('b-app', 148, 88);
    expect(onMoveDrop).toHaveBeenCalledWith(appBooking(), { day: '2026-11-16', start: '19:00', pitchIds: ['p2'] });
    expect(onDragChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByTestId('drag-status')).toBeNull();
  });

  it('dropping where it already is opens nothing and asks nothing', async () => {
    const { onMoveDrop, checkMove } = await drawDrag();
    await drag('b-app', 10, 10);
    expect(onMoveDrop).not.toHaveBeenCalled();
    expect(checkMove).not.toHaveBeenCalled();
  });

  it('a walk-in drags the same way', async () => {
    const { onMoveDrop } = await drawDrag();
    // Walk-in on Pitch 2 at 20:00, one column left: Pitch 1 at 20:00.
    await drag('b-walk', -148, 0);
    expect(onMoveDrop).toHaveBeenCalledWith(walkIn(), { day: '2026-11-16', start: '20:00', pitchIds: ['p1'] });
  });

  it('a past day’s bookings don’t drag', async () => {
    const onMoveDrop = jest.fn();
    await render(
      <DayCalendar
        board={dayBoard({ day: '2026-11-16' })}
        clock={{ today: '2026-11-17', now: '12:00' }}
        onOpenBooking={jest.fn()}
        onAddAt={jest.fn()}
        onFlagAt={jest.fn()}
        onBlockAt={jest.fn()}
        onMoveDrop={onMoveDrop}
        checkMove={jest.fn()}
      />,
    );
    expect(() => getByGestureTestId('drag-b-app')).toThrow();
  });

  it('without onMoveDrop nothing drags, and a tap still opens the booking', async () => {
    const { onOpenBooking } = await draw();
    expect(() => getByGestureTestId('drag-b-app')).toThrow();
    fireEvent.press(screen.getByTestId('booking-b-app'));
    expect(onOpenBooking).toHaveBeenCalledWith(appBooking());
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    await drawDrag(jest.fn(async () => ({ status: 'refused', reason: 'Πολύ μακριά για αυτή την κράτηση', check: null }) as never));
    await drag('b-app', 0, 88, false);
    expect(screen.getByTestId('drag-status')).toHaveTextContent('Πολύ μακριά για αυτή την κράτηση');
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });
});

// Android retest, 14 December (Part 2, B6, b6-calendar-200-hscroll): at 200%
// only one pitch fitted, scrolling sideways took the times with it, and a
// dragged booking couldn't reach the other pitch. The times stay put; the
// pitch columns scroll, each at least as wide as at 100% and never wider
// than what shows; a finger held at the edge while dragging turns the page
// one pitch. B5: a block's time was cut «21:0…».
describe('DayCalendar: large text (retest 14 December)', () => {
  const { flatStyle, layoutEvent, neverCut, widestWord, withTheme } =
    jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const FREE = { status: 'ok' as const, check: {} as never };
  const clock = { today: '2026-11-15', now: '12:00' };

  function calendar(props: Partial<import('@/components/venue/day-calendar').DayCalendarProps> = {}) {
    return (
      <DayCalendar
        board={dayBoard({ day: '2026-11-16' })}
        clock={clock}
        onOpenBooking={jest.fn()}
        onAddAt={jest.fn()}
        onFlagAt={jest.fn()}
        onBlockAt={jest.fn()}
        {...props}
      />
    );
  }

  /** The visible width the pitch columns get, as the phone lays it out. */
  async function showWidth(width: number) {
    await act(async () => {
      fireEvent(screen.getByTestId('calendar-scroll'), 'layout', layoutEvent(width, 600));
    });
  }

  it('the times stay put: only the pitch columns scroll sideways', async () => {
    await render(calendar());
    const scroll = screen.getByTestId('calendar-scroll');
    const times = screen.getByTestId('calendar-times');
    expect(within(scroll).queryByTestId('calendar-times')).toBeNull();
    expect(within(times).getByText('18:00')).toBeTruthy();
    expect(within(scroll).getByTestId('pitch-header-p1')).toBeTruthy();
    expect(within(scroll).getByTestId('pitch-header-p2')).toBeTruthy();
    expect(scroll.props.horizontal).toBe(true);
  });

  it('at 200% a pitch column fills what shows, never wider; never narrower than at 100%', async () => {
    mockFontScale = 2;
    await render(calendar());
    await showWidth(286);
    expect(flatStyle(screen.getByTestId('pitch-column-p1')).width).toBe(286);
    expect(screen.getByTestId('calendar-scroll').props.snapToInterval).toBe(286);
    // A wide screen: the column is its 200% width (148 × 2).
    await showWidth(500);
    expect(flatStyle(screen.getByTestId('pitch-column-p1')).width).toBe(296);
    // Never narrower than at 100%.
    mockFontScale = 1;
    await render(calendar());
    await showWidth(120);
    expect(flatStyle(screen.getAllByTestId('pitch-column-p1').at(-1)!).width).toBe(148);
  });

  /** Long-press at x points into the booking, then move the finger; the
   *  finger stays down. Its screen place starts at (0, 0). */
  async function hold(id: string, x: number, dx: number, dy = 0) {
    const { handlers } = getByGestureTestId(`drag-${id}`) as unknown as {
      handlers: {
        onBegin: (e: object) => void;
        onStart: (e: object) => void;
        onUpdate: (e: object) => void;
        onEnd: (e: object) => void;
        onFinalize: (e: object) => void;
      };
    };
    await act(async () => {
      handlers.onBegin({ x, y: 10, absoluteX: 0, absoluteY: 0 });
      handlers.onStart({ x, y: 10, absoluteX: 0, absoluteY: 0 });
      handlers.onUpdate({ x: x + dx, y: 10 + dy, absoluteX: dx, absoluteY: dy });
    });
    return handlers;
  }

  it('at 200%, a finger held at the right edge turns to the pitch off screen; dropping there opens Move with it', async () => {
    jest.useFakeTimers();
    try {
      mockFontScale = 2;
      const checkMove = jest.fn(async () => FREE as never);
      const onMoveDrop = jest.fn();
      await render(calendar({ checkMove, onMoveDrop }));
      await showWidth(286);
      // Pitch 1 at 18:00, finger 100 points in; 170 right is near the edge, still on Pitch 1.
      const handlers = await hold('b-app', 100, 170);
      expect(screen.queryByTestId('drag-ghost-p2')).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      // Turned one pitch: the finger is over Pitch 2 now.
      expect(screen.getByTestId('drag-ghost-p2')).toBeTruthy();
      expect(checkMove).toHaveBeenLastCalledWith(appBooking(), { day: '2026-11-16', start: '18:00', pitchIds: ['p2'] });
      // The server's answer shows over the visible pitch names, not over the content scrolled away.
      expect(screen.getByTestId('drag-status')).toHaveTextContent('Free to move here');
      expect(within(screen.getByTestId('calendar-scroll')).queryByTestId('drag-status')).toBeNull();
      await act(async () => {
        handlers.onEnd({});
        handlers.onFinalize({});
      });
      expect(onMoveDrop).toHaveBeenCalledWith(appBooking(), { day: '2026-11-16', start: '18:00', pitchIds: ['p2'] });
    } finally {
      jest.useRealTimers();
    }
  });

  it('back at the left edge it turns back to Pitch 1', async () => {
    jest.useFakeTimers();
    try {
      mockFontScale = 2;
      await render(calendar({ checkMove: jest.fn(async () => FREE as never), onMoveDrop: jest.fn() }));
      await showWidth(286);
      const handlers = await hold('b-app', 100, 170);
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      expect(screen.getByTestId('drag-ghost-p2')).toBeTruthy();
      // The finger goes back to the left edge.
      await act(async () => {
        // Back to the left edge, one half hour down (88 points at 200%).
        handlers.onUpdate({ absoluteX: -90, absoluteY: 88 });
      });
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      expect(screen.getByTestId('drag-ghost-p1')).toHaveTextContent(/18:30/);
    } finally {
      jest.useRealTimers();
    }
  });

  it('a finger away from the edges turns nothing', async () => {
    jest.useFakeTimers();
    try {
      mockFontScale = 2;
      await render(calendar({ checkMove: jest.fn(async () => FREE as never), onMoveDrop: jest.fn() }));
      await showWidth(286);
      await hold('b-app', 100, 20, 88);
      await act(async () => {
        jest.advanceTimersByTime(3000);
      });
      expect(screen.getByTestId('drag-ghost-p1')).toBeTruthy();
      expect(screen.queryByTestId('drag-ghost-p2')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ['light', 1],
    ['light', 2],
    ['dark', 1],
    ['dark', 2],
  ] as const)('in Greek, %s at %sx: no «…» on a pitch name, a time or a booking, and every word fits its column', async (appearance, textScale) => {
    await i18n.changeLanguage('el');
    const long = 'E2E Pitch Android';
    await render(
      withTheme(calendar({ board: dayBoard({ day: '2026-11-16', pitches: [{ ...PITCH_1, name: long }, PITCH_2], bookings: [walkIn({ pitch_ids: ['p1'] })] }) }), {
        appearance,
        textScale,
      }),
    );
    await showWidth(286);
    const column = Number(flatStyle(screen.getByTestId('pitch-column-p1')).width);
    const block = screen.getByTestId('booking-b-walk');
    const name = screen.getByText(long);
    expect(neverCut(name)).toBe(true);
    expect(widestWord(name)).toBeLessThanOrEqual(column - 2 * 16);
    // Retest 14 December: a block's lines are whole lines; a 1-hour block has
    // room for all three at any text size. The name and status take an
    // ellipsis; line 2's time is never cut (Dimitris's review of #535).
    for (const text of [within(block).getByText('Andreas'), within(block).getByText(/45,50/)]) {
      expect(text.props.numberOfLines).toBe(1);
    }
    // Line 2 starts with the whole time (the format joins it where the phone measures room).
    const detail = within(block).getByTestId('block-line-detail');
    expect(detail).toHaveTextContent(/^20:00–21:00/);
    expect(neverCut(detail)).toBe(true);
    expect(within(screen.getByTestId('calendar-times')).getByText('20:00')).toBeTruthy();
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });
});

describe('DayCalendar: format changes waiting for the booker (spec 13 section 4)', () => {
  // Example E: the 5 v 5 at 18:00 on Pitch 1 waits to become a 7 v 7 on
  // Pitch 1 + 2 at 19:00 the same day.
  const wait = formatWait({ to_day: '2026-11-16' });

  async function drawWaits(waits = [wait]) {
    const handlers = { onOpenBooking: jest.fn(), onAddAt: jest.fn(), onFlagAt: jest.fn(), onBlockAt: jest.fn() };
    await render(<DayCalendar board={dayBoard()} clock={{ today: '2026-11-15', now: '12:00' }} waits={waits} {...handlers} />);
    return handlers;
  }

  it('the target slot shows as held on each of its pitches, and takes no walk-in', async () => {
    const { onAddAt, onFlagAt } = await drawWaits();
    for (const id of ['cell-p1-19:00', 'cell-p1-19:30', 'cell-p2-19:00']) {
      const cell = screen.getByTestId(id);
      expect(cell).toHaveTextContent('Held');
    }
    const cell = screen.getByTestId('cell-p1-19:00');
    expect(cell.props.accessibilityLabel).toBe('Pitch 1, 19:00, held for a format change');
    await fireEvent.press(cell);
    expect(onAddAt).not.toHaveBeenCalled();
    expect(onFlagAt).not.toHaveBeenCalled();
    expect(screen.getByTestId('cell-p1-20:00')).not.toHaveTextContent('Held');
  });

  it('the booking shows «Awaiting payment», and says it to screen readers', async () => {
    await drawWaits();
    const tile = screen.getByTestId('booking-b-app');
    expect(tile).toHaveTextContent(/Awaiting payment/);
    expect(tile.props.accessibilityLabel).toMatch(/Awaiting payment/);
    expect(screen.getByTestId('booking-b-walk')).not.toHaveTextContent(/Awaiting payment/);
  });

  it('worked example F: once the wait is gone (unpaid), the slot is free again and the booking unchanged', async () => {
    const view = await render(
      <DayCalendar
        board={dayBoard()}
        clock={{ today: '2026-11-15', now: '12:00' }}
        waits={[wait]}
        onOpenBooking={jest.fn()}
        onAddAt={jest.fn()}
        onFlagAt={jest.fn()}
        onBlockAt={jest.fn()}
      />,
    );
    expect(screen.getByTestId('cell-p1-19:00')).toHaveTextContent('Held');
    await view.rerender(
      <DayCalendar
        board={dayBoard()}
        clock={{ today: '2026-11-15', now: '12:00' }}
        waits={[]}
        onOpenBooking={jest.fn()}
        onAddAt={jest.fn()}
        onFlagAt={jest.fn()}
        onBlockAt={jest.fn()}
      />,
    );
    expect(screen.getByTestId('cell-p1-19:00')).not.toHaveTextContent('Held');
    expect(screen.getByTestId('booking-b-app')).not.toHaveTextContent(/Awaiting payment/);
    expect(screen.getByTestId('booking-b-app')).toHaveTextContent(/18:00–19:00/);
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    await drawWaits();
    expect(screen.getByTestId('cell-p1-19:00')).toHaveTextContent('Κρατημένη');
    expect(screen.getByTestId('booking-b-app')).toHaveTextContent(/Αναμονή πληρωμής/);
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });
});
