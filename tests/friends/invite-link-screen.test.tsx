// futty.app/i/<code> opens app/i/[code]. Signed out, the code is kept and
// sign-in opens (Home's pop-up shows it once he's in). I1: signed in, nothing
// happens on its own: the screen shows the invite card (preview_invite_link)
// and Accept or Decline answers it. A refusal says its line and names nobody.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import InviteLinkScreen from '@/app/i/[code]';
import { i18n } from '@/lib/i18n';
import { withTheme } from '@/components/ui/test-utils';
import type { InviteGame } from '@/lib/invites';
import { openedProfiles } from '../profile-sheet-mock';
// S22: who the profile sheet was opened for.
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());

const CODE = 'Ab3dE6gH9k';
let mockUser: { id: string } | null = { id: 'me' };
let mockParams: Record<string, string> = { code: CODE };
const mockPreview = jest.fn();
const mockAccept = jest.fn();
const mockRedeem = jest.fn();
const mockSave = jest.fn();
const mockClear = jest.fn();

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
  useFocusEffect: jest.fn(),
  Stack: { Screen: () => null },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/invite-links', () => ({
  ...jest.requireActual('@/lib/invite-links'),
  previewInviteLink: (...a: unknown[]) => mockPreview(...a),
  acceptInviteLink: (...a: unknown[]) => mockAccept(...a),
  redeemInviteLink: (...a: unknown[]) => mockRedeem(...a),
  savePendingInviteCode: (...a: unknown[]) => mockSave(...a),
  clearPendingInviteCode: (...a: unknown[]) => mockClear(...a),
}));

const ann = { id: 'p-ann', firstName: 'Ann', username: 'ann' };
const friend = { kind: 'friend', owner: ann };
const game: InviteGame = {
  bookingId: 'b1',
  day: '2026-12-11',
  startTime: '20:00',
  venueName: 'E2E Arena',
  format: '5-a-side',
  shareCents: 645,
  cashOk: false,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: 'me' };
  mockParams = { code: CODE };
  mockPreview.mockResolvedValue(friend);
  mockAccept.mockResolvedValue({ kind: 'friend' });
  mockSave.mockResolvedValue(undefined);
  mockClear.mockResolvedValue(undefined);
});

async function open(settings = {}) {
  await render(withTheme(<InviteLinkScreen />, settings));
}

describe('Invite link screen', () => {
  it('signed out: keeps the code and opens sign-in, without asking the server', async () => {
    mockUser = null;
    await open();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/sign-in'));
    expect(mockSave).toHaveBeenCalledWith(CODE);
    expect(mockPreview).not.toHaveBeenCalled();
    expect(mockRedeem).not.toHaveBeenCalled();
  });

  it('signed out with a malformed code: nothing kept, still sign-in', async () => {
    mockUser = null;
    mockParams = { code: 'nope' };
    await open();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/sign-in'));
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('signed in: loading, then the card, and nothing happens on its own', async () => {
    let resolve: (v: unknown) => void = () => undefined;
    mockPreview.mockReturnValue(new Promise((r) => (resolve = r)));
    await open();
    expect(screen.getByTestId('invite-link-screen')).toBeTruthy();
    expect(screen.getByTestId('invite-link-loading')).toBeTruthy();
    expect(mockPreview).toHaveBeenCalledWith(CODE);
    await act(async () => resolve(friend));
    expect(screen.getByText('Add Ann?')).toBeTruthy();
    expect(screen.getByText('Ann invited you to Futty with their link.')).toBeTruthy();
    expect(screen.getByTestId('invite-link-owner')).toBeTruthy();
    expect(screen.getByText('@ann')).toBeTruthy();
    expect(mockRedeem).not.toHaveBeenCalled();
    expect(mockAccept).not.toHaveBeenCalled();
    // Kept until it's answered: leaving now leaves it for Home's pop-up.
    expect(mockSave).toHaveBeenCalledWith(CODE);
    expect(mockClear).not.toHaveBeenCalled();
  });

  it('Accept on a friend link: friends, the link dropped, back', async () => {
    await open();
    await fireEvent.press(await screen.findByTestId('invite-link-accept'));
    expect(mockAccept).toHaveBeenCalledWith(CODE, undefined);
    expect(mockClear).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('Decline: nothing sent, the link dropped, back', async () => {
    (router.canGoBack as jest.Mock).mockReturnValueOnce(true);
    await open();
    await fireEvent.press(await screen.findByTestId('invite-link-decline'));
    expect(mockAccept).not.toHaveBeenCalled();
    expect(mockClear).toHaveBeenCalled();
    expect(router.back).toHaveBeenCalled();
  });

  it('a game link: "Join Ann’s game?", its pills and share; Accept opens its payment', async () => {
    mockPreview.mockResolvedValue({ kind: 'game', owner: ann, game });
    mockAccept.mockResolvedValue({ kind: 'game', bookingId: 'b1' });
    await open();
    expect(await screen.findByText('Join Ann’s game?')).toBeTruthy();
    expect(screen.getByText('Your share is €6.45.')).toBeTruthy();
    expect(screen.getByText('E2E Arena')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('invite-link-accept'));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/booking-payment', params: { bookingId: 'b1' } });
  });

  it('an EFEK team link (E1): "Join [team]?", the one-team line; Accept opens the team', async () => {
    mockPreview.mockResolvedValue({
      kind: 'team',
      owner: ann,
      team: { id: 'team-9', name: 'Soton FC', tournamentName: 'EFEK tournament' },
    });
    mockAccept.mockResolvedValue({ kind: 'team', teamId: 'team-9' });
    await open();
    expect(await screen.findByText('Join Soton FC?')).toBeTruthy();
    expect(screen.getByText('Ann invited you to their team in the EFEK tournament. You can be in only one EFEK team.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('invite-link-accept'));
    expect(mockAccept).toHaveBeenCalledWith(CODE, undefined);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/leagues/efek/[teamId]', params: { teamId: 'team-9' } });
  });

  it('a game link where cash is allowed: Pay in cash', async () => {
    mockPreview.mockResolvedValue({ kind: 'game', owner: ann, game: { ...game, cashOk: true } });
    mockAccept.mockResolvedValue({ kind: 'game', bookingId: 'b1' });
    await open();
    await fireEvent.press(await screen.findByTestId('invite-link-cash'));
    expect(mockAccept).toHaveBeenCalledWith(CODE, 'cash');
  });

  it('the owner’s name opens the profile sheet (S22)', async () => {
    await open();
    await fireEvent.press(await screen.findByTestId('invite-link-owner'));
    expect(openedProfiles.at(-1)).toEqual({ profileId: 'p-ann' });
  });

  it('a hidden minor has no username: no name button', async () => {
    mockPreview.mockResolvedValue({ kind: 'friend', owner: { id: 'p-kid', firstName: 'Kid', username: null } });
    await open();
    expect(await screen.findByText('Add Kid?')).toBeTruthy();
    expect(screen.queryByTestId('invite-link-owner')).toBeNull();
  });

  it('Accept refused: its line in the card, and Try again answers again', async () => {
    mockAccept.mockResolvedValueOnce({ error: 'booking_full' });
    await open();
    await fireEvent.press(await screen.findByTestId('invite-link-accept'));
    expect(screen.getByText('This game is full.')).toBeTruthy();
    expect(mockClear).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('invite-link-retry'));
    expect(mockAccept).toHaveBeenCalledTimes(2);
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  // Premium to play (Panos, 7 December): a team in a league or tournament
  // takes only players with Premium; Go Premium opens the plans.
  it('Accept refused for Premium: the line, and Go Premium in place of Try again', async () => {
    mockAccept.mockResolvedValueOnce({ error: 'premium_required_to_join_team' });
    await open();
    await fireEvent.press(await screen.findByTestId('invite-link-accept'));
    expect(screen.getByText('This team plays in a league. You need Premium to join it.')).toBeTruthy();
    expect(screen.queryByTestId('invite-link-retry')).toBeNull();
    await fireEvent.press(screen.getByTestId('invite-link-go-premium'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/premium-plan', params: { plan: 'personal' } });
  });

  it('an unknown refusal never shows the server’s words', async () => {
    mockAccept.mockResolvedValueOnce({ error: 'duplicate key value violates unique constraint' });
    await open();
    await fireEvent.press(await screen.findByTestId('invite-link-accept'));
    expect(screen.getByText('Couldn’t open this link. Try again.')).toBeTruthy();
    expect(screen.queryByText(/duplicate key/)).toBeNull();
  });

  it.each([
    ['link_not_found', 'This link no longer works. Ask for a new one.'],
    ['own_link', 'This is your own invite link.'],
    ['blocked', 'You can’t add this player.'],
    ['age_pair_refused', 'You can’t add this player.'],
    ['player_not_found', 'You can’t add this player.'],
    ['already_in_booking', 'You’re already in this game.'],
    ['player_left_game', 'You left this game.'],
    // E1 decision 7: an EFEK team link.
    ['team_full', 'This team is full.'],
    ['already_in_efek_team', 'You’re already in an EFEK team.'],
  ])('a refusal (%s): its line, Done, and no name', async (refusal, line) => {
    mockPreview.mockResolvedValue({ refusal });
    await open();
    expect(await screen.findByText(line)).toBeTruthy();
    expect(screen.queryByTestId('invite-link-owner')).toBeNull();
    expect(screen.queryByTestId('invite-link-accept')).toBeNull();
    await fireEvent.press(screen.getByTestId('invite-link-done'));
    expect(router.replace).toHaveBeenCalledWith('/');
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('already friends: its line and Open friends', async () => {
    mockPreview.mockResolvedValue({ refusal: 'already_friends' });
    await open();
    expect(await screen.findByText('You’re already friends.')).toBeTruthy();
    expect(screen.queryByTestId('invite-link-done')).toBeNull();
    await fireEvent.press(screen.getByTestId('invite-link-open-friends'));
    expect(router.replace).toHaveBeenCalledWith('/friends');
  });

  it('no date of birth yet (needs_dob): keeps the code and opens the date of birth, no error', async () => {
    mockPreview.mockResolvedValue({ refusal: 'needs_dob' });
    await open();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/date-of-birth'));
    expect(mockSave).toHaveBeenCalledWith(CODE);
    expect(mockSave.mock.invocationCallOrder[0]).toBeLessThan((router.replace as jest.Mock).mock.invocationCallOrder[0]);
    expect(screen.queryByText('Couldn’t open this link. Try again.')).toBeNull();
    expect(screen.queryByTestId('invite-link-retry')).toBeNull();
  });

  it('a malformed code: This link no longer works, from the lib without the server', async () => {
    mockParams = { code: 'nope' };
    mockPreview.mockImplementation(jest.requireActual('@/lib/invite-links').previewInviteLink);
    await open();
    expect(await screen.findByText('This link no longer works. Ask for a new one.')).toBeTruthy();
  });

  it('an error: one line and Try again, which asks again', async () => {
    mockPreview.mockResolvedValueOnce({ error: 'network' });
    await open();
    expect(await screen.findByText('Couldn’t open this link. Try again.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('invite-link-retry'));
    expect(await screen.findByText('Add Ann?')).toBeTruthy();
    expect(mockPreview).toHaveBeenCalledTimes(2);
  });

  it('a thrown call is the same error', async () => {
    mockPreview.mockRejectedValueOnce(new Error('offline'));
    await open();
    expect(await screen.findByText('Couldn’t open this link. Try again.')).toBeTruthy();
  });

  it('200% and dark: the name and venue whole, never cut', async () => {
    mockPreview.mockResolvedValue({
      kind: 'game',
      owner: { ...ann, firstName: 'Anastasia-Christina' },
      game: { ...game, venueName: 'The Very Long Named Five A Side Arena of Nicosia' },
    });
    await open({ textScale: 2, appearance: 'dark' });
    expect(await screen.findByText('Join Anastasia-Christina’s game?')).toBeTruthy();
    expect(screen.getByText('The Very Long Named Five A Side Arena of Nicosia')).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).not.toContain('…');
    expect(screen.getByText('Join Anastasia-Christina’s game?').props.numberOfLines).toBeUndefined();
  });
});

// N4b-3b: the link page's own buttons in Greek (its lines are lib/invite-links', N4b-shared).
describe('Invite link screen in Greek (N4b-3b)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('el');
  });
  afterAll(async () => {
    await i18n.changeLanguage('en');
  });

  it('already friends: Open friends in Greek', async () => {
    mockPreview.mockResolvedValue({ refusal: 'already_friends' });
    await open();
    expect(await screen.findByText('Είστε ήδη φίλοι.')).toBeTruthy();
    expect(screen.getByText('Άνοιξε φίλους')).toBeTruthy();
  });

  it('another refusal: Done in Greek', async () => {
    mockPreview.mockResolvedValue({ refusal: 'own_link' });
    await open();
    await screen.findByTestId('invite-link-done');
    expect(screen.getByText('Τέλος')).toBeTruthy();
  });
});
