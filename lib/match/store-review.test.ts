import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';

import { ASKED_ON_KEY, maybeAskForStoreReview, MIN_PLAYED_GAMES, rateFuttyUrl } from '@/lib/match/store-review';

let mockUserId: string | null = 'me';
let mockAppearances: number | null = 3;
let mockStatsError: unknown = null;
const mockStatsCalls: unknown[][] = [];

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () =>
        Promise.resolve({ data: { session: mockUserId ? { user: { id: mockUserId } } : null }, error: null }),
    },
  },
}));
jest.mock('@/lib/match/stats-api', () => ({
  getPlayerSeasonStats: (...args: unknown[]) => {
    mockStatsCalls.push(args);
    return Promise.resolve({
      stats: mockAppearances === null ? null : { appearances: mockAppearances },
      error: mockStatsError,
    });
  },
}));
jest.mock('expo-store-review', () => ({
  isAvailableAsync: jest.fn(),
  requestReview: jest.fn(),
  storeUrl: jest.fn(),
}));

const isAvailable = StoreReview.isAvailableAsync as jest.Mock;
const requestReview = StoreReview.requestReview as jest.Mock;
const storeUrl = StoreReview.storeUrl as jest.Mock;

// 5 December, 23:30 in Cyprus (21:30 UTC) and 00:30 on the 6th (22:30 UTC).
const LATE_ON_THE_5TH = new Date('2026-12-05T21:30:00Z');
const JUST_AFTER_MIDNIGHT = new Date('2026-12-05T22:30:00Z');

beforeEach(async () => {
  jest.clearAllMocks();
  mockStatsCalls.length = 0;
  mockUserId = 'me';
  mockAppearances = 3;
  mockStatsError = null;
  isAvailable.mockResolvedValue(true);
  requestReview.mockResolvedValue(undefined);
  await AsyncStorage.clear();
});

describe('maybeAskForStoreReview (spec 05 section 17: the store rating pop-up)', () => {
  it('asks the phone for a player with 3 played games', async () => {
    expect(MIN_PLAYED_GAMES).toBe(3);
    await maybeAskForStoreReview(LATE_ON_THE_5TH);
    expect(requestReview).toHaveBeenCalledTimes(1);
  });

  it('reads the played games from the server, all time, for the signed-in player', async () => {
    await maybeAskForStoreReview(LATE_ON_THE_5TH);
    expect(mockStatsCalls).toEqual([['me', { kind: 'all' }]]);
  });

  it('does not ask with 2 played games', async () => {
    mockAppearances = 2;
    await maybeAskForStoreReview(LATE_ON_THE_5TH);
    expect(requestReview).not.toHaveBeenCalled();
  });

  it('does not ask with no confirmed games (no stats row)', async () => {
    mockAppearances = null;
    await maybeAskForStoreReview(LATE_ON_THE_5TH);
    expect(requestReview).not.toHaveBeenCalled();
  });

  it('does not ask when the count cannot be read', async () => {
    mockStatsError = { message: 'network' };
    await maybeAskForStoreReview(LATE_ON_THE_5TH);
    expect(requestReview).not.toHaveBeenCalled();
  });

  it('does not ask when signed out', async () => {
    mockUserId = null;
    await maybeAskForStoreReview(LATE_ON_THE_5TH);
    expect(requestReview).not.toHaveBeenCalled();
    expect(mockStatsCalls).toEqual([]);
  });

  it('does not ask when the phone says it cannot (isAvailableAsync false)', async () => {
    isAvailable.mockResolvedValue(false);
    await maybeAskForStoreReview(LATE_ON_THE_5TH);
    expect(requestReview).not.toHaveBeenCalled();
  });

  it('asks at most once a Cyprus day, and again the next Cyprus day', async () => {
    await maybeAskForStoreReview(LATE_ON_THE_5TH);
    await maybeAskForStoreReview(LATE_ON_THE_5TH);
    expect(requestReview).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem(ASKED_ON_KEY)).toBe('2026-12-05');
    // 00:30 on the 6th in Cyprus is still the 5th in UTC: a new Cyprus day.
    await maybeAskForStoreReview(JUST_AFTER_MIDNIGHT);
    expect(requestReview).toHaveBeenCalledTimes(2);
  });

  it('never throws, and shows nothing of its own, when the phone fails', async () => {
    requestReview.mockRejectedValue(new Error('ERR_STORE_REVIEW_FAILED'));
    await expect(maybeAskForStoreReview(LATE_ON_THE_5TH)).resolves.toBeUndefined();
  });

  it('a broken store on the phone means no ask, not an ask every time', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('broken'));
    await maybeAskForStoreReview(LATE_ON_THE_5TH);
    expect(requestReview).not.toHaveBeenCalled();
  });
});

describe('rateFuttyUrl (the menu row)', () => {
  it('is the store link from app.json', () => {
    storeUrl.mockReturnValue('https://apps.apple.com/app/id123');
    expect(rateFuttyUrl()).toBe('https://apps.apple.com/app/id123');
  });

  it.each([null, undefined, '', '  '])('is null with no store link (%p)', (value) => {
    storeUrl.mockReturnValue(value);
    expect(rateFuttyUrl()).toBeNull();
  });

  it('is null if reading it throws', () => {
    storeUrl.mockImplementation(() => {
      throw new Error('no config');
    });
    expect(rateFuttyUrl()).toBeNull();
  });
});
