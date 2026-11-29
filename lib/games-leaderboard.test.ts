import {
  ALL_GAMES,
  fetchLeaderboard,
  fetchLeaderboardScopes,
  leaderboardErrorMessage,
  leaderboardHref,
  leaderboardRowLook,
  type LeaderboardRow,
  periodLabel,
  pointsText,
  rowAccessibilityLabel,
  rowName,
  scopeFromParams,
  scopeKey,
  scopeLabel,
  scopeOptions,
  topWithMe,
} from '@/lib/games-leaderboard';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
const rpc = supabase.rpc as jest.Mock;

beforeEach(() => rpc.mockReset());

const row = (over: Partial<LeaderboardRow> = {}): LeaderboardRow => ({
  rank: 1,
  profileId: 'p1',
  name: 'Sample Player',
  username: 'sample',
  avatarStyle: null,
  avatarKitColour: null,
  avatarNumber: null,
  avatarIllustration: null,
  streak: 0,
  points: 1000,
  isMe: false,
  canOpen: true,
  ...over,
});

describe('scopes', () => {
  it('Friends, then each team, then your city, then Futty', () => {
    const options = scopeOptions({
      teams: [
        { id: 't1', name: 'Team One' },
        { id: 't2', name: 'Team Two' },
      ],
      city: 'Limassol',
    });
    expect(options).toEqual([
      { kind: 'friends' },
      { kind: 'team', teamId: 't1', name: 'Team One' },
      { kind: 'team', teamId: 't2', name: 'Team Two' },
      { kind: 'city', name: 'Limassol' },
      { kind: 'futty' },
    ]);
    expect(options.map(scopeLabel)).toEqual(['Friends', 'Team One', 'Team Two', 'Limassol', 'Futty']);
    expect(options.map(scopeKey)).toEqual(['friends', 'team-t1', 'team-t2', 'city', 'futty']);
  });

  it('no team and no city: Friends and Futty only', () => {
    expect(scopeOptions({ teams: [], city: null })).toEqual([{ kind: 'friends' }, { kind: 'futty' }]);
    expect(scopeOptions(null)).toEqual([{ kind: 'friends' }, { kind: 'futty' }]);
  });

  it('a scope from route params, or Friends', () => {
    const options = scopeOptions({ teams: [{ id: 't1', name: 'Team One' }], city: 'Paphos' });
    expect(scopeFromParams('team', 't1', options)).toEqual({ kind: 'team', teamId: 't1', name: 'Team One' });
    expect(scopeFromParams('city', undefined, options)).toEqual({ kind: 'city', name: 'Paphos' });
    expect(scopeFromParams('futty', undefined, options)).toEqual({ kind: 'futty' });
    // A team you're not in, or a scope you don't have: Friends.
    expect(scopeFromParams('team', 'gone', options)).toEqual({ kind: 'friends' });
    expect(scopeFromParams('city', undefined, scopeOptions(null))).toEqual({ kind: 'friends' });
    expect(scopeFromParams(undefined, undefined, options)).toEqual({ kind: 'friends' });
  });
});

describe('words', () => {
  it('periods', () => {
    expect(periodLabel('day')).toBe('Today');
    expect(periodLabel('week')).toBe('This week');
  });

  it('points with thousands separators', () => {
    expect(pointsText(0)).toBe('0');
    expect(pointsText(950)).toBe('950');
    expect(pointsText(2140)).toBe('2,140');
    expect(pointsText(1234567)).toBe('1,234,567');
  });

  it('your row says (you)', () => {
    expect(rowName(row())).toBe('Sample Player');
    expect(rowName(row({ isMe: true }))).toBe('Sample Player (you)');
  });

  it('reads the place, name, points and streak', () => {
    expect(rowAccessibilityLabel(row({ rank: 2, points: 1980, isMe: true, streak: 6 }))).toBe(
      '2, Sample Player (you), 1,980 points, streak 6 days',
    );
    expect(rowAccessibilityLabel(row({ streak: 1 }))).toBe('1, Sample Player, 1,000 points, streak 1 day');
    expect(rowAccessibilityLabel(row())).toBe('1, Sample Player, 1,000 points');
  });

  it('errors are one line: what happened, what to do', () => {
    expect(leaderboardErrorMessage('not_in_team')).toBe('You left that team. Pick another.');
    expect(leaderboardErrorMessage('no_city')).toBe('Add your city to your profile.');
    expect(leaderboardErrorMessage('too_young')).toBe('Your account is locked. Contact support.');
    expect(leaderboardErrorMessage('')).toBe('Something went wrong. Try again.');
    for (const m of ['not_in_team', 'no_city', 'x']) expect(leaderboardErrorMessage(m).split(' ').length).toBeLessThanOrEqual(10);
  });
});

describe('topWithMe', () => {
  const rows = [1, 2, 3, 4, 5].map((n) => row({ profileId: `p${n}`, rank: n }));

  it('the top three', () => {
    expect(topWithMe(rows).map((r) => r.profileId)).toEqual(['p1', 'p2', 'p3']);
  });

  it('then you, if you are further down', () => {
    const withMe = rows.map((r) => (r.profileId === 'p5' ? { ...r, isMe: true } : r));
    expect(topWithMe(withMe).map((r) => r.profileId)).toEqual(['p1', 'p2', 'p3', 'p5']);
  });

  it('not twice when you are in the top three', () => {
    const withMe = rows.map((r) => (r.profileId === 'p2' ? { ...r, isMe: true } : r));
    expect(topWithMe(withMe).map((r) => r.profileId)).toEqual(['p1', 'p2', 'p3']);
  });

  it('fewer than three', () => {
    expect(topWithMe([])).toEqual([]);
    expect(topWithMe(rows.slice(0, 1)).length).toBe(1);
  });
});

describe('leaderboardHref', () => {
  it('all games, today, Friends by default', () => {
    expect(leaderboardHref()).toEqual({ pathname: '/games/leaderboard', params: { game: ALL_GAMES, period: 'day', scope: 'friends' } });
  });

  it('a game, a week and a team', () => {
    expect(leaderboardHref({ gameId: 'quiz', period: 'week', scope: { kind: 'team', teamId: 't1', name: 'Team One' } })).toEqual({
      pathname: '/games/leaderboard',
      params: { game: 'quiz', period: 'week', scope: 'team', team: 't1' },
    });
  });
});

describe('server', () => {
  it('fetchLeaderboard sends the game, period, scope and team only', async () => {
    rpc.mockResolvedValue({ data: { rows: [] }, error: null });
    await fetchLeaderboard({ gameId: null, period: 'day', scope: { kind: 'friends' } });
    await fetchLeaderboard({ gameId: 'grid', period: 'week', scope: { kind: 'team', teamId: 't1', name: 'Team One' } });
    expect(rpc.mock.calls).toEqual([
      ['games_leaderboard', { p_game_id: null, p_period: 'day', p_scope: 'friends', p_team_id: null }],
      ['games_leaderboard', { p_game_id: 'grid', p_period: 'week', p_scope: 'team', p_team_id: 't1' }],
    ]);
  });

  it('returns the board', async () => {
    rpc.mockResolvedValue({ data: { rows: [row()] }, error: null });
    const result = await fetchLeaderboard({ gameId: null, period: 'day', scope: { kind: 'futty' } });
    expect(result).toEqual({ data: { rows: [row()] }, error: null });
  });

  it('maps a server error to one line', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'not_in_team' } });
    const result = await fetchLeaderboard({ gameId: null, period: 'day', scope: { kind: 'team', teamId: 'x', name: 'X' } });
    expect(result).toEqual({ data: null, error: 'You left that team. Pick another.' });
  });

  it('offline: one line', async () => {
    rpc.mockRejectedValue(new Error('offline'));
    expect(await fetchLeaderboardScopes()).toEqual({ data: null, error: 'Something went wrong. Try again.' });
  });

  it('fetchLeaderboardScopes', async () => {
    rpc.mockResolvedValue({ data: { teams: [], city: 'Larnaca' }, error: null });
    expect(await fetchLeaderboardScopes()).toEqual({ data: { teams: [], city: 'Larnaca' }, error: null });
    expect(rpc).toHaveBeenCalledWith('games_leaderboard_scopes', {});
  });
});

describe('leaderboardRowLook (S18b)', () => {
  const choices = { skin: 'tone1', hair: 'bun', hairColour: 'red', facialHair: 'none', secondary: 'kitBlack', pattern: 'sash' };

  it('draws a footballer from the row', () => {
    expect(
      leaderboardRowLook(row({ avatarStyle: 'player', avatarKitColour: 'kitYellow', avatarNumber: 11, avatarPlayer: choices }))
    ).toEqual({ player: { ...choices, primary: 'kitYellow', number: 11 } });
  });

  it('keeps kits and illustrations, and initials otherwise', () => {
    expect(leaderboardRowLook(row({ avatarStyle: 'kit', avatarKitColour: 'kitRed', avatarNumber: 3 }))).toEqual({
      colour: 'kitRed',
      number: 3,
    });
    expect(leaderboardRowLook(row({ avatarStyle: 'illustration', avatarIllustration: 'avatar-09' }))).toEqual({
      illustration: 'avatar-09',
    });
    expect(leaderboardRowLook(row())).toBeNull();
    expect(leaderboardRowLook(row({ avatarStyle: 'player', avatarKitColour: 'kitRed', avatarNumber: 3 }))).toBeNull();
  });
});
