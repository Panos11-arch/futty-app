import './mocks';

import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import ActivityScreen from '@/app/account/activity/index';
import MatchesScreen from '@/app/account/activity/matches';
import type { RecentResult } from '@/lib/use-recent-results';

import { CYPRUS_LATE_KICKOFF, onPhoneIn, restorePhoneZone, ZONES_AND_SEASONS } from '../phone-time-zone';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

let mockResults: RecentResult[] = [];
jest.mock('@/lib/use-recent-results', () => ({
  useRecentResults: () => ({ status: 'ready', results: mockResults, reload: jest.fn() }),
}));

function result(playedAt: string): RecentResult {
  return {
    key: 'league:f1',
    kind: 'league',
    homeTeamName: 'Tigers',
    awayTeamName: 'Lions',
    homeScore: 3,
    awayScore: 1,
    playedAt,
  };
}

// Every date is the Cyprus date (Asia/Nicosia), whatever zone the phone is in.
describe.each(ZONES_AND_SEASONS)('Activity dates, phone on %s in %s', (zone, season) => {
  const played = CYPRUS_LATE_KICKOFF[season];
  const year = played.day.slice(0, 4);
  beforeEach(() => {
    onPhoneIn(zone);
    mockResults = [result(played.iso)];
  });
  afterEach(restorePhoneZone);

  it('Your activity: the Cyprus day the match was played', async () => {
    await render(<ActivityScreen />);
    expect(screen.getByText(`League · ${played.date}`)).toBeTruthy();
  });

  it('Matches: the Cyprus day and year the match was played', async () => {
    await render(<MatchesScreen />);
    expect(screen.getByText(`League · ${played.date} ${year}`)).toBeTruthy();
  });
});

// S22 (b): each team in "A x–y B" opens its team page (RecentResult's team
// ids, PR 299). A booking ("You") and a team that is gone stay text.
describe.each([
  ['Your activity', ActivityScreen],
  ['Matches', MatchesScreen],
])('%s: tap through', (_, Screen) => {
  beforeEach(() => jest.clearAllMocks());

  it('home and away open their team pages', async () => {
    mockResults = [{ ...result('2026-11-20T18:00:00Z'), homeTeamId: 'tigers', awayTeamId: 'lions' }];
    await render(<Screen />);
    await fireEvent.press(screen.getByTestId('activity-result-league:f1-home'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/team-profile', params: { teamId: 'tigers' } });
    await fireEvent.press(screen.getByTestId('activity-result-league:f1-away'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/team-profile', params: { teamId: 'lions' } });
    expect(screen.getByText('3–1')).toBeTruthy();
  });

  it('a team with no id (gone) is text; the other still opens', async () => {
    mockResults = [{ ...result('2026-11-20T18:00:00Z'), homeTeamName: 'Unknown team', awayTeamId: 'lions' }];
    await render(<Screen />);
    expect(screen.getByText('Unknown team')).toBeTruthy();
    expect(screen.queryByTestId('activity-result-league:f1-home')).toBeNull();
    expect(screen.getByTestId('activity-result-league:f1-away')).toBeTruthy();
  });

  it('a booking is "You x–y": no team links', async () => {
    mockResults = [{ ...result('2026-11-20T18:00:00Z'), key: 'booking:b1', kind: 'booking', homeTeamName: 'You', awayTeamName: '' }];
    await render(<Screen />);
    expect(screen.getByText('You 3–1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /open team/ })).toBeNull();
  });
});
