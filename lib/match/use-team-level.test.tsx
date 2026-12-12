// Team level on the Team tab (12 December): match-record.md point 6 replaces
// XP with the level. The team's level comes from the server's team_level
// for the team's first saved format (Looking for games), as the captain's
// section does (Anghelo, 12 December). No saved format: the format the team
// has played most (Panos, 12 December, from the Android re-check), from
// team_level_format. No level only when the team has played no matches.
import { renderHook, waitFor } from '@testing-library/react-native';

import { useTeamLevel } from './use-team-level';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const mockFetchLooking = jest.fn();
const mockFetchLevel = jest.fn();
const mockFetchFormat = jest.fn();
jest.mock('@/lib/match/opponent', () => ({
  fetchLookingForGames: (...a: unknown[]) => mockFetchLooking(...a),
  fetchTeamLevel: (...a: unknown[]) => mockFetchLevel(...a),
  fetchTeamLevelFormat: (...a: unknown[]) => mockFetchFormat(...a),
}));

const saved = (formats: string[]) => ({ team_id: 't1', enabled: true, formats, cities: [], venue_ids: [], days: [], time_from: '18:00', time_to: '22:00' });

beforeEach(() => {
  mockFetchLooking.mockReset();
  mockFetchLevel.mockReset();
  mockFetchFormat.mockReset();
});

it('the level for the first saved format', async () => {
  mockFetchLooking.mockResolvedValue(saved(['5-a-side', '7-a-side']));
  mockFetchLevel.mockResolvedValue({ level: 6.4, provisional: false });
  const { result } = await renderHook(() => useTeamLevel('t1'));
  await waitFor(() => expect(result.current.state.status).toBe('ready'));
  expect(result.current.state).toEqual({ status: 'ready', format: '5-a-side', level: 6.4, provisional: false });
  expect(mockFetchLevel).toHaveBeenCalledWith('t1', '5-a-side');
  expect(mockFetchFormat).not.toHaveBeenCalled();
});

it('provisional', async () => {
  mockFetchLooking.mockResolvedValue(saved(['5-a-side']));
  mockFetchLevel.mockResolvedValue({ level: 4, provisional: true });
  const { result } = await renderHook(() => useTeamLevel('t1'));
  await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', format: '5-a-side', level: 4, provisional: true }));
});

it('no saved format: the format the team has played most', async () => {
  mockFetchLooking.mockResolvedValue(null);
  mockFetchFormat.mockResolvedValue('5-a-side');
  mockFetchLevel.mockResolvedValue({ level: 5.2, provisional: true });
  const { result } = await renderHook(() => useTeamLevel('t1'));
  await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', format: '5-a-side', level: 5.2, provisional: true }));
  expect(mockFetchFormat).toHaveBeenCalledWith('t1');
  expect(mockFetchLevel).toHaveBeenCalledWith('t1', '5-a-side');
  // An empty saved list counts as none too.
  mockFetchLooking.mockResolvedValue(saved([]));
  mockFetchFormat.mockResolvedValue('7-a-side');
  await result.current.reload();
  await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', format: '7-a-side', level: 5.2, provisional: true }));
});

it('no saved format and no matches: no level, and team_level is not asked', async () => {
  mockFetchLooking.mockResolvedValue(null);
  mockFetchFormat.mockResolvedValue(null);
  const { result } = await renderHook(() => useTeamLevel('t1'));
  await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', format: null, level: null, provisional: false }));
  expect(mockFetchLevel).not.toHaveBeenCalled();
});

it('an error, then a reload', async () => {
  mockFetchLooking.mockRejectedValueOnce(new Error('Something went wrong.'));
  const { result } = await renderHook(() => useTeamLevel('t1'));
  await waitFor(() => expect(result.current.state).toEqual({ status: 'error', message: 'Something went wrong.' }));
  mockFetchLooking.mockResolvedValue(saved(['5-a-side']));
  mockFetchLevel.mockResolvedValue({ level: 5.5, provisional: false });
  await result.current.reload();
  await waitFor(() => expect(result.current.state.status).toBe('ready'));
});

it('the most played format fails to load: an error', async () => {
  mockFetchLooking.mockResolvedValue(null);
  mockFetchFormat.mockRejectedValue(new Error('Something went wrong.'));
  const { result } = await renderHook(() => useTeamLevel('t1'));
  await waitFor(() => expect(result.current.state).toEqual({ status: 'error', message: 'Something went wrong.' }));
});
