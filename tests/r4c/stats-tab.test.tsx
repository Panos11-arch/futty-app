// Panos's phone check (4 December), League › Stats (R4b's stats-tab, changed
// at his request): the Players / Teams / Performances switch is R4b's
// PillTabs in normal case, each tab as wide as its words, so "Performances"
// is never broken mid-word; with no stats the cards give way to the empty
// state, never grey blocks.
import { fireEvent, screen } from '@testing-library/react-native';

import { StatsTab } from '@/components/competition/stats-tab';
import { flatStyle } from '@/components/ui/test-utils';

import { CASES, expectNotCut, palette, show } from './scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('./scale')>('./scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ads/ad-banner', () => ({ AdBanner: () => null }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/components/friends/profile-sheet', () => ({ useOpenPlayer: () => jest.fn() }));

let mockStats: Record<string, unknown>;
jest.mock('@/lib/match/use-competition', () => ({
  useCompetitionStats: () => ({ ...mockStats, reload: jest.fn(() => Promise.resolve()) }),
}));

const TABS = [
  ['competition-stats-players', 'Players'],
  ['competition-stats-teams', 'Teams'],
  ['competition-stats-performances', 'Performances'],
] as const;

beforeEach(() => {
  mockStats = { status: 'ready', categories: [] };
});

describe('League › Stats switch at every text size', () => {
  it.each(CASES)('%s, %s: Players, Teams, Performances in normal case, whole, the selected one filled', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    await show(<StatsTab seasonId="S1" onSeeMatches={jest.fn()} />, scheme, slider, phone);
    for (const [id, label] of TABS) {
      const tab = screen.getByTestId(id);
      expect(tab.props.accessibilityLabel).toBe(label);
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.queryByText(/PLAYERS|TEAMS|PERFORMANCES/)).toBeNull();
    expectNotCut('Performances');
    // Each tab is as wide as its words (no equal thirds) and the row scrolls.
    expect(flatStyle(screen.getByTestId('competition-stats-performances')).flex).toBeUndefined();
    expect(screen.getByLabelText('Stats', { exact: true }).props.horizontal).toBe(true);
    expect(screen.getByTestId('competition-stats-players').props.accessibilityState).toEqual({ selected: true });
    expect(flatStyle(screen.getByTestId('competition-stats-players')).backgroundColor).toBe(p.selectedFill);
    await fireEvent.press(screen.getByTestId('competition-stats-performances'));
    expect(screen.getByTestId('competition-stats-performances').props.accessibilityState).toEqual({ selected: true });
    expect(flatStyle(screen.getByTestId('competition-stats-performances')).backgroundColor).toBe(p.selectedFill);
    expect(flatStyle(screen.getByTestId('competition-stats-players')).backgroundColor).toBeUndefined();
  });
});

describe('League › Stats with no stats', () => {
  const empties: [string, unknown[]][] = [
    ['no categories', []],
    ['every category empty', [{ category: 'rating', rows: [] }, { category: 'goals', rows: [] }]],
    ['a category the app has no card for', [{ category: 'unknown', rows: [{ profileId: 'p1', name: 'Ana', value: 3 }] }]],
  ];

  it.each(empties)('%s: the empty state on every tab, no grey blocks', async (_, categories) => {
    mockStats = { status: 'ready', categories };
    await show(<StatsTab seasonId="S1" onSeeMatches={jest.fn()} />, 'light', 1, 1);
    for (const [id] of TABS) {
      await fireEvent.press(screen.getByTestId(id));
      expect(screen.getByText('No stats yet')).toBeTruthy();
      expect(screen.queryByTestId('competition-stats-skeleton')).toBeNull();
      expect(screen.queryByTestId(/^competition-stats-card-/)).toBeNull();
    }
  });

  it('See matches on the empty state goes to Matches', async () => {
    const onSeeMatches = jest.fn();
    await show(<StatsTab seasonId="S1" onSeeMatches={onSeeMatches} />, 'light', 1, 1);
    await fireEvent.press(screen.getByRole('button', { name: 'See matches' }));
    expect(onSeeMatches).toHaveBeenCalled();
  });
});
