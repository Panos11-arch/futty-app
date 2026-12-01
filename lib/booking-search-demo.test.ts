// Pay my share knows when the booking is at the demo venue (spec 13 "Demo
// venue"): from the venue row the player can read (venues.is_demo).
import { fetchPayShareData } from './booking-search';

const mockRpc = jest.fn();
const mockVenue = jest.fn();
const mockEq = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: (column: string, value: string) => {
          mockEq(table, columns, column, value);
          return { maybeSingle: () => mockVenue() };
        },
      }),
    }),
  },
}));

const detail = { booking: { id: 'b1' }, venue: { id: 'v9', name: 'Demo Arena' }, me: null };

beforeEach(() => {
  jest.resetAllMocks();
  mockRpc.mockImplementation((name: string) =>
    Promise.resolve(
      name === 'booking_detail'
        ? { data: detail, error: null }
        : name === 'my_owed'
          ? { data: { blocked: false }, error: null }
          : { data: { fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 }, error: null },
    ),
  );
});

it('reads is_demo for the booking’s venue', async () => {
  mockVenue.mockResolvedValue({ data: { is_demo: true }, error: null });
  const data = await fetchPayShareData('b1');
  expect(data.demo).toBe(true);
  expect(mockEq).toHaveBeenCalledWith('venues', 'is_demo', 'id', 'v9');
});

it('any other venue: not the demo', async () => {
  mockVenue.mockResolvedValue({ data: { is_demo: false }, error: null });
  expect((await fetchPayShareData('b1')).demo).toBe(false);
});

it('a venue it can’t read or an error: not the demo (the server still refuses card there)', async () => {
  mockVenue.mockResolvedValue({ data: null, error: null });
  expect((await fetchPayShareData('b1')).demo).toBe(false);
  mockVenue.mockResolvedValue({ data: null, error: { message: 'offline' } });
  expect((await fetchPayShareData('b1')).demo).toBe(false);
});
