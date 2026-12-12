// The dream team server calls: the right function and arguments, and one-line errors.
import {
  fetchAutofill,
  fetchDreamTeam,
  fetchDreamTeamByUsername,
  fetchDreamTeamSummary,
  saveDreamTeam,
  searchFootballers,
  searchGuessFootballers,
} from './dream-teams';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

const valdes = {
  id: 'Q9001',
  name: 'Víctor Valdés',
  nationality: 'Spain',
  position: 'GK' as const,
  birthYear: 1982,
  activeFrom: 2002,
  activeTo: 2017,
  shirtColours: [],
};

beforeEach(() => mockRpc.mockReset());

it('reads a team by player and format', async () => {
  mockRpc.mockResolvedValue({ data: { ownerId: 'a' }, error: null });
  await expect(fetchDreamTeam('a', 7)).resolves.toEqual({ data: { ownerId: 'a' }, error: null });
  expect(mockRpc).toHaveBeenCalledWith('get_dream_team', { p_profile_id: 'a', p_format: 7 });
});

it('reads a team by username, for the share link', async () => {
  mockRpc.mockResolvedValue({ data: null, error: null });
  await expect(fetchDreamTeamByUsername('ann', 5)).resolves.toEqual({ data: null, error: null });
  expect(mockRpc).toHaveBeenCalledWith('get_dream_team_by_username', { p_username: 'ann', p_format: 5 });
});

it('reads the summary', async () => {
  mockRpc.mockResolvedValue({ data: [], error: null });
  await fetchDreamTeamSummary('a');
  expect(mockRpc).toHaveBeenCalledWith('get_dream_team_summary', { p_profile_id: 'a' });
});

it('saves only the slot → id map, never names or positions', async () => {
  mockRpc.mockResolvedValue({ data: {}, error: null });
  await saveDreamTeam(5, '1-2-1', { S1: valdes, S6: valdes, B1: { ...valdes, id: 'Q2' } });
  expect(mockRpc).toHaveBeenCalledWith('save_dream_team', {
    p_format: 5,
    p_formation: '1-2-1',
    p_players: { S1: 'Q9001', B1: 'Q2' },
  });
});

it('searches by position, or all positions', async () => {
  mockRpc.mockResolvedValue({ data: [valdes], error: null });
  await expect(searchFootballers('valdes', 'GK')).resolves.toEqual({ data: [valdes], error: null });
  expect(mockRpc).toHaveBeenCalledWith('search_footballers', { p_query: 'valdes', p_position: 'GK', p_limit: 30 });
  await searchFootballers('', null);
  expect(mockRpc).toHaveBeenLastCalledWith('search_footballers', { p_query: '', p_position: null, p_limit: 30 });
});

it('turns a server error into one line', async () => {
  mockRpc.mockResolvedValue({ data: null, error: { message: 'blocked' } });
  await expect(fetchDreamTeam('a', 5)).resolves.toEqual({ data: null, error: 'You can’t see this team.' });
  mockRpc.mockResolvedValue({ data: null, error: {} });
  await expect(fetchDreamTeam('a', 5)).resolves.toEqual({ data: null, error: 'Something went wrong. Try again.' });
});

it('a call that throws (no connection) is the same one line', async () => {
  mockRpc.mockRejectedValue(new Error('Network request failed'));
  await expect(fetchDreamTeamSummary('a')).resolves.toEqual({ data: null, error: 'Something went wrong. Try again.' });
});

it('auto-fill asks for players of a position and throws on an error', async () => {
  mockRpc.mockResolvedValue({ data: [valdes], error: null });
  await expect(fetchAutofill('GK', ['Q1'], 1)).resolves.toEqual([valdes]);
  expect(mockRpc).toHaveBeenCalledWith('footballers_for_autofill', { p_position: 'GK', p_exclude: ['Q1'], p_count: 1 });
  mockRpc.mockResolvedValue({ data: null, error: null });
  await expect(fetchAutofill('GK', [], 1)).resolves.toEqual([]);
  mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
  await expect(fetchAutofill('GK', [], 1)).rejects.toThrow('Something went wrong. Try again.');
});

// Same-name footballers (12 December): the games' guess list, one row per name.
it('searches the guess list', async () => {
  mockRpc.mockResolvedValue({ data: [valdes], error: null });
  await expect(searchGuessFootballers('pepe')).resolves.toEqual({ data: [valdes], error: null });
  expect(mockRpc).toHaveBeenCalledWith('search_guess_footballers', { p_query: 'pepe', p_limit: 30 });
});
