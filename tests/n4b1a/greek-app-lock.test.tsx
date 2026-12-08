// N4b-1a: the phone's own unlock sheet shows Futty's prompt and its Cancel
// button in the phone's language, read when the sheet opens.
import { act, renderHook } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import type { PropsWithChildren } from 'react';

import { AppLockProvider, useAppLock } from '@/lib/app-lock';
import { i18n } from '@/lib/i18n';

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(async () => true),
  isEnrolledAsync: jest.fn(async () => true),
  supportedAuthenticationTypesAsync: jest.fn(async () => [2]),
  authenticateAsync: jest.fn(async () => ({ success: true })),
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2 },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/lib/preferences', () => ({
  preferences: { isBiometricLockEnabled: () => false, setBiometricLockEnabled: jest.fn() },
}));

const authenticateAsync = LocalAuthentication.authenticateAsync as jest.Mock;
const wrapper = ({ children }: PropsWithChildren) => <AppLockProvider>{children}</AppLockProvider>;

afterEach(() => i18n.changeLanguage('en'));

async function prompts() {
  authenticateAsync.mockClear();
  const { result } = await renderHook(() => useAppLock(), { wrapper });
  await act(async () => {});
  await act(async () => {
    await result.current.unlock();
  });
  await act(async () => {
    await result.current.setEnabled(true);
  });
  return authenticateAsync.mock.calls.map(([options]) => [options.promptMessage, options.cancelLabel]);
}

describe('the unlock sheet', () => {
  it('in English, word for word as before', async () => {
    expect(await prompts()).toEqual([
      ['Unlock futty', 'Cancel'],
      ['Confirm to turn on app lock', 'Cancel'],
    ]);
  });

  it('in Greek after the language switches', async () => {
    await i18n.changeLanguage('el');
    expect(await prompts()).toEqual([
      ['Ξεκλείδωσε το Futty', 'Άκυρο'],
      ['Επιβεβαίωσε για να ενεργοποιηθεί το κλείδωμα εφαρμογής', 'Άκυρο'],
    ]);
  });

  it('the method stays the id the screens map (Face ID is Apple’s name)', async () => {
    const { result } = await renderHook(() => useAppLock(), { wrapper });
    await act(async () => {});
    expect(result.current.label).toBe('Face ID');
  });
});
