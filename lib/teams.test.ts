// S20A (a): the teams lib (lib/teams.ts): server calls and the one-line errors.
import { act, renderHook } from '@testing-library/react-native';

import {
  cancelTeamInvite,
  createMyTeam,
  createTeam,
  deleteTeam,
  describeTeamError,
  fetchPendingTeamInvites,
  fetchPlayerTeams,
  fetchTeamCompetitions,
  getTeamRoster,
  hasTeamPremium,
  inviteTeamMember,
  isPremiumFormat,
  KIT_COLOURS,
  leaveTeam,
  passCaptaincy,
  removeTeamMember,
  checkTeamName,
  TEAM_NAME_CHECK_DELAY_MS,
  teamKit,
  useTeamNameCheck,
  type Team,
} from '@/lib/teams';

const mockRpc = jest.fn();
const mockFrom = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...args: unknown[]) => mockRpc(...args), from: (...args: unknown[]) => mockFrom(...args) },
}));

/** A team_members query: select → eq → order, resolving to result. */
function membersQuery(result: { data: unknown; error: unknown }) {
  const calls: unknown[][] = [];
  const query = {
    select: (...a: unknown[]) => (calls.push(['select', ...a]), query),
    eq: (...a: unknown[]) => (calls.push(['eq', ...a]), query),
    order: (...a: unknown[]) => (calls.push(['order', ...a]), Promise.resolve(result)),
  };
  mockFrom.mockReturnValueOnce(query);
  return calls;
}

beforeEach(() => {
  mockRpc.mockReset();
  mockRpc.mockResolvedValue({ data: null, error: null });
});

const team = {
  id: 't1',
  name: 'Tigers',
  city: 'Nicosia',
  kit_colour: 'kitRed',
  deleted_at: null,
  premium_9aside: true,
  premium_11aside: false,
} as Team;

describe('server calls', () => {
  it('createMyTeam sends the trimmed name, kit, roster and the friends', async () => {
    mockRpc.mockResolvedValue({ data: { id: 't9' }, error: null });
    await expect(
      createMyTeam({ name: '  Kato United ', city: 'Limassol', kitColour: 'kitSky', rosterSize: 7, substituteSlots: 0, memberIds: ['a', 'b'] }),
    ).resolves.toEqual({ data: { id: 't9' }, error: null });
    expect(mockRpc).toHaveBeenCalledWith('create_my_team', {
      p_name: 'Kato United',
      p_city: 'Limassol',
      p_kit_colour: 'kitSky',
      p_roster_size: 7,
      p_substitute_slots: 0,
      p_member_ids: ['a', 'b'],
    });
  });

  it('the captain and member tools call their functions', async () => {
    await cancelTeamInvite('i1');
    await removeTeamMember('t1', 'p1');
    await passCaptaincy('t1', 'p2');
    await leaveTeam('t1');
    await deleteTeam('t1');
    expect(mockRpc.mock.calls).toEqual([
      ['cancel_team_invite', { p_invite_id: 'i1' }],
      ['remove_team_member', { p_team_id: 't1', p_profile_id: 'p1' }],
      ['pass_captaincy', { p_team_id: 't1', p_profile_id: 'p2' }],
      ['leave_team', { p_team_id: 't1' }],
      ['delete_team', { p_team_id: 't1' }],
    ]);
  });

  it('unchanged calls keep their arguments', async () => {
    await createTeam('A', 'Paphos', 11, 0);
    await inviteTeamMember('t1', 'p1');
    await getTeamRoster('t1');
    expect(mockRpc.mock.calls).toEqual([
      ['create_team', { p_name: 'A', p_city: 'Paphos', p_roster_size: 11, p_substitute_slots: 0 }],
      ['invite_team_member', { p_team_id: 't1', p_profile_id: 'p1', p_role: 'player' }],
      ['get_team_roster', { p_team_id: 't1' }],
    ]);
  });

  it('fetchPendingTeamInvites returns the rows, or throws one line', async () => {
    const rows = [{ invite_id: 'i1', profile_id: 'p1', name: 'Ben', role: 'player' }];
    mockRpc.mockResolvedValueOnce({ data: rows, error: null });
    await expect(fetchPendingTeamInvites('t1')).resolves.toEqual(rows);
    expect(mockRpc).toHaveBeenCalledWith('team_pending_invites', { p_team_id: 't1' });

    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(fetchPendingTeamInvites('t1')).resolves.toEqual([]);

    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'not_captain' } });
    await expect(fetchPendingTeamInvites('t1')).rejects.toThrow('Only the captain can do that.');
  });

  it('fetchTeamCompetitions returns the rows, or throws one line', async () => {
    const rows = [{ league_id: 'l1', name: 'Nicosia 5s', format: '5-a-side', running: true }];
    mockRpc.mockResolvedValueOnce({ data: rows, error: null });
    await expect(fetchTeamCompetitions('t1')).resolves.toEqual(rows);
    expect(mockRpc).toHaveBeenCalledWith('team_competitions', { p_team_id: 't1' });

    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(fetchTeamCompetitions('t1')).resolves.toEqual([]);

    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    await expect(fetchTeamCompetitions('t1')).rejects.toThrow("Couldn't load. Try again.");
  });
});

describe('describeTeamError', () => {
  it.each([
    ['not_friends', 'Only friends can join. Add them as a friend first.'],
    ['blocked', "You can't add this player."],
    ['age_pair_refused', "You can't add this player."],
    ['player_not_found', 'Player not found.'],
    ['name_required', 'Give the team a name.'],
    ['invalid_kit_colour', 'Pick a kit colour.'],
    ['team_full', 'No places left. Pick fewer players.'],
    ['not_captain', 'Only the captain can do that.'],
    ['not_member', 'They’re not in this team.'],
    ['already_captain', 'You’re already captain.'],
    ['use_leave', 'Use Leave team instead.'],
    ['captain_must_pass', 'Make someone else captain first.'],
    ['use_delete', 'You’re the last member. Delete the team instead.'],
    ['not_last_member', 'Remove the other members first.'],
    ['team_in_competition', 'This team is in a league. Try after it ends.'],
    ['team_has_booking', 'This team has a game coming up. Try after it.'],
    ['team_deleted', 'This team was deleted.'],
    ['invite_not_pending', 'This invite was already answered.'],
    ['team_name_taken', 'This team name already exists.'],
  ])('%s', (code, words) => {
    const line = describeTeamError({ message: code });
    expect(line).toBe(words);
    expect(line.split(' ').length).toBeLessThanOrEqual(10);
  });

  it('anything else is one line asking to try again', () => {
    expect(describeTeamError({ message: 'connection reset' })).toBe('Something went wrong. Try again.');
    expect(describeTeamError(null)).toBe('Something went wrong. Try again.');
  });
});

describe('kits and premium', () => {
  it('offers the eight kit tokens', () => {
    expect(KIT_COLOURS).toEqual(['kitRed', 'kitBlue', 'kitSky', 'kitGreen', 'kitYellow', 'kitOrange', 'kitBlack', 'kitWhite']);
  });

  it('teamKit reads a known kit, or none', () => {
    expect(teamKit(team)).toBe('kitRed');
    expect(teamKit({ kit_colour: null })).toBeNull();
    expect(teamKit({ kit_colour: 'kitPink' })).toBeNull();
    expect(teamKit({})).toBeNull();
  });

  it('Team Premium gates only 9 and 11 a side', () => {
    expect(isPremiumFormat('9-a-side')).toBe(true);
    expect(isPremiumFormat('5-a-side')).toBe(false);
    expect(hasTeamPremium(team, '9-a-side')).toBe(true);
    expect(hasTeamPremium(team, '11-a-side')).toBe(false);
    expect(hasTeamPremium(team, '5-a-side')).toBe(true);
  });
});

// S22: the teams on another player's page, each opening its team page.
describe('fetchPlayerTeams', () => {
  it('reads the player’s teams, oldest first, as id, name, kit and role', async () => {
    const calls = membersQuery({
      data: [
        { role: 'captain', teams: { id: 't1', name: 'Kato United', kit_colour: 'kitSky', deleted_at: null } },
        { role: 'player', teams: { id: 't2', name: 'Sunday Friends', kit_colour: null, deleted_at: null } },
      ],
      error: null,
    });
    await expect(fetchPlayerTeams('p1')).resolves.toEqual([
      { id: 't1', name: 'Kato United', kit_colour: 'kitSky', role: 'captain' },
      { id: 't2', name: 'Sunday Friends', kit_colour: null, role: 'player' },
    ]);
    expect(mockFrom).toHaveBeenCalledWith('team_members');
    expect(calls).toEqual([
      ['select', 'role, teams(id, name, kit_colour, deleted_at)'],
      ['eq', 'profile_id', 'p1'],
      ['order', 'joined_at'],
    ]);
  });

  it('leaves out deleted teams and rows without a team', async () => {
    membersQuery({
      data: [
        { role: 'player', teams: { id: 't1', name: 'Gone FC', kit_colour: null, deleted_at: '2026-11-01T00:00:00Z' } },
        { role: 'player', teams: null },
        { role: 'player', teams: { id: 't3', name: 'Paphos 5', kit_colour: null, deleted_at: null } },
      ],
      error: null,
    });
    await expect(fetchPlayerTeams('p1')).resolves.toEqual([{ id: 't3', name: 'Paphos 5', kit_colour: null, role: 'player' }]);
  });

  it('none: an empty list', async () => {
    membersQuery({ data: null, error: null });
    await expect(fetchPlayerTeams('p1')).resolves.toEqual([]);
  });

  it('a failure throws one line', async () => {
    membersQuery({ data: null, error: { message: 'boom' } });
    await expect(fetchPlayerTeams('p1')).rejects.toThrow("Couldn't load. Try again.");
  });
});

// R4e: the live check under Team name (check_team_name), 300 ms after typing stops.
describe('checkTeamName and useTeamNameCheck', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('calls check_team_name with the name', async () => {
    mockRpc.mockResolvedValueOnce({ data: { taken: false, my_team_id: null }, error: null });
    await checkTeamName('Latsia FC');
    expect(mockRpc).toHaveBeenCalledWith('check_team_name', { p_name: 'Latsia FC' });
  });

  it('asks once typing has stopped for 300 ms, with the trimmed name', async () => {
    expect(TEAM_NAME_CHECK_DELAY_MS).toBe(300);
    mockRpc.mockResolvedValue({ data: { taken: true, my_team_id: null }, error: null });
    const { result, rerender } = await renderHook(({ name }: { name: string }) => useTeamNameCheck(name), { initialProps: { name: 'La' } });
    await rerender({ name: ' Latsia FC ' });
    await act(async () => {
      jest.advanceTimersByTime(299);
    });
    expect(mockRpc).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith('check_team_name', { p_name: 'Latsia FC' });
    expect(result.current).toEqual({ taken: true, myTeamId: null });
  });

  it('a blank name is never checked', async () => {
    const { result } = await renderHook(() => useTeamNameCheck('   '));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockRpc).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
  });

  it('a reply for an older name is dropped once the name changes', async () => {
    let answer: (v: unknown) => void = () => {};
    mockRpc.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const { result, rerender } = await renderHook(({ name }: { name: string }) => useTeamNameCheck(name), { initialProps: { name: 'Old FC' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await rerender({ name: 'New FC' });
    await act(async () => {
      answer({ data: { taken: true, my_team_id: 't1' }, error: null });
    });
    expect(result.current).toBeNull();
  });

  it('a failed check shows nothing (Create still asks the server)', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const { result } = await renderHook(() => useTeamNameCheck('Latsia FC'));
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(result.current).toBeNull();
  });
});
