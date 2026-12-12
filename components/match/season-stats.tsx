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
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { formatRating, type PlayerSeasonStats, type TeamSeasonStats } from '@/lib/match/stats-api';
import { i18n, t, useTranslation } from '@/lib/i18n';
import { formatDecimal, tCount } from '@/lib/i18n/format';

export type SeasonPick = 'year' | 'all';

export type SeasonStatsState<T> = { status: 'loading' } | { status: 'error'; message?: string } | { status: 'ready'; stats: T | null };

/** spoken: what a screen reader says instead of a one-letter label (S22's P W D L).
 *  id (N4b-5c): the stat's English name, for its ring colour and testID, so
 *  both stay the same in every language; not enumerable, so a tile still
 *  compares as { label, value }. key: its words' key. */
type Tile = { label: string; value: string; spoken?: string; readonly id?: string; readonly key?: string };

const english = i18n.getFixedT('en');

/** A tile in the language shown now; its id is the English of the same key. */
function tile(key: string, value: string, spokenKey?: string): Tile {
  const label = t(key);
  const made: Tile = spokenKey === undefined ? { label, value } : { label, spoken: t(spokenKey), value };
  Object.defineProperty(made, 'key', { value: key, enumerable: false });
  return Object.defineProperty(made, 'id', { value: english(key), enumerable: false });
}

const idOf = (tl: Tile) => tl.id ?? tl.label;

/** Each stat's ring colour: wins green, man of the match and ratings gold,
 *  games and goals blue, the rest grey (as 06 Profile's rings). Keyed by id. */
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
  const { t } = useTranslation();
  return (
    <Card testID={`${testID}-card`}>
      <View style={styles.grid} testID={testID}>
        {tiles.map((tl) => (
          // The wrapper speaks for the ring, so P W D L read as words.
          <View
            key={idOf(tl)}
            style={styles.ring}
            accessible
            accessibilityLabel={t('stats.rankings.season.ringLabel', { label: tl.spoken ?? tl.label, value: tl.value })}>
            <StatRing value={tl.value} label={tl.label} tone={RING_TONES[idOf(tl)] ?? 'neutral'} testID={`${testID}-${idOf(tl)}`} />
          </View>
        ))}
      </View>
    </Card>
  );
}

const pct = (n: number) => `${n}%`;
const record = (won: number, drawn: number, lost: number) => `${won}-${drawn}-${lost}`;

export function playerTiles(stats: PlayerSeasonStats): Tile[] {
  return [
    tile('stats.rankings.season.tiles.games', String(stats.appearances)),
    tile('stats.rankings.season.tiles.winRate', pct(stats.win_pct)),
    tile('stats.rankings.season.tiles.wdl', record(stats.won, stats.drawn, stats.lost)),
    tile('stats.rankings.season.tiles.goals', String(stats.goals)),
    tile('stats.rankings.season.tiles.assists', String(stats.assists)),
    tile('stats.rankings.season.tiles.motm', String(stats.motm)),
    tile('stats.rankings.season.tiles.avgRating', formatRating(stats.average_rating)),
  ];
}

export function teamTiles(stats: TeamSeasonStats): Tile[] {
  return [
    tile('stats.rankings.season.tiles.played', String(stats.played)),
    tile('stats.rankings.season.tiles.winRate', pct(stats.win_pct)),
    tile('stats.rankings.season.tiles.wdl', record(stats.won, stats.drawn, stats.lost)),
    tile('stats.rankings.season.tiles.goalsFor', String(stats.goals_for)),
    tile('stats.rankings.season.tiles.goalsAgainst', String(stats.goals_against)),
    tile('stats.rankings.season.tiles.cleanSheets', String(stats.clean_sheets)),
    tile('stats.rankings.season.tiles.bestRun', tCount('stats.rankings.season.wins', stats.longest_win_run)),
    tile('stats.rankings.season.tiles.avgRating', formatRating(stats.average_rating)),
  ];
}

/** S22: the team page's record, P W D L (Greek Α Ν Ι Η, read in full). */
export function teamRecordTiles(stats: TeamSeasonStats): Tile[] {
  return [
    tile('stats.rankings.season.record.played', String(stats.played), 'stats.rankings.season.spoken.played'),
    tile('stats.rankings.season.record.won', String(stats.won), 'stats.rankings.season.spoken.won'),
    tile('stats.rankings.season.record.drawn', String(stats.drawn), 'stats.rankings.season.spoken.drawn'),
    tile('stats.rankings.season.record.lost', String(stats.lost), 'stats.rankings.season.spoken.lost'),
  ];
}

/** The tiles the team page shows once, in its Record. */
const RECORD_KEYS = new Set(['stats.rankings.season.tiles.played', 'stats.rankings.season.tiles.wdl']);

/** "Level 3.0 to 3.4 this season"; nothing when the level didn't move. */
export function levelLine(stats: PlayerSeasonStats, pick: SeasonPick): string | null {
  if (stats.level_start == null || stats.level_end == null) return null;
  const values = { from: formatDecimal(Number(stats.level_start), 1), to: formatDecimal(Number(stats.level_end), 1) };
  return pick === 'year' ? t('stats.rankings.season.levelYear', values) : t('stats.rankings.season.levelSoFar', values);
}

export function SeasonPicker({ value, onChange }: { value: SeasonPick; onChange: (v: SeasonPick) => void }) {
  const { t } = useTranslation();
  return (
    <SegmentedControl
      options={[
        { value: 'year', label: t('stats.rankings.season.thisYear') },
        { value: 'all', label: t('stats.rankings.season.allTime') },
      ]}
      value={value}
      onChange={onChange}
      accessibilityLabel={t('stats.rankings.season.picker')}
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
  const { t } = useTranslation();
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
    return (
      <Banner tone="danger" message={t('stats.rankings.season.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: onRetry }} />
    );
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
  useTranslation();
  return (
    <Shell state={state} onRetry={onRetry} empty={t('stats.rankings.season.empty')}>
      {(stats) => {
        const level = levelLine(stats, pick);
        return (
          <View style={styles.stack}>
            <Tiles tiles={playerTiles(stats)} testID="player-season-tiles" />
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
  useTranslation();
  return (
    <Shell state={state} onRetry={onRetry} empty={t('stats.rankings.season.empty')}>
      {(stats) => (
        <Tiles
          tiles={omitRecord ? teamTiles(stats).filter((tl) => !RECORD_KEYS.has(tl.key ?? '')) : teamTiles(stats)}
          testID="team-season-tiles"
        />
      )}
    </Shell>
  );
}

/** Android re-check (12 December): what each letter of the record means,
 *  one small grey pill per letter (one fact each, never joined). */
const RECORD_LEGEND = ['played', 'won', 'drawn', 'lost'] as const;

/** S22: P W D L in one row, for the team page. Android re-check (12
 *  December): the letters stay, with a legend under them. Screen readers
 *  skip the legend: each ring already says its word. */
export function TeamRecordView({ state, onRetry }: { state: SeasonStatsState<TeamSeasonStats>; onRetry: () => void }) {
  useTranslation();
  return (
    <Shell state={state} onRetry={onRetry} empty={t('stats.rankings.season.empty')}>
      {(stats) => (
        <View style={styles.stack}>
          <Tiles tiles={teamRecordTiles(stats)} testID="team-record-tiles" />
          <View
            style={styles.legend}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            testID="team-record-legend">
            {RECORD_LEGEND.map((key) => (
              <StatusPill key={key} size="sm" label={t(`stats.rankings.season.legend.${key}`)} testID={`team-record-legend-${key}`} />
            ))}
          </View>
        </View>
      )}
    </Shell>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', rowGap: space.md },
  ring: { flexBasis: '25%', alignItems: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs },
});
