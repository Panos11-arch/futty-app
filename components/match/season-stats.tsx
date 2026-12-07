// Season stats on player and team profiles (A7, match-record.md decision 1g):
// the numbers come from player_season_stats and team_season_stats as they
// are; the app only formats them. "This year" is the calendar year in Cyprus.
// R4c (Futty Redesign 2): stats are rings, not tiles, in one white card. Also
// shown on the public profile sheet (components/friends/profile-sheet.tsx).
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SkeletonText } from '@/components/ui/skeleton';
import { StatRing, type StatRingTone } from '@/components/ui/stat-ring';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { formatRating, type PlayerSeasonStats, type TeamSeasonStats } from '@/lib/match/stats-api';
import { formatDecimal } from '@/lib/i18n/format';

export type SeasonPick = 'year' | 'all';

export type SeasonStatsState<T> = { status: 'loading' } | { status: 'error'; message?: string } | { status: 'ready'; stats: T | null };

/** spoken: what a screen reader says instead of a one-letter label (S22's P W D L). */
type Tile = { label: string; value: string; spoken?: string };

/** Each stat's ring colour: wins green, man of the match and ratings gold,
 *  games and goals blue, the rest grey (as 06 Profile's rings). */
const RING_TONES: Record<string, StatRingTone> = {
  'Win rate': 'green',
  W: 'green',
  'Best run': 'green',
  'Clean sheets': 'green',
  'Man of the match': 'warning',
  'Avg rating': 'warning',
  Games: 'info',
  Played: 'info',
  P: 'info',
  Goals: 'info',
  Assists: 'info',
  'Goals for': 'info',
};

/** The stats as rings, a row that wraps, in one white card. */
function Tiles({ tiles, testID }: { tiles: Tile[]; testID: string }) {
  return (
    <Card testID={`${testID}-card`}>
      <View style={styles.grid} testID={testID}>
        {tiles.map((t) => (
          // The wrapper speaks for the ring, so P W D L read as words.
          <View key={t.label} style={styles.ring} accessible accessibilityLabel={`${t.spoken ?? t.label} ${t.value}`}>
            <StatRing value={t.value} label={t.label} tone={RING_TONES[t.label] ?? 'neutral'} testID={`${testID}-${t.label}`} />
          </View>
        ))}
      </View>
    </Card>
  );
}

const pct = (n: number) => `${n}%`;
const record = (won: number, drawn: number, lost: number) => `${won}-${drawn}-${lost}`;

export function playerTiles(s: PlayerSeasonStats): Tile[] {
  return [
    { label: 'Games', value: String(s.appearances) },
    { label: 'Win rate', value: pct(s.win_pct) },
    { label: 'W-D-L', value: record(s.won, s.drawn, s.lost) },
    { label: 'Goals', value: String(s.goals) },
    { label: 'Assists', value: String(s.assists) },
    { label: 'Man of the match', value: String(s.motm) },
    { label: 'Avg rating', value: formatRating(s.average_rating) },
  ];
}

export function teamTiles(s: TeamSeasonStats): Tile[] {
  return [
    { label: 'Played', value: String(s.played) },
    { label: 'Win rate', value: pct(s.win_pct) },
    { label: 'W-D-L', value: record(s.won, s.drawn, s.lost) },
    { label: 'Goals for', value: String(s.goals_for) },
    { label: 'Goals against', value: String(s.goals_against) },
    { label: 'Clean sheets', value: String(s.clean_sheets) },
    { label: 'Best run', value: s.longest_win_run === 1 ? '1 win' : `${s.longest_win_run} wins` },
    { label: 'Avg rating', value: formatRating(s.average_rating) },
  ];
}

/** S22: the team page's record, P W D L. */
export function teamRecordTiles(s: TeamSeasonStats): Tile[] {
  return [
    { label: 'P', spoken: 'Played', value: String(s.played) },
    { label: 'W', spoken: 'Won', value: String(s.won) },
    { label: 'D', spoken: 'Drawn', value: String(s.drawn) },
    { label: 'L', spoken: 'Lost', value: String(s.lost) },
  ];
}

const RECORD_LABELS = new Set(['Played', 'W-D-L']);

/** "Level 3.0 to 3.4 this season"; nothing when the level didn't move. */
export function levelLine(s: PlayerSeasonStats, pick: SeasonPick): string | null {
  if (s.level_start == null || s.level_end == null) return null;
  const when = pick === 'year' ? 'this year' : 'so far';
  return `Level ${formatDecimal(Number(s.level_start), 1)} to ${formatDecimal(Number(s.level_end), 1)} ${when}`;
}

export function SeasonPicker({ value, onChange }: { value: SeasonPick; onChange: (v: SeasonPick) => void }) {
  return (
    <SegmentedControl
      options={[
        { value: 'year', label: 'This year' },
        { value: 'all', label: 'All time' },
      ]}
      value={value}
      onChange={onChange}
      accessibilityLabel="Season"
    />
  );
}

function Shell<T>({
  state,
  onRetry,
  empty,
  children,
}: {
  state: SeasonStatsState<T>;
  onRetry: () => void;
  empty: string;
  children: (stats: T) => ReactNode;
}) {
  if (state.status === 'loading') {
    return (
      <Card>
        <View testID="season-stats-skeleton">
          <SkeletonText lines={3} />
        </View>
      </Card>
    );
  }
  if (state.status === 'error') {
    return <Banner tone="danger" message="Couldn’t load the season stats." action={{ label: 'Try again', onPress: onRetry }} />;
  }
  if (!state.stats) return <EmptyState icon="trophy.fill" message={empty} />;
  return <>{children(state.stats)}</>;
}

export function PlayerSeasonStatsView({
  state,
  pick,
  onRetry,
}: {
  state: SeasonStatsState<PlayerSeasonStats>;
  pick: SeasonPick;
  onRetry: () => void;
}) {
  return (
    <Shell state={state} onRetry={onRetry} empty="No confirmed matches this season yet">
      {(s) => {
        const level = levelLine(s, pick);
        return (
          <View style={styles.stack}>
            <Tiles tiles={playerTiles(s)} testID="player-season-tiles" />
            {level ? (
              <Text variant="callout" tone="inkMuted">
                {level}
              </Text>
            ) : null}
          </View>
        );
      }}
    </Shell>
  );
}

export function TeamSeasonStatsView({
  state,
  onRetry,
  omitRecord = false,
}: {
  state: SeasonStatsState<TeamSeasonStats>;
  onRetry: () => void;
  /** S22: the team page shows Played and W-D-L once, in its Record. */
  omitRecord?: boolean;
}) {
  return (
    <Shell state={state} onRetry={onRetry} empty="No confirmed matches this season yet">
      {(s) => (
        <Tiles
          tiles={omitRecord ? teamTiles(s).filter((t) => !RECORD_LABELS.has(t.label)) : teamTiles(s)}
          testID="team-season-tiles"
        />
      )}
    </Shell>
  );
}

/** S22: P W D L in one row, for the team page. */
export function TeamRecordView({ state, onRetry }: { state: SeasonStatsState<TeamSeasonStats>; onRetry: () => void }) {
  return (
    <Shell state={state} onRetry={onRetry} empty="No confirmed matches this season yet">
      {(s) => <Tiles tiles={teamRecordTiles(s)} testID="team-record-tiles" />}
    </Shell>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', rowGap: space.md },
  ring: { flexBasis: '25%', alignItems: 'center' },
});
