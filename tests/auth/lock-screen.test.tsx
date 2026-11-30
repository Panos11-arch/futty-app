import { mockAuth, pending } from './mocks';

import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { LockScreen } from '@/components/lock-screen';

import { expectWordsRules } from '../words';

const mockUnlock = jest.fn();
jest.mock('@/lib/app-lock', () => ({ useAppLock: () => ({ unlock: mockUnlock, label: 'Face ID' }) }));

const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => jest.clearAllMocks());

describe('Lock screen', () => {
  it('prompts on open, shows loading, and cannot unlock twice at once', async () => {
    const request = pending<boolean>();
    mockUnlock.mockReturnValue(request.promise);
    await render(<LockScreen />);
    expect(mockUnlock).toHaveBeenCalledTimes(1);
    expect(button('Use Face ID').props.accessibilityState).toMatchObject({ busy: true });
    await fireEvent.press(button('Use Face ID'));
    expect(mockUnlock).toHaveBeenCalledTimes(1);
    await act(async () => request.resolve(false));
    expect(screen.getByText('Not recognised. Try again, or sign out.')).toBeTruthy();
  });

  it('signs out', async () => {
    mockUnlock.mockResolvedValue(false);
    await render(<LockScreen />);
    await act(async () => {});
    await fireEvent.press(button('Sign out'));
    expect(mockAuth.signOut).toHaveBeenCalled();
  });

  it('Words: a title and one button, no intro line', async () => {
    mockUnlock.mockResolvedValue(false);
    await render(<LockScreen />);
    await act(async () => {});
    expect(screen.getByText('Locked')).toBeTruthy();
    expect(screen.queryByText(/to get back in/)).toBeNull();
    expectWordsRules();
  });
});
