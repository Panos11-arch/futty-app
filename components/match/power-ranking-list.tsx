// Rankings → Power ranking (image 14; match-record.md decision 1m): every
// listed team in the format, ranked by the server. A row: rank, the change
// since Monday (▲ green, ▼ red), the team badge, its name, the last three
// results and its points (whole numbers). Tapping a row opens its breakdown
// in place: each counted game, the points it won or lost and the expected
// win chance. The badge and name open the team page. Futty Redesign 2 (R4b):
// each row is a card with the rank in a small circle, the team circle, the
// change and form under the name, and the points as a small pill; at large
// text the points move under the name too.
import { router } from 'expo-router';
import { type ReactElement, useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { FormBadge } from '@/components/ui/form-badge';
import { useTextScale } from '@/lib/use-text-scale';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import {
  breakdownLine,
  expectedLine,
  formatChange,
  formatPoints,
  rankMove,
  resultLetter,
  spokenResult,
  type PowerRankingGame,
  type PowerRankingRow,
} from '@/lib/match/power-ranking-api';
import { t, useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { usePowerRanking, usePowerRankingHistory } from '@/lib/match/use-stats';
import { makeStyles } from '@/lib/theme';

// On white, a change is a light status pill, never green text (spec 15 0.2).
const MOVE_TONE: Record<'up' | 'down' | 'none', StatusTone> = { up: 'positive', down: 'danger', none: 'neutral' };
const CHANGE_TONE = (change: number): StatusTone => (change > 0 ? 'positive' : change < 0 ? 'danger' : 'neutral');

/** "1, Kato United, up 2, won, won, drew, 1046 points". */
export function rankingRowLabel(row: PowerRankingRow): string {
  const values = {
    rank: row.rank,
    team: row.team_name,
    move: rankMove(row.rank_change).spoken,
    points: tCount('stats.rankings.power.points', Number(formatPoints(row.points))),
  };
  const results = row.last_results ?? [];
  // The results are a list, read one after another.
  return results.length > 0
    ? t('stats.rankings.power.rowLabel', { ...values, results: results.map(spokenResult).join(', ') })
    : t('stats.rankings.power.rowLabelNoResults', values);
}

const openTeam = (teamId: string) => router.push({ pathname: '/team-profile', params: { teamId } });

function Game({ game }: { game: PowerRankingGame }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View testID={`power-ranking-game-${game.game_id}`} style={styles.game}>
      <View style={styles.gameText}>
        <Pressable
          testID={`power-ranking-game-open-${game.game_id}`}
          accessibilityRole="link"
          accessibilityLabel={t('stats.rankings.power.gameLabel', { line: breakdownLine(game), opponent: game.opponent_name })}
          onPress={() => openTeam(game.opponent_team_id)}>
          <Text variant="callout">{breakdownLine(game)}</Text>
        </Pressable>
        <Text variant="caption" tone="inkMuted">
          {expectedLine(game.expected)}
        </Text>
      </View>
      <StatusPill label={formatChange(game.change)} tone={CHANGE_TONE(game.change)} size="sm" testID={`power-ranking-change-${game.game_id}`} />
    </View>
  );
}

function Breakdown({ teamId, format }: { teamId: string; format: string }) {
  const styles = useStyles();
  const history = usePowerRankingHistory(teamId, format);
  const { t } = useTranslation();
  return (
    <View testID={`power-ranking-breakdown-${teamId}`} style={styles.breakdown}>
      {history.status === 'loading' ? <SkeletonText lines={2} /> : null}
      {history.status === 'error' ? (
        <Banner
          tone="danger"
          message={t('stats.rankings.power.gamesFailed')}
          action={{ label: t('ui.tryAgain'), onPress: history.reload }}
        />
      ) : null}
      {history.status === 'ready' ? history.games.map((g) => <Game key={g.game_id} game={g} />) : null}
    </View>
  );
}

/** One ranked team: rank, team, the move pill and form under the name, the
 *  rating beside it (under it at large text); tapping it opens its games in
 *  place. Also the league Overview's Power Ranking card (bug 8). */
export function RankingRow({ row, format, open, onToggle }: { row: PowerRankingRow; format: string; open: boolean; onToggle: () => void }) {
  const styles = useStyles();
  const { large } = useTextScale();
  const { t } = useTranslation();
  const move = rankMove(row.rank_change);
  const points = (
    <View testID={`power-ranking-points-${row.team_id}`} style={styles.points}>
      <Text variant="headline" tabular>
        {formatPoints(row.points)}
      </Text>
    </View>
  );
  return (
    <View testID={`power-ranking-card-${row.team_id}`} style={styles.card}>
      <Pressable
        testID={`power-ranking-row-${row.team_id}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={rankingRowLabel(row)}
        accessibilityHint={open ? t('stats.rankings.power.hideGames') : t('stats.rankings.power.showGames')}
        onPress={onToggle}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <View testID={`power-ranking-rank-${row.team_id}`} style={styles.rank}>
          <Text variant="callout" tabular>
            {String(row.rank)}
          </Text>
        </View>
        <View style={styles.main}>
          <Pressable
            testID={`power-ranking-team-${row.team_id}`}
            accessibilityRole="link"
            accessibilityLabel={t('stats.rankings.power.openTeam', { team: row.team_name })}
            onPress={() => openTeam(row.team_id)}
            style={styles.team}>
            <Avatar name={row.team_name} size={TEAM} />
            <Text variant="headline" style={styles.name}>
              {keepLastWords(row.team_name)}
            </Text>
          </Pressable>
          <View testID={`power-ranking-below-${row.team_id}`} style={styles.below}>
            <StatusPill label={move.label} tone={MOVE_TONE[move.direction]} size="sm" testID={`power-ranking-move-${row.team_id}`} />
            {(row.last_results ?? []).map((r, i) => (
              <FormBadge key={i} result={r} label={resultLetter(r)} accessibilityLabel={spokenResult(r)} />
            ))}
            {large ? <View style={styles.pushRight}>{points}</View> : null}
          </View>
        </View>
        {large ? null : points}
      </Pressable>
      {open ? <Breakdown teamId={row.team_id} format={format} /> : null}
    </View>
  );
}

export type PowerRankingRowsProps = {
  /** The rows in the server's order, or loading / error. */
  state: { status: 'loading' } | { status: 'error' } | { status: 'ready'; rows: PowerRankingRow[] };
  reload: () => Promise<void> | void;
  /** The breakdown's format. */
  format: string;
  /** The empty state's one line and one button. */
  empty: { message: string; action: { label: string; onPress: () => void } };
  /** Under the rows, only when there are some (the Rankings tab's banner ad, G4a). */
  footer?: ReactElement;
};

/** The ranked rows with their breakdowns: the Rankings tab and S10's
 *  competition page (which lists that competition's teams in app-wide order). */
export function PowerRankingRows({ state, reload, format, empty, footer }: PowerRankingRowsProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [openId, setOpenId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };

  if (state.status === 'loading') {
    return (
      <View testID="power-ranking-skeleton" style={styles.content}>
        {[0, 1, 2, 3, 4].map((i) => (
          <SkeletonBlock key={i} width="100%" height={SKELETON_ROW} rounded="pill" />
        ))}
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={styles.content}>
        <Banner
          tone="danger"
          message={t('stats.rankings.power.loadFailed')}
          action={{ label: t('ui.tryAgain'), onPress: () => void reload() }}
        />
      </View>
    );
  }
  const rows = state.rows;
  return (
    <FlatList
      testID="power-ranking-list"
      data={rows}
      keyExtractor={(r) => r.team_id}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      ListEmptyComponent={<EmptyState icon="trophy.fill" message={empty.message} action={empty.action} />}
      ListFooterComponent={footer && rows.length > 0 ? <View style={styles.footer}>{footer}</View> : null}
      renderItem={({ item }) => (
        <RankingRow
          row={item}
          format={format}
          open={openId === item.team_id}
          onToggle={() => setOpenId((id) => (id === item.team_id ? null : item.team_id))}
        />
      )}
    />
  );
}

export function PowerRankingList({ format, onSeeTeamOfTheWeek }: { format: string; onSeeTeamOfTheWeek: () => void }) {
  const ranking = usePowerRanking(format);
  const { t } = useTranslation();
  return (
    <PowerRankingRows
      state={ranking}
      reload={ranking.reload}
      format={format}
      empty={{ message: t('stats.rankings.power.empty'), action: { label: t('stats.rankings.power.seeTotw'), onPress: onSeeTeamOfTheWeek } }}
      footer={<AdBanner testID="rankings-power-ad" />}
    />
  );
}

const TEAM = controlSize.circle.md;
const RANK = space.xxl;
const SKELETON_ROW = space.xxl * 2;

const useStyles = makeStyles(({ colors }) => ({
  // Room under the last row for the floating tab bar.
  content: { padding: space.lg, paddingBottom: space.xxl * 3, gap: space.sm },
  footer: { marginTop: space.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, overflow: 'hidden' },
  row: { minHeight: MIN_TOUCH + space.lg, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  pressed: { opacity: 0.7 },
  rank: {
    width: RANK,
    height: RANK,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  main: { flex: 1, gap: space.xs },
  team: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH },
  name: { flex: 1 },
  below: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs },
  pushRight: { marginLeft: 'auto' },
  points: {
    flexShrink: 0,
    minHeight: controlSize.pill.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  breakdown: { backgroundColor: colors.canvas, paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md },
  game: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  gameText: { flex: 1, gap: space.xs },
}));
