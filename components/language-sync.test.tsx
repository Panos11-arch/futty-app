// N4: the language Futty uses is saved on the signed-in player's profile,
// once per player and language, again when it changes, and never signed out.
import { act, render, screen } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { LanguageSync } from '@/components/language-sync';
import { i18n } from '@/lib/i18n';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

let mockUser: { id: string } | null = { id: 'me' };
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
  mockUser = { id: 'me' };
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
