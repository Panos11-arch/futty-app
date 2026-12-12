// Team level on the Team tab (12 December): match-record.md point 6 replaces
// XP with the level. The team's level comes from the server's team_level
// for the team's first saved format (Looking for games), as the captain's
// section does (Anghelo, 12 December). No saved format: no level.
import { renderHook, waitFor } from '@testing-library/react-native';

import { useTeamLevel } from './use-team-level';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const mockFetchLooking = jest.fn();
const mockFetchLevel = jest.fn();
jest.mock('@/lib/match/opponent', () => ({
  fetchLookingForGames: (...a: unknown[]) => mockFetchLooking(...a),
  fetchTeamLevel: (...a: unknown[]) => mockFetchLevel(...a),
}));

const saved = (formats: string[]) => ({ team_id: 't1', enabled: true, formats, cities: [], venue_ids: [], days: [], time_from: '18:00', time_to: '22:00' });

beforeEach(() => {
  mockFetchLooking.mockReset();
  mockFetchLevel.mockReset();
});

it('the level for the first saved format', async () => {
  mockFetchLooking.mockResolvedValue(saved(['5-a-side', '7-a-side']));
  mockFetchLevel.mockResolvedValue({ level: 6.4, provisional: false });
  const { result } = await renderHook(() => useTeamLevel('t1'));
  await waitFor(() => expect(result.current.state.status).toBe('ready'));
  expect(result.current.state).toEqual({ status: 'ready', format: '5-a-side', level: 6.4, provisional: false });
  expect(mockFetchLevel).toHaveBeenCalledWith('t1', '5-a-side');
});

it('provisional', async () => {
  mockFetchLooking.mockResolvedValue(saved(['5-a-side']));
  mockFetchLevel.mockResolvedValue({ level: 4, provisional: true });
  const { result } = await renderHook(() => useTeamLevel('t1'));
  await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', format: '5-a-side', level: 4, provisional: true }));
});

it('no saved format: no level, and team_level is not asked', async () => {
  mockFetchLooking.mockResolvedValue(null);
  const { result } = await renderHook(() => useTeamLevel('t1'));
  await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', format: null, level: null, provisional: false }));
  mockFetchLooking.mockResolvedValue(saved([]));
  await result.current.reload();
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
