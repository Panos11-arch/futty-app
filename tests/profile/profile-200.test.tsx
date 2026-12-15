// Bug hunt 15 Dec, bugs 16 and 21: Home and Profile at 200%. Words never
// break mid-word: a section title gets the whole width (its button moves to
// a line of its own), the area chip and Edit profile wrap rather than cut,
// the season rings take two columns so their labels fit, and the format
// picker stays on screen. At 100% nothing moves. Light and dark, 200% from
// the app's slider and from the phone.
import { screen, within } from '@testing-library/react-native';

import { RecentResults } from '@/components/home/recent-results';
import { ProfileRecentGames } from '@/components/match/profile-recent-games';
import { ProfileSeasonCard } from '@/components/match/profile-season-card';
import { ProfileTop, type ProfileTopProps } from '@/components/match/profile-top';
import { flatStyle } from '@/components/ui/test-utils';
import { controlSize, space, type as typeScale } from '@/constants/futty-theme';
import type { ProfileRecentGame, ProfileSeason } from '@/lib/match/profile-summary-api';
import type { RecentResult } from '@/lib/use-recent-results';
import type { Profile } from '@/lib/use-profile';

import { textWidth } from '../font-metrics';
import { CASES, expectNotCut, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const result = (id: string): RecentResult => ({
  key: `match:${id}`,
  kind: 'match',
  matchId: id,
  matchKind: 'pickup',
  result: 'W',
  homeTeamName: 'Bibs',
  awayTeamName: 'Non-bibs',
  homeScore: 3,
  awayScore: 1,
  playedAt: '2026-11-29T17:00:00.000Z',
});
jest.mock('@/lib/use-recent-results', () => ({
  ...jest.requireActual<typeof import('@/lib/use-recent-results')>('@/lib/use-recent-results'),
  useRecentResults: () => ({ status: 'ready', results: [result('a'), result('b')], reload: jest.fn() }),
}));

const game: ProfileRecentGame = {
  match_id: 'm1',
  kickoff_at: '2026-11-22T17:00:00Z',
  venue_id: 'v1',
  venue_name: 'E2E Arena',
  format: '5-a-side',
  label: 'Bibs',
  opponent_label: 'Non-bibs',
  team_id: null,
  opponent_team_id: null,
  goals_for: 2,
  goals_against: 1,
  result: 'W',
  goals: 1,
  assists: 0,
  rating: 7.6,
};

const season: ProfileSeason = {
  formats: ['5-a-side', '7-a-side'],
  games: 3,
  wins: 1,
  goals: 4,
  assists: 0,
  motm: 0,
  avgRating: 7.6,
  totw: 0,
  showedUpPct: null,
};

const topProps = (): ProfileTopProps => ({
  profile: { id: 'me', full_name: 'E2E Android One', username: 'e2e_android_1', city: null, position: 'Forward', preferred_foot: null } as Profile,
  summary: { status: 'ready', summary: { followers: 0, following: 1, level: 5.3, provisional: true, levelChangeMonth: null } },
  level: { status: 'ready', level: { level: 5.3, provisional: true, reliabilityPct: 20, competitiveMatches: 3, source: 'questionnaire' } },
  canShare: true,
  onShare: jest.fn(),
  onMyCard: jest.fn(),
});

/** The section header's own row holds the title; at large text its button is below it. */
function expectButtonBelow(buttonTestID: string, large: boolean) {
  const button = screen.getByTestId(buttonTestID);
  if (large) {
    expect(within(screen.getByTestId('section-header-below')).getByTestId(buttonTestID)).toBe(button);
  } else {
    expect(screen.queryByTestId('section-header-below')).toBeNull();
  }
}

describe.each(CASES)('%s, %s', (scheme, label, slider, phone) => {
  const large = slider * phone >= 2;

  it('Home «Recent results»: the title has the whole width; See all goes below it', async () => {
    await show(<RecentResults refreshSignal={0} />, scheme, slider, phone);
    expect(screen.getByText('Recent results')).toBeTruthy();
    expectNotCut('Recent results');
    expectButtonBelow('home-recent-see-all', large);
  });

  it('Profile «Recent games»: the title has the whole width; All games goes below it', async () => {
    await show(<ProfileRecentGames state={{ status: 'ready', games: [game] }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectNotCut('Recent games');
    expectButtonBelow('profile-all-games', large);
  });

  it('Profile top: «Add my area» wraps, never cut; My card and Edit profile stack', async () => {
    await show(<ProfileTop {...topProps()} />, scheme, slider, phone);
    expectNotCut('Add my area');
    expectNotCut('Edit profile');
    expect(flatStyle(screen.getByTestId('profile-actions')).flexDirection).toBe(large ? 'column' : 'row');
  });

  it('This season: two columns of rings at large text; the picker stays on screen', async () => {
    await show(
      <ProfileSeasonCard
        state={{ status: 'ready', season }}
        format={null}
        formats={season.formats}
        onFormat={jest.fn()}
        onRetry={jest.fn()}
      />,
      scheme,
      slider,
      phone,
    );
    for (const cell of screen.getAllByTestId('profile-season-cell')) {
      expect(flatStyle(cell).width).toBe(large ? '50%' : '25%');
    }
    expect(flatStyle(screen.getByTestId('profile-season-header')).flexDirection).toBe(large ? 'column' : 'row');
    expect(flatStyle(screen.getByTestId('profile-season-format')).maxWidth).toBe('100%');
    expectNotCut('All formats');
  });
});

// The longest Greek words, at 200% (the cap), fit the room they now have, so
// none has to break (memory: measure the longer Greek). A 375 pt phone.
describe('Greek words fit at 200%', () => {
  const PHONE = 375;
  const screenRoom = PHONE - 2 * space.lg;

  it('«αποτελέσματα» and «Πρόσφατοι» beside the section circle', () => {
    const room = screenRoom - controlSize.pill.sm - space.md;
    for (const word of ['αποτελέσματα', 'Πρόσφατοι', 'Πρόσφατα']) {
      expect(textWidth(word, 'Inter_600SemiBold', typeScale.headline.fontSize * 2)).toBeLessThanOrEqual(room);
    }
  });

  it('«Επεξεργασία» across the night panel', () => {
    const room = screenRoom - 2 * space.xl - 2 * space.sm;
    expect(textWidth('Επεξεργασία', 'Inter_600SemiBold', typeScale.headline.fontSize * 2)).toBeLessThanOrEqual(room);
  });

  it('the ring labels in half the width', () => {
    for (const word of ['βαθμολογία', 'εβδομάδας', 'Παρουσία', 'Αγώνες', 'Αστέρι']) {
      expect(textWidth(word, 'Inter_500Medium', typeScale.caption.fontSize * 2)).toBeLessThanOrEqual(screenRoom / 2);
    }
  });
});
