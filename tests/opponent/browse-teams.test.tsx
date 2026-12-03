// S20C: Browse teams: teams looking for games (any level), filters, and a
// challenge for one of my bookings through the existing opposition invite.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import BrowseTeamsScreen from '@/app/browse-teams';
import { clearSearchSuggestionsCache } from '@/lib/search-suggestions';

const mockParams: { current: Record<string, string> } = { current: {} };
const mockBrowse = jest.fn();
const mockCities = jest.fn();
const mockBookings = jest.fn();
const mockPlayAs = jest.fn();
const mockInvite = jest.fn();
const mockSearchTeams = jest.fn();
const mockHaptic = { success: jest.fn(), error: jest.fn(), tap: jest.fn() };

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams.current,
}));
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
jest.mock('@/lib/match/opponent', () => ({
  ...jest.requireActual('@/lib/match/opponent'),
  browseLookingTeams: (...a: unknown[]) => mockBrowse(...a),
  fetchCityCentres: (...a: unknown[]) => mockCities(...a),
  fetchEligibleOpponentBookings: (...a: unknown[]) => mockBookings(...a),
}));
jest.mock('@/lib/booking-opposition', () => ({
  ...jest.requireActual('@/lib/booking-opposition'),
  fetchPlayAsTeams: (...a: unknown[]) => mockPlayAs(...a),
  inviteOpposition: (...a: unknown[]) => mockInvite(...a),
  searchTeams: (...a: unknown[]) => mockSearchTeams(...a),
}));

const team = (id: string, extra: Record<string, unknown> = {}) => ({
  team_id: id,
  name: `Team ${id}`,
  city: 'Limassol',
  kit_colour: null,
  level: 5.5,
  provisional: false,
  rank: 3,
  formats: ['5-a-side'],
  days: [1, 3],
  time_from: '18:00:00',
  time_to: '22:00:00',
  ...extra,
});

const booking = (id: string, format = '5-a-side') => ({
  booking_id: id,
  venue_name: 'Arena',
  booking_day: '2026-12-03',
  start_time: '20:00:00',
  end_time: '21:00:00',
  format,
  pitch_label: 'Pitch 2',
  kind: 'half',
  side: 'a',
  open_spots: 4,
  players_post_id: null,
  opposition_post_id: null,
  can_publish_players: true,
  can_publish_opposition: true,
});

beforeEach(() => {
  jest.clearAllMocks();
  clearSearchSuggestionsCache();
  mockParams.current = {};
  mockBrowse.mockResolvedValue([team('t1'), team('t2', { level: null, rank: null, city: null })]);
  mockCities.mockResolvedValue(['Limassol', 'Nicosia']);
  mockBookings.mockResolvedValue([booking('b1')]);
  mockPlayAs.mockResolvedValue([{ team_id: 'mine', name: 'Lions', is_default: true }]);
  mockInvite.mockResolvedValue({ sent: 1 });
});

describe('the list', () => {
  it('loading shows skeletons', async () => {
    mockBrowse.mockReturnValue(new Promise(() => {}));
    await render(<BrowseTeamsScreen />);
    expect(screen.getByTestId('browse-teams-skeleton')).toBeTruthy();
  });

  it('lists teams with city, level, formats and rank', async () => {
    await render(<BrowseTeamsScreen />);
    expect(await screen.findByText('Team t1')).toBeTruthy();
    // R5a: one fact per grey pill; the row still reads them all.
    const facts = within(screen.getByTestId('browse-teams-facts-t1'));
    for (const fact of ['Limassol', 'Level 5.5', '5-a-side']) expect(facts.getByText(fact)).toBeTruthy();
    expect(screen.getAllByTestId('browse-teams-row')[0].props.accessibilityLabel).toBe('Team t1. Limassol · Level 5.5 · 5-a-side');
    expect(screen.getByText('#3')).toBeTruthy();
    expect(screen.getAllByTestId('browse-teams-row')).toHaveLength(2);
    expect(mockBrowse).toHaveBeenCalledWith({});
  });

  it('step A: the teams, the cities and my bookings are asked for together', async () => {
    mockBrowse.mockReturnValue(new Promise(() => {}));
    mockCities.mockReturnValue(new Promise(() => {}));
    mockBookings.mockReturnValue(new Promise(() => {}));
    await render(<BrowseTeamsScreen />);
    expect(mockBrowse).toHaveBeenCalledTimes(1);
    expect(mockCities).toHaveBeenCalledTimes(1);
    expect(mockBookings).toHaveBeenCalledTimes(1);
  });

  it('step A: pulling to refresh keeps the list on screen until the new one lands', async () => {
    await render(<BrowseTeamsScreen />);
    expect(await screen.findByText('Team t1')).toBeTruthy();
    let answer: (rows: unknown[]) => void = () => {};
    mockBrowse.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await act(async () => {
      screen.getByTestId('browse-teams-list').props.refreshControl.props.onRefresh();
    });
    expect(mockBrowse).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('browse-teams-skeleton')).toBeNull();
    expect(screen.getByText('Team t1')).toBeTruthy();
    await act(async () => answer([team('t3')]));
    expect(await screen.findByText('Team t3')).toBeTruthy();
    expect(screen.queryByText('Team t1')).toBeNull();
  });

  it('empty: one line and a button', async () => {
    mockBrowse.mockResolvedValue([]);
    await render(<BrowseTeamsScreen />);
    expect(await screen.findByText('No team is looking for games.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Refresh' }));
    expect(mockBrowse).toHaveBeenCalledTimes(2);
  });

  it('an error: its line and Try again', async () => {
    mockBrowse.mockRejectedValueOnce(new Error('Something went wrong. Try again.'));
    await render(<BrowseTeamsScreen />);
    expect(await screen.findByTestId('browse-teams-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Team t1')).toBeTruthy();
  });
});

describe('filters', () => {
  it('format, area, day and level go to the server', async () => {
    await render(<BrowseTeamsScreen />);
    await screen.findByText('Team t1');
    expect(screen.getByText('Any team')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('browse-teams-filters'));
    await fireEvent.press(screen.getByTestId('browse-teams-format-7-a-side'));
    await fireEvent.press(screen.getByTestId('browse-teams-city-Nicosia'));
    await fireEvent.press(screen.getByTestId('browse-teams-day-5'));
    await fireEvent.press(screen.getByTestId('browse-teams-level-min-4'));
    await fireEvent.press(screen.getByTestId('browse-teams-level-max-6'));
    await fireEvent.press(screen.getByTestId('browse-teams-see-results'));
    await waitFor(() =>
      expect(mockBrowse).toHaveBeenLastCalledWith({ format: '7-a-side', city: 'Nicosia', day: 5, levelMin: 4, levelMax: 6 }),
    );
    expect(screen.getByText('7-a-side | Nicosia | Fri | Level 4–6')).toBeTruthy();
  });

  // R5a fix 5 (decided by Panos): one tap opens the sheet and it stays open.
  it('one tap on Any team opens the filters, and scrolling or picking keeps them open', async () => {
    await render(<BrowseTeamsScreen />);
    await screen.findByText('Team t1');
    await fireEvent.press(screen.getByTestId('browse-teams-filters'));
    expect(screen.getByTestId('sheet')).toBeTruthy();
    expect(screen.getByTestId('browse-teams-see-results')).toBeTruthy();
    // Only the handle closes it with a swipe: a drag over the filters never does.
    for (const id of ['sheet', 'sheet-content']) {
      expect(screen.getByTestId(id).props.onMoveShouldSetResponder).toBeUndefined();
    }
    expect(screen.getByTestId('sheet-handle').props.onMoveShouldSetResponder).toBeDefined();
    await fireEvent.press(screen.getByTestId('browse-teams-format-7-a-side'));
    await fireEvent.press(screen.getByTestId('browse-teams-day-5'));
    expect(screen.getByTestId('browse-teams-see-results')).toBeTruthy();
    expect(screen.getByTestId('browse-teams-format-7-a-side-check')).toBeTruthy();
  });

  it('opening the filters with the team search up closes its suggestions and the keyboard first', async () => {
    const { Keyboard } = jest.requireActual<typeof import('react-native')>('react-native');
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    try {
      mockSearchTeams.mockResolvedValue([]);
      await render(<BrowseTeamsScreen />);
      await screen.findByText('Team t1');
      await fireEvent.changeText(screen.getByLabelText('Search teams'), 'z');
      await fireEvent.press(screen.getByTestId('browse-teams-filters'));
      expect(dismiss).toHaveBeenCalled();
      expect(screen.getByTestId('browse-teams-see-results')).toBeTruthy();
    } finally {
      dismiss.mockRestore();
    }
  });

  it('Reset clears them; an empty filtered list offers Clear filters', async () => {
    await render(<BrowseTeamsScreen />);
    await screen.findByText('Team t1');
    await fireEvent.press(screen.getByTestId('browse-teams-filters'));
    await fireEvent.press(screen.getByTestId('browse-teams-format-9-a-side'));
    mockBrowse.mockResolvedValueOnce([]);
    await fireEvent.press(screen.getByTestId('browse-teams-see-results'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(mockBrowse).toHaveBeenLastCalledWith({}));
  });
});

describe('challenge', () => {
  it('one fitting booking and one team to play as: Challenge sends the invite', async () => {
    await render(<BrowseTeamsScreen />);
    await fireEvent.press((await screen.findAllByTestId('browse-teams-row'))[0]);
    await waitFor(() => expect(screen.getByTestId('browse-teams-challenge')).toBeEnabled());
    expect(mockPlayAs).toHaveBeenCalledWith('b1');
    await fireEvent.press(screen.getByTestId('browse-teams-challenge'));
    expect(mockInvite).toHaveBeenCalledWith('b1', { usernames: [], teamIds: ['t1'], sideATeamId: 'mine' });
    expect(mockHaptic.success).toHaveBeenCalled();
    expect(await screen.findByTestId('browse-teams-challenged')).toBeTruthy();
  });

  it('several bookings: he picks one; several teams: he picks who he plays as', async () => {
    mockBookings.mockResolvedValue([booking('b1'), booking('b2'), booking('b3', '7-a-side')]);
    mockPlayAs.mockResolvedValue([
      { team_id: 'x', name: 'X', is_default: false },
      { team_id: 'y', name: 'Y', is_default: true },
    ]);
    await render(<BrowseTeamsScreen />);
    await fireEvent.press((await screen.findAllByTestId('browse-teams-row'))[0]);
    // Only the team's formats.
    expect(screen.queryByTestId('browse-teams-booking-b3')).toBeNull();
    expect(screen.getByTestId('browse-teams-challenge')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('browse-teams-booking-b2'));
    await fireEvent.press(await screen.findByTestId('browse-teams-play-as-x'));
    await fireEvent.press(screen.getByTestId('browse-teams-challenge'));
    expect(mockInvite).toHaveBeenCalledWith('b2', { usernames: [], teamIds: ['t1'], sideATeamId: 'x' });
  });

  it("the booking from the booking detail is picked for him", async () => {
    mockParams.current = { bookingId: 'b2' };
    mockBookings.mockResolvedValue([booking('b1'), booking('b2')]);
    await render(<BrowseTeamsScreen />);
    await fireEvent.press((await screen.findAllByTestId('browse-teams-row'))[0]);
    await waitFor(() => expect(mockPlayAs).toHaveBeenCalledWith('b2'));
  });

  it('a refusal shows its line in the sheet', async () => {
    mockInvite.mockResolvedValue({ error: 'Invites are closed for this game.' });
    await render(<BrowseTeamsScreen />);
    await fireEvent.press((await screen.findAllByTestId('browse-teams-row'))[0]);
    await waitFor(() => expect(screen.getByTestId('browse-teams-challenge')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('browse-teams-challenge'));
    expect(await screen.findByText('Invites are closed for this game.')).toBeTruthy();
    expect(mockHaptic.error).toHaveBeenCalled();
  });

  it('no booking: one line and Book a pitch', async () => {
    mockBookings.mockResolvedValue([]);
    await render(<BrowseTeamsScreen />);
    await fireEvent.press((await screen.findAllByTestId('browse-teams-row'))[0]);
    expect(screen.getByTestId('browse-teams-no-booking')).toBeTruthy();
    expect(screen.queryByTestId('browse-teams-challenge')).toBeNull();
    expect(within(screen.getByTestId('browse-teams-book')).getByText('Book a pitch')).toBeTruthy();
  });
});

describe('R1: team search with suggestions', () => {
  it('one letter suggests teams; tapping one in the list opens its challenge', async () => {
    mockSearchTeams.mockResolvedValue([{ id: 't1', name: 'Team t1', city: 'Limassol', kit_colour: null, is_member: false, is_followed: false }]);
    await render(<BrowseTeamsScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Search teams'), 't');
    await fireEvent.press(await screen.findByTestId('browse-teams-suggestion-t1'));
    await waitFor(() => expect(screen.getByTestId('browse-teams-challenge')).toBeEnabled());
    expect(mockSearchTeams).toHaveBeenCalledWith('t');
    await fireEvent.press(screen.getByTestId('browse-teams-challenge'));
    expect(mockInvite).toHaveBeenCalledWith('b1', { usernames: [], teamIds: ['t1'], sideATeamId: 'mine' });
  });

  it('a team not in the list can be challenged on my bookings (the server checks it)', async () => {
    mockSearchTeams.mockResolvedValue([{ id: 'tx', name: 'Strovolos', city: null, kit_colour: null, is_member: false, is_followed: true }]);
    await render(<BrowseTeamsScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Search teams'), 's');
    await fireEvent.press(await screen.findByTestId('browse-teams-suggestion-tx'));
    await waitFor(() => expect(screen.getByTestId('browse-teams-challenge')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('browse-teams-challenge'));
    expect(mockInvite).toHaveBeenCalledWith('b1', { usernames: [], teamIds: ['tx'], sideATeamId: 'mine' });
  });

  it('nothing found: one line', async () => {
    mockSearchTeams.mockResolvedValue([]);
    await render(<BrowseTeamsScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Search teams'), 'zz');
    expect(await screen.findByText('No player or team called "zz"')).toBeTruthy();
  });
});
