import { fireEvent, render, screen, within } from '@testing-library/react-native';

import {
  levelLine,
  PlayerSeasonStatsView,
  playerTiles,
  SeasonPicker,
  TeamRecordView,
  TeamSeasonStatsView,
  teamTiles,
} from '@/components/match/season-stats';
import { flatStyle } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import type { PlayerSeasonStats, TeamSeasonStats } from '@/lib/match/stats-api';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
afterEach(async () => {
  await i18n.changeLanguage('en');
});
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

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
  goals_against: 6,
  clean_sheets: 2,
  longest_win_run: 1,
  motm: 1,
  average_rating: null,
};

describe('season stats', () => {
  it('shows the server’s numbers as they are, formatted', () => {
    expect(playerTiles(player)).toEqual([
      { label: 'Games', value: '24' },
      { label: 'Win rate', value: '63%' },
      { label: 'W-D-L', value: '15-3-6' },
      { label: 'Goals', value: '31' },
      { label: 'Assists', value: '7' },
      { label: 'Man of the match', value: '6' },
      { label: 'Avg rating', value: '7.9' },
    ]);
    expect(teamTiles(team)).toContainEqual({ label: 'Best run', value: '1 win' });
    expect(teamTiles({ ...team, longest_win_run: 3 })).toContainEqual({ label: 'Best run', value: '3 wins' });
    expect(teamTiles(team)).toContainEqual({ label: 'Avg rating', value: '–' });
  });

  it('the level line, only when the level moved', () => {
    expect(levelLine(player, 'year')).toBe('Level 3.0 to 3.4 this year');
    expect(levelLine(player, 'all')).toBe('Level 3.0 to 3.4 so far');
    expect(levelLine({ ...player, level_start: null }, 'year')).toBeNull();
  });

  it('renders the tiles and the level', async () => {
    await render(<PlayerSeasonStatsView state={{ status: 'ready', stats: player }} pick="year" onRetry={jest.fn()} />);
    expect(screen.getByLabelText('Goals 31')).toBeTruthy();
    expect(screen.getByText('Level 3.0 to 3.4 this year')).toBeTruthy();
  });

  it('stats are rings in one white card (R4c)', async () => {
    const { paletteFor, radius } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    await render(<PlayerSeasonStatsView state={{ status: 'ready', stats: player }} pick="year" onRetry={jest.fn()} />);
    expect(flatStyle(screen.getByTestId('player-season-tiles-card'))).toMatchObject({
      borderRadius: radius.card,
      backgroundColor: paletteFor('light').surface,
    });
    expect(screen.getAllByTestId('stat-ring-circle')).toHaveLength(7);
    const winRing = within(screen.getByTestId('player-season-tiles-Win rate')).getByTestId('stat-ring-circle');
    expect(flatStyle(winRing).borderColor).toBe(paletteFor('light').green);
  });

  it("the team record's one-letter rings are read as words", async () => {
    await render(<TeamRecordView state={{ status: 'ready', stats: team }} onRetry={jest.fn()} />);
    expect(screen.getByLabelText('Played 8')).toBeTruthy();
    expect(screen.getByLabelText('Won 5')).toBeTruthy();
    expect(screen.getByLabelText(`Drawn ${team.drawn}`)).toBeTruthy();
    expect(screen.getByLabelText(`Lost ${team.lost}`)).toBeTruthy();
  });

  // Android re-check (12 December): the letters stay, with a legend under
  // them: one small grey pill per letter, one fact each. Screen readers skip
  // it, since each ring already says its word.
  it('a legend under the record: a pill per letter, hidden from screen readers', async () => {
    await render(<TeamRecordView state={{ status: 'ready', stats: team }} onRetry={jest.fn()} />);
    const legend = screen.getByTestId('team-record-legend', { includeHiddenElements: true });
    expect(legend.props.accessibilityElementsHidden).toBe(true);
    expect(legend.props.importantForAccessibility).toBe('no-hide-descendants');
    const pills = within(legend).getAllByTestId(/^team-record-legend-/, { includeHiddenElements: true });
    expect(pills.map((p) => p.props.accessibilityLabel)).toEqual(['P: Played', 'W: Won', 'D: Drawn', 'L: Lost']);
    for (const p of pills) expect(p.props.accessibilityLabel).not.toMatch(/·/);
  });

  it.each([
    ['100%, light', 1, 'light'],
    ['200%, dark', 2, 'dark'],
  ] as const)('the legend in Greek at %s: whole words, never cut', async (_n, textScale, colorScheme) => {
    await i18n.changeLanguage('el');
    const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
    await render(
      <TestThemeProvider settings={{ textScale }} system={{ colorScheme }}>
        <TeamRecordView state={{ status: 'ready', stats: team }} onRetry={jest.fn()} />
      </TestThemeProvider>,
    );
    const legend = screen.getByTestId('team-record-legend', { includeHiddenElements: true });
    expect(within(legend).getAllByTestId(/^team-record-legend-/, { includeHiddenElements: true }).map((p) => p.props.accessibilityLabel)).toEqual([
      'Α: Αγώνες',
      'Ν: Νίκες',
      'Ι: Ισοπαλίες',
      'Η: Ήττες',
    ]);
    expect(flatStyle(legend)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    for (const text of within(legend).getAllByText(/:/, { includeHiddenElements: true })) {
      expect(text.props.numberOfLines).toBeUndefined();
    }
    await i18n.changeLanguage('en');
  });

  it('loading, empty and error states', async () => {
    const onRetry = jest.fn();
    const { rerender } = await render(<TeamSeasonStatsView state={{ status: 'loading' }} onRetry={onRetry} />);
    expect(screen.getByTestId('season-stats-skeleton')).toBeTruthy();
    await rerender(<TeamSeasonStatsView state={{ status: 'ready', stats: null }} onRetry={onRetry} />);
    expect(screen.getByText('No confirmed matches this season yet')).toBeTruthy();
    await rerender(<TeamSeasonStatsView state={{ status: 'error' }} onRetry={onRetry} />);
    await fireEvent.press(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalled();
  });

  it('the season picker', async () => {
    const onChange = jest.fn();
    await render(<SeasonPicker value="year" onChange={onChange} />);
    await fireEvent.press(screen.getByText('All time'));
    expect(onChange).toHaveBeenCalledWith('all');
  });
});
