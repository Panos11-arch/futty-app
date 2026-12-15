// Bug hunt 15 Dec, bug 8 (re-check 15 Dec: not fixed): on a league's
// Overview, the Power Ranking card's «–» move pills hung under the avatars and
// ran into the next row, while the full «Δυναμικότητα» tab was right. The
// card's own copy of the row had drifted from the tab's, so the card now
// draws the tab's row itself (PowerRankingRow): rank, team, the move pill
// and form under the name, the rating beside it (under it at large text).
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { PowerTop } from '@/components/competition/overview-tab';
import { PowerRankingRows } from '@/components/match/power-ranking-list';
import { flatStyle } from '@/components/ui/test-utils';
import { space } from '@/constants/futty-theme';
import { toPowerRankingRows, type CompetitionPowerRow } from '@/lib/match/competition-api';

import { CASES, expectNotCut, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/components/ads/ad-banner', () => ({ AdBanner: () => null }));

const mockRows: CompetitionPowerRow[] = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({
  position: i + 1,
  team_id: id,
  team_name: `E2E Android ${i + 1} FC`,
  points: 1038 - i * 20,
  matches: 3,
  app_rank: null,
  position_change: i === 0 ? 2 : null,
  last_results: i === 1 ? ['W', 'D'] : null,
}));
jest.mock('@/lib/match/use-competition', () => ({
  useCompetitionPowerRanking: () => ({
    status: 'ready',
    rows: mockRows,
    reload: jest.fn(),
  }),
}));
jest.mock('@/lib/match/use-stats', () => ({
  usePowerRanking: () => ({ status: 'ready', rows: [], reload: jest.fn() }),
  usePowerRankingHistory: () => ({
    status: 'ready',
    games: [],
    reload: jest.fn(),
  }),
}));

const tabRows = (
  <PowerRankingRows
    state={{ status: 'ready', rows: toPowerRankingRows(mockRows) }}
    reload={jest.fn()}
    format="5x5"
    empty={{ message: 'none', action: { label: 'go', onPress: jest.fn() } }}
  />
);

describe('Overview Power Ranking card: the full tab’s rows', () => {
  it('shows the top 4 as the tab’s rows, each move pill inside its row, under the team', async () => {
    await render(<PowerTop seasonId="s1" format="5x5" onGo={jest.fn()} />);
    const card = screen.getByTestId('competition-power-top');
    for (const r of mockRows.slice(0, 4)) {
      const row = within(card).getByTestId(`power-ranking-row-${r.team_id}`);
      const below = within(row).getByTestId(`power-ranking-below-${r.team_id}`);
      expect(within(below).getByTestId(`power-ranking-move-${r.team_id}`)).toBeTruthy();
    }
    expect(within(card).queryByTestId('power-ranking-row-e')).toBeNull();
    expect(within(screen.getByTestId('power-ranking-below-b')).getByText('–')).toBeTruthy();
    expect(flatStyle(screen.getByTestId('competition-power-rows')).gap).toBeGreaterThanOrEqual(space.sm);
  });

  it.each(CASES)('%s, %s: each row is drawn exactly as on the full tab', async (scheme, _label, slider, phone) => {
    await show(<PowerTop seasonId="s1" format="5x5" onGo={jest.fn()} />, scheme, slider, phone);
    const overview = mockRows.slice(0, 4).map((r) =>
      screen.getByTestId(`power-ranking-card-${r.team_id}`, {
        includeHiddenElements: true,
      }),
    );
    const overviewTrees = overview.map((node) => JSON.stringify(treeOf(node)));
    await show(tabRows, scheme, slider, phone);
    const tabTrees = mockRows.slice(0, 4).map((r) =>
      JSON.stringify(
        treeOf(
          screen.getByTestId(`power-ranking-card-${r.team_id}`, {
            includeHiddenElements: true,
          }),
        ),
      ),
    );
    expect(overviewTrees).toEqual(tabTrees);
    expectNotCut('E2E Android 1 FC');
  });

  it('tapping a row opens its games in place, as on the tab', async () => {
    await render(<PowerTop seasonId="s1" format="5x5" onGo={jest.fn()} />);
    expect(screen.queryByTestId('power-ranking-breakdown-a')).toBeNull();
    await fireEvent.press(screen.getByTestId('power-ranking-row-a'));
    expect(screen.getByTestId('power-ranking-breakdown-a')).toBeTruthy();
  });

  it('Go to power rankings still opens the tab', async () => {
    const onGo = jest.fn();
    await render(<PowerTop seasonId="s1" format="5x5" onGo={onGo} />);
    await fireEvent.press(screen.getByTestId('competition-power-go'));
    expect(onGo).toHaveBeenCalled();
  });
});

type Node = {
  type: unknown;
  props: Record<string, unknown>;
  children: (Node | string)[];
};

/** What is drawn: the host views' types, test IDs and styles, and the text,
 *  all the way down (component wrappers skipped). */
function treeOf(node: Node | string): unknown[] {
  if (typeof node === 'string') return [node];
  const children = (node.children ?? []).flatMap(treeOf);
  if (typeof node.type !== 'string') return children;
  return [
    {
      type: node.type,
      testID: node.props.testID,
      style: flatStyle(node as never),
      children,
    },
  ];
}
