// T1 (Panos, 6 December): a captain registers with 1 or more picked members
// and fills the squad before the deadline. The first picked are starters up
// to the format's number, then subs; under "Squad n/min–max", while starters
// are missing, "{n} of {min} starters. Add players before {deadline}.".
// Light and dark, at 100% and 200% text; a name is never cut.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AppState, Modal } from 'react-native';

import { RegistrationSheet } from '@/components/competition/tournament/registration-sheet';
import { loadWithFile } from '@/components/ui/test-utils';
import type { MyTournamentTeam, Tournament } from '@/lib/match/tournament-api';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

loadWithFile(Modal);

// Premium to play: competition_squad_not_premium, as the server answers it.
const mockNotPremium = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (name: string, args: unknown) => {
      if (name !== 'competition_squad_not_premium') return { data: null, error: { message: 'unexpected' } };
      const { players } = await mockNotPremium(args);
      return {
        data: (players as { profileId: string; name: string }[]).map((p) => ({ profile_id: p.profileId, display_name: p.name })),
        error: null,
      };
    },
  },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }) };
});
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
const mockRegister = jest.fn();
const mockSetSquad = jest.fn();
jest.mock('@/lib/match/tournament-api', () => ({
  ...jest.requireActual('@/lib/match/tournament-api'),
  registerTeam: (...a: unknown[]) => mockRegister(...a),
  setSquad: (...a: unknown[]) => mockSetSquad(...a),
}));
// Premium to play: whether I (the captain) have Premium.
let mockIAmPremium = true;
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ status: 'ready', profile: { is_premium: mockIAmPremium }, reload: jest.fn() }),
}));
const mockRoster = jest.fn();
jest.mock('@/lib/teams', () => ({
  ...jest.requireActual('@/lib/teams'),
  getTeamRoster: (...a: unknown[]) => mockRoster(...a),
}));

// 5 Dec 2026, 16:00 UTC: Sat 5 Dec, 18:00 in Cyprus.
const DEADLINE = '2026-12-05T16:00:00Z';
const LONG = 'Konstantinos Papadopoulos-Charalambous';

const roster = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    profile_id: `p${i + 1}`,
    username: null,
    full_name: i === 0 ? LONG : `Player ${i + 1}`,
    role: 'player',
    joined_at: '',
  }));

const tournament = (over: Partial<Tournament> = {}): Tournament =>
  ({
    id: 'T1',
    name: 'Nuevo Campo Cup',
    area: 'Limassol',
    country: 'CY',
    format: '5-a-side',
    status: 'registration',
    comingSoon: false,
    signUp: 'open',
    startDate: null,
    endDate: null,
    venueId: null,
    venueName: null,
    maxTeams: 16,
    teamsCount: 3,
    entryFeeCents: 1200,
    championTeamId: null,
    registrationDeadline: DEADLINE,
    squadMin: 5,
    squadMax: 7,
    myTeams: [],
    ...over,
  }) as Tournament;

const MY_TEAMS = [{ role: 'captain', team: { id: 'c1', name: 'Kato United', kit_colour: 'kitGreen', deleted_at: null } }];

const mockClose = jest.fn();
function sheet(t: Tournament = tournament(), mode: 'register' | 'edit' = 'register', onDismissed?: () => void) {
  return (
    <RegistrationSheet
      visible
      mode={mode}
      tournament={t}
      myTeams={MY_TEAMS as never}
      onClose={mockClose}
      onDone={jest.fn()}
      onMakeTeam={jest.fn()}
      onDismissed={onDismissed}
    />
  );
}

async function open(n: number, t?: Tournament, scheme: 'light' | 'dark' = 'light', slider = 1, phone = 1) {
  mockRoster.mockResolvedValue({ data: roster(n), error: null });
  await show(sheet(t), scheme, slider, phone);
  await screen.findByTestId('tournament-register-roster');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockIAmPremium = true;
  mockNotPremium.mockResolvedValue({ players: [] });
  mockRegister.mockResolvedValue({ error: null });
  mockSetSquad.mockResolvedValue({ error: null });
});

describe('T1: register now, fill the squad before the deadline', () => {
  it('1 picked: Register on, a starter, and "1 of 5 starters. Add players before …"', async () => {
    await open(1);
    expect(screen.getByText('Squad 1/5–7')).toBeTruthy();
    expect(screen.getByTestId('tournament-register-short')).toHaveTextContent(
      '1 of 5 starters. Add players before Sat 5 Dec, 18:00.',
    );
    expect(screen.getByTestId('tournament-register-role-p1')).toHaveTextContent('Starter');
    // No sub while starters are missing: the role can't be swapped.
    expect(screen.getByTestId('tournament-register-role-p1')).toBeDisabled();
    expect(screen.queryByTestId('tournament-register-roles')).toBeNull();
    expect(screen.getByTestId('tournament-register-submit')).toBeEnabled();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('tournament-register-submit'));
    });
    expect(mockRegister).toHaveBeenCalledWith('T1', 'c1', 'kitGreen', ['p1'], []);
  });

  it('4 picked: "4 of 5 starters", all starters, Register on', async () => {
    await open(4);
    expect(screen.getByText('Squad 4/5–7')).toBeTruthy();
    expect(screen.getByTestId('tournament-register-short')).toHaveTextContent(
      '4 of 5 starters. Add players before Sat 5 Dec, 18:00.',
    );
    for (const id of ['p1', 'p2', 'p3', 'p4']) {
      expect(screen.getByTestId(`tournament-register-role-${id}`)).toHaveTextContent('Starter');
    }
    expect(screen.getByTestId('tournament-register-submit')).toBeEnabled();
  });

  it('5 picked: enough starters, no line', async () => {
    await open(5);
    expect(screen.getByText('Squad 5/5–7')).toBeTruthy();
    expect(screen.queryByTestId('tournament-register-short')).toBeNull();
    expect(screen.getByTestId('tournament-register-submit')).toBeEnabled();
  });

  it('6 picked: the 6th is a sub; removing a starter makes the first sub a starter', async () => {
    await open(6);
    expect(screen.getByTestId('tournament-register-role-p6')).toHaveTextContent('Sub');
    await fireEvent.press(screen.getByTestId('tournament-register-player-p2'));
    expect(screen.getByTestId('tournament-register-role-p6')).toHaveTextContent('Starter');
    expect(screen.queryByTestId('tournament-register-roles')).toBeNull();
    expect(screen.queryByTestId('tournament-register-short')).toBeNull();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('tournament-register-submit'));
    });
    expect(mockRegister).toHaveBeenCalledWith('T1', 'c1', 'kitGreen', ['p1', 'p3', 'p4', 'p5', 'p6'], []);
  });

  it('a wrong mix of roles says so with the grammar right', async () => {
    await open(6);
    await fireEvent.press(screen.getByTestId('tournament-register-role-p1'));
    expect(screen.getByTestId('tournament-register-roles')).toHaveTextContent('4 starters, 2 subs');
    expect(screen.getByTestId('tournament-register-submit')).toBeDisabled();
    // Back, then one starter fewer: 5 starters, 1 sub is fine; 7 with 1 sub is not.
    await fireEvent.press(screen.getByTestId('tournament-register-role-p1'));
    await fireEvent.press(screen.getByTestId('tournament-register-role-p6'));
    expect(screen.getByTestId('tournament-register-roles')).toHaveTextContent('6 starters, 0 subs');
  });

  it('"1 sub" in the singular', async () => {
    await open(7);
    // p6 and p7 are subs; p7 to starter: 6 starters, 1 sub.
    await fireEvent.press(screen.getByTestId('tournament-register-role-p7'));
    expect(screen.getByTestId('tournament-register-roles')).toHaveTextContent('6 starters, 1 sub');
  });

  it('no deadline: the full starters are needed (Panos, 6 December), and no line', async () => {
    await open(4, tournament({ registrationDeadline: null }));
    expect(screen.queryByTestId('tournament-register-short')).toBeNull();
    expect(screen.getByTestId('tournament-register-submit')).toBeDisabled();
  });

  it('nobody picked: Register off', async () => {
    await open(1);
    await fireEvent.press(screen.getByTestId('tournament-register-player-p1'));
    expect(screen.getByText('Squad 0/5–7')).toBeTruthy();
    expect(screen.getByTestId('tournament-register-submit')).toBeDisabled();
  });

  it('Edit squad: an incomplete squad shows the line, and adds players as they join', async () => {
    const mine: MyTournamentTeam = {
      teamId: 'c1',
      teamName: 'Kato United',
      kitColour: 'kitGreen',
      isCaptain: true,
      canEditSquad: true,
      place: 'spot',
      squad: [{ profileId: 'p1', name: LONG, role: 'starter' } as MyTournamentTeam['squad'][number]],
    };
    mockRoster.mockResolvedValue({ data: roster(3), error: null });
    await show(sheet(tournament({ myTeams: [mine] }), 'edit'), 'light', 1, 1);
    await screen.findByTestId('tournament-register-roster');
    expect(screen.getByTestId('tournament-register-short')).toHaveTextContent(/^1 of 5 starters\. Add players/);
    await fireEvent.press(screen.getByTestId('tournament-register-player-p2'));
    expect(screen.getByTestId('tournament-register-short')).toHaveTextContent(/^2 of 5 starters\. Add players/);
    await act(async () => {
      await fireEvent.press(screen.getByTestId('tournament-register-submit'));
    });
    expect(mockSetSquad).toHaveBeenCalledWith('T1', 'c1', ['p1', 'p2'], []);
  });

  it.each(CASES)('%s, %s: the line and the names in full', async (scheme, _label, slider, phone) => {
    await open(1, undefined, scheme, slider, phone);
    expect(screen.getByTestId('tournament-register-short')).toHaveTextContent(
      '1 of 5 starters. Add players before Sat 5 Dec, 18:00.',
    );
    expectNotCut('1 of 5 starters. Add players before Sat 5 Dec, 18:00.');
    expectNotCut(LONG);
    expect(screen.getByTestId('tournament-register-submit')).toBeEnabled();
  });
});

// Premium to play (Panos, 7 December): every picked player needs Premium.
// Register waits for them, and the list is checked again on coming back to
// the app (Anghelo's call).
describe('Premium to play', () => {
  const BASIC = [
    { profileId: 'p2', name: 'Player 2' },
    { profileId: 'p9', name: 'Not Picked' },
  ];

  it('names the picked players without Premium and keeps Register off; Go Premium for a Basic captain', async () => {
    mockIAmPremium = false;
    mockNotPremium.mockResolvedValue({ players: [{ profileId: 'p1', name: LONG }, ...BASIC] });
    await open(5);
    expect(mockNotPremium).toHaveBeenCalledWith({ p_team_id: 'c1' });
    expect(await screen.findByText(`These players need Premium to play: ${LONG}, Player 2`)).toBeTruthy();
    expect(screen.getByTestId('tournament-register-submit')).toBeDisabled();
    expect(screen.getByTestId('tournament-register-go-premium')).toBeTruthy();
  });

  it('a Premium captain sees the names but no Go Premium', async () => {
    mockNotPremium.mockResolvedValue({ players: BASIC });
    await open(5);
    expect(await screen.findByText('These players need Premium to play: Player 2')).toBeTruthy();
    expect(screen.queryByTestId('tournament-register-go-premium')).toBeNull();
  });

  it('a Basic player left out of the squad doesn’t stop Register', async () => {
    mockNotPremium.mockResolvedValue({ players: BASIC });
    await open(5);
    await screen.findByTestId('tournament-register-need-premium');
    await fireEvent.press(screen.getByTestId('tournament-register-player-p2'));
    expect(screen.queryByTestId('tournament-register-need-premium')).toBeNull();
    expect(screen.getByTestId('tournament-register-submit')).toBeEnabled();
  });

  it('a teammate who has just bought Premium unlocks Register when the app comes back', async () => {
    const listeners: ((state: string) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, fn) => {
      listeners.push(fn as (state: string) => void);
      return { remove: jest.fn() } as never;
    });
    mockNotPremium.mockResolvedValue({ players: BASIC });
    await open(5);
    expect(screen.getByTestId('tournament-register-submit')).toBeDisabled();
    mockNotPremium.mockResolvedValue({ players: [] });
    await act(async () => {
      for (const listener of listeners) listener('active');
    });
    expect(screen.queryByTestId('tournament-register-need-premium')).toBeNull();
    expect(screen.getByTestId('tournament-register-submit')).toBeEnabled();
    expect(mockNotPremium).toHaveBeenCalledTimes(2);
  });

  it('Go Premium closes the sheet first (the plans open once it has gone)', async () => {
    const push = jest.spyOn(router, 'push').mockImplementation(() => undefined);
    mockIAmPremium = false;
    mockNotPremium.mockResolvedValue({ players: [{ profileId: 'p1', name: LONG }] });
    const dismissed = jest.fn();
    mockRoster.mockResolvedValue({ data: roster(5), error: null });
    await show(sheet(tournament(), 'register', dismissed), 'light', 1, 1);
    await fireEvent.press(await screen.findByTestId('tournament-register-go-premium'));
    expect(mockClose).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});
