// N4b-5c: Leaderboards, season stats, head-to-head, the power ranking list,
// the Rankings header and its sheets and the rating badge on a Greek phone,
// light and dark, at 100% and 200% (the app's slider and the phone's text
// size). Player, team and venue names are sample data and stay as they are.
// English is pinned word for word by tests/r4c/leaderboards.test.tsx,
// components/match/*.test.tsx and tests/rankings/*.test.tsx.
import { fireEvent, screen } from '@testing-library/react-native';

import LeaderboardsScreen from '@/app/match/leaderboards';
import { HeadToHead } from '@/components/match/head-to-head';
import { LeaderboardList } from '@/components/match/leaderboard-list';
import { PowerRankingRows } from '@/components/match/power-ranking-list';
import { RankingsHeader } from '@/components/match/rankings-header';
import { HowItsPickedSheet, HowItWorksSheet } from '@/components/match/rankings-sheets';
import { RatingBadge } from '@/components/match/rating-badge';
import { PlayerSeasonStatsView, SeasonPicker, TeamRecordView, TeamSeasonStatsView } from '@/components/match/season-stats';
import { i18n } from '@/lib/i18n';
import type { PowerRankingRow } from '@/lib/match/power-ranking-api';
import type { PlayerSeasonStats, TeamSeasonStats } from '@/lib/match/stats-api';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { expectGreek, words } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null } }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ status: 'ready', profile: { city: 'Limassol' } }) }));
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const LONG = 'Christodoulos Papachristodoulou';
const LONG_TEAM = 'Agia Napa Seaside Football Club';

let mockScopes: Record<string, unknown>;
let mockBoard: Record<string, unknown>;
let mockHistory: Record<string, unknown> = { status: 'loading', reload: jest.fn() };

jest.mock('@/lib/match/use-stats', () => ({
  useLeaderboardScopes: () => mockScopes,
  useLeaderboard: () => mockBoard,
  usePowerRanking: () => ({ status: 'loading', reload: jest.fn() }),
  usePowerRankingHistory: () => mockHistory,
}));

/** This step's English on these screens (sample names aside). */
const ENGLISH =
  /\b(Leaderboards?|Top scorers|Man of the match|Win rate|Couldn’t load|Try again|Starts at|No leaderboards|City|Venue|players with|everyone with|games?|goals?|awards?|Nobody|No confirmed|Games|W-D-L|Goals|Assists|Avg rating|Played|Goals for|Goals against|Clean sheets|Best run|wins?|Level|this year|so far|This year|All time|Season|Won|Drawn|Lost|haven’t played|Last|meetings?|Forfeit|points|Hides the games|Shows the games|Open|Opens|No ranked teams|See Team of the Week|new|no change|up|down|Beat|Lost to|Drew with|Non-league|League|Tournament|Knockout|Expected to win|won|drew|lost|Rankings|Team of the Week|How it’s picked|How it works|Only Futty Premium|Best average|Places come|Friendly games|Everyone starts|Beating|Leagues and tournaments|A team appears|Rating)\b/;

const player: PlayerSeasonStats = {
  appearances: 24,
  won: 15,
  drawn: 3,
  lost: 6,
  win_pct: 63,
  goals: 31,
  assists: 7,
  motm: 6,
  average_rating: 7.94,
  rated_matches: 20,
  level_start: 3.0,
  level_end: 3.42,
};

const team: TeamSeasonStats = {
  played: 8,
  won: 5,
  drawn: 1,
  lost: 2,
  win_pct: 63,
  goals_for: 11,
  goals_against: 7,
  clean_sheets: 2,
  longest_win_run: 3,
  motm: 1,
  average_rating: 7.1,
};

const rankingRow = (over: Partial<PowerRankingRow>): PowerRankingRow => ({
  rank: 1,
  team_id: 'ku',
  team_name: LONG_TEAM,
  points: 1046.3,
  matches: 4,
  last_results: ['W', 'D', 'L'],
  rank_change: 2,
  ...over,
});

beforeAll(async () => {
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  mockScopes = {
    status: 'ready',
    scopes: [
      { scope: 'city', scope_key: 'limassol', scope_name: 'Limassol' },
      { scope: 'venue', scope_key: 'v1', scope_name: 'Nuevo Campo Football Centre' },
    ],
    min: 3,
    reload: jest.fn(),
  };
  mockBoard = {
    status: 'ready',
    rows: [
      { profile_id: 'other', name: LONG, appearances: 9, goals: 12, motm: 2, win_pct: 70, rank: 1 },
      { profile_id: 'me', name: 'Eleni Georgiou', appearances: 1, goals: 1, motm: 1, win_pct: 50, rank: 2 },
    ],
    reload: jest.fn(),
  };
  mockHistory = { status: 'loading', reload: jest.fn() };
});

describe('Leaderboards in Greek', () => {
  it.each(CASES)('%s, %s: Greek boards, caption and rows; names never cut', async (scheme, _l, slider, phone) => {
    await show(<LeaderboardsScreen />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Σκόρερ', 'Αστέρι του αγώνα', 'Ποσοστό νικών', 'άτομα με 3 ή περισσότερους επιβεβαιωμένους αγώνες εδώ', '9 αγώνες', '1 αγώνας', '12 γκολ'], [
      LONG,
      'Limassol',
      'Nuevo Campo Football Centre',
      'Eleni Georgiou',
    ]);
    const [first] = screen.getAllByTestId('leaderboard-row');
    expect(first.props.accessibilityLabel).toBe(`1. ${LONG}, 12 γκολ`);
    expect(screen.getByTestId('leaderboard-scope-city|limassol').props.accessibilityState).toMatchObject({ selected: true });
    // The board segment reads its full name and reports selected.
    const scorers = screen.getByLabelText('Σκόρερ');
    expect(scorers.props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText('Κατάταξη')).toBeTruthy();
    expectNotCut(LONG);
    expectNotCut('Nuevo Campo Football Centre');
  });

  it('Man of the match: the board reads «Αστέρι του αγώνα» in full and the values are awards', async () => {
    await show(<LeaderboardsScreen />, 'light', 1, 1);
    await fireEvent.press(screen.getByLabelText('Αστέρι του αγώνα'));
    expect(screen.getByLabelText('Αστέρι του αγώνα').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByText('2 βραβεία')).toBeTruthy();
    expect(screen.getByText('1 βραβείο')).toBeTruthy();
  });

  it('a scope without a name: Πόλη or Γήπεδο', async () => {
    mockScopes = {
      ...mockScopes,
      scopes: [
        { scope: 'city', scope_key: 'limassol', scope_name: null },
        { scope: 'venue', scope_key: 'v1', scope_name: null },
      ],
    };
    await show(<LeaderboardsScreen />, 'dark', 1, 1);
    expect(screen.getByText('Πόλη')).toBeTruthy();
    expect(screen.getByText('Γήπεδο')).toBeTruthy();
  });

  it('min 1: everyone with a confirmed game', async () => {
    mockScopes = { ...mockScopes, min: 1 };
    await show(<LeaderboardsScreen />, 'light', 1, 1);
    expect(words().some((w) => w.includes('όλα τα άτομα με επιβεβαιωμένο αγώνα εδώ'))).toBe(true);
  });

  it('error and empty states', async () => {
    mockScopes = { status: 'error', reload: jest.fn() };
    const view = await show(<LeaderboardsScreen />, 'light', 2, 1);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση των κατατάξεων.']);
    await view.unmount();
    mockScopes = { status: 'ready', scopes: [], min: 3, reload: jest.fn() };
    const empty = await show(<LeaderboardsScreen />, 'light', 1, 1);
    expectGreek(ENGLISH, ['Ξεκινά με 3 επιβεβαιωμένους αγώνες σε γήπεδο φέτος']);
    await empty.unmount();
    mockScopes = { status: 'ready', scopes: [], min: null, reload: jest.fn() };
    await show(<LeaderboardsScreen />, 'light', 1, 1);
    expectGreek(ENGLISH, ['Δεν υπάρχουν κατατάξεις ακόμα']);
  });
});

describe('LeaderboardList in Greek', () => {
  it('error and empty lines', async () => {
    const a = await show(<LeaderboardList state={{ status: 'error' }} board="goals" minAppearances={3} onRetry={jest.fn()} />, 'light', 1, 1);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση της κατάταξης.']);
    await a.unmount();
    const b = await show(<LeaderboardList state={{ status: 'ready', rows: [] }} board="goals" minAppearances={3} onRetry={jest.fn()} />, 'dark', 1, 2);
    expectGreek(ENGLISH, ['Δεν υπάρχουν ακόμα άτομα με 3 επιβεβαιωμένους αγώνες εδώ φέτος']);
    await b.unmount();
    await show(<LeaderboardList state={{ status: 'ready', rows: [] }} board="goals" minAppearances={1} onRetry={jest.fn()} />, 'light', 1, 1);
    expectGreek(ENGLISH, ['Δεν υπάρχουν ακόμα επιβεβαιωμένοι αγώνες εδώ φέτος']);
  });
});

describe('Season stats in Greek', () => {
  it.each(CASES)('%s, %s: rings, level line and the picker', async (scheme, _l, slider, phone) => {
    await show(
      <>
        <SeasonPicker value="year" onChange={jest.fn()} />
        <PlayerSeasonStatsView state={{ status: 'ready', stats: player }} pick="year" onRetry={jest.fn()} />
        <TeamSeasonStatsView state={{ status: 'ready', stats: team }} onRetry={jest.fn()} />
        <TeamRecordView state={{ status: 'ready', stats: team }} onRetry={jest.fn()} />
      </>,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, [
      'Αγώνες',
      'Ποσοστό νικών',
      'Ν-Ι-Η',
      'Αστέρι του αγώνα',
      'Μέση βαθμολογία',
      'Γκολ υπέρ',
      'Γκολ κατά',
      'Ανέπαφη εστία',
      'Καλύτερο σερί',
      '3 νίκες',
      'Επίπεδο από 3,0 σε 3,4 φέτος',
      'Φέτος',
      'Συνολικά',
    ]);
    expect(screen.getByLabelText('Φέτος').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText('Σεζόν')).toBeTruthy();
    // The record letters are read in full; testIDs keep their English ids.
    expect(screen.getByLabelText('Νίκες 5')).toBeTruthy();
    expect(screen.getByTestId('player-season-tiles-Win rate')).toBeTruthy();
    expect(screen.getByTestId('team-record-tiles-W')).toBeTruthy();
    // The ring's label and number are the shared StatRing's (two lines, a
    // number that fits its circle); the level line under them is never cut.
    expectNotCut('Επίπεδο από 3,0 σε 3,4 φέτος');
  });

  it('error and empty', async () => {
    const a = await show(<PlayerSeasonStatsView state={{ status: 'error' }} pick="all" onRetry={jest.fn()} />, 'light', 1, 1);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση των στατιστικών της σεζόν.']);
    await a.unmount();
    await show(<TeamSeasonStatsView state={{ status: 'ready', stats: null }} onRetry={jest.fn()} />, 'dark', 2, 1);
    expectGreek(ENGLISH, ['Δεν υπάρχουν ακόμα επιβεβαιωμένοι αγώνες αυτή τη σεζόν']);
  });
});

describe('Head-to-head in Greek', () => {
  const record = {
    played: 3,
    won: 1,
    drawn: 1,
    lost: 1,
    goals_for: 7,
    goals_against: 6,
    last_3: [
      { matchId: 'm1', kickoffAt: '2026-11-28T17:00:00Z', result: 'W' as const, goalsFor: 4, goalsAgainst: 2 },
      { matchId: 'm2', kickoffAt: '2026-11-21T17:00:00Z', result: 'L' as const, goalsFor: null, goalsAgainst: null },
    ],
  };

  it.each(CASES)('%s, %s: rings, the last meetings and a forfeit', async (scheme, _l, slider, phone) => {
    await show(
      <HeadToHead state={{ status: 'ready', record: record as never }} teamName={LONG_TEAM} opponentName="Limassol Lions" onRetry={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Αγώνες', 'Νίκες', 'Ισοπαλίες', 'Ήττες', 'Γκολ', 'Τελευταίες 2 αναμετρήσεις', 'Άνευ αγώνα'], [/\b(won|lost)\b/]);
    expect(screen.getByLabelText('Νίκες 1')).toBeTruthy();
    expectNotCut(`${LONG_TEAM} - Limassol Lions`);
  });

  it('one meeting, never played and the error', async () => {
    const one = { ...record, last_3: record.last_3.slice(0, 1) };
    const a = await show(<HeadToHead state={{ status: 'ready', record: one as never }} teamName="A" opponentName="B" onRetry={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByText('Τελευταία αναμέτρηση')).toBeTruthy();
    await a.unmount();
    const b = await show(<HeadToHead state={{ status: 'ready', record: null }} teamName={LONG_TEAM} opponentName="Limassol Lions" onRetry={jest.fn()} />, 'light', 1, 1);
    expectGreek(ENGLISH, [`${LONG_TEAM} και Limassol Lions δεν έχουν παίξει ακόμα μεταξύ τους`]);
    await b.unmount();
    await show(<HeadToHead state={{ status: 'error' }} teamName="A" opponentName="B" onRetry={jest.fn()} />, 'dark', 1, 1);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση των μεταξύ τους αγώνων.']);
  });
});

describe('Power ranking in Greek', () => {
  const rows = [rankingRow({}), rankingRow({ rank: 2, team_id: 'nf', team_name: 'Nicosia Foxes', points: 1, last_results: [], rank_change: null })];

  it.each(CASES)('%s, %s: rows, Greek form letters, labels; names never cut', async (scheme, _l, slider, phone) => {
    await show(
      <PowerRankingRows
        state={{ status: 'ready', rows }}
        reload={jest.fn()}
        format="5-a-side"
        empty={{ message: 'x', action: { label: 'y', onPress: jest.fn() } }}
      />,
      scheme,
      slider,
      phone,
    );
    const row = screen.getByTestId('power-ranking-row-ku');
    expect(row.props.accessibilityLabel).toBe(`1, ${LONG_TEAM}, άνοδος 2, νίκη, ισοπαλία, ήττα, 1046 πόντοι`);
    expect(row.props.accessibilityHint).toBe('Δείχνει τους αγώνες');
    expect(screen.getByTestId('power-ranking-row-nf').props.accessibilityLabel).toBe('2, Nicosia Foxes, νέα, 1 πόντος');
    expect(screen.getByLabelText(`Άνοιξε: ${LONG_TEAM}`)).toBeTruthy();
    for (const letter of ['Ν', 'Ι', 'Η']) expect(screen.getByText(letter)).toBeTruthy();
    expect(words().filter((w) => ENGLISH.test(w))).toEqual([]);
  });

  it('the breakdown in Greek; error and empty', async () => {
    mockHistory = {
      status: 'ready',
      reload: jest.fn(),
      games: [
        {
          game_id: 'g1',
          kickoff_at: '2026-11-28T17:00:00Z',
          opponent_team_id: 'll',
          opponent_name: 'Limassol Lions',
          category: 'tournament_knockout',
          goals_for: 3,
          goals_against: 2,
          result: 'W',
          expected: 0.48,
          points_before: 1020,
          points_after: 1040.8,
          change: 20.8,
        },
      ],
    };
    const a = await show(
      <PowerRankingRows state={{ status: 'ready', rows }} reload={jest.fn()} format="5-a-side" empty={{ message: 'x', action: { label: 'y', onPress: jest.fn() } }} />,
      'light',
      1,
      1,
    );
    await fireEvent.press(screen.getByTestId('power-ranking-row-ku'));
    expect(screen.getByTestId('power-ranking-row-ku').props.accessibilityHint).toBe('Κρύβει τους αγώνες');
    expect(screen.getByText('Νίκη επί Limassol Lions 3 : 2 · Νοκ άουτ')).toBeTruthy();
    expect(screen.getByText('Αναμενόμενο ποσοστό νίκης 48%')).toBeTruthy();
    expect(screen.getByLabelText('Νίκη επί Limassol Lions 3 : 2 · Νοκ άουτ. Ανοίγει: Limassol Lions')).toBeTruthy();
    expect(screen.getByText('+20,8')).toBeTruthy();
    await a.unmount();
    mockHistory = { status: 'error', reload: jest.fn() };
    const b = await show(
      <PowerRankingRows state={{ status: 'ready', rows }} reload={jest.fn()} format="5-a-side" empty={{ message: 'x', action: { label: 'y', onPress: jest.fn() } }} />,
      'dark',
      1,
      1,
    );
    await fireEvent.press(screen.getByTestId('power-ranking-row-ku'));
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση των αγώνων.')).toBeTruthy();
    await b.unmount();
    await show(
      <PowerRankingRows state={{ status: 'error' }} reload={jest.fn()} format="5-a-side" empty={{ message: 'x', action: { label: 'y', onPress: jest.fn() } }} />,
      'light',
      1,
      1,
    );
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση της κατάταξης.']);
  });

  it('the Rankings tab list: empty line and its button', async () => {
    const { PowerRankingList } = jest.requireActual<typeof import('@/components/match/power-ranking-list')>('@/components/match/power-ranking-list');
    const useStats = jest.requireMock<{ usePowerRanking: () => unknown }>('@/lib/match/use-stats');
    const spy = jest.spyOn(useStats, 'usePowerRanking').mockReturnValue({ status: 'ready', rows: [], reload: jest.fn() });
    await show(<PowerRankingList format="5-a-side" onSeeTeamOfTheWeek={jest.fn()} />, 'light', 2, 1);
    expectGreek(ENGLISH, ['Δεν υπάρχουν ακόμα ομάδες στην κατάταξη', 'Δες την Ομάδα της εβδομάδας']);
    spy.mockRestore();
  });
});

describe('Rankings header, sheets and the rating badge in Greek', () => {
  it.each(CASES)('%s, %s: the switch, chips and the "how" link', async (scheme, _l, slider, phone) => {
    await show(
      <RankingsHeader view="totw" onChangeView={jest.fn()} format="5-a-side" onChangeFormat={jest.fn()} onPressHow={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Ομάδα της εβδομάδας', 'Power Ranking', '5x5', 'Πώς επιλέγεται']);
    expect(screen.getByTestId('rankings-totw').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('rankings-format-5').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText('Κατατάξεις')).toBeTruthy();
  });

  it('Power Ranking view: «Πώς λειτουργεί»; both sheets', async () => {
    const a = await show(
      <RankingsHeader view="power" onChangeView={jest.fn()} format="7-a-side" onChangeFormat={jest.fn()} onPressHow={jest.fn()} />,
      'dark',
      1,
      1,
    );
    expect(screen.getByLabelText('Πώς λειτουργεί')).toBeTruthy();
    await a.unmount();
    const b = await show(<HowItsPickedSheet visible onClose={jest.fn()} />, 'light', 2, 1);
    expectGreek(ENGLISH, ['Πώς επιλέγεται', 'Επιλέγονται μόνο μέλη του Futty Premium', 'Τα φιλικά δεν μετράνε'], [/Futty Premium/]);
    await b.unmount();
    await show(<HowItWorksSheet visible onClose={jest.fn()} />, 'light', 1, 2);
    expectGreek(ENGLISH, ['Πώς λειτουργεί', 'Όλες οι ομάδες ξεκινούν από 1000', 'Μια ομάδα εμφανίζεται μετά από 3 αγώνες']);
  });

  it('the rating badge reads «Βαθμολογία» with a Greek decimal', async () => {
    await show(<RatingBadge rating={7.46} testID="badge" />, 'light', 1, 1);
    expect(screen.getByTestId('badge').props.accessibilityLabel).toBe('Βαθμολογία 7,5');
    expect(screen.getByText('7,5')).toBeTruthy();
  });
});
