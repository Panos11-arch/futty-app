// N4: the language Futty uses is saved on the signed-in player's profile,
// once per player and language, again when it changes, and never signed out.
import { act, render, screen } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { LanguageSync } from '@/components/language-sync';
import { i18n, setLanguage } from '@/lib/i18n';

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-GB', languageCode: 'en' }] }));
jest.mock('@/lib/auth-storage', () => {
  const map = new Map<string, string>();
  return {
    authStorage: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    },
  };
});

const mockRpc = jest.fn();
const mockUpdateUser = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    auth: { updateUser: (...args: unknown[]) => mockUpdateUser(...args) },
  },
}));

let mockUser: { id: string; user_metadata?: Record<string, unknown> } | null = { id: 'me' };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));

const appStateListeners: ((state: AppStateStatus) => void)[] = [];
jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
  appStateListeners.push(listener as (state: AppStateStatus) => void);
  return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
});

const comeBackToFront = () =>
  act(async () => {
    appStateListeners.forEach((l) => l('active'));
  });
const flush = () => act(async () => {});

beforeEach(async () => {
  mockRpc.mockReset().mockResolvedValue({ error: null });
  mockUpdateUser.mockReset().mockResolvedValue({ error: null });
  mockUser = { id: 'me', user_metadata: { language: 'en' } };
  appStateListeners.length = 0;
  await i18n.changeLanguage('en');
});

it('saves the language once a player is signed in', async () => {
  await render(<LanguageSync />);
  await flush();
  expect(mockRpc).toHaveBeenCalledTimes(1);
  expect(mockRpc).toHaveBeenCalledWith('set_my_language', { p_language: 'en' });
  await screen.unmount();
});

it('never saves anything signed out', async () => {
  mockUser = null;
  await render(<LanguageSync />);
  await flush();
  expect(mockRpc).not.toHaveBeenCalled();
  await screen.unmount();
});

it('saves again when the language changes, and not again for the same one', async () => {
  await render(<LanguageSync />);
  await flush();
  await act(async () => {
    await i18n.changeLanguage('el');
  });
  expect(mockRpc).toHaveBeenLastCalledWith('set_my_language', { p_language: 'el' });
  expect(mockRpc).toHaveBeenCalledTimes(2);
  await screen.rerender(<LanguageSync />);
  await comeBackToFront();
  await flush();
  expect(mockRpc).toHaveBeenCalledTimes(2);
  await screen.unmount();
});

it('keeps quiet when saving fails, and tries again when Futty comes back to the front', async () => {
  mockRpc.mockResolvedValueOnce({ error: { message: 'offline' } });
  await render(<LanguageSync />);
  await flush();
  expect(mockRpc).toHaveBeenCalledTimes(1);
  await comeBackToFront();
  await flush();
  expect(mockRpc).toHaveBeenCalledTimes(2);
  expect(mockRpc).toHaveBeenLastCalledWith('set_my_language', { p_language: 'en' });
  await screen.unmount();
});

it('tries again after a network error too', async () => {
  mockRpc.mockRejectedValueOnce(new Error('network'));
  await render(<LanguageSync />);
  await flush();
  await comeBackToFront();
  await flush();
  expect(mockRpc).toHaveBeenCalledTimes(2);
  await screen.unmount();
});

// N4c-2c: the auth emails choose their language from user metadata.
describe('the language in user metadata', () => {
  it('is set when it differs from the language Futty uses', async () => {
    mockUser = { id: 'me', user_metadata: { username: 'panos', language: 'en' } };
    await i18n.changeLanguage('el');
    await render(<LanguageSync />);
    await flush();
    expect(mockRpc).toHaveBeenCalledWith('set_my_language', { p_language: 'el' });
    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    expect(mockUpdateUser).toHaveBeenCalledWith({ data: { language: 'el' } });
    await screen.unmount();
  });

  it('is filled in for an account that has none yet', async () => {
    mockUser = { id: 'me', user_metadata: { username: 'panos' } };
    await render(<LanguageSync />);
    await flush();
    expect(mockUpdateUser).toHaveBeenCalledWith({ data: { language: 'en' } });
    await screen.unmount();
  });

  it('is left alone when it already matches', async () => {
    await render(<LanguageSync />);
    await flush();
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockUpdateUser).not.toHaveBeenCalled();
    await screen.unmount();
  });

  it('is not set when saving on the profile fails', async () => {
    mockUser = { id: 'me', user_metadata: {} };
    mockRpc.mockResolvedValueOnce({ error: { message: 'offline' } });
    await render(<LanguageSync />);
    await flush();
    expect(mockUpdateUser).not.toHaveBeenCalled();
    await screen.unmount();
  });

  it('is not set again for the same player and language, even when the user object changes', async () => {
    mockUser = { id: 'me', user_metadata: {} };
    await render(<LanguageSync />);
    await flush();
    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    // USER_UPDATED hands back a new user object for the same player.
    mockUser = { id: 'me', user_metadata: { language: 'en' } };
    await screen.rerender(<LanguageSync />);
    await comeBackToFront();
    await flush();
    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    await screen.unmount();
  });

  it('is tried again when Futty comes back to the front after a failed update', async () => {
    mockUser = { id: 'me', user_metadata: {} };
    mockUpdateUser.mockResolvedValueOnce({ error: { message: 'offline' } });
    await render(<LanguageSync />);
    await flush();
    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    await comeBackToFront();
    await flush();
    expect(mockUpdateUser).toHaveBeenCalledTimes(2);
    expect(mockUpdateUser).toHaveBeenLastCalledWith({ data: { language: 'en' } });
    await screen.unmount();
  });

  it('is tried again after a network error too', async () => {
    mockUser = { id: 'me', user_metadata: {} };
    mockUpdateUser.mockRejectedValueOnce(new Error('network'));
    await render(<LanguageSync />);
    await flush();
    await comeBackToFront();
    await flush();
    expect(mockUpdateUser).toHaveBeenCalledTimes(2);
    await screen.unmount();
  });
});

// LANGUAGE (Panos, 11 December): the choice in Settings › Language is the
// profile's language, so emails and notifications follow it; with Same as the
// phone it's the phone's again.
describe('the choice in Settings › Language', () => {
  afterEach(() => {
    setLanguage('phone');
  });

  it('updates profiles.language and the user metadata each time', async () => {
    await render(<LanguageSync />);
    await flush();
    expect(mockRpc).toHaveBeenLastCalledWith('set_my_language', { p_language: 'en' });

    await act(async () => {
      setLanguage('el');
    });
    await flush();
    expect(mockRpc).toHaveBeenLastCalledWith('set_my_language', { p_language: 'el' });
    expect(mockUpdateUser).toHaveBeenLastCalledWith({ data: { language: 'el' } });

    await act(async () => {
      setLanguage('en');
    });
    await flush();
    expect(mockRpc).toHaveBeenLastCalledWith('set_my_language', { p_language: 'en' });

    // The phone here is English: Same as the phone keeps English, so nothing new is sent.
    await act(async () => {
      setLanguage('phone');
    });
    await flush();
    expect(mockRpc).toHaveBeenCalledTimes(3);
    await screen.unmount();
  });

  it('keeps a fixed language on the profile when Futty comes back to the front', async () => {
    await act(async () => {
      setLanguage('el');
    });
    await render(<LanguageSync />);
    await flush();
    await comeBackToFront();
    await flush();
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith('set_my_language', { p_language: 'el' });
    await screen.unmount();
  });
});
