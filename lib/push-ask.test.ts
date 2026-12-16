// The push ask (Panos, 16 December; spec 05 section 19).
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Linking } from 'react-native';

import {
  ASK_LATER_MS,
  ASK_LATER_UNTIL_KEY,
  ASK_NEVER_KEY,
  answerLater,
  answerNever,
  markAsked,
  resetPushAskSession,
  shouldAsk,
  syncPushQuietly,
  turnOnPush,
} from '@/lib/push-ask';

const mockRegister = jest.fn();
jest.mock('@/lib/push-notifications', () => ({
  registerForPushNotifications: (id: string) => mockRegister(id),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

let mockIsDevice = true;
jest.mock('expo-device', () => ({
  get isDevice() {
    return mockIsDevice;
  },
}));

jest.mock('expo-notifications', () => ({ getPermissionsAsync: jest.fn() }));
const getPermissions = Notifications.getPermissionsAsync as jest.Mock;

const mockStore = new Map<string, string>();
jest.mock('@/lib/preferences', () => ({
  preferences: {
    isPushNotificationsEnabled: () => mockStore.get('push') === 'true',
    isPushTurnedOff: () => mockStore.get('push') === 'false',
    setPushNotificationsEnabled: (on: boolean) => mockStore.set('push', on ? 'true' : 'false'),
    forgetPushTurnedOff: () => {
      if (mockStore.get('push') === 'false') mockStore.delete('push');
    },
  },
}));

function permission(status: 'granted' | 'denied' | 'undetermined', canAskAgain = status !== 'denied') {
  getPermissions.mockResolvedValue({ status, canAskAgain });
}

const NOW = new Date('2026-12-16T18:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  jest.clearAllMocks();
  resetPushAskSession();
  mockStore.clear();
  mockRegister.mockReset().mockResolvedValue({ ok: true });
  mockIsDevice = true;
  await AsyncStorage.clear();
  jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('shouldAsk', () => {
  it('asks when push is off for this phone', async () => {
    permission('undetermined');
    expect(await shouldAsk(NOW)).toBe(true);
    permission('denied');
    expect(await shouldAsk(NOW)).toBe(true);
  });

  it('never asks when push is on', async () => {
    permission('granted');
    expect(await shouldAsk(NOW)).toBe(false);
  });

  it('asks a player who turned push off in Settings, though the phone allows it', async () => {
    permission('granted');
    mockStore.set('push', 'false');
    expect(await shouldAsk(NOW)).toBe(true);
  });

  it('never asks again after "Don\'t ask again"', async () => {
    permission('undetermined');
    await answerNever();
    expect(await AsyncStorage.getItem(ASK_NEVER_KEY)).toBe('true');
    expect(await shouldAsk(NOW)).toBe(false);
    expect(await shouldAsk(new Date(NOW.getTime() + 365 * DAY))).toBe(false);
  });

  it('waits 3 days after "Ask me later", then asks at the next notification', async () => {
    permission('undetermined');
    await answerLater(NOW);
    expect(ASK_LATER_MS).toBe(3 * DAY);
    expect(await AsyncStorage.getItem(ASK_LATER_UNTIL_KEY)).toBe(String(NOW.getTime() + 3 * DAY));
    resetPushAskSession();
    expect(await shouldAsk(new Date(NOW.getTime() + 3 * DAY - 1))).toBe(false);
    expect(await shouldAsk(new Date(NOW.getTime() + 3 * DAY))).toBe(true);
  });

  it('asks at most once an app session', async () => {
    permission('undetermined');
    expect(await shouldAsk(NOW)).toBe(true);
    markAsked();
    expect(await shouldAsk(NOW)).toBe(false);
    resetPushAskSession();
    expect(await shouldAsk(NOW)).toBe(true);
  });

  it('never asks on a simulator, where push cannot work', async () => {
    mockIsDevice = false;
    permission('undetermined');
    expect(await shouldAsk(NOW)).toBe(false);
  });

  it('does not ask when the stored answer cannot be read', async () => {
    permission('undetermined');
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('broken'));
    expect(await shouldAsk(NOW)).toBe(false);
  });
});

describe('turnOnPush', () => {
  it('asks the phone when it has not asked yet, and saves the token', async () => {
    permission('undetermined');
    expect(await turnOnPush('p1')).toBe('registered');
    expect(mockRegister).toHaveBeenCalledWith('p1');
    expect(mockStore.get('push')).toBe('true');
    expect(Linking.openSettings).not.toHaveBeenCalled();
  });

  it("opens the phone's settings for Futty when the phone already refused", async () => {
    permission('denied', false);
    expect(await turnOnPush('p1')).toBe('opened_settings');
    expect(Linking.openSettings).toHaveBeenCalledTimes(1);
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it('asks the phone again where it still can (Android asks twice)', async () => {
    permission('denied', true);
    expect(await turnOnPush('p1')).toBe('registered');
    expect(mockRegister).toHaveBeenCalledWith('p1');
    expect(Linking.openSettings).not.toHaveBeenCalled();
  });

  it('leaves push off when the player refuses the phone\'s prompt', async () => {
    permission('undetermined');
    mockRegister.mockResolvedValue({ ok: false, reason: 'permission_denied' });
    expect(await turnOnPush('p1')).toBe('failed');
    expect(mockStore.get('push')).toBeUndefined();
  });

  it('after Settings went to the phone settings, a later allow registers quietly', async () => {
    mockStore.set('push', 'false');
    permission('denied', false);
    await turnOnPush('p1');
    permission('granted');
    await syncPushQuietly('p1');
    expect(mockRegister).toHaveBeenCalledWith('p1');
  });
});

describe('syncPushQuietly', () => {
  it('registers quietly when the phone allows push but this player has no token yet', async () => {
    permission('granted');
    expect(await syncPushQuietly('p1')).toBe(true);
    expect(mockRegister).toHaveBeenCalledWith('p1');
    expect(mockStore.get('push')).toBe('true');
  });

  it('registers once an app session for each player', async () => {
    permission('granted');
    await syncPushQuietly('p1');
    await syncPushQuietly('p1');
    await syncPushQuietly('p2');
    expect(mockRegister.mock.calls).toEqual([['p1'], ['p2']]);
  });

  it('tries again later in the session when registering failed', async () => {
    permission('granted');
    mockRegister.mockResolvedValueOnce({ ok: false, reason: 'offline' });
    expect(await syncPushQuietly('p1')).toBe(false);
    expect(await syncPushQuietly('p1')).toBe(true);
  });

  it('never registers without the phone\'s permission', async () => {
    permission('undetermined');
    expect(await syncPushQuietly('p1')).toBe(false);
    permission('denied');
    expect(await syncPushQuietly('p1')).toBe(false);
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it('never turns push back on for a player who turned it off in Settings', async () => {
    permission('granted');
    mockStore.set('push', 'false');
    expect(await syncPushQuietly('p1')).toBe(false);
    expect(mockRegister).not.toHaveBeenCalled();
  });
});
