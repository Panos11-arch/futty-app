// S20B: the next game on the lock screen (decided by Panos, 22 and 29
// November): its window, what it shows, where a tap goes, and the server
// calls that register the iPhone's tokens.
import {
  androidNextGameContent,
  dayTimeLabel,
  fetchMyNextGames,
  fetchNextGameProps,
  gameInWindow,
  nextGameRoute,
  nextGameWanted,
  paidLine,
  propsFromDetail,
  registerActivityToken,
  registerStartToken,
  START_TOKEN_KEY,
  unregisterStartToken,
  windowStart,
  type NextGameBooking,
  type NextGameProps,
} from '@/lib/next-game';
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { BookingDetail } from '@/lib/booking-search';

type Answer = { data: unknown; error: { message: string } | null };
const mockRpc = jest.fn<Promise<Answer>, [string, Record<string, unknown>?]>();
const mockQuery: { table?: string; calls: [string, ...unknown[]][]; answer: Answer } = {
  calls: [],
  answer: { data: [], error: null },
};

jest.mock('@/lib/supabase', () => {
  const chain = (): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop: string) {
          if (prop === 'then') {
            return (resolve: (a: Answer) => void) => resolve(mockQuery.answer);
          }
          return (...args: unknown[]) => {
            mockQuery.calls.push([prop, ...args]);
            return chain();
          };
        },
      },
    );
  return {
    supabase: {
      rpc: (fn: string, args?: Record<string, unknown>) => mockRpc(fn, args),
      from: (table: string) => {
        mockQuery.table = table;
        mockQuery.calls = [];
        return chain();
      },
    },
  };
});

beforeEach(async () => {
  await AsyncStorage.clear();
  mockRpc.mockReset();
  mockQuery.answer = { data: [], error: null };
});

// 20:00–21:00 Cyprus on 2 December 2026 (UTC+2): 18:00–19:00 UTC.
const game = (over: Partial<NextGameBooking> = {}): NextGameBooking => ({
  bookingId: 'b1',
  kickoffAt: '2026-12-02T18:00:00.000Z',
  endsAt: '2026-12-02T19:00:00.000Z',
  joinedAt: '2026-11-20T10:00:00.000Z',
  ...over,
});

describe('the window', () => {
  it('starts 8 hours before the END of the booking (Apple ends it 8 hours after it starts)', () => {
    expect(windowStart(game()).toISOString()).toBe('2026-12-02T11:00:00.000Z');
  });

  it('or when the player joined, if later', () => {
    expect(windowStart(game({ joinedAt: '2026-12-02T15:30:00.000Z' })).toISOString()).toBe('2026-12-02T15:30:00.000Z');
  });

  it('the game in its window now: none before, the game during, none at the end; the earliest of two', () => {
    const games = [game(), game({ bookingId: 'b2', kickoffAt: '2026-12-02T19:00:00.000Z', endsAt: '2026-12-02T20:00:00.000Z' })];
    expect(gameInWindow(games, new Date('2026-12-02T10:59:00Z'))).toBeNull();
    expect(gameInWindow(games, new Date('2026-12-02T11:00:00Z'))?.bookingId).toBe('b1');
    expect(gameInWindow(games, new Date('2026-12-02T18:30:00Z'))?.bookingId).toBe('b1');
    expect(gameInWindow(games, new Date('2026-12-02T19:00:00Z'))?.bookingId).toBe('b2');
    expect(gameInWindow(games, new Date('2026-12-02T20:00:00Z'))).toBeNull();
    expect(gameInWindow([], new Date())).toBeNull();
  });
});

describe('what it shows', () => {
  it('"8/10 paid": paid spots of the spots held', () => {
    expect(paidLine(8, 10)).toBe('8/10 paid');
    expect(paidLine(0, 1)).toBe('0/1 paid');
  });

  it('the kick-off: Today or Tomorrow (Cyprus days), else the weekday', () => {
    const kickoff = '2026-12-02T18:00:00.000Z';
    expect(dayTimeLabel(kickoff, new Date('2026-12-02T08:00:00Z'))).toBe('Today 20:00');
    expect(dayTimeLabel(kickoff, new Date('2026-12-01T21:30:00Z'))).toBe('Tomorrow 20:00');
    // 23:30 UTC on 1 December is already 2 December in Cyprus.
    expect(dayTimeLabel(kickoff, new Date('2026-12-01T22:30:00Z'))).toBe('Today 20:00');
    expect(dayTimeLabel(kickoff, new Date('2026-11-29T08:00:00Z'))).toBe('Wed 20:00');
  });

  it('props from the booking the server sent: venue, format, times, paid of spots, upcoming or playing', () => {
    const detail = {
      booking: {
        id: 'b1', status: 'confirmed', booking_day: '2026-12-02', start_time: '20:00:00', end_time: '21:00:00',
        format: '5-a-side', kickoff_at: '2026-12-02T18:00:00+00:00', ends_at: '2026-12-02T19:00:00+00:00',
      },
      venue: { id: 'v1', name: 'Kato Park' },
      roster: [
        { state: 'in_app' }, { state: 'held' }, { state: 'cash_paid' }, { state: 'covered' },
        // Bug hunt 1a, bug 4: a card held in its free hour still counts.
        { state: 'card_held' },
        { state: 'unpaid' }, { state: 'cash' },
      ],
    } as unknown as BookingDetail;
    expect(propsFromDetail(detail, new Date('2026-12-02T12:00:00Z'))).toEqual({
      bookingId: 'b1',
      venue: 'Kato Park',
      pitch: null,
      format: '5-a-side',
      kickoffAt: '2026-12-02T18:00:00.000Z',
      endsAt: '2026-12-02T19:00:00.000Z',
      time: '20:00',
      paid: 5,
      spots: 7,
      weather: null,
      status: 'upcoming',
    });
    expect(propsFromDetail(detail, new Date('2026-12-02T18:00:00Z')).status).toBe('playing');
  });

  it('Android: one ongoing notification, "Next game", then venue, day and time, paid; Playing now once it kicks off', () => {
    const props: NextGameProps = {
      bookingId: 'b1', venue: 'Kato Park', pitch: 'Pitch 2', format: '5-a-side',
      kickoffAt: '2026-12-02T18:00:00.000Z', endsAt: '2026-12-02T19:00:00.000Z', time: '20:00',
      paid: 8, spots: 10, weather: null, status: 'upcoming',
    };
    expect(androidNextGameContent(props, new Date('2026-12-02T12:00:00Z'))).toEqual({
      title: 'Next game',
      body: 'Kato Park · Pitch 2 · Today 20:00 · 8/10 paid',
    });
    expect(androidNextGameContent({ ...props, venue: null, pitch: null, status: 'playing' }, new Date('2026-12-02T18:10:00Z'))).toEqual({
      title: 'Playing now',
      body: 'Today 20:00 · 8/10 paid',
    });
  });
});

describe('where a tap goes (futtyapp://next-game)', () => {
  it('the game in its window, else the next game, else My Bookings', () => {
    const later = game({ bookingId: 'b2', kickoffAt: '2026-12-05T18:00:00.000Z', endsAt: '2026-12-05T19:00:00.000Z' });
    expect(nextGameRoute([game(), later], new Date('2026-12-02T12:00:00Z'))).toEqual({ pathname: '/booking/[id]', params: { id: 'b1' } });
    expect(nextGameRoute([game(), later], new Date('2026-12-02T19:30:00Z'))).toEqual({ pathname: '/booking/[id]', params: { id: 'b2' } });
    expect(nextGameRoute([later], new Date('2026-12-01T09:00:00Z'))).toEqual({ pathname: '/booking/[id]', params: { id: 'b2' } });
    expect(nextGameRoute([], new Date())).toBe('/my-bookings');
  });
});

describe('the server', () => {
  it('the games the player holds a spot in: confirmed app bookings, not yet ended, by kick-off, Cyprus times', async () => {
    mockQuery.answer = {
      data: [
        { created_at: '2026-11-21T10:00:00Z', venue_bookings: { id: 'b2', booking_day: '2026-12-05', start_time: '20:00:00', end_time: '21:30:00' } },
        { created_at: '2026-11-20T10:00:00Z', venue_bookings: { id: 'b1', booking_day: '2026-12-02', start_time: '20:00:00', end_time: '21:00:00' } },
        { created_at: '2026-11-19T10:00:00Z', venue_bookings: { id: 'old', booking_day: '2026-12-02', start_time: '08:00:00', end_time: '09:00:00' } },
        { created_at: '2026-11-19T10:00:00Z', venue_bookings: null },
      ],
      error: null,
    };
    const games = await fetchMyNextGames('me', new Date('2026-12-02T12:00:00Z'));
    expect(mockQuery.table).toBe('booking_payment_shares');
    expect(mockQuery.calls).toEqual(
      expect.arrayContaining([
        ['eq', 'profile_id', 'me'],
        ['in', 'status', ['pending', 'authorized', 'paid', 'covered']],
        ['eq', 'venue_bookings.status', 'confirmed'],
        ['eq', 'venue_bookings.booking_type', 'user_booking'],
        ['gte', 'venue_bookings.booking_day', '2026-12-02'],
      ]),
    );
    expect(games).toEqual([
      { bookingId: 'b1', kickoffAt: '2026-12-02T18:00:00.000Z', endsAt: '2026-12-02T19:00:00.000Z', joinedAt: '2026-11-20T10:00:00Z' },
      { bookingId: 'b2', kickoffAt: '2026-12-05T18:00:00.000Z', endsAt: '2026-12-05T19:30:00.000Z', joinedAt: '2026-11-21T10:00:00Z' },
    ]);
  });

  it('a failed read is an error, not an empty list', async () => {
    mockQuery.answer = { data: null, error: { message: 'offline' } };
    await expect(fetchMyNextGames('me', new Date())).rejects.toThrow('offline');
  });

  it("the setting: on unless the player switched it off; unknown when it can't be read", async () => {
    mockQuery.answer = { data: null, error: null };
    await expect(nextGameWanted('me')).resolves.toBe(true);
    expect(mockQuery.table).toBe('notification_settings');
    expect(mockQuery.calls).toEqual(expect.arrayContaining([['eq', 'type', 'next_game_lock_screen'], ['eq', 'profile_id', 'me']]));
    mockQuery.answer = { data: { enabled: false }, error: null };
    await expect(nextGameWanted('me')).resolves.toBe(false);
    mockQuery.answer = { data: { enabled: true }, error: null };
    await expect(nextGameWanted('me')).resolves.toBe(true);
    // Unknown (offline): neither on nor off, so nothing changes.
    mockQuery.answer = { data: null, error: { message: 'offline' } };
    await expect(nextGameWanted('me')).resolves.toBeNull();
  });

  it('the booking as the server sends it (booking_detail), as props', async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        booking: { id: 'b1', kickoff_at: '2026-12-02T18:00:00Z', ends_at: '2026-12-02T19:00:00Z', format: '5-a-side' },
        venue: { name: 'Kato Park' },
        roster: [{ state: 'held' }],
      },
      error: null,
    });
    const props = await fetchNextGameProps('b1', new Date('2026-12-02T12:00:00Z'));
    expect(mockRpc).toHaveBeenCalledWith('booking_detail', { p_booking_id: 'b1' });
    expect(props).toMatchObject({ bookingId: 'b1', venue: 'Kato Park', paid: 1, spots: 1, status: 'upcoming' });
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'not_in_booking' } });
    await expect(fetchNextGameProps('b1', new Date())).resolves.toBeNull();
  });

  it('registers the iPhone\'s push-to-start token and a running activity\'s token', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await expect(registerStartToken('ab'.repeat(32))).resolves.toBeNull();
    expect(mockRpc).toHaveBeenLastCalledWith('register_live_activity_start_token', { p_token: 'ab'.repeat(32) });
    await expect(registerActivityToken('b1', 'cd'.repeat(32))).resolves.toBeNull();
    expect(mockRpc).toHaveBeenLastCalledWith('register_live_activity_token', { p_booking_id: 'b1', p_token: 'cd'.repeat(32) });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_in_booking' } });
    await expect(registerActivityToken('b1', 'cd'.repeat(32))).resolves.toBe('not_in_booking');
  });
});

// Sign-out (decided by Panos, 30 November): the push-to-start token this
// iPhone last sent is taken off the player who leaves.
describe('the push-to-start token at sign-out', () => {
  const token = 'ab'.repeat(32);

  it('remembers the token it sends, and sends it to be removed', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await registerStartToken(token);
    expect(await AsyncStorage.getItem(START_TOKEN_KEY)).toBe(token);
    await expect(unregisterStartToken()).resolves.toBeNull();
    expect(mockRpc).toHaveBeenLastCalledWith('unregister_live_activity_start_token', { p_token: token });
  });

  it('remembers the newest token', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await registerStartToken(token);
    await registerStartToken('cd'.repeat(32));
    await unregisterStartToken();
    expect(mockRpc).toHaveBeenLastCalledWith('unregister_live_activity_start_token', { p_token: 'cd'.repeat(32) });
  });

  it('remembers it even when sending it failed (the server may still hold it)', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    await expect(registerStartToken(token)).resolves.toBe('offline');
    expect(await AsyncStorage.getItem(START_TOKEN_KEY)).toBe(token);
  });

  it('forgets it once removed, so a second sign-out sends nothing', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await registerStartToken(token);
    await unregisterStartToken();
    expect(await AsyncStorage.getItem(START_TOKEN_KEY)).toBeNull();
    mockRpc.mockClear();
    await expect(unregisterStartToken()).resolves.toBeNull();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('no token remembered: nothing is sent', async () => {
    await expect(unregisterStartToken()).resolves.toBeNull();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('keeps it when the server could not be reached, and says why', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await registerStartToken(token);
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    await expect(unregisterStartToken()).resolves.toBe('offline');
    expect(await AsyncStorage.getItem(START_TOKEN_KEY)).toBe(token);
  });

  it('a storage failure never stops registering or removing', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    const setItem = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    await expect(registerStartToken(token)).resolves.toBeNull();
    expect(mockRpc).toHaveBeenLastCalledWith('register_live_activity_start_token', { p_token: token });
    setItem.mockRestore();
    const getItem = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
    await expect(unregisterStartToken()).resolves.toBeNull();
    getItem.mockRestore();
  });
});
