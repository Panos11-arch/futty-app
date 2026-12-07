// Panos, 6 December (League (E2E City 5s) › Overview › Register new team ›
// Create team): typing "s" in Add a player opened the names behind the
// keyboard, and a drag closed the keyboard and the list with it. The Overview
// now does what the Team tab does since PR 377 (components/booking/
// suggestion-scroll.ts): the box scrolls up with its names above the keyboard,
// and while names are shown a drag scrolls them and keeps the keyboard.
import './mocks';

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ScrollView } from 'react-native';

import { BOX_TOP_GAP } from '@/components/booking/suggestion-scroll';
import { OverviewTab } from '@/components/competition/overview-tab';
import type { League } from '@/lib/leagues';
import type { Competition } from '@/lib/match/competition-api';
import type { Team } from '@/lib/teams';

import { CASES, expectNotCut, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());
jest.mock('@/lib/match/use-competition', () => ({
  useCompetitionAwards: () => ({ status: 'ready', awards: null, reload: jest.fn(() => Promise.resolve()) }),
  useCompetitionPowerRanking: () => ({ status: 'ready', rows: [], reload: jest.fn() }),
}));

const team: Team = {
  id: 't1',
  name: 'Tigers',
  city: 'Limassol',
  created_by: 'me',
  xp: 0,
  played: 0,
  won: 0,
  drawn: 0,
  lost: 0,
  goals: 0,
  roster_size: 5,
  substitute_slots: 1,
  created_at: '2026-12-01T10:00:00Z',
  kit_colour: 'kitBlue',
};

jest.mock('@/lib/use-my-teams', () => ({
  useMyTeams: () => ({ status: 'ready', teams: [{ team, role: 'captain' }], reload: jest.fn() }),
}));
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ status: 'ready', profile: { username: 'cap' }, reload: jest.fn() }),
}));
jest.mock('@/lib/use-league-teams', () => ({ useLeagueTeams: () => ({ status: 'ready', rows: [], reload: jest.fn() }) }));
// Premium to play: every member has Premium here (registration-sheet and league-sections tests cover the list).
jest.mock('@/lib/leagues', () => {
  const recheck = jest.fn();
  return {
    ...jest.requireActual('@/lib/leagues'),
    registerTeamForLeague: jest.fn(),
    useSquadNotPremium: () => ({ players: [], recheck }),
  };
});
jest.mock('@/lib/invite', () => ({ shareTeamInvite: jest.fn() }));
jest.mock('@/lib/teams', () => ({
  ...jest.requireActual('@/lib/teams'),
  // The captain is on the roster: 4 player slots and 1 substitute slot left.
  getTeamRoster: () => Promise.resolve({ data: [{ profile_id: 'me', role: 'captain' }], error: null }),
}));
const mockSearchPlayers = jest.fn((..._a: unknown[]) => Promise.resolve({ data: [] as unknown[], error: null }));
jest.mock('@/lib/community', () => ({
  ...jest.requireActual('@/lib/community'),
  searchPlayers: (...a: unknown[]) => mockSearchPlayers(...a),
}));
jest.mock('@/lib/supabase', () => {
  const chain = { select: () => chain, in: () => Promise.resolve({ data: [] }) };
  return { supabase: { from: () => chain, rpc: () => Promise.resolve({ data: null, error: null }) } };
});

const hub: League = {
  id: 'L1',
  name: 'E2E City 5s',
  format: '5-a-side',
  scope: 'Limassol',
  stage: 'signup',
  start_date: null,
  season_weeks: null,
  capacity: 8,
  parent_league_id: null,
};

const competition: Competition = {
  id: 'L1',
  name: 'E2E City 5s',
  area: 'Limassol',
  format: '5-a-side',
  stage: 'signup',
  isPinned: false,
  seasons: [{ id: 'S1', name: 'Season 1', number: 1, startDate: null, finished: false }],
  season: {
    id: 'S1',
    name: 'Season 1',
    number: 1,
    stage: 'season',
    startDate: null,
    endDate: null,
    finished: false,
    tables: [{ id: 'S1', name: 'Season 1' }],
  },
  featured: null,
  titles: [],
} as Competition;

const overview = () => (
  <OverviewTab
    competition={competition}
    hub={hub}
    leagues={[hub]}
    onChanged={jest.fn()}
    onRefresh={() => Promise.resolve()}
    onGoTab={jest.fn()}
  />
);

const stavros = { id: 'u-st', username: 'stavros', full_name: 'Stavros Charalambous' };
const layout = (y: number) => ({ nativeEvent: { layout: { x: 0, y, width: 360, height: 48 } } });
const dismissMode = () => screen.getByTestId('competition-overview').props.keyboardDismissMode;

beforeEach(() => {
  const { clearSearchSuggestionsCache } = jest.requireActual<typeof import('@/lib/search-suggestions')>('@/lib/search-suggestions');
  clearSearchSuggestionsCache();
  mockSearchPlayers.mockResolvedValue({ data: [stavros], error: null });
});

/** Finish register opens the same roster card as Create team. */
async function openRosterCard() {
  await fireEvent.press(await screen.findByRole('button', { name: 'Finish register' }));
  await screen.findByTestId('register-team-roster');
}

describe('Register new team: Add a player suggestions on the Overview', () => {
  it('with no names shown, a drag still closes the keyboard', async () => {
    await render(overview());
    await openRosterCard();
    expect(dismissMode()).toBe('on-drag');
    expect(screen.getByTestId('competition-overview').props.keyboardShouldPersistTaps).toBe('handled');
  });

  it('while names are shown under Add a player, a drag scrolls them and keeps the keyboard', async () => {
    await render(overview());
    await openRosterCard();
    const field = await screen.findByLabelText('Add a player (4 slots left)');
    await fireEvent(field, 'focus');
    await fireEvent.changeText(field, 's');
    expect(await screen.findByText('Stavros Charalambous')).toBeTruthy();
    expect(dismissMode()).toBe('none');
    expect(screen.getByTestId('competition-overview').props.keyboardShouldPersistTaps).toBe('handled');

    // Clearing the box closes the list: a drag closes the keyboard again.
    await fireEvent.changeText(field, '');
    await waitFor(() => expect(dismissMode()).toBe('on-drag'));
  });

  it('the same for Add a substitute', async () => {
    await render(overview());
    await openRosterCard();
    const field = await screen.findByLabelText('Add a substitute (1 slot left)');
    await fireEvent(field, 'focus');
    await fireEvent.changeText(field, 's');
    expect(await screen.findByText('Stavros Charalambous')).toBeTruthy();
    expect(dismissMode()).toBe('none');
  });

  it('focusing or typing scrolls the box to the top, so it and its names sit above the keyboard', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo');
    try {
      await render(overview());
      await openRosterCard();
      await fireEvent(screen.getByTestId('competition-season-wrap'), 'layout', layout(16));
      await fireEvent(screen.getByTestId('competition-join-wrap'), 'layout', layout(120));
      await fireEvent(screen.getByTestId('register-team-roster'), 'layout', layout(8));

      // The Add a player row: the nearest View above the box that reports its place.
      const field = await screen.findByLabelText('Add a player (4 slots left)');
      let row = field.parent;
      while (row && !row.props.onLayout) row = row.parent;
      await fireEvent(row!, 'layout', layout(60));

      scrollTo.mockClear();
      await fireEvent(field, 'focus');
      expect(scrollTo).toHaveBeenCalledWith({ y: 16 + 120 + 8 + 60 - BOX_TOP_GAP, animated: true });
      scrollTo.mockClear();
      await fireEvent.changeText(field, 's');
      expect(scrollTo).toHaveBeenCalledWith({ y: 16 + 120 + 8 + 60 - BOX_TOP_GAP, animated: true });
    } finally {
      scrollTo.mockRestore();
    }
  });

  it('closing the card with names shown lets a drag close the keyboard again (my call)', async () => {
    await render(overview());
    await openRosterCard();
    const field = await screen.findByLabelText('Add a player (4 slots left)');
    await fireEvent.changeText(field, 's');
    expect(await screen.findByText('Stavros Charalambous')).toBeTruthy();
    expect(dismissMode()).toBe('none');
    await fireEvent.press(screen.getByRole('button', { name: 'Finish later' }));
    expect(screen.queryByTestId('register-team-roster')).toBeNull();
    expect(dismissMode()).toBe('on-drag');
  });

  it.each(CASES)('%s at %s: names shown keep the keyboard, and no name is cut', async (scheme, _label, slider, phone) => {
    await show(overview(), scheme, slider, phone);
    await openRosterCard();
    const field = await screen.findByLabelText('Add a player (4 slots left)');
    await fireEvent.changeText(field, 's');
    expect(await screen.findByText('Stavros Charalambous')).toBeTruthy();
    expect(dismissMode()).toBe('none');
    expectNotCut('Stavros Charalambous');
    expectNotCut('Season 1');
  });
});
