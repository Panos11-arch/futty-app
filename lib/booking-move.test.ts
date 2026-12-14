// Moving a booking (spec 13, "Moving bookings, refunds until kickoff and
// phone numbers", section 3): the player's notice and the server calls the
// venue dashboard uses. The server decides everything; this only words it.
import { fetchBookingDetail } from '@/lib/booking-detail';
import { checkMove, moveBooking, moveNoticeLine, parseMoveNotice, type MoveNotice } from '@/lib/booking-move';
import { detailFixture } from '@/lib/booking-search.fixtures';
import { i18n } from '@/lib/i18n';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { is_live: true }, error: null }) }) }) }),
  },
}));
jest.mock('@/lib/calendar', () => ({}));

// Worked example C: moved from Sun 18:00 to Sun 19:00, Pitch 2.
const NOTICE: MoveNotice = {
  moved_at: '2026-12-13T10:00:00Z',
  from_day: '2026-12-20',
  from_start_time: '18:00:00',
  from_end_time: '19:00:00',
  from_pitches: 'Pitch 1',
  to_day: '2026-12-20',
  to_start_time: '19:00:00',
  to_pitches: 'Pitch 2',
  full_refund: true,
  full_refund_scope: 'my_spot',
};

afterEach(async () => {
  await i18n.changeLanguage('en');
  mockRpc.mockReset();
});

// Retest 14 December, item 6: the line names what changed, from the move's
// own data: the old pitch, the old time, the old day, or a combination.
describe('moveNoticeLine', () => {
  const SAME = { from_day: '2026-12-20', to_day: '2026-12-20', from_start_time: '18:00:00', to_start_time: '18:00:00' };

  it('only the pitch changed: the old pitch, not the unchanged time', async () => {
    const pitchOnly = { ...NOTICE, ...SAME, from_pitches: 'Γήπεδο 1', to_pitches: 'Γήπεδο 2' };
    expect(moveNoticeLine(pitchOnly)).toBe('Moved by the venue (was Γήπεδο 1)');
    await i18n.changeLanguage('el');
    expect(moveNoticeLine(pitchOnly)).toBe('Μετακινήθηκε από το γήπεδο (ήταν Γήπεδο 1)');
  });

  it('only the time changed: the old time', async () => {
    const timeOnly = { ...NOTICE, from_pitches: 'Pitch 1', to_pitches: 'Pitch 1' };
    expect(moveNoticeLine(timeOnly)).toBe('Moved by the venue (was 18:00)');
    await i18n.changeLanguage('el');
    expect(moveNoticeLine(timeOnly)).toBe('Μετακινήθηκε από το γήπεδο (ήταν 18:00)');
  });

  it('only the day changed: the old day', () => {
    const dayOnly = { ...NOTICE, ...SAME, from_day: '2026-12-19', from_pitches: 'Pitch 1', to_pitches: 'Pitch 1' };
    expect(moveNoticeLine(dayOnly)).toBe('Moved by the venue (was Sat 19 Dec)');
  });

  it('the time and the pitch (worked example C): both', () => {
    expect(moveNoticeLine(NOTICE)).toBe('Moved by the venue (was 18:00, Pitch 1)');
  });

  it('day, time and pitch: all three, day first', async () => {
    const all = { ...NOTICE, from_day: '2026-12-19', from_pitches: 'Γήπεδο 1' };
    await i18n.changeLanguage('el');
    expect(moveNoticeLine(all)).toBe('Μετακινήθηκε από το γήπεδο (ήταν Σάβ 19 Δεκ, 18:00, Γήπεδο 1)');
  });

  it('the day and the pitch, the time kept: no time', () => {
    const dayPitch = { ...NOTICE, ...SAME, from_day: '2026-12-19' };
    expect(moveNoticeLine(dayPitch)).toBe('Moved by the venue (was Sat 19 Dec, Pitch 1)');
  });

  it('nothing it can name changed (no pitch names): the line without a "was"', async () => {
    const unnamed = { ...NOTICE, ...SAME, from_pitches: null, to_pitches: null };
    expect(moveNoticeLine(unnamed)).toBe('Moved by the venue');
    await i18n.changeLanguage('el');
    expect(moveNoticeLine(unnamed)).toBe('Μετακινήθηκε από το γήπεδο');
  });
});

describe('parseMoveNotice', () => {
  it('takes the server\'s notice, and nothing that isn\'t one', () => {
    expect(parseMoveNotice(NOTICE)).toEqual(NOTICE);
    expect(parseMoveNotice(null)).toBeNull();
    expect(parseMoveNotice({ fee_cents: 50 })).toBeNull();
    expect(parseMoveNotice({ ...NOTICE, full_refund_scope: 'venue' })).toEqual({ ...NOTICE, full_refund: false, full_refund_scope: null });
  });
});

describe('fetchBookingDetail', () => {
  const terms = { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 12 };

  it('carries the move notice the server sent', async () => {
    mockRpc.mockImplementation(async (fn: string) =>
      fn === 'booking_detail' ? { data: detailFixture(), error: null }
        : fn === 'booking_move_notice' ? { data: NOTICE, error: null }
          : { data: terms, error: null });
    const detail = await fetchBookingDetail('b1');
    expect(detail.moveNotice).toEqual(NOTICE);
    expect(mockRpc).toHaveBeenCalledWith('booking_move_notice', { p_booking_id: 'b1' });
  });

  it('none when the booking wasn\'t moved, or the server couldn\'t say', async () => {
    mockRpc.mockImplementation(async (fn: string) =>
      fn === 'booking_detail' ? { data: detailFixture(), error: null }
        : fn === 'booking_move_notice' ? { data: null, error: { message: 'boom' } }
          : { data: terms, error: null });
    expect((await fetchBookingDetail('b1')).moveNotice).toBeNull();
  });
});

describe('the dashboard\'s calls', () => {
  it('checkMove sends ids, the day and the time only, and returns the server\'s answer', async () => {
    mockRpc.mockResolvedValue({ data: { ok: false, reason: 'same_format_only' }, error: null });
    expect(await checkMove('b1', '2026-12-20', '19:00', ['p1', 'p2'])).toEqual({ data: { ok: false, reason: 'same_format_only' } });
    expect(mockRpc).toHaveBeenCalledWith('booking_move_check', {
      p_booking_id: 'b1', p_day: '2026-12-20', p_start: '19:00', p_pitch_ids: ['p1', 'p2'], p_format: null,
    });
  });

  it('a format the dashboard picked goes as p_format (spec 13 section 4)', async () => {
    mockRpc.mockResolvedValue({ data: { ok: true, reason: null }, error: null });
    await checkMove('b1', '2026-12-20', '19:00', ['p1', 'p2'], '7-a-side');
    expect(mockRpc).toHaveBeenCalledWith('booking_move_check', {
      p_booking_id: 'b1', p_day: '2026-12-20', p_start: '19:00', p_pitch_ids: ['p1', 'p2'], p_format: '7-a-side',
    });
    mockRpc.mockResolvedValue({ data: { booking_id: 'b1', move_id: 'm1', status: 'awaiting_payment' }, error: null });
    expect(await moveBooking('b1', '2026-12-20', '19:00', ['p1', 'p2'], '7-a-side')).toEqual({
      data: { booking_id: 'b1', move_id: 'm1', status: 'awaiting_payment' },
    });
    expect(mockRpc).toHaveBeenLastCalledWith('booking_move', {
      p_booking_id: 'b1', p_day: '2026-12-20', p_start: '19:00', p_pitch_ids: ['p1', 'p2'], p_format: '7-a-side',
    });
  });

  it('moveBooking returns the move, or the server\'s reason', async () => {
    mockRpc.mockResolvedValueOnce({ data: { booking_id: 'b1', move_id: 'm1' }, error: null });
    expect(await moveBooking('b1', '2026-12-20', '19:00', ['p2'])).toEqual({ data: { booking_id: 'b1', move_id: 'm1' } });
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'too_far_ahead' } });
    expect(await moveBooking('b1', '2026-12-27', '19:00', ['p2'])).toEqual({ reason: 'too_far_ahead' });
    expect(mockRpc).toHaveBeenLastCalledWith('booking_move', {
      p_booking_id: 'b1', p_day: '2026-12-27', p_start: '19:00', p_pitch_ids: ['p2'], p_format: null,
    });
  });

  it('payment_not_taken_yet: moveBooking keeps the refusal’s detail, the time the payment is taken (#530)', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'payment_not_taken_yet', details: '18:15' } });
    expect(await moveBooking('b1', '2026-12-20', '19:00', ['p1', 'p2'], '7-a-side')).toEqual({
      reason: 'payment_not_taken_yet',
      detail: '18:15',
    });
  });
});
