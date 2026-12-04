// R4b, Panos's conditions for the two Rankings files that leagues also use:
// power-ranking-list.tsx (Rankings → Power, and a league's Power tab) and
// totw-pitch.tsx (Rankings → Team of the Week, and a league's Overview →
// Team of the season). Neither has Rankings-only props or behaviour, so both
// places render the same parts the same way. Each is checked here in both
// places, at 100% and 200% text, in light and dark.
import { render, screen, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { PowerTab } from '@/components/competition/power-tab';
import { TeamOfTheSeason } from '@/components/competition/overview-tab';
import { PowerRankingList } from '@/components/match/power-ranking-list';
import { TeamOfTheWeekView } from '@/components/match/team-of-the-week-view';
import { flatStyle } from '@/components/ui/test-utils';
import { paletteFor, radius } from '@/constants/futty-theme';
import type { CompetitionAwards, CompetitionPowerRow } from '@/lib/match/competition-api';
import type { PowerRankingRow } from '@/lib/match/power-ranking-api';
import type { TeamOfTheWeek, TeamOfTheWeekPlayer, TeamShape } from '@/lib/match/stats-api';

let mockFontScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 375, height: 667, scale: 2, fontScale: mockFontScale }),
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ status: 'ready', profile: { city: 'Limassol', is_premium: true } }) }));
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../../tests/ads/test-ids').adBannerMarker());
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const NAME = 'Kato Polemidia United Football Club';
const shape: TeamShape = { format: '7-a-side', keepers: 1, defenders: 2, midfielders: 3, strikers: 1 };

const mockRankingRow: PowerRankingRow = {
  rank: 1,
  team_id: 'ku',
  team_name: NAME,
  points: 1046.3,
  matches: 4,
  last_results: ['W', 'W', 'D'],
  rank_change: 2,
};
const mockLeagueRow: CompetitionPowerRow = {
  position: 1,
  team_id: 'ku',
  team_name: NAME,
  points: 1046.3,
  matches: 4,
  app_rank: 1,
  position_change: 2,
  last_results: ['W', 'W', 'D'],
};
const mockTotw: TeamOfTheWeek = {
  id: 'all',
  week_start: '2026-11-16',
  kind: 'general',
  area: 'all',
  area_key: '',
  area_name: 'All Cyprus',
  league_id: null,
  format: '7-a-side',
  matches: 9,
};
const mockPlayer: TeamOfTheWeekPlayer = {
  profile_id: 'pa',
  name: 'Panos',
  slot: 'fwd',
  sort: 1,
  games: 2,
  goals: 4,
  assists: 1,
  clean_sheets: 0,
  average_rating: 8.9,
  player_of_the_week: true,
};
const awards: CompetitionAwards = {
  premiumOnly: false,
  matchdays: [1],
  player: null,
  team: {
    format: '7-a-side',
    matchday: null,
    shape: { keepers: 1, defenders: 2, midfielders: 3, strikers: 1 },
    players: [
      {
        profileId: 'pa',
        name: 'Panos',
        avatarStyle: null,
        avatarKitColour: null,
        avatarNumber: null,
        avatarIllustration: null,
        slot: 'fwd',
        sort: 1,
        best: true,
        teamId: null,
        teamName: null,
        rating: 8.9,
        matches: 2,
        goals: 4,
        assists: 1,
      },
    ],
  },
};

jest.mock('@/lib/match/use-stats', () => ({
  usePowerRanking: () => ({ status: 'ready', rows: [mockRankingRow], reload: jest.fn() }),
  usePowerRankingHistory: () => ({ status: 'loading', reload: jest.fn() }),
  useTeamOfTheWeekWeeks: () => ({ status: 'ready', weeks: ['2026-11-16'], reload: jest.fn() }),
  useTeamsOfTheWeek: () => ({ status: 'ready', teams: [mockTotw], reload: jest.fn() }),
  useTeamOfTheWeekPlayers: () => ({ status: 'ready', players: [mockPlayer], shape, reload: jest.fn() }),
}));
jest.mock('@/lib/match/use-competition', () => ({
  ...jest.requireActual('@/lib/match/use-competition'),
  useCompetitionPowerRanking: () => ({ status: 'ready', rows: [mockLeagueRow], reload: jest.fn() }),
}));

const SCALES = [
  ['100%', 1, 1],
  ['200% from the slider', 2, 1],
  ['200% from the phone', 1, 2],
] as const;
const SCHEMES = ['light', 'dark'] as const;
const CASES = SCHEMES.flatMap((scheme) => SCALES.map(([label, slider, phone]) => [scheme, label, slider, phone] as const));

async function show(ui: ReactElement, scheme: 'light' | 'dark', slider: number, phone: number) {
  mockFontScale = phone;
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(
    <TestThemeProvider settings={{ textScale: slider, appearance: scheme }} system={{ fontScale: phone }}>
      {ui}
    </TestThemeProvider>,
  );
}

const POWER_PLACES = [
  ['Rankings → Power', () => <PowerRankingList format="7-a-side" onSeeTeamOfTheWeek={jest.fn()} />],
  ["a league's Power tab", () => <PowerTab seasonId="s1" format="7-a-side" onSeeStandings={jest.fn()} />],
] as const;

const PITCH_PLACES = [
  ['Rankings → Team of the Week', () => <TeamOfTheWeekView format="7-a-side" onSeePowerRanking={jest.fn()} />, 'totw-pitch'],
  [
    "a league's Overview → Team of the season",
    () => <TeamOfTheSeason awards={{ status: 'ready', awards, reload: jest.fn() } as never} matchday={null} onMatchday={jest.fn()} />,
    'competition-team-pitch',
  ],
] as const;

beforeEach(() => {
  mockFontScale = 1;
});

describe('power-ranking-list.tsx: the same row in both places', () => {
  describe.each(POWER_PLACES)('%s', (_place, ui) => {
    it.each(CASES)('%s, %s: card, rank circle and points pill from the theme; nothing cut', async (scheme, _l, slider, phone) => {
      const palette = paletteFor(scheme);
      const large = slider * phone >= 1.2;
      await show(ui(), scheme, slider, phone);
      expect(flatStyle(screen.getByTestId('power-ranking-card-ku'))).toMatchObject({
        borderRadius: radius.card,
        backgroundColor: palette.surface,
      });
      expect(flatStyle(screen.getByTestId('power-ranking-rank-ku'))).toMatchObject({
        borderRadius: radius.pill,
        backgroundColor: palette.fill,
      });
      expect(flatStyle(screen.getByTestId('power-ranking-points-ku'))).toMatchObject({
        borderRadius: radius.pill,
        backgroundColor: palette.fill,
      });
      expect(flatStyle(screen.getByTestId('power-ranking-move-ku')).backgroundColor).toBe(palette.greenSoft);
      // At 100% the points end the row; from 120% they move under the name.
      const below = within(screen.getByTestId('power-ranking-below-ku')).queryByTestId('power-ranking-points-ku');
      expect(below !== null).toBe(large);
      const name = screen.getByText(NAME);
      expect(name.props.numberOfLines).toBeUndefined();
      expect(name.props.ellipsizeMode).toBeUndefined();
      expect(within(screen.getByTestId('power-ranking-points-ku')).getByText('1046')).toBeTruthy();
    });
  });

  it.each(CASES)('%s, %s: both places give the row the same styles', async (scheme, _l, slider, phone) => {
    const ids = ['power-ranking-card-ku', 'power-ranking-row-ku', 'power-ranking-rank-ku', 'power-ranking-points-ku', 'power-ranking-below-ku'];
    const styles = [];
    for (const [, ui] of POWER_PLACES) {
      const view = await show(ui(), scheme, slider, phone);
      styles.push(ids.map((id) => flatStyle(screen.getByTestId(id))));
      await view.unmount();
    }
    expect(styles[1]).toEqual(styles[0]);
  });
});

describe('totw-pitch.tsx: the same pitch in both places', () => {
  describe.each(PITCH_PLACES)('%s', (_place, ui, id) => {
    it.each(CASES)('%s, %s: a night pitch at card radius with the player and a solid rating band', async (scheme, _l, slider, phone) => {
      const palette = paletteFor(scheme);
      await show(ui(), scheme, slider, phone);
      expect(flatStyle(screen.getByTestId(id))).toMatchObject({ backgroundColor: palette.night, borderRadius: radius.card });
      expect(screen.getByTestId('totw-pitch-player-pa')).toBeTruthy();
      expect(flatStyle(screen.getByTestId('totw-pitch-player-pa-rating', { includeHiddenElements: true }))).toMatchObject({ backgroundColor: palette.surface });
    });
  });

  it.each(CASES)('%s, %s: both places give the pitch the same styles', async (scheme, _l, slider, phone) => {
    const styles = [];
    for (const [, ui, id] of PITCH_PLACES) {
      const view = await show(ui(), scheme, slider, phone);
      styles.push([flatStyle(screen.getByTestId(id)), flatStyle(screen.getByTestId('totw-pitch-player-pa-rating', { includeHiddenElements: true }))]);
      await view.unmount();
    }
    expect(styles[1]).toEqual(styles[0]);
  });
});
