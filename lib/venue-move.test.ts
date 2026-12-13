// The venue dashboard's side of moving a booking (spec 13, "Moving bookings,
// refunds until kickoff and phone numbers", section 3): the server's
// reasons in words, the move history (who, when, from, to), the booker's
// phone for «Κάλεσε τον διοργανωτή», where a drag lands, the pitches a
// booking may move to, and asking the server once per slot while dragging.
// The server decides every move; this file only asks it and words it.
import { i18n } from '@/lib/i18n';
import type { MoveCheck } from '@/lib/booking-move';
import {
  createMoveChecker,
  dropTarget,
  fetchBookerPhone,
  fetchCounterPhone,
  fetchMoveCombinations,
  fetchMoveHistory,
  MOVE_REASONS,
  moveHistoryLines,
  movePitchChoices,
  moveReasonWords,
  type MoveHistoryRow,
} from '@/lib/venue-move';
import { appBooking, dayBoard, PITCH_1, PITCH_2, walkIn } from '@/lib/venue-today.fixtures';

const mockRpc = jest.fn();
const mockQuery = { table: '', select: '', eq: [] as [string, unknown][], order: null as null | [string, unknown] };
let mockRows: { data: unknown; error: unknown } = { data: [], error: null };
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (table: string) => {
      mockQuery.table = table;
      mockQuery.eq = [];
      mockQuery.order = null;
      const chain = {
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
    const choices = movePitchChoices([PITCH_1, PITCH_2, closed], [{ pitch_ids: ['p1', 'p2'] }], '5-a-side');
    expect(choices).toEqual([
      { key: 'p1', pitchIds: ['p1'], label: 'Pitch 1' },
      { key: 'p2', pitchIds: ['p2'], label: 'Pitch 2' },
      { key: 'p1+p2', pitchIds: ['p1', 'p2'], label: 'Pitch 1 + Pitch 2' },
    ]);
  });

  it('a 7-a-side booking: only pitches and combinations that take it', () => {
    const choices = movePitchChoices([PITCH_1, PITCH_2], [], '7-a-side');
    expect(choices.map((c) => c.key)).toEqual(['p2']);
  });
});

describe('fetchMoveCombinations', () => {
  it('the venue’s combinations for that format', async () => {
    mockRows = { data: [{ pitch_ids: ['p1', 'p2'] }], error: null };
    expect(await fetchMoveCombinations('v1', '7-a-side')).toEqual([{ pitch_ids: ['p1', 'p2'] }]);
    expect(mockQuery.table).toBe('pitch_combinations');
    expect(mockQuery.eq).toEqual([
      ['venue_id', 'v1'],
      ['format', '7-a-side'],
    ]);
  });

  it('none on an error or without a format', async () => {
    mockRows = { data: null, error: { message: 'x' } };
    expect(await fetchMoveCombinations('v1', '7-a-side')).toEqual([]);
    expect(await fetchMoveCombinations('v1', null)).toEqual([]);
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
    expect(check).toHaveBeenCalledWith('b1', '2026-12-20', '19:00', ['p2']);
  });

  it('a refusal carries its reason in words', async () => {
    const checker = createMoveChecker('b1', async () => answer(false, 'slot_taken'));
    expect(await checker.ask(target)).toEqual({
      status: 'refused',
      reason: 'That time is already booked',
      check: answer(false, 'slot_taken').data,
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
