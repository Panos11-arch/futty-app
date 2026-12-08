// P1b: Pay my share on a booking under the 7 December policy: the server's
// three moments, and the booking's own cutoff for the non-refundable notice
// (P1a: not app_rules' 6 hours).
import { fetchPayShareData } from './booking-search';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { is_demo: false }, error: null }) }) }) }),
  },
}));

const MOMENTS = { free_until: null, fee_until: '2026-12-09T04:00:00Z', fee_cents: 50, card_back_cents: 595, credit_back_cents: 0 };
const TODAY = { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 12, no_credit_refunds: true };

function answer(booking: Record<string, unknown>, moments: unknown = { data: MOMENTS, error: null }) {
  mockRpc.mockImplementation(async (name: string) => {
    if (name === 'booking_detail') return { data: { booking: { id: 'b1', ...booking }, venue: { id: 'v1' }, me: { share_id: 's1' } }, error: null };
    if (name === 'my_owed') return { data: { blocked: false }, error: null };
    if (name === 'cancellation_terms') return { data: TODAY, error: null };
    if (name === 'booking_cancellation_moments') return moments;
    return { data: null, error: { message: 'unexpected' } };
  });
}

beforeEach(() => mockRpc.mockReset());

it('a booking under the 7 December policy: its moments, and its own 24-hour cutoff', async () => {
  answer({ refund_cutoff_hours: 24, cancel_fee_cents: 50, no_credit_refunds: true });
  const data = await fetchPayShareData('b1');
  expect(mockRpc).toHaveBeenCalledWith('booking_cancellation_moments', { p_booking_id: 'b1' });
  expect(data.moments).toEqual(MOMENTS);
  expect(data.cancellation.refund_cutoff_hours).toBe(24);
});

it('a booking made before it: no moments; its own 6 hours and €1', async () => {
  answer({ refund_cutoff_hours: 6, cancel_fee_cents: 100, no_credit_refunds: false });
  const data = await fetchPayShareData('b1');
  expect(mockRpc).not.toHaveBeenCalledWith('booking_cancellation_moments', expect.anything());
  expect(data.moments).toBeNull();
  expect(data.cancellation).toEqual({ fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6, no_credit_refunds: false });
});

it('the moments can’t be had: none, and the screen keeps its rules lines', async () => {
  answer({ no_credit_refunds: true }, { data: null, error: { message: 'not_in_booking' } });
  expect((await fetchPayShareData('b1')).moments).toBeNull();
});
