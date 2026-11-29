// S20A (c): an invite link opened while signed out is redeemed on Home once
// he's in, once, and its line shows in a banner he can dismiss.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { InviteLinkBanner } from '@/components/home/invite-link-banner';

const CODE = 'Ab3dE6gH9k';
const mockRedeem = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
let mockFocus: (() => void) | null = null;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useFocusEffect: (effect: () => void) => {
      mockFocus = effect;
      useEffect(effect, [effect]);
    },
  };
});
jest.mock('@/lib/invite-links', () => ({
  ...jest.requireActual('@/lib/invite-links'),
  redeemInviteLink: (...a: unknown[]) => mockRedeem(...a),
}));

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockRedeem.mockResolvedValue({ result: 'request_sent', ownerId: 'p1', ownerUsername: 'ann' });
});

describe('Home: the invite link banner', () => {
  it('no stored code: nothing shown, no server call', async () => {
    await render(<InviteLinkBanner />);
    await act(async () => undefined);
    expect(mockRedeem).not.toHaveBeenCalled();
    expect(screen.queryByTestId('home-invite-link-banner')).toBeNull();
  });

  it('a stored code: redeemed once, its line in the banner', async () => {
    await AsyncStorage.setItem('futty.pendingInviteCode', CODE);
    await render(<InviteLinkBanner />);
    await waitFor(() => expect(screen.getByText('Friend request sent.')).toBeTruthy());
    expect(mockRedeem).toHaveBeenCalledWith(CODE);
    expect(screen.getByTestId('home-invite-link-banner')).toBeTruthy();

    // Back on Home again: nothing left to redeem.
    await act(async () => mockFocus?.());
    expect(mockRedeem).toHaveBeenCalledTimes(1);
  });

  it('dismissed: gone', async () => {
    await AsyncStorage.setItem('futty.pendingInviteCode', CODE);
    await render(<InviteLinkBanner />);
    await waitFor(() => expect(screen.getByTestId('home-invite-link-banner')).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('home-invite-link-banner')).toBeNull();
  });

  it('a refusal shows its line', async () => {
    await AsyncStorage.setItem('futty.pendingInviteCode', CODE);
    mockRedeem.mockResolvedValue({ result: 'link_not_found', ownerId: null, ownerUsername: null });
    await render(<InviteLinkBanner />);
    await waitFor(() => expect(screen.getByText('This link no longer works. Ask for a new one.')).toBeTruthy());
  });

  it('no date of birth yet (needs_dob): the code is kept and nothing shows; once it is saved, the next focus redeems it once', async () => {
    await AsyncStorage.setItem('futty.pendingInviteCode', CODE);
    mockRedeem.mockResolvedValueOnce({ result: 'needs_dob', ownerId: null, ownerUsername: null });
    await render(<InviteLinkBanner />);
    await waitFor(() => expect(mockRedeem).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect(await AsyncStorage.getItem('futty.pendingInviteCode')).toBe(CODE));
    expect(screen.queryByTestId('home-invite-link-banner')).toBeNull();

    // The date of birth is saved; back on Home.
    await act(async () => mockFocus?.());
    await waitFor(() => expect(screen.getByText('Friend request sent.')).toBeTruthy());
    expect(mockRedeem).toHaveBeenCalledTimes(2);
    expect(mockRedeem).toHaveBeenLastCalledWith(CODE);

    await act(async () => mockFocus?.());
    expect(mockRedeem).toHaveBeenCalledTimes(2);
  });

  it('a failed call: one line and Try again, which redeems the same code again', async () => {
    await AsyncStorage.setItem('futty.pendingInviteCode', CODE);
    mockRedeem.mockResolvedValueOnce({ error: 'network' });
    await render(<InviteLinkBanner />);
    await waitFor(() => expect(screen.getByText('Couldn’t open this link. Try again.')).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByText('Friend request sent.')).toBeTruthy());
    expect(mockRedeem).toHaveBeenNthCalledWith(2, CODE);
  });
});
