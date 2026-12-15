// Bug hunt 15 Dec, bug 8: on a league's Overview, the Power Ranking card's
// «–» move pills hung under the avatars and ran into the next row; the full
// tab (PowerRankingRows) was fine. Each row now keeps its pill inside it,
// under the team as on the full tab, with space between rows; at large
// text the rating moves into that line too.
import { render, screen, within } from '@testing-library/react-native';

import { flatStyle } from '@/components/ui/test-utils';
import { PowerTop } from '@/components/competition/overview-tab';
import { space } from '@/constants/futty-theme';
import type { CompetitionPowerRow } from '@/lib/match/competition-api';

import { CASES, expectNotCut, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const mockRows: CompetitionPowerRow[] = ['a', 'b', 'c', 'd'].map((id, i) => ({
  position: i + 1,
  team_id: id,
  team_name: `E2E Android ${i + 1} FC`,
  points: 1038 - i * 20,
  matches: 3,
  app_rank: null,
  position_change: i === 0 ? 2 : null,
  last_results: null,
}));
jest.mock('@/lib/match/use-competition', () => ({
  useCompetitionPowerRanking: () => ({ status: 'ready', rows: mockRows, reload: jest.fn() }),
}));

describe('Overview Power Ranking card', () => {
  it('the rows sit apart, and each move pill is inside its own row, under the team', async () => {
    await render(<PowerTop seasonId="s1" onGo={jest.fn()} />);
    expect(flatStyle(screen.getByTestId('competition-power-rows')).gap).toBeGreaterThanOrEqual(space.sm);
    for (const r of mockRows) {
      const row = screen.getByTestId(`competition-power-top-${r.team_id}`);
      const below = within(row).getByTestId(`competition-power-below-${r.team_id}`);
      expect(within(below).getByTestId(`competition-power-move-${r.team_id}`)).toBeTruthy();
      // The team and the line under it have space between them.
      expect(flatStyle(screen.getByTestId(`competition-power-main-${r.team_id}`)).gap).toBeGreaterThanOrEqual(space.xs);
    }
    expect(within(screen.getByTestId('competition-power-top-b')).getByText('–')).toBeTruthy();
  });

  it.each(CASES)('%s, %s: the rating stays in its row, beside the team at 100% and under it when large', async (scheme, label, slider, phone) => {
    await show(<PowerTop seasonId="s1" onGo={jest.fn()} />, scheme, slider, phone);
    const large = slider * phone >= 2;
    for (const r of mockRows) {
      const row = screen.getByTestId(`competition-power-top-${r.team_id}`);
      const points = within(row).getByTestId(`competition-power-points-${r.team_id}`);
      const below = within(row).getByTestId(`competition-power-below-${r.team_id}`);
      expect(within(below).queryByTestId(`competition-power-points-${r.team_id}`) !== null).toBe(large);
      expect(points).toBeTruthy();
    }
    expectNotCut('E2E Android 1 FC');
  });
});
