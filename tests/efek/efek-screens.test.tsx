// E1: Sign up your team, Invite players and the team page (image 20, phones
// 2-4 and 8) in every state: loading, error, data, team completed; the live
// name check; the share buttons; Invite / Invited / In a team; Remove after a
// confirmation; Leave. English and Greek, light and dark, 100% and 200%, and
// no team or player name cut.
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import TeamScreen from '@/app/(tabs)/leagues/efek/[teamId]';
import InviteScreen from '@/app/(tabs)/leagues/efek/invite';
import SignUpScreen from '@/app/(tabs)/leagues/efek/sign-up';
import { i18n } from '@/lib/i18n';
import type { EfekFriend, EfekTeamPage, EfekTournament } from '@/lib/match/efek-api';

import { CASES, expectNotCut, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual<typeof import('react-native-safe-area-context')>('react-native-safe-area-context');
  return { ...actual, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }) };
});
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (effect: () => void) => useEffect(() => effect(), [effect]),
  };
});
let mockNameCheck: { taken: boolean; myTeamId: string | null } | null = null;
jest.mock('@/lib/teams', () => ({ useTeamNameCheck: () => mockNameCheck }));
jest.mock('@/components/ui/sheet', () => {
  const { View, Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Sheet: (p: { visible: boolean; title: string; onDismissed?: () => void; children?: unknown }) => {
      mockSheet.dismissed = p.onDismissed;
      return p.visible ? (
        <View testID="sheet">
          <Text>{p.title}</Text>
          {p.children as never}
        </View>
      ) : null;
    },
  };
});
const mockSheet: { dismissed?: () => void } = {};

const mockApi = {
  loadEfekTournament: jest.fn(),
  signUpEfekTeam: jest.fn(),
  loadEfekTeam: jest.fn(),
  loadEfekFriends: jest.fn(),
  efekTeamLink: jest.fn(),
  inviteToEfekTeam: jest.fn(),
  removeEfekPlayer: jest.fn(),
  leaveEfekTeam: jest.fn(),
  shareEfekLink: jest.fn(),
};
jest.mock('@/lib/match/efek-api', () => {
  const actual = jest.requireActual<typeof import('@/lib/match/efek-api')>('@/lib/match/efek-api');
  return {
    ...actual,
    loadEfekTournament: () => mockApi.loadEfekTournament(),
    signUpEfekTeam: (...a: unknown[]) => mockApi.signUpEfekTeam(...a),
    loadEfekTeam: (...a: unknown[]) => mockApi.loadEfekTeam(...a),
    loadEfekFriends: (...a: unknown[]) => mockApi.loadEfekFriends(...a),
    efekTeamLink: (...a: unknown[]) => mockApi.efekTeamLink(...a),
    inviteToEfekTeam: (...a: unknown[]) => mockApi.inviteToEfekTeam(...a),
    removeEfekPlayer: (...a: unknown[]) => mockApi.removeEfekPlayer(...a),
    leaveEfekTeam: (...a: unknown[]) => mockApi.leaveEfekTeam(...a),
    shareEfekLink: (...a: unknown[]) => mockApi.shareEfekLink(...a),
  };
});

const LONG = 'Imperial College London Hellenic Society Football Club';
const tournament = (over: Partial<EfekTournament> = {}): EfekTournament => ({
  id: 't1',
  name: 'EFEK tournament',
  status: 'registration',
  comingSoon: true,
  signUpOpen: true,
  minPlayers: 11,
  maxPlayers: 18,
  myTeamId: null,
  teams: [],
  ...over,
});
const page = (over: Partial<EfekTeamPage> = {}): EfekTeamPage => ({
  team: { id: 'team-1', name: 'Soton FC', kitColour: 'kitRed' },
  tournament: { id: 't1', name: 'EFEK tournament', comingSoon: true },
  isCaptain: true,
  players: [
    { id: 'cap', name: 'Panos Andreou', isCaptain: true, isMe: true },
    { id: 'p1', name: 'Andreas Nicolaou', isCaptain: false, isMe: false },
    { id: 'p2', name: null, isCaptain: false, isMe: false },
  ],
  accepted: 7,
  waiting: 5,
  minPlayers: 11,
  maxPlayers: 18,
  complete: false,
  ...over,
});
const friends: EfekFriend[] = [
  { id: 'f1', name: 'Christos Papadopoulos', username: 'christos.p', state: 'invite' },
  { id: 'f2', name: 'Giorgos Konstantinou', username: 'giorgosk', state: 'invited' },
  { id: 'f3', name: 'Marios Loizou', username: null, state: 'in_team' },
];

// Each screen's loads settle inside the test that started them.
afterEach(async () => {
  await act(async () => {});
});

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('en');
  mockParams = { teamId: 'team-1' };
  mockNameCheck = null;
  mockApi.loadEfekTournament.mockResolvedValue(tournament());
  mockApi.loadEfekTeam.mockResolvedValue(page());
  mockApi.loadEfekFriends.mockResolvedValue(friends);
  mockApi.efekTeamLink.mockResolvedValue({ url: 'https://futty.app/i/Xk82pQa9Lm' });
});

describe('Sign up your team', () => {
  it('loading, then the field, the squad rules and the main button', async () => {
    let resolve: (v: EfekTournament) => void = () => {};
    mockApi.loadEfekTournament.mockReturnValue(new Promise((r) => (resolve = r)));
    await show(<SignUpScreen />, 'light', 1, 1);
    expect(screen.getByTestId('efek-sign-up-loading')).toBeTruthy();
    await act(async () => resolve(tournament()));
    expect(screen.getByText('Team name')).toBeTruthy();
    expect(screen.getByText('You plus 10 to 17 players: 11 to 18.')).toBeTruthy();
    expect(screen.getByText('A player can be in only one EFEK team.')).toBeTruthy();
    expect(screen.getByText('Only you, the captain, invite or remove players.')).toBeTruthy();
    expect(screen.getByText('Sign up and invite players')).toBeTruthy();
  });

  it('error, with Try again', async () => {
    mockApi.loadEfekTournament.mockResolvedValueOnce({ error: 'network' });
    await show(<SignUpScreen />, 'light', 1, 1);
    await waitFor(() => expect(screen.getByText('Couldn’t load the EFEK tournament.')).toBeTruthy());
    mockApi.loadEfekTournament.mockResolvedValueOnce(tournament());
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(screen.getByText('Team name')).toBeTruthy());
  });

  it('the live check: free, then taken (the button waits)', async () => {
    await show(<SignUpScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByTestId('efek-sign-up-name'));
    mockNameCheck = { taken: false, myTeamId: null };
    await fireEvent.changeText(screen.getByTestId('efek-sign-up-name'), 'Soton FC');
    expect(screen.getByText('Soton FC is free.')).toBeTruthy();
    mockNameCheck = { taken: true, myTeamId: null };
    await fireEvent.changeText(screen.getByTestId('efek-sign-up-name'), 'Warwick Spartans');
    expect(screen.getByText('This team name already exists.')).toBeTruthy();
    expect(screen.getByTestId('efek-sign-up-submit').props.accessibilityState?.disabled).toBe(true);
  });

  it('signs up and opens Invite players for the new team', async () => {
    mockApi.signUpEfekTeam.mockResolvedValue({ teamId: 'team-new' });
    await show(<SignUpScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByTestId('efek-sign-up-name'));
    await fireEvent.changeText(screen.getByTestId('efek-sign-up-name'), ' Soton FC ');
    await act(async () => await fireEvent.press(screen.getByTestId('efek-sign-up-submit')));
    expect(mockApi.signUpEfekTeam).toHaveBeenCalledWith('t1', 'Soton FC');
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/leagues/efek/invite', params: { teamId: 'team-new' } });
  });

  it('a refusal is one line under the field', async () => {
    mockApi.signUpEfekTeam.mockResolvedValue({ error: 'already_in_efek_team' });
    await show(<SignUpScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByTestId('efek-sign-up-name'));
    await fireEvent.changeText(screen.getByTestId('efek-sign-up-name'), 'Soton FC');
    await act(async () => await fireEvent.press(screen.getByTestId('efek-sign-up-submit')));
    expect(screen.getByText('You’re already in an EFEK team.')).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('an empty name is refused in the app too', async () => {
    await show(<SignUpScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByTestId('efek-sign-up-submit'));
    await act(async () => await fireEvent.press(screen.getByTestId('efek-sign-up-submit')));
    expect(screen.getByText('Enter a team name.')).toBeTruthy();
    expect(mockApi.signUpEfekTeam).not.toHaveBeenCalled();
  });

  it('already in a team: Open your team instead', async () => {
    mockApi.loadEfekTournament.mockResolvedValue(tournament({ myTeamId: 'team-1' }));
    await show(<SignUpScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByTestId('efek-sign-up-open-team'));
    expect(screen.queryByTestId('efek-sign-up-submit')).toBeNull();
  });

  it('sign-up not open', async () => {
    mockApi.loadEfekTournament.mockResolvedValue(tournament({ signUpOpen: false }));
    await show(<SignUpScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByText('Sign-up isn’t open right now.'));
    expect(screen.queryByTestId('efek-sign-up-submit')).toBeNull();
  });

  it('in Greek at 200%, dark', async () => {
    await i18n.changeLanguage('el');
    await show(<SignUpScreen />, 'dark', 2, 1);
    await waitFor(() => screen.getByText('Όνομα ομάδας'));
    expect(screen.getAllByText('Δήλωσε την ομάδα σου').length).toBeGreaterThan(0);
    expect(screen.getByText('Δήλωση και προσκλήσεις')).toBeTruthy();
  });
});

describe('Invite players', () => {
  it.each(CASES)('%s, %s: the link, the share circles, the counts, the friends; nothing cut', async (scheme, _l, slider, phone) => {
    mockApi.loadEfekFriends.mockResolvedValue([...friends, { id: 'f4', name: LONG, username: 'long', state: 'invite' }]);
    await show(<InviteScreen />, scheme, slider, phone);
    await waitFor(() => screen.getByText('https://futty.app/i/Xk82pQa9Lm'));
    expect(screen.getByText('6 invites left')).toBeTruthy();
    expect(screen.getByLabelText('7 joined')).toBeTruthy();
    expect(screen.getByLabelText('5 waiting')).toBeTruthy();
    expect(screen.getByText('At most 17 players and invites at once.')).toBeTruthy();
    for (const label of ['Instagram', 'WhatsApp', 'Messages', 'More']) expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.getByTestId('efek-friend-f1-invite')).toBeTruthy();
    expect(screen.getByLabelText('Invited')).toBeTruthy();
    expect(screen.getByLabelText('In a team')).toBeTruthy();
    expect(screen.queryByTestId('efek-friend-f3-invite')).toBeNull();
    expectNotCut(LONG);
    expectNotCut('Christos Papadopoulos');
  });

  it('Copy, then each share target, with the team and link', async () => {
    await show(<InviteScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByText('https://futty.app/i/Xk82pQa9Lm'));
    await fireEvent.press(screen.getByTestId('efek-invite-copy'));
    expect(mockApi.shareEfekLink).toHaveBeenLastCalledWith('copy', 'Soton FC', 'https://futty.app/i/Xk82pQa9Lm');
    expect(screen.getByText('Link copied.')).toBeTruthy();
    for (const target of ['instagram', 'whatsapp', 'messages', 'more']) {
      await fireEvent.press(screen.getByTestId(`efek-invite-share-${target}`));
      expect(mockApi.shareEfekLink).toHaveBeenLastCalledWith(target, 'Soton FC', 'https://futty.app/i/Xk82pQa9Lm');
    }
  });

  it('Invite a friend: the server invites, the lists reload', async () => {
    mockApi.inviteToEfekTeam.mockResolvedValue({ ok: true });
    await show(<InviteScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByTestId('efek-friend-f1-invite'));
    expect(screen.getByLabelText('Invite Christos Papadopoulos')).toBeTruthy();
    await act(async () => await fireEvent.press(screen.getByTestId('efek-friend-f1-invite')));
    expect(mockApi.inviteToEfekTeam).toHaveBeenCalledWith('team-1', 'f1');
    expect(mockApi.loadEfekFriends).toHaveBeenCalledTimes(2);
  });

  it('a refused invite says why', async () => {
    mockApi.inviteToEfekTeam.mockResolvedValue({ error: 'already_in_efek_team' });
    await show(<InviteScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByTestId('efek-friend-f1-invite'));
    await act(async () => await fireEvent.press(screen.getByTestId('efek-friend-f1-invite')));
    expect(screen.getByText('You’re already in an EFEK team.')).toBeTruthy();
  });

  it('full: No more invites, no share, Invite disabled', async () => {
    mockApi.loadEfekTeam.mockResolvedValue(page({ accepted: 18, waiting: 0, complete: true }));
    await show(<InviteScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByText('No more invites'));
    expect(screen.queryByTestId('efek-invite-copy')).toBeNull();
    expect(screen.getByTestId('efek-friend-f1-invite').props.accessibilityState?.disabled).toBe(true);
  });

  it('no friends yet', async () => {
    mockApi.loadEfekFriends.mockResolvedValue([]);
    await show(<InviteScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByText('No friends to invite yet.'));
  });

  it('loading, error and not the captain', async () => {
    let resolve: (v: unknown) => void = () => {};
    mockApi.loadEfekTeam.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    await show(<InviteScreen />, 'light', 1, 1);
    expect(screen.getByTestId('efek-invite-loading')).toBeTruthy();
    await act(async () => resolve({ error: 'network' }));
    expect(screen.getByText('Couldn’t load your team.')).toBeTruthy();
    mockApi.loadEfekTeam.mockResolvedValue(page({ isCaptain: false }));
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => screen.getByText('Only the captain can do this.'));
    expect(mockApi.efekTeamLink).not.toHaveBeenCalled();
  });

  it('Done opens the team page', async () => {
    await show(<InviteScreen />, 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('efek-invite-done'));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/leagues/efek/[teamId]', params: { teamId: 'team-1' } });
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    await show(<InviteScreen />, 'dark', 2, 1);
    await waitFor(() => screen.getByText('Απομένουν 6 προσκλήσεις'));
    expect(screen.getByText('Μοιράσου τον σύνδεσμο της ομάδας')).toBeTruthy();
    expect(screen.getByLabelText('Σε ομάδα')).toBeTruthy();
  });
});

describe('the team page', () => {
  it.each(CASES)('%s, %s: signed up, the bar, players and invites waiting; nothing cut', async (scheme, _l, slider, phone) => {
    mockApi.loadEfekTeam.mockResolvedValue(page({ team: { id: 'team-1', name: LONG, kitColour: 'kitRed' } }));
    await show(<TeamScreen />, scheme, slider, phone);
    await waitFor(() => screen.getByText('You have successfully signed up'));
    expect(screen.getByText('EFEK tournament coming soon')).toBeTruthy();
    expect(screen.getByText('7 of 18 accepted')).toBeTruthy();
    expect(screen.getByText('4 more to reach 11')).toBeTruthy();
    expect(screen.getByLabelText('Captain')).toBeTruthy();
    expect(screen.getByText('Player')).toBeTruthy();
    expect(screen.getByText('5 invites waiting')).toBeTruthy();
    expect(screen.getByTestId('efek-team-invite')).toBeTruthy();
    expectNotCut(LONG);
    expectNotCut('Andreas Nicolaou');
  });

  it('Team completed: No more invites, no Invite players', async () => {
    mockApi.loadEfekTeam.mockResolvedValue(page({ accepted: 18, waiting: 0, complete: true }));
    await show(<TeamScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByText('Team completed'));
    expect(screen.getByText('No more invites')).toBeTruthy();
    expect(screen.getByText('18 of 18 accepted')).toBeTruthy();
    expect(screen.queryByTestId('efek-team-invite')).toBeNull();
  });

  it('11 or more: no "more to reach" line', async () => {
    mockApi.loadEfekTeam.mockResolvedValue(page({ accepted: 12, waiting: 0 }));
    await show(<TeamScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByText('12 of 18 accepted'));
    expect(screen.queryByText(/more to reach/)).toBeNull();
  });

  it('Remove asks first, then removes and reloads', async () => {
    mockApi.removeEfekPlayer.mockResolvedValue({ ok: true });
    await show(<TeamScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByTestId('efek-player-p1-remove'));
    expect(screen.getByLabelText('Remove Andreas Nicolaou')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('efek-player-p1-remove'));
    expect(screen.getByText('Remove Andreas Nicolaou?')).toBeTruthy();
    expect(mockApi.removeEfekPlayer).not.toHaveBeenCalled();
    await act(async () => await fireEvent.press(screen.getByTestId('efek-team-confirm-yes')));
    expect(mockApi.removeEfekPlayer).toHaveBeenCalledWith('team-1', 'p1');
    expect(screen.queryByTestId('sheet')).toBeNull();
    expect(mockApi.loadEfekTeam).toHaveBeenCalledTimes(2);
  });

  it('Cancel removes nobody', async () => {
    await show(<TeamScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByTestId('efek-player-p1-remove'));
    await fireEvent.press(screen.getByTestId('efek-player-p1-remove'));
    await fireEvent.press(screen.getByTestId('efek-team-confirm-cancel'));
    expect(mockApi.removeEfekPlayer).not.toHaveBeenCalled();
  });

  it('a player: You joined, Accepted pills, no Remove; Leave asks, then Leagues once the sheet has gone', async () => {
    mockApi.loadEfekTeam.mockResolvedValue(page({ isCaptain: false }));
    mockApi.leaveEfekTeam.mockResolvedValue({ ok: true });
    await show(<TeamScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByText('You joined Soton FC'));
    expect(screen.queryByTestId('efek-player-p1-remove')).toBeNull();
    expect(screen.getAllByLabelText('Accepted').length).toBe(2);
    await fireEvent.press(screen.getByTestId('efek-team-leave'));
    expect(screen.getByText('Leave Soton FC?')).toBeTruthy();
    await act(async () => await fireEvent.press(screen.getByTestId('efek-team-confirm-yes')));
    expect(mockApi.leaveEfekTeam).toHaveBeenCalledWith('team-1');
    expect(router.replace).not.toHaveBeenCalled();
    await act(async () => mockSheet.dismissed?.());
    expect(router.replace).toHaveBeenCalledWith('/leagues');
  });

  it('a refused remove stays in the sheet with its line', async () => {
    mockApi.removeEfekPlayer.mockResolvedValue({ error: 'not_captain' });
    await show(<TeamScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByTestId('efek-player-p1-remove'));
    await fireEvent.press(screen.getByTestId('efek-player-p1-remove'));
    await act(async () => await fireEvent.press(screen.getByTestId('efek-team-confirm-yes')));
    expect(screen.getByText('Only the captain can do this.')).toBeTruthy();
  });

  it('not his team: not found; a failed load: Try again', async () => {
    mockApi.loadEfekTeam.mockResolvedValueOnce({ error: 'not_found' });
    await show(<TeamScreen />, 'light', 1, 1);
    await waitFor(() => screen.getByText('We couldn’t find this team.'));
    mockApi.loadEfekTeam.mockResolvedValueOnce({ error: 'network' });
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => screen.getByText('Couldn’t load your team.'));
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    await show(<TeamScreen />, 'dark', 2, 1);
    await waitFor(() => screen.getByText('Η δήλωσή σου ολοκληρώθηκε'));
    expect(screen.getByText('7 από 18 αποδέχτηκαν')).toBeTruthy();
    expect(screen.getByText('Ακόμη 4 για να φτάσετε τους 11')).toBeTruthy();
    expect(screen.getByText('5 προσκλήσεις σε αναμονή')).toBeTruthy();
  });
});
