// S15: Rankings → Team of the Week (images 15, 27; decision 1k): the week
// and its caption, the General/League and area pickers (your city first),
// the pitch and the Player of the week, and a Premium banner for viewers
// who aren't Premium.
import { fireEvent, render, screen } from '@testing-library/react-native';

import { i18n } from '@/lib/i18n';
import { TeamOfTheWeekView } from '@/components/match/team-of-the-week-view';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette } from '@/constants/futty-theme';
import { testIdsInOrder } from '../../tests/ads/test-ids';
import { TEAM_FORMATS, type TeamOfTheWeek, TeamOfTheWeekPlayer, TeamShape } from '@/lib/match/stats-api';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
// G4a: the shared banner as a marker (its own rules: components/ads/ad-banner.test.tsx).
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../../tests/ads/test-ids').adBannerMarker());
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

let mockProfile: Record<string, unknown> = { status: 'ready', profile: { city: 'Limassol', is_premium: true } };
jest.mock('@/lib/use-profile', () => ({ useProfile: () => mockProfile }));

let mockWeeks: Record<string, unknown> = { status: 'loading', reload: jest.fn() };
let mockTeams: Record<string, unknown> = { status: 'loading', reload: jest.fn() };
let mockPlayers: Record<string, unknown> = { status: 'loading', reload: jest.fn() };
let mockTeamsByWeek: Record<string, TeamOfTheWeek[]> | null = null;
const mockTeamsArgs: unknown[][] = [];
const mockPlayersArgs: unknown[] = [];
jest.mock('@/lib/match/use-stats', () => ({
  useTeamOfTheWeekWeeks: () => mockWeeks,
  useTeamsOfTheWeek: (...args: unknown[]) => {
    mockTeamsArgs.push(args);
    return mockTeamsByWeek ? { status: 'ready', teams: mockTeamsByWeek[String(args[0])] ?? [], reload: jest.fn() } : mockTeams;
  },
  useTeamOfTheWeekPlayers: (team: unknown) => {
    mockPlayersArgs.push(team);
    return mockPlayers;
  },
}));

const team = (over: Partial<TeamOfTheWeek>): TeamOfTheWeek => ({
  id: 'all',
  week_start: '2026-11-16',
  kind: 'general',
  area: 'all',
  area_key: '',
  area_name: 'All Cyprus',
  league_id: null,
  format: '7-a-side',
  matches: 9,
  ...over,
});
const all = team({});
const limassol = team({ id: 'lim', area: 'city', area_key: 'limassol', area_name: 'Limassol' });
const venue = team({ id: 'kam', area: 'venue', area_key: 'v1', area_name: 'Kamares' });
const league = team({ id: 'lg', kind: 'league', area: 'league', area_key: 'l1', area_name: 'Limassol League', league_id: 'l1' });

const shape: TeamShape = { format: '7-a-side', keepers: 1, defenders: 2, midfielders: 3, strikers: 1 };
const potw: TeamOfTheWeekPlayer = {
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

const ready = () => {
  mockWeeks = { status: 'ready', weeks: ['2026-11-16', '2026-11-09'], reload: jest.fn() };
  mockTeams = { status: 'ready', teams: [venue, league, all, limassol], reload: jest.fn() };
  mockPlayers = { status: 'ready', players: [potw], shape, reload: jest.fn() };
};

const lastPlayersTeam = () => mockPlayersArgs[mockPlayersArgs.length - 1] as TeamOfTheWeek;

beforeEach(() => {
  mockPush.mockClear();
  mockTeamsArgs.length = 0;
  mockTeamsByWeek = null;
  mockPlayersArgs.length = 0;
  mockProfile = { status: 'ready', profile: { city: 'Limassol', is_premium: true } };
});

const view = (props: Partial<Parameters<typeof TeamOfTheWeekView>[0]> = {}) =>
  render(<TeamOfTheWeekView format="7-a-side" onSeePowerRanking={jest.fn()} {...props} />);

describe('TeamOfTheWeekView', () => {
  // 9A Futty Night (spec 15 section 0.2.1): the week's small labels are Team of
  // the Week's colour on its Soft; the pickers stay neutral.
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: the caption pills use featureTeamOfWeek', async (appearance, palette) => {
    ready();
    await render(withTheme(<TeamOfTheWeekView format="7-a-side" onSeePowerRanking={jest.fn()} />, { appearance }));
    const pills = screen.getAllByTestId('totw-fact');
    expect(pills).toHaveLength(2);
    for (const pill of pills) {
      expect(flatStyle(pill).backgroundColor).toBe(palette.featureTeamOfWeekSoft);
      expect(flatStyle(screen.getByText(pill.props.accessibilityLabel)).color).toBe(palette.featureTeamOfWeek);
    }
    expect(flatStyle(screen.getByTestId('totw-kind')).backgroundColor).toBe(palette.surface);
  });

  it('loading: skeletons', async () => {
    mockWeeks = { status: 'loading', reload: jest.fn() };
    await view();
    expect(screen.getByTestId('totw-skeleton')).toBeTruthy();
  });

  it('error: one line and Try again', async () => {
    const reload = jest.fn();
    mockWeeks = { status: 'error', message: 'boom', reload };
    await view();
    expect(screen.getByText('Couldn’t load the Team of the Week.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(reload).toHaveBeenCalled();
  });

  it('no team yet in this format: one line and one button', async () => {
    const onSee = jest.fn();
    mockWeeks = { status: 'ready', weeks: [], reload: jest.fn() };
    await view({ onSeePowerRanking: onSee });
    expect(screen.getByText('No team yet')).toBeTruthy();
    // Team of the Week's colour: the icon on its Soft circle.
    expect(flatStyle(screen.getByTestId('empty-state-icon')).backgroundColor).toBe(lightPalette.featureTeamOfWeekSoft);
    await fireEvent.press(screen.getByText('See Power ranking'));
    expect(onSee).toHaveBeenCalled();
  });

  it('opens on the latest week, General · my city; the pitch and the Player of the week', async () => {
    ready();
    await view();
    expect(screen.getByText('16–22 Nov')).toBeTruthy();
    expect(screen.getAllByTestId('totw-fact').map((p) => p.props.accessibilityLabel)).toEqual(['7-a-side', 'non-league games']);
    expect(mockTeamsArgs).toContainEqual(['2026-11-16', '7-a-side']);
    expect(screen.getByTestId('totw-kind')).toHaveTextContent('General');
    expect(screen.getByTestId('totw-area')).toHaveTextContent('Limassol');
    expect(lastPlayersTeam().id).toBe('lim');
    expect(screen.getByTestId('totw-pitch')).toBeTruthy();
    expect(screen.getByTestId('potw-card')).toBeTruthy();
    expect(screen.getAllByText('No eligible player')).toHaveLength(6);
  });

  it('no team for my city: All Cyprus', async () => {
    ready();
    mockProfile = { status: 'ready', profile: { city: 'Paphos', is_premium: true } };
    await view();
    expect(screen.getByTestId('totw-area')).toHaveTextContent('All Cyprus');
  });

  it('the area picker: All Cyprus, cities, then busy venues; choosing one shows it', async () => {
    ready();
    await view();
    await fireEvent.press(screen.getByTestId('totw-area'));
    expect(screen.getByTestId('totw-area-option-all')).toBeTruthy();
    expect(screen.getByTestId('totw-area-option-lim')).toBeTruthy();
    expect(screen.getByTestId('totw-area-option-kam')).toBeTruthy();
    expect(screen.queryByTestId('totw-area-option-lg')).toBeNull();
    await fireEvent.press(screen.getByTestId('totw-area-option-kam'));
    expect(screen.getByTestId('totw-area')).toHaveTextContent('Kamares');
    expect(lastPlayersTeam().id).toBe('kam');
  });

  it('the kind picker: League shows the league team and "league games"', async () => {
    ready();
    await view();
    await fireEvent.press(screen.getByTestId('totw-kind'));
    await fireEvent.press(screen.getByTestId('totw-kind-option-league'));
    expect(screen.getByTestId('totw-kind')).toHaveTextContent('League');
    expect(screen.getByTestId('totw-area')).toHaveTextContent('Limassol League');
    expect(screen.getAllByTestId('totw-fact').map((p) => p.props.accessibilityLabel)).toEqual(['7-a-side', 'league games']);
    expect(lastPlayersTeam().id).toBe('lg');
  });

  it('the week picker: previous goes back a week; next is off on the latest', async () => {
    ready();
    await view();
    expect(screen.getByTestId('totw-week-next')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('totw-week-prev'));
    expect(screen.getByText('9–15 Nov')).toBeTruthy();
    expect(mockTeamsArgs).toContainEqual(['2026-11-09', '7-a-side']);
    expect(screen.getByTestId('totw-week-prev')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('totw-week-next'));
    expect(screen.getByText('16–22 Nov')).toBeTruthy();
  });

  it('opened on a team (a notification): its week and area', async () => {
    ready();
    mockTeams = { status: 'ready', teams: [team({ id: 'old', week_start: '2026-11-09' })], reload: jest.fn() };
    await view({ initialTeam: team({ id: 'old', week_start: '2026-11-09' }) });
    expect(screen.getByText('9–15 Nov')).toBeTruthy();
    expect(lastPlayersTeam().id).toBe('old');
  });

  it('the team’s players can fail on their own, with Try again', async () => {
    ready();
    const reload = jest.fn();
    mockPlayers = { status: 'error', message: 'boom', reload };
    await view();
    expect(screen.getByText('Couldn’t load this team.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(reload).toHaveBeenCalled();
  });

  it('a viewer who isn’t Premium: "Get Premium to be eligible", opening the plans', async () => {
    ready();
    mockProfile = { status: 'ready', profile: { city: 'Limassol', is_premium: false } };
    await view();
    expect(screen.getByText('Get Premium to be eligible')).toBeTruthy();
    await fireEvent.press(screen.getByText('See plans'));
    expect(mockPush).toHaveBeenCalledWith('/account/premium');
  });

  it('a Premium viewer sees no banner', async () => {
    ready();
    await view();
    expect(screen.queryByTestId('totw-premium-banner')).toBeNull();
  });

  it('G4a: a banner ad at the end, under the Player of the week and the Premium line (image 15)', async () => {
    ready();
    mockProfile = { status: 'ready', profile: { city: 'Limassol', is_premium: false } };
    await view();
    const ids = testIdsInOrder();
    expect(ids).toEqual(expect.arrayContaining(['rankings-totw-ad', 'potw-card', 'totw-premium-banner']));
    expect(ids.indexOf('rankings-totw-ad')).toBeGreaterThan(ids.indexOf('potw-card'));
    expect(ids.indexOf('rankings-totw-ad')).toBeGreaterThan(ids.indexOf('totw-premium-banner'));
  });

  it('G4a: no banner ad while loading, on an error or with no team (hidden empty section)', async () => {
    mockWeeks = { status: 'loading', reload: jest.fn() };
    await view();
    expect(screen.queryByTestId('rankings-totw-ad')).toBeNull();
    mockWeeks = { status: 'error', message: 'boom', reload: jest.fn() };
    await view();
    expect(screen.queryByTestId('rankings-totw-ad')).toBeNull();
    mockWeeks = { status: 'ready', weeks: [], reload: jest.fn() };
    await view();
    expect(screen.queryByTestId('rankings-totw-ad')).toBeNull();
  });

  it('A6b: Share under the Player of the week once the team has loaded', async () => {
    ready();
    await view();
    expect(screen.getByTestId('totw-share')).toBeTruthy();
    const ids = testIdsInOrder();
    expect(ids.indexOf('totw-share')).toBeGreaterThan(ids.indexOf('potw-card'));
    expect(ids.indexOf('potw-card')).toBeGreaterThan(-1);
  });

  it.each([
    ['loading', { status: 'loading', reload: jest.fn() }],
    ['error', { status: 'error', message: 'boom', reload: jest.fn() }],
    ['empty', { status: 'ready', players: [], shape, reload: jest.fn() }],
  ])('A6b: no Share while the players are %s', async (_name, players) => {
    ready();
    mockPlayers = players;
    await view();
    expect(screen.queryByTestId('totw-share')).toBeNull();
  });
});

// Games and Rankings fixes (decided by Panos, 1 December).
describe('the week arrows', () => {
  const WEEKS = ['2026-11-23', '2026-11-16', '2026-11-09'];
  const at = (t: TeamOfTheWeek, week: string) => ({ ...t, id: `${t.id}-${week}`, week_start: week });
  const everyWeek = () => {
    ready();
    mockWeeks = { status: 'ready', weeks: WEEKS, reload: jest.fn() };
    mockTeamsByWeek = Object.fromEntries(WEEKS.map((w) => [w, [all, limassol, venue, league].map((t) => at(t, w))]));
  };
  const walk = async () => {
    expect(screen.getByTestId('totw-week')).toHaveTextContent('23–29 Nov');
    expect(screen.getByTestId('totw-week-next')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('totw-week-prev'));
    expect(screen.getByTestId('totw-week')).toHaveTextContent('16–22 Nov');
    expect(screen.getByTestId('totw-week-prev')).toBeEnabled();
    expect(screen.getByTestId('totw-week-next')).toBeEnabled();
    await fireEvent.press(screen.getByTestId('totw-week-prev'));
    expect(screen.getByTestId('totw-week')).toHaveTextContent('9–15 Nov');
    expect(screen.getByTestId('totw-week-prev')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('totw-week-next'));
    expect(screen.getByTestId('totw-week')).toHaveTextContent('16–22 Nov');
  };

  it.each(TEAM_FORMATS)('%s: ‹ and › read and show each week, off at both ends', async (format) => {
    everyWeek();
    await view({ format });
    await walk();
    for (const w of WEEKS) expect(mockTeamsArgs).toContainEqual([w, format]);
  });

  it.each([
    ['General · All Cyprus', 'all', 'General', 'All Cyprus'],
    ['General · a venue', 'kam', 'General', 'Kamares'],
    ['League', 'lg', 'League', 'Limassol League'],
  ])('%s stays chosen on every week', async (_name, id, kind, area) => {
    everyWeek();
    await view();
    if (id === 'lg') {
      await fireEvent.press(screen.getByTestId('totw-kind'));
      await fireEvent.press(screen.getByTestId('totw-kind-option-league'));
    } else {
      await fireEvent.press(screen.getByTestId('totw-area'));
      await fireEvent.press(screen.getByTestId(`totw-area-option-${id}-2026-11-23`));
    }
    await walk();
    expect(screen.getByTestId('totw-kind')).toHaveTextContent(kind);
    expect(screen.getByTestId('totw-area')).toHaveTextContent(area);
    expect(lastPlayersTeam().id).toBe(`${id}-2026-11-16`);
  });

  it('one picked week: both arrows off', async () => {
    everyWeek();
    mockWeeks = { status: 'ready', weeks: ['2026-11-23'], reload: jest.fn() };
    await view();
    expect(screen.getByTestId('totw-week-prev')).toBeDisabled();
    expect(screen.getByTestId('totw-week-next')).toBeDisabled();
  });

  it('a team a notification names opens its week and keeps its scope', async () => {
    everyWeek();
    await view({ initialTeam: at(venue, '2026-11-16') });
    expect(screen.getByTestId('totw-week')).toHaveTextContent('16–22 Nov');
    expect(lastPlayersTeam().id).toBe('kam-2026-11-16');
    await fireEvent.press(screen.getByTestId('totw-week-next'));
    expect(lastPlayersTeam().id).toBe('kam-2026-11-23');
  });

  it('the chosen scope has no team that week: one line, and the pickers still work', async () => {
    everyWeek();
    mockTeamsByWeek!['2026-11-16'] = [all, limassol].map((t) => at(t, '2026-11-16'));
    await view();
    await fireEvent.press(screen.getByTestId('totw-kind'));
    await fireEvent.press(screen.getByTestId('totw-kind-option-league'));
    await fireEvent.press(screen.getByTestId('totw-week-prev'));
    expect(screen.getByText('No team this week')).toBeTruthy();
    expect(screen.getAllByTestId('totw-fact').map((p) => p.props.accessibilityLabel)).toEqual(['7-a-side', 'league games']);
    expect(screen.queryByTestId('totw-pitch')).toBeNull();
    expect(screen.getByTestId('totw-kind')).toHaveTextContent('League');
    expect(screen.getByTestId('totw-area')).toHaveTextContent('Limassol League');
    await fireEvent.press(screen.getByTestId('totw-kind'));
    await fireEvent.press(screen.getByTestId('totw-kind-option-general'));
    expect(screen.queryByText('No team this week')).toBeNull();
    expect(lastPlayersTeam().id).toBe('lim-2026-11-16');
  });

  it('a missing area shows once among the week’s areas, and another can be chosen', async () => {
    everyWeek();
    mockTeamsByWeek!['2026-11-16'] = [all, limassol].map((t) => at(t, '2026-11-16'));
    await view();
    await fireEvent.press(screen.getByTestId('totw-area'));
    await fireEvent.press(screen.getByTestId('totw-area-option-kam-2026-11-23'));
    await fireEvent.press(screen.getByTestId('totw-week-prev'));
    expect(screen.getByText('No team this week')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('totw-area'));
    expect(screen.getAllByLabelText('Kamares')).toHaveLength(1);
    expect(screen.getByLabelText('Kamares').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByTestId('totw-area-option-all-2026-11-16'));
    expect(lastPlayersTeam().id).toBe('all-2026-11-16');
  });

  it('a week this format wasn’t played: one line, the arrows still work', async () => {
    everyWeek();
    mockTeamsByWeek!['2026-11-16'] = [];
    await view();
    await fireEvent.press(screen.getByTestId('totw-week-prev'));
    expect(screen.getByText('No team this week')).toBeTruthy();
    expect(screen.queryByTestId('totw-pitch')).toBeNull();
    // Bug hunt 12 Dec (bug 17): the pickers stay, on General · All Cyprus.
    expect(screen.getByTestId('totw-kind')).toHaveTextContent('General');
    expect(screen.getByTestId('totw-area')).toHaveTextContent('All Cyprus');
    expect(screen.queryByTestId('rankings-totw-ad')).toBeNull();
    await fireEvent.press(screen.getByTestId('totw-week-prev'));
    expect(screen.getByTestId('totw-pitch')).toBeTruthy();
  });
});

// Android bug hunt 12 Dec (bug 17): on 7 the «Γενική» / «Όλη η Κύπρος»
// pickers and the tags vanished when the format had no team that week; the
// shown week (the last finished one) gets a «Last week» label.
describe('a format with no team that week', () => {
  it('the pickers and tags stay, on General · All Cyprus, with one line', async () => {
    ready();
    mockTeams = { status: 'ready', teams: [], reload: jest.fn() };
    await view();
    expect(screen.getByText('No team this week')).toBeTruthy();
    expect(screen.getByTestId('totw-kind')).toHaveTextContent('General');
    expect(screen.getByTestId('totw-area')).toHaveTextContent('All Cyprus');
    expect(screen.getAllByTestId('totw-fact').length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByTestId('totw-kind'));
    expect(screen.getByTestId('totw-kind-option-general')).toBeTruthy();
  });
});

describe('the latest week is labelled', () => {
  it('«Last week» on the latest (last finished) week only; its slot stays when hidden', async () => {
    ready();
    await view();
    expect(screen.getByTestId('totw-last-week')).toHaveTextContent('Last week');
    expect(flatStyle(screen.getByTestId('totw-last-week')).opacity ?? 1).toBe(1);
    await fireEvent.press(screen.getByTestId('totw-week-prev'));
    // Same slot, nothing moves: hidden from sight and from screen readers.
    const label = screen.getByTestId('totw-last-week', { includeHiddenElements: true });
    expect(flatStyle(label).opacity).toBe(0);
    expect(label.props.accessibilityElementsHidden).toBe(true);
    expect(label.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('reads «Προηγούμενη εβδομάδα» in Greek', async () => {
    await i18n.changeLanguage('el');
    ready();
    await view();
    expect(screen.getByTestId('totw-last-week')).toHaveTextContent('Προηγούμενη εβδομάδα');
    await i18n.changeLanguage('en');
  });
});

describe('an empty week', () => {
  it('nobody was eligible: one line, no pitch, card, Share or ad; the pickers stay', async () => {
    ready();
    mockPlayers = { status: 'ready', players: [], shape, reload: jest.fn() };
    await view();
    expect(screen.getAllByText('No team this week')).toHaveLength(1);
    expect(screen.queryByText('No eligible player')).toBeNull();
    for (const id of ['totw-pitch', 'potw-card', 'totw-share', 'rankings-totw-ad']) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByTestId('totw-kind')).toBeTruthy();
  });

  it('a partly filled team still shows, with its empty spots (decision 1k item 4.4)', async () => {
    ready();
    await view();
    expect(screen.queryByText('No team this week')).toBeNull();
    expect(screen.getAllByText('No eligible player')).toHaveLength(6);
  });
});
