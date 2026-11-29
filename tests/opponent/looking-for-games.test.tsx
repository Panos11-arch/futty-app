// S20C: Looking for games on the team page (captain only; the team page
// test checks that): the switch, the sheet, save, the server's refusals and
// the team level with "provisional".
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { LookingForGamesSection } from '@/components/match/opponent/looking-for-games-section';

const mockFetch = jest.fn();
const mockCities = jest.fn();
const mockLevel = jest.fn();
const mockSet = jest.fn();
const mockHaptic = { success: jest.fn(), error: jest.fn(), tap: jest.fn() };

jest.mock('@/lib/haptics', () => ({
  get haptic() {
    return mockHaptic;
  },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/use-venues', () => ({
  useVenues: () => ({ status: 'ready', venues: [{ id: 'v1', name: 'Arena', city: 'Limassol', surface: null, is_live: true }] }),
}));
jest.mock('@/lib/match/opponent', () => ({
  ...jest.requireActual('@/lib/match/opponent'),
  fetchLookingForGames: (...a: unknown[]) => mockFetch(...a),
  fetchCityCentres: (...a: unknown[]) => mockCities(...a),
  fetchTeamLevel: (...a: unknown[]) => mockLevel(...a),
  setLookingForGames: (...a: unknown[]) => mockSet(...a),
}));

const saved = {
  team_id: 't1',
  enabled: true,
  formats: ['5-a-side'],
  cities: ['Limassol'],
  venue_ids: [],
  days: [1, 3],
  time_from: '18:00:00',
  time_to: '24:00:00',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFetch.mockResolvedValue(saved);
  mockCities.mockResolvedValue(['Limassol', 'Nicosia']);
  mockLevel.mockResolvedValue({ level: 5.6, provisional: true });
  mockSet.mockResolvedValue({ ok: true });
});

it('loading shows a skeleton', async () => {
  mockFetch.mockReturnValue(new Promise(() => {}));
  await render(<LookingForGamesSection teamId="t1" />);
  expect(screen.getByTestId('team-looking-for-games-loading')).toBeTruthy();
});

it('saved: the switch is on, the settings in one line, the level with provisional', async () => {
  await render(<LookingForGamesSection teamId="t1" />);
  expect(await screen.findByText('5-a-side · Mon, Wed · 18:00–24:00')).toBeTruthy();
  expect(screen.getByTestId('team-looking-for-games').props.value).toBe(true);
  expect(mockLevel).toHaveBeenCalledWith('t1', '5-a-side');
  expect(await screen.findByText('Level 5.6 provisional')).toBeTruthy();
});

it('a load error: its line and Try again', async () => {
  mockFetch.mockRejectedValueOnce(new Error('Something went wrong. Try again.'));
  await render(<LookingForGamesSection teamId="t1" />);
  await fireEvent.press(await screen.findByTestId('team-looking-for-games-retry'));
  expect(await screen.findByTestId('team-looking-for-games')).toBeTruthy();
});

it('switching off keeps the settings and sends enabled false', async () => {
  await render(<LookingForGamesSection teamId="t1" />);
  await fireEvent(await screen.findByTestId('team-looking-for-games'), 'valueChange', false);
  expect(mockSet).toHaveBeenCalledWith('t1', {
    enabled: false,
    formats: ['5-a-side'],
    cities: ['Limassol'],
    venueIds: [],
    days: [1, 3],
    timeFrom: '18:00',
    timeTo: '24:00',
  });
  expect(mockHaptic.success).toHaveBeenCalled();
});

it('switching on with nothing saved opens the sheet; Save sends what he picked', async () => {
  mockFetch.mockResolvedValue(null);
  await render(<LookingForGamesSection teamId="t1" />);
  expect(screen.queryByTestId('team-level')).toBeNull();
  await fireEvent(await screen.findByTestId('team-looking-for-games'), 'valueChange', true);
  expect(mockSet).not.toHaveBeenCalled();
  await fireEvent.press(await screen.findByTestId('team-looking-format-7-a-side'));
  await fireEvent.press(screen.getByTestId('team-looking-format-5-a-side'));
  await fireEvent.press(screen.getByTestId('team-looking-city-Nicosia'));
  await fireEvent.press(screen.getByTestId('team-looking-venue-v1'));
  await fireEvent.press(screen.getByTestId('team-looking-day-6'));
  await fireEvent.press(screen.getByTestId('team-looking-day-2'));
  await fireEvent.press(screen.getByTestId('book-time-preset-evening'));
  await fireEvent.press(screen.getByTestId('team-looking-for-games-save'));
  expect(mockSet).toHaveBeenCalledWith('t1', {
    enabled: true,
    formats: ['5-a-side', '7-a-side'],
    cities: ['Nicosia'],
    venueIds: ['v1'],
    days: [2, 6],
    timeFrom: '18:00',
    timeTo: '24:00',
  });
  await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
});

it.each([
  ['Pick at least one format and one day.'],
  ['Start time must be before end time.'],
  ['Only a team captain can do this.'],
])('the server refuses: "%s" shows in the sheet', async (line) => {
  mockSet.mockResolvedValue({ error: line, code: 'x' });
  await render(<LookingForGamesSection teamId="t1" />);
  await fireEvent.press(await screen.findByTestId('team-looking-for-games-edit'));
  await fireEvent.press(screen.getByTestId('team-looking-for-games-save'));
  expect(await screen.findByTestId('team-looking-for-games-error')).toHaveTextContent(line);
  expect(mockHaptic.error).toHaveBeenCalled();
});

it('Edit opens the sheet with the saved settings', async () => {
  await render(<LookingForGamesSection teamId="t1" />);
  await fireEvent.press(await screen.findByTestId('team-looking-for-games-edit'));
  await fireEvent.press(screen.getByTestId('team-looking-for-games-save'));
  expect(mockSet).toHaveBeenCalledWith('t1', expect.objectContaining({ formats: ['5-a-side'], cities: ['Limassol'], days: [1, 3] }));
});
