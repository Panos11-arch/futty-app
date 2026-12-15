// The venue dashboard's side of moving a booking (spec 13, "Moving bookings,
// refunds until kickoff and phone numbers", section 3): the server's
// reasons in words, the move history (who, when, from, to), the booker's
// phone for «Κάλεσε τον διοργανωτή», where a drag lands, the pitches a
// booking may move to, and asking the server once per slot while dragging.
// The server decides every move; this file only asks it and words it.
import { i18n } from '@/lib/i18n';
import type { MoveCheck, MoveResult } from '@/lib/booking-move';
import {
  applyMove,
  createMoveChecker,
  dropRow,
  dropTarget,
  fetchBookerPhone,
  fetchCounterPhone,
  fetchMoveCombinations,
  fetchFormatWaits,
  fetchMoveHistory,
  formatChangeWords,
  heldOn,
  MOVE_REASONS,
  moveFormatChoices,
  moveHistoryLines,
  movePitchChoices,
  moveReasonWords,
  waitFor,
  waitWords,
  type MoveHistoryRow,
} from '@/lib/venue-move';
import { EXAMPLE_E, EXAMPLE_G, formatWait } from '@/lib/venue-move.fixtures';
import { appBooking, dayBoard, PITCH_1, PITCH_2, walkIn } from '@/lib/venue-today.fixtures';
import { SLOT_STARTS } from '@/lib/venue-today';

const mockRpc = jest.fn();
const mockQuery = {
  table: '',
  select: '',
  eq: [] as [string, unknown][],
  order: null as null | [string, unknown],
  in: [] as [string, unknown][],
  or: null as string | null,
};
let mockRows: { data: unknown; error: unknown } = { data: [], error: null };
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (table: string) => {
      mockQuery.table = table;
      mockQuery.eq = [];
      mockQuery.order = null;
      mockQuery.in = [];
      mockQuery.or = null;
      const chain = {
        in: (column: string, values: unknown) => {
          mockQuery.in.push([column, values]);
          return chain;
        },
        or: (filter: string) => {
          mockQuery.or = filter;
          return chain;
        },
        select: (columns: string) => {
          mockQuery.select = columns;
          return chain;
        },
        eq: (column: string, value: unknown) => {
          mockQuery.eq.push([column, value]);
          return chain;
        },
        order: (column: string, options: unknown) => {
          mockQuery.order = [column, options];
          return chain;
        },
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(mockRows).then(resolve),
      };
      return chain;
    },
  },
}));

beforeEach(() => {
  mockRpc.mockReset();
  mockRows = { data: [], error: null };
});
afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('moveReasonWords', () => {
  it('words every reason the server gives, within ten words, in English and Greek', async () => {
    for (const lang of ['en', 'el'] as const) {
      await i18n.changeLanguage(lang);
      for (const reason of MOVE_REASONS) {
        const words = moveReasonWords(reason);
        expect(words).not.toMatch(/venueToday\./);
        expect(words.split(/\s+/).length).toBeLessThanOrEqual(10);
      }
    }
  });

  it('the spec’s two lines, word for word', async () => {
    expect(moveReasonWords('too_far_ahead')).toBe('Too far ahead for this booking');
    expect(moveReasonWords('same_format_only')).toBe('This booking can only move within its format');
    await i18n.changeLanguage('el');
    expect(moveReasonWords('too_far_ahead')).toBe('Πολύ μακριά για αυτή την κράτηση');
    expect(moveReasonWords('same_format_only')).toBe('Αυτή η κράτηση μπορεί να μετακινηθεί μόνο στην ίδια μορφή');
  });

  it('not_paid_by_card says the payment must already be taken in full by card', async () => {
    expect(moveReasonWords('not_paid_by_card')).toBe('Only for bookings already paid in full by card');
    await i18n.changeLanguage('el');
    expect(moveReasonWords('not_paid_by_card')).toBe('Μόνο για κρατήσεις ήδη πληρωμένες πλήρως με κάρτα');
  });

  // Retest 14 December (#530): the booker's card payment is only held; the
  // server sends when it is taken, HH:MM in Cyprus time, shown as sent.
  it('payment_not_taken_yet says when the payment is taken, with the server’s time as sent', async () => {
    expect(MOVE_REASONS).toContain('payment_not_taken_yet');
    expect(moveReasonWords('payment_not_taken_yet', '18:15')).toBe('The payment is taken at 18:15. Try again after that.');
    await i18n.changeLanguage('el');
    expect(moveReasonWords('payment_not_taken_yet', '18:15')).toBe('Η πληρωμή χρεώνεται στις 18:15. Δοκίμασε ξανά μετά.');
    expect(moveReasonWords('payment_not_taken_yet', '18:15').split(/\s+/).length).toBeLessThanOrEqual(10);
  });

  it('payment_not_taken_yet without a time: the plain line, never an empty time (my call)', () => {
    expect(moveReasonWords('payment_not_taken_yet')).toBe('Couldn’t move it. Try again.');
    expect(moveReasonWords('payment_not_taken_yet', null)).toBe('Couldn’t move it. Try again.');
  });

  it('staff refusals and anything unknown in plain words, never a code', () => {
    expect(moveReasonWords('not_venue_staff')).toBe('Only the venue’s staff can move bookings');
    expect(moveReasonWords('not_authenticated')).toBe('Only the venue’s staff can move bookings');
    expect(moveReasonWords('something_new')).toBe('Couldn’t move it. Try again.');
    expect(moveReasonWords(null)).toBe('Couldn’t move it. Try again.');
  });
});

// Two moves in one transaction share moved_at; seq orders them.
function move(overrides: Partial<MoveHistoryRow> = {}): MoveHistoryRow {
  return {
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
    ...overrides,
  };
}

describe('fetchMoveHistory', () => {
  it('reads the booking’s moves, newest first by seq', async () => {
    mockRows = { data: [move({ seq: 2 }), move()], error: null };
    const loaded = await fetchMoveHistory('b1');
    expect(mockQuery.table).toBe('booking_moves');
    expect(mockQuery.select).toContain('moved_by');
    expect(mockQuery.select).toContain('seq');
    expect(mockQuery.eq).toEqual([['booking_id', 'b1']]);
    expect(mockQuery.order).toEqual(['seq', { ascending: false }]);
    expect(loaded).toEqual({ data: [move({ seq: 2 }), move()] });
  });

  it('sorts by seq itself too, so two moves with the same moved_at keep their order', async () => {
    mockRows = { data: [move({ id: 'a', seq: 3 }), move({ id: 'b', seq: 5 }), move({ id: 'c', seq: 4 })], error: null };
    const loaded = await fetchMoveHistory('b1');
    expect('data' in loaded && loaded.data.map((m) => m.id)).toEqual(['b', 'c', 'a']);
  });

  it('an error is an error', async () => {
    mockRows = { data: null, error: { message: 'boom' } };
    expect(await fetchMoveHistory('b1')).toEqual({ error: 'boom' });
  });
});

describe('moveHistoryLines', () => {
  const pitches = [PITCH_1, PITCH_2];
  const now = new Date('2026-12-13T10:00:00Z');
  const me = { id: 'owner', name: 'Eleni Christou' };

  it('who, when, from and to, with day, time and pitch in Cyprus time', () => {
    const [line] = moveHistoryLines([move()], pitches, me, now);
    expect(line.key).toBe('m1');
    expect(line.change).toBe('Sun 20 Dec, 18:00, Pitch 1 → Sun 20 Dec, 19:00, Pitch 2');
    // 08:00 UTC is 10:00 in Cyprus, today.
    expect(line.by).toBe('Moved by Eleni Christou, 10:00');
  });

  it('a combination names each pitch', () => {
    const [line] = moveHistoryLines([move({ to_pitch_ids: ['p1', 'p2'] })], pitches, me, now);
    expect(line.change).toBe('Sun 20 Dec, 18:00, Pitch 1 → Sun 20 Dec, 19:00, Pitch 1 + Pitch 2');
  });

  it('someone else’s move (the venue changed owner) says venue staff, never an id', () => {
    const [line] = moveHistoryLines([move({ moved_by: 'someone-else' })], pitches, me, now);
    expect(line.by).toBe('Moved by Venue staff, 10:00');
    expect(line.by).not.toContain('someone-else');
  });

  it('keeps the order it is given (newest first)', () => {
    const lines = moveHistoryLines([move({ id: 'new', seq: 2 }), move({ id: 'old', seq: 1 })], pitches, me, now);
    expect(lines.map((l) => l.key)).toEqual(['new', 'old']);
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    const [line] = moveHistoryLines([move()], pitches, me, now);
    expect(line.change).toBe('Κυρ 20 Δεκ, 18:00, Pitch 1 → Κυρ 20 Δεκ, 19:00, Pitch 2');
    expect(line.by).toBe('Μετακίνηση από Eleni Christou, 10:00');
    const [other] = moveHistoryLines([move({ moved_by: 'x' })], pitches, me, now);
    expect(other.by).toBe('Μετακίνηση από Προσωπικό του γηπέδου, 10:00');
  });
});

describe('fetchBookerPhone', () => {
  const row = (o: object) => ({ booking_id: 'b1', profile_id: 'p', name: 'Nikos', phone: '+35799123456', is_minor: false, is_booker: false, ...o });

  it('asks venue_booking_phones for that booking and returns the booker’s number', async () => {
    mockRpc.mockResolvedValue({ data: [row({ profile_id: 'x', name: 'Other' }), row({ is_booker: true })], error: null });
    expect(await fetchBookerPhone('v1', 'b1')).toEqual({ name: 'Nikos', phone: '+35799123456' });
    expect(mockRpc).toHaveBeenCalledWith('venue_booking_phones', { p_venue_id: 'v1', p_booking_id: 'b1' });
  });

  it('a minor booker’s number too, as the server gives it (spec 13 section 1)', async () => {
    mockRpc.mockResolvedValue({ data: [row({ is_booker: true, is_minor: true })], error: null });
    expect(await fetchBookerPhone('v1', 'b1')).toEqual({ name: 'Nikos', phone: '+35799123456' });
  });

  it('none when the server gives no booker row, or fails', async () => {
    mockRpc.mockResolvedValue({ data: [row({})], error: null });
    expect(await fetchBookerPhone('v1', 'b1')).toBeNull();
    mockRpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    expect(await fetchBookerPhone('v1', 'b1')).toBeNull();
  });
});

// Bug hunt 15 December (venue 5): on Android the pan's translation starts
// when the booking lifts, after the 400 ms hold; what the finger moved during
// the hold was lost, so a drop landed a half hour late at 100%. The row now
// comes from the whole distance the finger moved since it went down.
describe('dropRow', () => {
  const LAST = SLOT_STARTS.length - 1;

  it('at 100% (44 pt rows): six rows up lands six rows up, even when the finger moved during the hold', () => {
    // The booking starts at 16:00 (row 18): 35 pt moved during the hold, 229 pt after it.
    expect(SLOT_STARTS[18]).toBe('16:00');
    expect(dropRow(18, 44, -(35 + 229), LAST)).toBe(12);
    expect(SLOT_STARTS[12]).toBe('13:00');
  });

  it('at 200% (88 pt rows) the same', () => {
    expect(dropRow(18, 88, -(70 + 458), LAST)).toBe(12);
  });

  it('a still hold: just the distance after the lift', () => {
    expect(dropRow(18, 44, -264, LAST)).toBe(12);
    expect(dropRow(18, 88, -528, LAST)).toBe(12);
  });

  it('rounds to the nearest half hour, and stays on the grid', () => {
    expect(dropRow(18, 44, 21, LAST)).toBe(18);
    expect(dropRow(18, 44, 23, LAST)).toBe(19);
    expect(dropRow(18, 44, -23, LAST)).toBe(17);
    expect(dropRow(2, 44, -500, LAST)).toBe(0);
    expect(dropRow(LAST - 1, 44, 500, LAST)).toBe(LAST);
  });
});

// Bug hunt 15 December (venue 6): after a save the calendar shows the new
// place at once, from the save's answer only, then reads the day again.
describe('applyMove', () => {
  const board = dayBoard({ day: '2026-12-16' });
  const slot = (over: Partial<MoveResult['to']> = {}): MoveResult['to'] => ({
    day: '2026-12-16',
    start_time: '13:00:00',
    end_time: '14:00:00',
    pitch_ids: ['p1'],
    pitches: 'Pitch 1',
    ...over,
  });
  const result = (over: Partial<MoveResult> = {}): MoveResult => ({
    booking_id: 'b-walk',
    move_id: 'm1',
    status: 'moved',
    from: slot({ start_time: '20:00:00', end_time: '21:00:00', pitch_ids: ['p2'], pitches: 'Pitch 2' }),
    to: slot(),
    ...over,
  });

  it("the same day: the booking takes the server's new time and pitches", () => {
    const next = applyMove(board, result());
    expect(next?.bookings.find((b) => b.id === 'b-walk')).toMatchObject({
      start_time: '13:00:00',
      end_time: '14:00:00',
      pitch_ids: ['p1'],
    });
    // Nothing else changes, and the board given isn't touched.
    expect(next?.bookings.find((b) => b.id === 'b-app')).toEqual(board.bookings[0]);
    expect(board.bookings[1].start_time).toBe('20:00:00');
  });

  it('a move without a status (older answers) counts as moved', () => {
    expect(applyMove(board, result({ status: undefined }))?.bookings[1].start_time).toBe('13:00:00');
  });

  it("a smaller format: the server's new format too", () => {
    const change = { to_format: '5-a-side' } as NonNullable<MoveResult['format_change']>;
    const big = dayBoard({ day: '2026-12-16', bookings: [walkIn({ format: '7-a-side' })] });
    expect(applyMove(big, result({ format_change: change }))?.bookings[0].format).toBe('5-a-side');
  });

  it('another day: the booking leaves this day', () => {
    const next = applyMove(board, result({ to: slot({ day: '2026-12-17' }) }));
    expect(next?.bookings.map((b) => b.id)).toEqual(['b-app']);
  });

  it('nothing to show at once: waiting for the booker, no end time, or another booking', () => {
    expect(applyMove(board, result({ status: 'awaiting_payment' }))).toBeNull();
    expect(applyMove(board, result({ to: slot({ end_time: null }) }))).toBeNull();
    expect(applyMove(board, result({ booking_id: 'nobody' }))).toBeNull();
  });
});

describe('dropTarget', () => {
  const board = dayBoard({ day: '2026-12-20' });

  it('a single-pitch booking lands on the pitch and half hour under the finger', () => {
    // Row 0 is 07:00; row 24 is 19:00. Column 1 is Pitch 2.
    expect(dropTarget(board, appBooking(), 1, 24)).toEqual({ day: '2026-12-20', start: '19:00', pitchIds: ['p2'] });
  });

  it('a combination keeps its pitches and changes only the time', () => {
    const combo = appBooking({ pitch_ids: ['p1', 'p2'], format: '7-a-side' });
    expect(dropTarget(board, combo, 0, 26)).toEqual({ day: '2026-12-20', start: '20:00', pitchIds: ['p1', 'p2'] });
  });

  it('where it already is, or off the grid: nothing', () => {
    expect(dropTarget(board, appBooking(), 0, 22)).toBeNull();
    expect(dropTarget(board, appBooking(), 2, 24)).toBeNull();
    expect(dropTarget(board, appBooking(), -1, 24)).toBeNull();
    expect(dropTarget(board, appBooking(), 0, 999)).toBeNull();
    expect(dropTarget(board, appBooking(), 0, -1)).toBeNull();
  });

  it('walk-ins move the same way', () => {
    expect(dropTarget(board, walkIn(), 0, 2)).toEqual({ day: '2026-12-20', start: '08:00', pitchIds: ['p1'] });
  });
});

describe('movePitchChoices', () => {
  it('each open pitch that takes the format, then the format’s combinations', () => {
    const closed = { ...PITCH_2, id: 'p3', name: 'Pitch 3', is_open: false };
    const choices = movePitchChoices(
      [PITCH_1, PITCH_2, closed],
      [
        { pitch_ids: ['p1', 'p2'], format: '5-a-side' },
        { pitch_ids: ['p1', 'p2'], format: '7-a-side' },
      ],
      '5-a-side',
    );
    expect(choices).toEqual([
      { key: 'p1', pitchIds: ['p1'], label: 'Pitch 1' },
      { key: 'p2', pitchIds: ['p2'], label: 'Pitch 2' },
      { key: 'p1+p2', pitchIds: ['p1', 'p2'], label: 'Pitch 1 + Pitch 2' },
    ]);
  });

  it('a 7-a-side booking: only pitches and combinations that take it', () => {
    const choices = movePitchChoices([PITCH_1, PITCH_2], [{ pitch_ids: ['p1', 'p2'], format: '9-a-side' }], '7-a-side');
    expect(choices.map((c) => c.key)).toEqual(['p2']);
  });

  it('the picked format decides (spec 13 section 4): 7-a-side on Pitch 1 + 2', () => {
    const fivesOnly = { ...PITCH_2, formats: ['5-a-side'] };
    const choices = movePitchChoices([PITCH_1, fivesOnly], [{ pitch_ids: ['p1', 'p2'], format: '7-a-side' }], '7-a-side');
    expect(choices).toEqual([{ key: 'p1+p2', pitchIds: ['p1', 'p2'], label: 'Pitch 1 + Pitch 2' }]);
  });
});

describe('moveFormatChoices', () => {
  it('every format the open pitches and combinations take, smallest first', () => {
    const closed = { ...PITCH_2, id: 'p3', name: 'Pitch 3', formats: ['11-a-side'], is_open: false };
    expect(
      moveFormatChoices(
        [PITCH_2, PITCH_1, closed],
        [
          { pitch_ids: ['p1', 'p2'], format: '9-a-side' },
          { pitch_ids: ['p1', 'gone'], format: '11-a-side' },
        ],
      ),
    ).toEqual(['5-a-side', '7-a-side', '9-a-side']);
  });
});

describe('fetchMoveCombinations', () => {
  it('every combination of the venue, with its format', async () => {
    mockRows = { data: [{ pitch_ids: ['p1', 'p2'], format: '7-a-side' }], error: null };
    expect(await fetchMoveCombinations('v1')).toEqual([{ pitch_ids: ['p1', 'p2'], format: '7-a-side' }]);
    expect(mockQuery.table).toBe('pitch_combinations');
    expect(mockQuery.select).toBe('pitch_ids, format');
    expect(mockQuery.eq).toEqual([['venue_id', 'v1']]);
  });

  it('none on an error', async () => {
    mockRows = { data: null, error: { message: 'x' } };
    expect(await fetchMoveCombinations('v1')).toEqual([]);
  });
});

describe('createMoveChecker', () => {
  const answer = (ok: boolean, reason: MoveCheck['reason'] = null) => ({
    data: { ok, reason, booking_id: 'b1', from: {} as MoveCheck['from'], to: {} as MoveCheck['to'] },
  });
  const target = { day: '2026-12-20', start: '19:00', pitchIds: ['p2'] };

  it('asks the server once per slot, then answers from memory', async () => {
    const check = jest.fn(async () => answer(true));
    const checker = createMoveChecker('b1', check);
    expect(await checker.ask(target)).toEqual({ status: 'ok', check: answer(true).data });
    expect(await checker.ask({ ...target })).toEqual({ status: 'ok', check: answer(true).data });
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith('b1', '2026-12-20', '19:00', ['p2'], null);
  });

  it('a picked format is its own question, sent to the server', async () => {
    const check = jest.fn(async () => answer(true));
    const checker = createMoveChecker('b1', check);
    await checker.ask(target);
    await checker.ask({ ...target, format: '7-a-side' });
    expect(check).toHaveBeenCalledTimes(2);
    expect(check).toHaveBeenLastCalledWith('b1', '2026-12-20', '19:00', ['p2'], '7-a-side');
  });

  it('the new reasons (spec 13 section 4) come back in words', async () => {
    const checker = createMoveChecker('b1', async () => answer(false, 'remove_players_first'));
    expect(await checker.ask(target)).toMatchObject({ status: 'refused', reason: 'The booker must remove players first' });
  });

  it('a refusal carries its reason in words', async () => {
    const checker = createMoveChecker('b1', async () => answer(false, 'slot_taken'));
    expect(await checker.ask(target)).toEqual({
      status: 'refused',
      reason: 'That time is already booked',
      check: answer(false, 'slot_taken').data,
    });
  });

  it('payment_not_taken_yet comes back with the server’s payment_taken_at, as sent (#530)', async () => {
    const held = { data: { ...answer(false, 'payment_not_taken_yet').data, payment_taken_at: '18:15' } };
    const checker = createMoveChecker('b1', async () => held);
    expect(await checker.ask(target)).toEqual({
      status: 'refused',
      reason: 'The payment is taken at 18:15. Try again after that.',
      check: held.data,
    });
  });

  it('a raised error is a refusal in words', async () => {
    const checker = createMoveChecker('b1', async () => ({ reason: 'not_venue_staff' }));
    expect(await checker.ask(target)).toEqual({ status: 'refused', reason: 'Only the venue’s staff can move bookings', check: null });
  });

  it('only the latest question counts: an older answer arriving late is dropped', async () => {
    let first: (v: ReturnType<typeof answer>) => void = () => {};
    const check = jest
      .fn()
      .mockImplementationOnce(() => new Promise((r) => (first = r)))
      .mockImplementationOnce(async () => answer(false, 'slot_blocked'));
    const checker = createMoveChecker('b1', check);
    const older = checker.ask(target);
    const newer = checker.ask({ ...target, start: '20:00' });
    first(answer(true));
    expect(await older).toBeNull();
    expect(await newer).toMatchObject({ status: 'refused', reason: 'That time is blocked' });
  });
});

describe('fetchCounterPhone', () => {
  it('a walk-in or phone booking: the contact’s number from its roster', async () => {
    mockRpc.mockResolvedValue({ data: { kind: 'counter', contact: { id: 'c1', name: 'Andreas', phone: '+35799000111' } }, error: null });
    expect(await fetchCounterPhone('b-walk')).toEqual({ name: 'Andreas', phone: '+35799000111' });
    expect(mockRpc).toHaveBeenCalledWith('venue_booking_roster', { p_booking_id: 'b-walk' });
  });

  it('none without a number, for an app game, or on an error', async () => {
    mockRpc.mockResolvedValue({ data: { kind: 'counter', contact: { id: 'c1', name: 'Andreas', phone: null } }, error: null });
    expect(await fetchCounterPhone('b')).toBeNull();
    mockRpc.mockResolvedValue({ data: { kind: 'app' }, error: null });
    expect(await fetchCounterPhone('b')).toBeNull();
    mockRpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    expect(await fetchCounterPhone('b')).toBeNull();
  });
});

// ---- Moving and changing format (spec 13 section 4) ---------------------------

describe('formatChangeWords', () => {
  it('worked example E: €41.80 charged (€40.00 + 4 × €0.45), €106.30 in total, venue €99.30', () => {
    expect(formatChangeWords(EXAMPLE_E)).toEqual({
      from: '5-a-side',
      to: '7-a-side',
      main: 'The booker will be charged €41.80',
      lines: ['Pitch price difference: €40.00', '4 more people × €0.45', 'Paid in total: €106.30', 'Venue gets: €99.30'],
      note: 'The booking moves once the booker pays',
    });
  });

  it('worked example G: €40.00 back to the booker, the fee stays, venue €59.50', () => {
    expect(formatChangeWords(EXAMPLE_G)).toEqual({
      from: '7-a-side',
      to: '5-a-side',
      main: '€40.00 back to the booker',
      lines: ['The service fee stays as paid', 'Paid in total: €66.30', 'Venue gets: €59.50'],
      note: null,
    });
  });

  it('in Greek, as the step words it', async () => {
    await i18n.changeLanguage('el');
    const e = formatChangeWords(EXAMPLE_E);
    expect(e.main).toBe('Ο διοργανωτής θα χρεωθεί 41,80\u00a0€');
    expect(e.from).toBe('5x5');
    expect(e.to).toBe('7x7');
    expect(e.lines).toEqual(['Διαφορά τιμής γηπέδου: 40,00\u00a0€', '4 άτομα ακόμα × 0,45\u00a0€', 'Σύνολο πληρωμής: 106,30\u00a0€', 'Το γήπεδο παίρνει: 99,30\u00a0€']);
    expect(e.note).toBe('Η κράτηση μετακινείται μόλις πληρώσει ο διοργανωτής');
    const g = formatChangeWords(EXAMPLE_G);
    expect(g.main).toBe('Επιστροφή 40,00\u00a0€ στον διοργανωτή');
    expect(g.lines).toEqual(['Η χρέωση υπηρεσίας μένει ως έχει', 'Σύνολο πληρωμής: 66,30\u00a0€', 'Το γήπεδο παίρνει: 59,50\u00a0€']);
  });

  it('one more person reads in the singular', async () => {
    expect(formatChangeWords({ ...EXAMPLE_E, extra_players: 1 }).lines[1]).toBe('1 more person × €0.45');
    await i18n.changeLanguage('el');
    expect(formatChangeWords({ ...EXAMPLE_E, extra_players: 1 }).lines[1]).toBe('1 άτομο ακόμα × 0,45\u00a0€');
  });

  it('shows the server’s numbers as they are: the app never works one out', () => {
    // Numbers that don't add up: each is shown as sent.
    const words = formatChangeWords({ ...EXAMPLE_E, charge_cents: 1234, price_difference_cents: 77, total_paid_cents: 5, venue_gets_cents: 9 });
    expect(words.main).toBe('The booker will be charged €12.34');
    expect(words.lines).toEqual(['Pitch price difference: €0.77', '4 more people × €0.45', 'Paid in total: €0.05', 'Venue gets: €0.09']);
  });

  it('every line within ten words, in English and Greek', async () => {
    for (const lang of ['en', 'el'] as const) {
      await i18n.changeLanguage(lang);
      for (const change of [EXAMPLE_E, EXAMPLE_G]) {
        const w = formatChangeWords(change);
        for (const line of [w.main, ...w.lines, w.note ?? '']) {
          expect(line).not.toMatch(/venueToday\./);
          expect(line.split(/\s+/).length).toBeLessThanOrEqual(10);
        }
      }
    }
  });
});

describe('fetchFormatWaits', () => {
  it('reads the open format changes held on that day or of the day’s bookings', async () => {
    mockRows = { data: [formatWait()], error: null };
    expect(await fetchFormatWaits('2026-12-20', ['b-app', 'b-walk'])).toEqual({ data: [formatWait()] });
    expect(mockQuery.table).toBe('booking_format_moves');
    expect(mockQuery.select).toContain('pay_by');
    expect(mockQuery.select).not.toContain('stripe');
    expect(mockQuery.in).toEqual([['status', ['charging', 'awaiting_booker']]]);
    expect(mockQuery.or).toBe('to_day.eq.2026-12-20,booking_id.in.(b-app,b-walk)');
  });

  it('a day without bookings asks for that day only', async () => {
    mockRows = { data: [], error: null };
    await fetchFormatWaits('2026-12-20', []);
    expect(mockQuery.or).toBeNull();
    expect(mockQuery.eq).toEqual([['to_day', '2026-12-20']]);
  });

  it('an error is an error', async () => {
    mockRows = { data: null, error: { message: 'boom' } };
    expect(await fetchFormatWaits('2026-12-20', ['b-app'])).toEqual({ error: 'boom' });
  });
});

describe('waits on the board', () => {
  const board = dayBoard({ day: '2026-12-20' });

  it('heldOn: a held half hour on one of this venue’s pitches, that day only', () => {
    const waits = [formatWait(), formatWait({ id: 'other-day', to_day: '2026-12-21' }), formatWait({ id: 'other-venue', to_pitch_ids: ['x9'] })];
    expect(heldOn(waits, board, 'p1', '19:00')?.id).toBe('fm1');
    expect(heldOn(waits, board, 'p2', '19:30')?.id).toBe('fm1');
    expect(heldOn(waits, board, 'p1', '20:00')).toBeNull();
    expect(heldOn(waits, board, 'p1', '18:30')).toBeNull();
  });

  it('waitFor: the booking’s own open change', () => {
    expect(waitFor([formatWait()], 'b-app')?.id).toBe('fm1');
    expect(waitFor([formatWait()], 'b-walk')).toBeNull();
  });

  it('waitWords: awaiting payment, the deadline in Cyprus, the server’s amount and the new slot', async () => {
    const now = new Date('2026-12-13T16:00:00Z');
    expect(waitWords(formatWait(), board.pitches, now)).toEqual({
      title: 'Awaiting payment',
      payBy: 'Pay by 18:15',
      amount: '€41.80',
      to: 'Sun 20 Dec, 19:00, Pitch 1 + Pitch 2',
      format: '7-a-side',
    });
    await i18n.changeLanguage('el');
    expect(waitWords(formatWait(), board.pitches, now)).toEqual({
      title: 'Αναμονή πληρωμής',
      payBy: 'Πληρωμή έως 18:15',
      amount: '41,80\u00a0€',
      to: 'Κυρ 20 Δεκ, 19:00, Pitch 1 + Pitch 2',
      format: '7x7',
    });
  });
});
