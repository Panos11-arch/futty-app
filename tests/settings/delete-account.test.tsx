// Settings → Delete account: when the server refuses, the reason is shown with
// a button to where the player can sort it out (spec 13 "Deleting an account").
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import SettingsScreen from '@/app/account/settings/index';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), replace: (...a: unknown[]) => mockReplace(...a) },
  // N4: the screen sets its own (translated) title.
  Stack: { Screen: () => null },
}));

const mockDelete = jest.fn();
jest.mock('@/lib/account', () => ({ deleteMyAccount: () => mockDelete() }));

const mockSignOut = jest.fn(() => Promise.resolve());
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ signOut: mockSignOut }) }));

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  // LANGUAGE: Settings now holds the language sheet, which reads the insets.
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});

async function deleteAndConfirm() {
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
    buttons?.find((b) => b.style === 'destructive')?.onPress?.();
  });
  await fireEvent.press(screen.getByText('Delete account'));
}

beforeEach(() => jest.clearAllMocks());

it('money owed: shows the amount and a button to Payments', async () => {
  mockDelete.mockResolvedValue({ message: 'You owe €6.80. Pay it from Payments, then try again.', fix: 'payments' });
  await render(<SettingsScreen />);
  await deleteAndConfirm();
  expect(await screen.findByText('You owe €6.80. Pay it from Payments, then try again.')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('settings-delete-fix'));
  expect(mockPush).toHaveBeenCalledWith('/account/payments/owed');
  expect(screen.getByText('Open Payments')).toBeTruthy();
  expect(mockSignOut).not.toHaveBeenCalled();
});

it('upcoming games: shows the message and a button to My bookings', async () => {
  mockDelete.mockResolvedValue({ message: 'You still have upcoming games.', fix: 'bookings' });
  await render(<SettingsScreen />);
  await deleteAndConfirm();
  expect(await screen.findByText('You still have upcoming games.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Open My bookings'));
  expect(mockPush).toHaveBeenCalledWith('/my-bookings');
});

it('another error: the message only, no button', async () => {
  mockDelete.mockResolvedValue({ message: 'Could not reach Futty.', fix: null });
  await render(<SettingsScreen />);
  await deleteAndConfirm();
  expect(await screen.findByText('Could not reach Futty.')).toBeTruthy();
  expect(screen.queryByTestId('settings-delete-fix')).toBeNull();
});

it('deleted: signs out and goes to sign-in', async () => {
  mockDelete.mockResolvedValue(null);
  await render(<SettingsScreen />);
  await deleteAndConfirm();
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/sign-in'));
  expect(mockSignOut).toHaveBeenCalled();
});

it('the confirmation is one line; the details are in Help', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await render(<SettingsScreen />);
  await fireEvent.press(screen.getByText('Delete account'));
  expect(alert).toHaveBeenCalledWith('Delete your account?', 'This can’t be undone.', expect.any(Array));
  expect(mockDelete).not.toHaveBeenCalled();
});
