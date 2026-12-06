// N2: the booker asks the venue for a player (spec 13 "Booking modes": "ask
// the venue for a player"). The server says whether he can and how many; the
// app sends only the booking id and the number he picked.
import {
  cancelVenuePlayerRequest,
  describePlayerRequestError,
  fetchPlayerRequest,
  playerRequestOpen,
  requestVenuePlayer,
  type PlayerRequestState,
} from '@/lib/booking-player-request';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
}));

const open: PlayerRequestState = {
  can_request: false,
  max_players: 0,
  request: { id: 'r1', players: 2, players_added: 0, status: 'open', created_at: '2026-12-06T10:00:00Z' },
};

beforeEach(() => mockRpc.mockReset());

describe('fetchPlayerRequest', () => {
  it('reads booking_venue_player_request for the booking', async () => {
    mockRpc.mockResolvedValue({ data: open, error: null });
    await expect(fetchPlayerRequest('b1')).resolves.toEqual(open);
    expect(mockRpc).toHaveBeenCalledWith('booking_venue_player_request', { p_booking_id: 'b1' });
  });

  it('is null when the server refuses (not the booker), so nothing shows', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'booking_not_found' } });
    await expect(fetchPlayerRequest('b1')).resolves.toBeNull();
  });

  it('is null when the read throws', async () => {
    mockRpc.mockRejectedValue(new Error('offline'));
    await expect(fetchPlayerRequest('b1')).resolves.toBeNull();
  });
});

describe('requestVenuePlayer', () => {
  it('sends only the booking id and how many', async () => {
    mockRpc.mockResolvedValue({ data: open.request, error: null });
    await expect(requestVenuePlayer('b1', 2)).resolves.toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('request_venue_player', { p_booking_id: 'b1', p_players: 2 });
  });

  it('puts a refusal into words', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'request_already_open' } });
    await expect(requestVenuePlayer('b1', 1)).resolves.toBe('You already asked. Cancel that request first.');
  });
});

describe('cancelVenuePlayerRequest', () => {
  it('sends only the request id', async () => {
    mockRpc.mockResolvedValue({ data: { status: 'cancelled' }, error: null });
    await expect(cancelVenuePlayerRequest('r1')).resolves.toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('cancel_venue_player_request', { p_request_id: 'r1' });
  });

  it('puts a refusal into words', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'request_not_open' } });
    await expect(cancelVenuePlayerRequest('r1')).resolves.toBe('This request has already closed.');
  });
});

describe('describePlayerRequestError', () => {
  it.each([
    ['venue_not_offering_players', 'This venue doesn’t offer players.'],
    ['invalid_players', 'Pick fewer players. Spots have filled.'],
    ['no_empty_spot', 'Every spot is taken.'],
    ['request_already_open', 'You already asked. Cancel that request first.'],
    ['request_not_open', 'This request has already closed.'],
    ['request_not_found', 'This request is no longer there.'],
    ['booking_started', 'This game has already started.'],
    ['booking_cancelled', 'This booking was cancelled.'],
    ['half_pitch', 'Not available on a half pitch.'],
  ])('%s -> %s', (code, words) => {
    expect(describePlayerRequestError(code)).toBe(words);
    expect(words.split(' ').length).toBeLessThanOrEqual(10);
  });
});

describe('playerRequestOpen', () => {
  it('is the open request', () => {
    expect(playerRequestOpen(open)).toEqual(open.request);
  });

  it.each(['answered', 'cancelled', 'lapsed'] as const)('a %s request is not open', (status) => {
    expect(playerRequestOpen({ ...open, request: { ...open.request!, status } })).toBeNull();
  });

  it('nothing when there is no state or request', () => {
    expect(playerRequestOpen(null)).toBeNull();
    expect(playerRequestOpen({ can_request: true, max_players: 3, request: null })).toBeNull();
  });
});
