// The booking page of a La Rouleta (Panos, 11 December): any other booking
// costs one small read (la_rouleta_bookings) and gets null; a La Rouleta gets
// la_rouleta_detail. Whole-team cancel closes at confirmation; the team the
// caller captains.
const mockRpc = jest.fn();
const mockMaybeSingle = jest.fn();
const mockFrom = jest.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: mockMaybeSingle }) }) }));
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...args: unknown[]) => mockRpc(...args), from: (...args: unknown[]) => (mockFrom as jest.Mock)(...args) },
}));

import { captainedTeam, fetchBookingLaRouleta, teamCancelClosed } from '@/lib/la-rouleta-booking';

beforeEach(() => {
  mockRpc.mockReset();
  mockMaybeSingle.mockReset();
  mockFrom.mockClear();
});

describe('fetchBookingLaRouleta', () => {
  it('any other booking: null, and la_rouleta_detail is never asked', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(fetchBookingLaRouleta('b1')).resolves.toBeNull();
    expect(mockFrom).toHaveBeenCalledWith('la_rouleta_bookings');
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('a La Rouleta: its detail', async () => {
    mockMaybeSingle.mockResolvedValue({ data: { booking_id: 'b1' }, error: null });
    mockRpc.mockResolvedValue({ data: { booking_id: 'b1', teams: [] }, error: null });
    await expect(fetchBookingLaRouleta('b1')).resolves.toEqual({ booking_id: 'b1', teams: [] });
    expect(mockRpc).toHaveBeenCalledWith('la_rouleta_detail', { p_booking_id: 'b1' });
  });

  it('an error is thrown in words', async () => {
    mockMaybeSingle.mockResolvedValue({ data: { booking_id: 'b1' }, error: null });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    await expect(fetchBookingLaRouleta('b1')).rejects.toThrow('Something went wrong. Try again.');
  });
});

describe('the rules the page follows', () => {
  it('no whole-team cancel once confirmed (team_cancel_closed)', () => {
    expect(teamCancelClosed({ confirmed: true })).toBe(true);
    expect(teamCancelClosed({ confirmed: false })).toBe(false);
  });

  it('the team the caller captains, if any', () => {
    const teams = [
      { slot: 1, team_id: 'ta', name: 'A', captain_id: 'cap-a', counted: true, players: [] },
      { slot: 2, team_id: 'tb', name: 'B', captain_id: 'cap-b', counted: true, players: [] },
    ];
    expect(captainedTeam({ teams }, 'cap-b')?.team_id).toBe('tb');
    expect(captainedTeam({ teams }, 'someone')).toBeNull();
    expect(captainedTeam({ teams }, null)).toBeNull();
  });
});
