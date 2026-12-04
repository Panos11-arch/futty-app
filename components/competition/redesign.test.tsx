// Futty Redesign 2, R4b: the competition pieces as pills and circles. Jest has
// no layout engine, so these check the styles and the layout that is chosen.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { CompetitionHeader, COMPETITION_TABS, TOURNAMENT_TABS } from '@/components/competition/competition-header';
import { PillTabs } from '@/components/competition/pill-tabs';
import { ScorePill } from '@/components/competition/score-pill';
import { StandingsTab } from '@/components/competition/standings-tab';
import { FixtureConfirmedCard } from '@/components/fixture-confirmed-card';
import { FixtureScoreForm } from '@/components/fixture-score-form';
import { GroupStandingsTab } from '@/components/competition/tournament/group-standings';
import { CompetitionRow, factsOf } from '@/components/match/competition-row';
import { NightHeader } from '@/components/match/night-header';
import { flatStyle } from '@/components/ui/test-utils';
import { colors, controlSize, radius, space } from '@/constants/futty-theme';

let mockFontScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 375, height: 667, scale: 2, fontScale: mockFontScale }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 20, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ads/ad-banner', () => ({ AdBanner: () => null }));
jest.mock('@/components/match/league-sections', () => ({ WaitingPool: () => null }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

/** 200% two ways: our slider, and the phone's own text size. */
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

function uncut(el: { props: Record<string, unknown> }) {
  expect(el.props.numberOfLines).toBeUndefined();
  expect(el.props.ellipsizeMode).toBeUndefined();
}

const TABS = COMPETITION_TABS.map((t) => ({ value: t.value, label: t.label, testID: `competition-tab-${t.value}` }));

beforeEach(() => {
  mockFontScale = 1;
});

describe('PillTabs', () => {
  it('the selected tab is filled night with white text; the others are not filled', async () => {
    const onChange = jest.fn();
    await show(<PillTabs tabs={TABS} value="standings" onChange={onChange} accessibilityLabel="Limassol 5s" />);
    const selected = screen.getByTestId('competition-tab-standings');
    expect(selected.props.accessibilityState).toEqual({ selected: true });
    expect(flatStyle(selected).backgroundColor).toBe(colors.selectedFill);
    expect(flatStyle(within(selected).getByText('Standings')).color).toBe(colors.onSelected);
    const other = screen.getByTestId('competition-tab-matches');
    expect(other.props.accessibilityState).toEqual({ selected: false });
    expect(flatStyle(other).backgroundColor).toBeUndefined();
    expect(flatStyle(other).borderRadius).toBe(radius.pill);
    await fireEvent.press(other);
    expect(onChange).toHaveBeenCalledWith('matches');
    await fireEvent.press(selected);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('scrolls sideways, and selecting changes only colours, so nothing moves', async () => {
    const { rerender } = await show(<PillTabs tabs={TABS} value="overview" onChange={jest.fn()} accessibilityLabel="L" testID="tabs" />);
    expect(screen.getByTestId('tabs').props.horizontal).toBe(true);
    const box = (id: string) => {
      const { backgroundColor: _bg, ...rest } = flatStyle(screen.getByTestId(id));
      return rest;
    };
    const before = TABS.map((t) => box(t.testID));
    const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
    await rerender(
      <TestThemeProvider>
        <PillTabs tabs={TABS} value="power" onChange={jest.fn()} accessibilityLabel="L" testID="tabs" />
      </TestThemeProvider>,
    );
    expect(TABS.map((t) => box(t.testID))).toEqual(before);
    // Chip height, hit over 44 with the slop.
    expect(flatStyle(screen.getByTestId('competition-tab-power')).minHeight).toBe(controlSize.chip);
  });

  it.each(LARGEST)('at 200%% from %s every label is whole, on one line in a slot sized by itself', async (_n, slider, phone) => {
    await show(<PillTabs tabs={TABS} value="overview" onChange={jest.fn()} accessibilityLabel="L" />, slider, phone);
    for (const t of TABS) {
      const tab = screen.getByTestId(t.testID);
      const style = flatStyle(tab);
      expect(style.width).toBeUndefined();
      expect(style.flex).toBeUndefined();
      uncut(within(tab).getByText(t.label));
    }
  });
});

describe('ScorePill', () => {
  it('is Community’s score pill: night, pill radius, never shrinks, tabular onNight figures', async () => {
    await show(<ScorePill text="2 – 1" accessibilityLabel="2 to 1" testID="score" />);
    const pill = screen.getByTestId('score');
    expect(flatStyle(pill)).toMatchObject({ backgroundColor: colors.night, borderRadius: radius.pill, flexShrink: 0, minWidth: 88 });
    const text = screen.getByText('2 – 1');
    expect(flatStyle(text).color).toBe(colors.onNight);
    expect(flatStyle(text).fontVariant).toEqual(['tabular-nums']);
    expect(text.props.accessibilityLabel).toBe('2 to 1');
  });
});

describe('NightHeader', () => {
  it('one inset night hero (radius 28, not full-bleed), facts as translucent pills, a filled segment', async () => {
    await show(
      <NightHeader
        title="Leagues"
        facts={['Limassol', '5-a-side league']}
        badge="L5"
        back={{ label: 'Leagues', onPress: jest.fn(), testID: 'back' }}
        tabs={{
          options: [
            { value: 'matches', label: 'Matches', testID: 'tab-matches' },
            { value: 'leagues', label: 'Leagues', testID: 'tab-leagues' },
          ],
          value: 'leagues',
          onChange: jest.fn(),
        }}
      />,
    );
    const hero = screen.getByTestId('night-hero');
    expect(flatStyle(hero)).toMatchObject({ backgroundColor: colors.night, borderRadius: radius.hero });
    expect(flatStyle(hero.parent!.parent!).paddingHorizontal ?? flatStyle(hero.parent!).paddingHorizontal).toBe(space.lg);
    const pills = screen.getAllByTestId(/^night-hero-facts-\d$/);
    expect(pills.map((p) => p.props.accessibilityLabel)).toEqual(['Limassol', '5-a-side league']);
    for (const p of pills) expect(flatStyle(p).backgroundColor).toBe(colors.onNightPill);
    expect(flatStyle(screen.getByTestId('tab-leagues')).backgroundColor).toBe(colors.green);
    expect(flatStyle(screen.getByTestId('competition-badge', { includeHiddenElements: true })).borderRadius).toBe(radius.pill);
  });
});

describe('CompetitionHeader', () => {
  const header = (over: Partial<Parameters<typeof CompetitionHeader>[0]> = {}) => (
    <CompetitionHeader
      name="Limassol 5-a-side League"
      facts={['Limassol', '5-a-side']}
      badge="L5"
      onBack={jest.fn()}
      pin={{ pinned: true, onToggle: jest.fn() }}
      season={{ label: 'Season 2', onPress: jest.fn() }}
      tab="matches"
      onTab={jest.fn()}
      tabs={TOURNAMENT_TABS}
      {...over}
    />
  );

  it('one night hero with the facts as translucent pills; the tabs are filled pills below it', async () => {
    await show(header());
    expect(flatStyle(screen.getByTestId('competition-hero'))).toMatchObject({
      backgroundColor: colors.night,
      borderRadius: radius.hero,
      marginHorizontal: space.lg,
    });
    expect(screen.getAllByTestId(/^competition-facts-\d$/).map((p) => p.props.accessibilityLabel)).toEqual(['Limassol', '5-a-side']);
    expect(flatStyle(screen.getByTestId('competition-tab-matches')).backgroundColor).toBe(colors.selectedFill);
    expect(screen.getByTestId('competition-tab-player-stats').props.accessibilityLabel).toBe('Player stats, Premium');
    expect(flatStyle(screen.getByTestId('competition-season')).backgroundColor).toBe(colors.onNightPill);
    expect(flatStyle(screen.getByTestId('competition-pin')).borderRadius).toBe(radius.pill);
  });

  it.each(LARGEST)('at 200%% from %s the name wraps on whole words, never cut', async (_n, slider, phone) => {
    await show(header(), slider, phone);
    uncut(screen.getByRole('header'));
  });
});

describe('CompetitionRow', () => {
  const row = (pinned = false) => (
    <CompetitionRow
      testID="row"
      title="5-a-side"
      facts={['Limassol 5-a-side League', 'Sign-up open']}
      badge="L5"
      pin={{ pinned, name: 'Limassol 5-a-side League', onPress: jest.fn(), testID: 'pin' }}
      onPress={jest.fn()}
    />
  );

  it('a pill row: badge circle in front, one fact per grey pill, a circle chevron at the end', async () => {
    await show(row());
    expect(flatStyle(screen.getByTestId('row-card')).borderRadius).toBe(radius.pill);
    expect(flatStyle(screen.getByTestId('competition-badge', { includeHiddenElements: true })).borderRadius).toBe(radius.pill);
    const facts = screen.getAllByTestId('competition-row-fact');
    expect(facts.map((f) => f.props.accessibilityLabel)).toEqual(['Limassol 5-a-side League', 'Sign-up open']);
    for (const f of facts) expect(flatStyle(f).backgroundColor).toBe(colors.fill);
    expect(flatStyle(screen.getByTestId('competition-row-chevron', { includeHiddenElements: true })).borderRadius).toBe(radius.pill);
  });

  it('Pinned is a filled pill in the same slot as Pin', async () => {
    await show(row(true));
    const pin = screen.getByTestId('pin');
    expect(flatStyle(pin).backgroundColor).toBe(colors.selectedFill);
    expect(screen.getByText('Pinned')).toBeTruthy();
    // The slot is sized by "Pinned" (hidden), so Pin and Pinned are as wide.
    expect(screen.getAllByText('Pinned', { includeHiddenElements: true })).toHaveLength(2);
  });

  it.each(LARGEST)('at 200%% from %s the Pin moves under the name, nothing is cut', async (_n, slider, phone) => {
    await show(row(), slider, phone);
    expect(within(screen.getByTestId('competition-row-below')).getByTestId('pin')).toBeTruthy();
    uncut(screen.getByText('5-a-side'));
  });

  it('factsOf splits a "·" subtitle into one fact each', () => {
    expect(factsOf('Island-wide · 6 leagues')).toEqual(['Island-wide', '6 leagues']);
    expect(factsOf('5 leagues')).toEqual(['5 leagues']);
  });
});

const LONG = 'Kato Polemidia United Football Club';
const standingRow = (over: Record<string, unknown> = {}) => ({
  pos: 1,
  teamId: 'mine',
  teamName: LONG,
  played: 10,
  won: 8,
  drawn: 1,
  lost: 1,
  goalsFor: 30,
  goalsAgainst: 9,
  goalDiff: 21,
  points: 25,
  form: [],
  zone: null,
  ...over,
});
const standings = () =>
  ({
    status: 'ready',
    reload: jest.fn(),
    standings: { rules: '', tables: [{ id: 't', name: 'Table', rows: [standingRow(), standingRow({ pos: 2, teamId: 'b', teamName: 'Lions' })] }] },
  }) as never;
const groups = () =>
  ({
    status: 'ready',
    reload: jest.fn(),
    standings: {
      rules: '',
      groups: [{ group: 'A', needsDraw: false, rows: [{ ...standingRow(), kitColour: 'red', qualifies: true }] }],
    },
  }) as never;

describe('Standings', () => {
  it('my team’s row is on the light positive colour; the numbers are tabular in fixed columns', async () => {
    await show(<StandingsTab standings={standings()} myTeamIds={new Set(['mine'])} waitingPoolHubId={null} onSeeMatches={jest.fn()} />);
    const mine = screen.getByTestId('standings-row-mine');
    expect(flatStyle(mine).backgroundColor).toBe(colors.greenSoft);
    const pts = within(mine).getByText('25');
    expect(flatStyle(pts).fontVariant).toEqual(['tabular-nums']);
    expect(flatStyle(pts).width).toBe(space.xl + space.xs);
    expect(screen.queryByTestId('standings-scroll')).toBeNull();
    // The selected view is filled.
    expect(flatStyle(screen.getByTestId('standings-view-short')).backgroundColor).toBe(colors.selectedFill);
  });

  it.each(LARGEST)('at 200%% from %s the table scrolls sideways and no name is cut', async (_n, slider, phone) => {
    await show(<StandingsTab standings={standings()} myTeamIds={new Set(['mine'])} waitingPoolHubId={null} onSeeMatches={jest.fn()} />, slider, phone);
    const scroll = screen.getByTestId('standings-scroll');
    expect(scroll.props.horizontal).toBe(true);
    uncut(within(scroll).getByText(LONG));
    // The columns grow with the text, so they stay lined up.
    expect(flatStyle(within(screen.getByTestId('standings-row-mine')).getByText('25')).width).toBe(Math.ceil((space.xl + space.xs) * 2));
  });

  it.each(LARGEST)('tournament groups at 200%% from %s scroll sideways too; names uncut', async (_n, slider, phone) => {
    await show(<GroupStandingsTab standings={groups()} myTeamIds={new Set(['mine'])} onSeeMatches={jest.fn()} />, slider, phone);
    expect(screen.getByTestId('tournament-group-A-scroll').props.horizontal).toBe(true);
    uncut(screen.getByText(LONG));
    expect(flatStyle(screen.getByTestId('tournament-standings-row-mine')).backgroundColor).toBe(colors.greenSoft);
  });
});

describe('Fixtures at large text', () => {
  it.each(LARGEST)('Match found at 200%% from %s: names whole, facts one per pill', async (_n, slider, phone) => {
    await show(
      <FixtureConfirmedCard teamAName={LONG} teamBName="Lions" venueName="Arena · Nicosia" whenLabel="Sat 14 Nov · 19:00" />,
      slider,
      phone,
    );
    uncut(screen.getByText(LONG));
    expect(screen.getAllByTestId('fixture-confirmed-fact').map((p) => p.props.accessibilityLabel)).toEqual(['Arena', 'Nicosia', 'Sat 14 Nov', '19:00']);
    expect(flatStyle(screen.getByTestId('fixture-confirmed-vs')).backgroundColor).toBe(colors.night);
  });

  it.each(LARGEST)('the score form at 200%% from %s: 48 pt pills that widen with the text', async (_n, slider, phone) => {
    const fixture = { id: 'f1', home_team: { id: 'h', name: 'Tigers' }, away_team: { id: 'a', name: 'Lions' } } as never;
    await show(<FixtureScoreForm fixture={fixture} onSubmitted={jest.fn()} />, slider, phone);
    const box = flatStyle(screen.getByLabelText('Tigers score'));
    expect(box.borderRadius).toBe(radius.pill);
    expect(box.minHeight).toBe(controlSize.input);
    expect(box.width).toBe(space.xxl * 2 * 2);
  });
});
