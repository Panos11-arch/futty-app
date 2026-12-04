// Futty Redesign 2, R4b: Rankings as pills and circles. One inset night hero,
// the selected segment and format filled, power rows with the rank in a
// circle, the team circle and the points as a small pill; at large text the
// points move under the name and nothing is cut.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { PowerRankingRows } from '@/components/match/power-ranking-list';
import { RankingsHeader } from '@/components/match/rankings-header';
import { flatStyle } from '@/components/ui/test-utils';
import { colors, radius, space } from '@/constants/futty-theme';
import type { PowerRankingRow } from '@/lib/match/power-ranking-api';

let mockFontScale = 1;
const mockPush = jest.fn();
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 375, height: 667, scale: 2, fontScale: mockFontScale }),
}));
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 20, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/match/use-stats', () => ({ usePowerRankingHistory: () => ({ status: 'loading', reload: jest.fn() }) }));

const LARGEST = [
  ['the slider', 2, 1],
  ['the phone', 1, 2],
] as const;

async function show(ui: ReactElement, slider = 1, phone = 1) {
  mockFontScale = phone;
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(
    <TestThemeProvider settings={{ textScale: slider }} system={{ fontScale: phone }}>
      {ui}
    </TestThemeProvider>,
  );
}

const row = (over: Partial<PowerRankingRow> = {}): PowerRankingRow => ({
  rank: 1,
  team_id: 'ku',
  team_name: 'Kato Polemidia United Football Club',
  points: 1046.3,
  matches: 4,
  last_results: ['W', 'W', 'D'],
  rank_change: 2,
  ...over,
});

const rows = (r: PowerRankingRow[] = [row()]) => (
  <PowerRankingRows
    state={{ status: 'ready', rows: r }}
    reload={jest.fn()}
    format="5-a-side"
    empty={{ message: 'No ranked teams yet', action: { label: 'See Team of the Week', onPress: jest.fn() } }}
  />
);

beforeEach(() => {
  mockFontScale = 1;
  mockPush.mockClear();
});

describe('Rankings hero', () => {
  const header = (view: 'totw' | 'power' = 'totw') => (
    <RankingsHeader view={view} onChangeView={jest.fn()} format="7-a-side" onChangeFormat={jest.fn()} onPressHow={jest.fn()} />
  );

  it('is one inset night panel (radius 28), not full-bleed', async () => {
    await show(header());
    const hero = screen.getByTestId('rankings-hero');
    expect(flatStyle(hero)).toMatchObject({ backgroundColor: colors.night, borderRadius: radius.hero });
    expect(flatStyle(hero.parent!).paddingHorizontal).toBe(space.lg);
    expect(flatStyle(hero.parent!).backgroundColor).toBe(colors.canvas);
  });

  it('the selected view and format are filled, the others are not', async () => {
    await show(header('power'));
    expect(flatStyle(screen.getByTestId('rankings-power')).backgroundColor).toBe(colors.green);
    expect(flatStyle(screen.getByTestId('rankings-totw')).backgroundColor).toBeUndefined();
    expect(flatStyle(screen.getByTestId('rankings-format-7')).backgroundColor).toBe(colors.onNight);
    expect(flatStyle(screen.getByTestId('rankings-format-5')).backgroundColor).toBe(colors.onNightPill);
  });

  it('"How it works" is a translucent pill', async () => {
    await show(header('power'));
    expect(flatStyle(screen.getByTestId('rankings-how'))).toMatchObject({ backgroundColor: colors.onNightPill, borderRadius: radius.pill });
  });
});

describe('Power ranking rows', () => {
  it('a card: rank in a small circle, the team circle, the change as a light pill and the points as a pill', async () => {
    await show(rows());
    expect(flatStyle(screen.getByTestId('power-ranking-card-ku')).borderRadius).toBe(radius.card);
    const rank = screen.getByTestId('power-ranking-rank-ku');
    expect(flatStyle(rank)).toMatchObject({ borderRadius: radius.pill, backgroundColor: colors.fill });
    expect(within(rank).getByText('1')).toBeTruthy();
    const points = screen.getByTestId('power-ranking-points-ku');
    expect(flatStyle(points)).toMatchObject({ borderRadius: radius.pill, backgroundColor: colors.fill });
    expect(flatStyle(within(points).getByText('1046')).fontVariant).toEqual(['tabular-nums']);
    // On white, the change is a light pill, never green text.
    expect(flatStyle(screen.getByTestId('power-ranking-move-ku')).backgroundColor).toBe(colors.greenSoft);
  });

  it('the team opens its page; the row opens the breakdown', async () => {
    await show(rows());
    await fireEvent.press(screen.getByTestId('power-ranking-team-ku'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'ku' } });
    await fireEvent.press(screen.getByTestId('power-ranking-row-ku'));
    expect(screen.getByTestId('power-ranking-breakdown-ku')).toBeTruthy();
  });

  it('at 100% the points sit at the end of the row', async () => {
    await show(rows());
    expect(within(screen.getByTestId('power-ranking-below-ku')).queryByTestId('power-ranking-points-ku')).toBeNull();
  });

  it.each(LARGEST)('at 200%% from %s the points move under the name; the name is never cut', async (_n, slider, phone) => {
    await show(rows(), slider, phone);
    expect(within(screen.getByTestId('power-ranking-below-ku')).getByTestId('power-ranking-points-ku')).toBeTruthy();
    const name = screen.getByText('Kato Polemidia United Football Club');
    expect(name.props.numberOfLines).toBeUndefined();
    expect(name.props.ellipsizeMode).toBeUndefined();
  });
});
