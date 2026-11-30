import { mockAuth, pending } from './mocks';

import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { router } from 'expo-router';

import ResetPasswordScreen from '@/app/reset-password';

import { expectWordsRules } from '../words';

const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.session = { user: { email: 'player@futty.cy' } };
  mockAuth.recoveryError = null;
});

afterAll(() => {
  mockAuth.session = null;
});

describe('Reset password', () => {
  it('empty and short password: inline errors', async () => {
    await render(<ResetPasswordScreen />);
    await fireEvent(screen.getByLabelText('New password'), 'blur');
    expect(screen.getByText('Choose a password.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('New password'), 'short');
    expect(screen.getByText('Password must be at least 8 characters.')).toBeTruthy();
    await fireEvent(screen.getByLabelText('Confirm new password'), 'blur');
    expect(screen.getByText('Enter the password again.')).toBeTruthy();
  });

  it('passwords that do not match: one line, on submit', async () => {
    await render(<ResetPasswordScreen />);
    await fireEvent.changeText(screen.getByLabelText('New password'), 'long enough');
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), 'different one');
    await fireEvent.press(button('Update password'));
    expect(screen.getByText("Passwords don't match. Try again.")).toBeTruthy();
    expect(mockAuth.updatePassword).not.toHaveBeenCalled();
  });

  it('updates once with loading, then ends recovery', async () => {
    const request = pending();
    mockAuth.updatePassword.mockReturnValue(request.promise);
    await render(<ResetPasswordScreen />);
    await fireEvent.changeText(screen.getByLabelText('New password'), 'long enough');
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), 'long enough');
    await fireEvent.press(button('Update password'));
    expect(button('Update password').props.accessibilityState).toMatchObject({ busy: true });
    await fireEvent.press(button('Update password'));
    await act(async () => request.resolve());
    expect(mockAuth.updatePassword).toHaveBeenCalledTimes(1);
    expect(mockAuth.endRecovery).toHaveBeenCalled();
  });

  it('an expired link still offers a new one', async () => {
    mockAuth.recoveryError = 'That link has expired.';
    await render(<ResetPasswordScreen />);
    expect(screen.getByText('Link expired')).toBeTruthy();
    expect(button('Request new link')).toBeTruthy();
  });

  it('Words: the form names the account with no intro sentence', async () => {
    await render(<ResetPasswordScreen />);
    expect(screen.getAllByText('New password').length).toBeGreaterThan(0);
    expect(screen.getByText('player@futty.cy')).toBeTruthy();
    expect(screen.queryByText(/Choose a new password for/)).toBeNull();
    expectWordsRules();
  });

  it('Words: the expired link state', async () => {
    mockAuth.recoveryError = 'This link has expired. Request a new one.';
    await render(<ResetPasswordScreen />);
    expectWordsRules();
    await fireEvent.press(button('Request new link'));
    expect(router.replace).toHaveBeenCalledWith('/forgot-password');
  });

  it('opened without the link: one line, and Sign in', async () => {
    mockAuth.session = null;
    await render(<ResetPasswordScreen />);
    expect(screen.getByText('Open reset link')).toBeTruthy();
    expect(screen.getByText('Open the link from your reset email on this phone.')).toBeTruthy();
    expectWordsRules();
    await fireEvent.press(button('Sign in'));
    expect(router.replace).toHaveBeenCalledWith('/sign-in');
  });
});
