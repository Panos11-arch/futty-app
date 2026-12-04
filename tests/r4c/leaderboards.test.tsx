// R4c part B: Leaderboards (app/match/leaderboards.tsx) in light and dark, at
// 100% and 200% (slider and phone): scope chips as pills that report
// selected, pill rows with the rank circle, the viewer's row highlighted,
// names never cut and room under the last row.
import { fireEvent, screen } from '@testing-library/react-native';

import LeaderboardsScreen from '@/app/match/leaderboards';
import { flatStyle } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';

import { CASES, expectLastCardClear, expectNotCut, expectNoSidewaysScroll, palette, show } from './scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('./scale')>('./scale').windowDimensionsMock(),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null } }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ status: 'ready', profile: { city: 'Limassol' } }) }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const LONG = 'Christodoulos Papachristodoulou';

jest.mock('@/lib/match/use-stats', () => ({
  useLeaderboardScopes: () => ({
    status: 'ready',
    scopes: [
      { scope: 'city', scope_key: 'limassol', scope_name: 'Limassol' },
      { scope: 'venue', scope_key: 'v1', scope_name: 'Nuevo Campo Football Centre' },
    ],
    min: 3,
    reload: jest.fn(),
  }),
  useLeaderboard: () => ({
    status: 'ready',
    rows: [
      { profile_id: 'other', name: 'Christodoulos Papachristodoulou', appearances: 9, goals: 12, motm: 2, win_pct: 70, rank: 1 },
      { profile_id: 'me', name: 'Me Player', appearances: 6, goals: 8, motm: 1, win_pct: 50, rank: 2 },
    ],
    reload: jest.fn(),
  }),
}));

describe('Leaderboards (R4c)', () => {
  it.each(CASES)('%s, %s: pill chips, pill rows, my row highlighted, nothing cut', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    await show(<LeaderboardsScreen />, scheme, slider, phone);
    const city = screen.getByTestId('leaderboard-scope-city|limassol');
    expect(city.props.accessibilityState).toMatchObject({ selected: true });
    expect(flatStyle(city)).toMatchObject({ borderRadius: radius.pill, backgroundColor: p.selectedFill });
    expect(screen.getByTestId('leaderboard-scope-city|limassol-check')).toBeTruthy();
    expect(screen.getByTestId('leaderboard-scope-venue|v1').props.accessibilityState).toMatchObject({ selected: false });
    const [first, mine] = screen.getAllByTestId('leaderboard-row');
    expect(flatStyle(first)).toMatchObject({ borderRadius: radius.pill, backgroundColor: p.surface });
    expect(flatStyle(mine).backgroundColor).toBe(p.selectedFill);
    expect(screen.getAllByTestId('leaderboard-row-me')).toHaveLength(1);
    expect(first.props.accessibilityLabel).toBe(`1. ${LONG}, 12 goals`);
    expectNotCut(LONG);
    expectNotCut('Nuevo Campo Football Centre');
    expectLastCardClear();
    expectNoSidewaysScroll();
  });

  it('picking a scope reports it selected', async () => {
    await show(<LeaderboardsScreen />, 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('leaderboard-scope-venue|v1'));
    expect(screen.getByTestId('leaderboard-scope-venue|v1').props.accessibilityState).toMatchObject({ selected: true });
  });
});
