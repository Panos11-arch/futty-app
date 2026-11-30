// S20A (c): futty.app/i/<code> opens app/i/[code]. Signed out, the code is
// kept and sign-in opens (Home redeems it once he's in); signed in, the link
// is redeemed and the screen says what happened in one line.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import InviteLinkScreen from '@/app/i/[code]';
import { withTheme } from '@/components/ui/test-utils';
import { openedProfiles } from '../profile-sheet-mock';
// S22: who the profile sheet was opened for.
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());

const CODE = 'Ab3dE6gH9k';
let mockUser: { id: string } | null = { id: 'me' };
let mockParams: Record<string, string> = { code: CODE };
const mockRedeem = jest.fn();
const mockSave = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
// The profile sheet's frame (S22) reads the safe area.
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/invite-links', () => ({
  ...jest.requireActual('@/lib/invite-links'),
  redeemInviteLink: (...a: unknown[]) => mockRedeem(...a),
  savePendingInviteCode: (...a: unknown[]) => mockSave(...a),
}));

const sent = { result: 'request_sent', ownerId: 'p-ann', ownerUsername: 'ann' };

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: 'me' };
  mockParams = { code: CODE };
  mockRedeem.mockResolvedValue(sent);
  mockSave.mockResolvedValue(undefined);
});

async function open() {
  await render(withTheme(<InviteLinkScreen />));
}

describe('Invite link screen', () => {
  it('signed out: keeps the code and opens sign-in, without redeeming', async () => {
    mockUser = null;
    await open();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/sign-in'));
    expect(mockSave).toHaveBeenCalledWith(CODE);
    expect(mockRedeem).not.toHaveBeenCalled();
  });

  it('signed out with a malformed code: nothing kept, still sign-in', async () => {
    mockUser = null;
    mockParams = { code: 'nope' };
    await open();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/sign-in'));
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('signed in: loading, then the line, the owner and Done', async () => {
    let resolve: (v: unknown) => void = () => undefined;
    mockRedeem.mockReturnValue(new Promise((r) => (resolve = r)));
    await open();
    expect(screen.getByTestId('invite-link-screen')).toBeTruthy();
    expect(screen.getByTestId('invite-link-loading')).toBeTruthy();
    expect(mockRedeem).toHaveBeenCalledWith(CODE);
    await act(async () => resolve(sent));
    expect(screen.getByText('Friend request sent.')).toBeTruthy();
    expect(screen.getByTestId('invite-link-owner')).toBeTruthy();
    expect(screen.getByText('@ann')).toBeTruthy();
    expect(screen.queryByTestId('invite-link-open-friends')).toBeNull();
    await fireEvent.press(screen.getByTestId('invite-link-done'));
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('Done goes back when there is somewhere to go back to', async () => {
    (router.canGoBack as jest.Mock).mockReturnValueOnce(true);
    await open();
    await waitFor(() => expect(screen.getByText('Friend request sent.')).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(router.back).toHaveBeenCalled();
  });

  it('the owner’s name opens the profile sheet (S22)', async () => {
    await open();
    await waitFor(() => expect(screen.getByText('@ann')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('invite-link-owner'));
    expect(openedProfiles.at(-1)).toEqual({ profileId: 'p-ann' });
    expect(router.push).not.toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'p-ann' } });
  });

  it.each([
    ['already_requested', 'Friend request already sent.'],
    ['already_friends', 'You’re already friends.'],
    ['game_invite_sent', 'Game invite sent. Check your notifications.'],
    ['already_in_booking', 'You’re already in this game.'],
    ['already_invited', 'You’re already invited to this game.'],
    ['player_left_game', 'You left this game.'],
  ])('%s: its line and Done', async (result, line) => {
    mockRedeem.mockResolvedValue({ ...sent, result });
    await open();
    await waitFor(() => expect(screen.getByText(line)).toBeTruthy());
    expect(screen.getByTestId('invite-link-done')).toBeTruthy();
    expect(screen.getByTestId('invite-link-owner')).toBeTruthy();
  });

  it('request_incoming: its line and Open friends', async () => {
    mockRedeem.mockResolvedValue({ ...sent, result: 'request_incoming' });
    await open();
    await waitFor(() => expect(screen.getByText('They already asked you. Accept in Friends.')).toBeTruthy());
    expect(screen.queryByTestId('invite-link-done')).toBeNull();
    await fireEvent.press(screen.getByTestId('invite-link-open-friends'));
    expect(router.replace).toHaveBeenCalledWith('/friends');
  });

  it.each([
    ['link_not_found', 'This link no longer works. Ask for a new one.'],
    ['own_link', 'This is your own invite link.'],
    ['blocked', 'You can’t add this player.'],
    ['age_pair_refused', 'You can’t add this player.'],
  ])('a refusal (%s) shows its line and no owner', async (result, line) => {
    mockRedeem.mockResolvedValue({ result, ownerId: null, ownerUsername: null });
    await open();
    await waitFor(() => expect(screen.getByText(line)).toBeTruthy());
    expect(screen.queryByTestId('invite-link-owner')).toBeNull();
    expect(screen.getByTestId('invite-link-done')).toBeTruthy();
  });

  it('no date of birth yet (needs_dob): keeps the code and opens the date of birth, no error', async () => {
    mockRedeem.mockResolvedValue({ result: 'needs_dob', ownerId: null, ownerUsername: null });
    await open();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/date-of-birth'));
    expect(mockSave).toHaveBeenCalledWith(CODE);
    expect(mockSave.mock.invocationCallOrder[0]).toBeLessThan((router.replace as jest.Mock).mock.invocationCallOrder[0]);
    expect(mockRedeem).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Couldn’t open this link. Try again.')).toBeNull();
    expect(screen.queryByTestId('invite-link-retry')).toBeNull();
    expect(screen.queryByTestId('invite-link-done')).toBeNull();
  });

  it('other results never keep the code', async () => {
    mockRedeem.mockResolvedValue({ result: 'blocked', ownerId: null, ownerUsername: null });
    await open();
    await waitFor(() => expect(screen.getByText('You can’t add this player.')).toBeTruthy());
    expect(mockSave).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('a malformed code: This link no longer works, from the lib without the server', async () => {
    mockParams = { code: 'nope' };
    mockRedeem.mockImplementation(jest.requireActual('@/lib/invite-links').redeemInviteLink);
    await open();
    await waitFor(() => expect(screen.getByText('This link no longer works. Ask for a new one.')).toBeTruthy());
  });

  it('an error: one line and Try again, which redeems again', async () => {
    mockRedeem.mockResolvedValueOnce({ error: 'network' });
    await open();
    await waitFor(() => expect(screen.getByText('Couldn’t open this link. Try again.')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('invite-link-retry'));
    await waitFor(() => expect(screen.getByText('Friend request sent.')).toBeTruthy());
    expect(mockRedeem).toHaveBeenCalledTimes(2);
  });

  it('a thrown call is the same error', async () => {
    mockRedeem.mockRejectedValueOnce(new Error('offline'));
    await open();
    await waitFor(() => expect(screen.getByText('Couldn’t open this link. Try again.')).toBeTruthy());
  });
});
