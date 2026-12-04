// One leaderboard (A7, match-record.md decision 1g.1): the rows and ranks as
// stats_leaderboards gives them; tied players share a rank. A row opens the
// player's profile.
// R4c (Futty Redesign 2): pill rows with the rank in a circle, then the
// player's circle, name and value; the viewer's own row takes the selected fill.
import { Pressable, View } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import type { LeaderboardBoard, LeaderboardRow } from '@/lib/match/stats-api';

export type LeaderboardState =
  | { status: 'loading' }
  | { status: 'error'; message?: string }
  | { status: 'ready'; rows: LeaderboardRow[] };

const games = (n: number) => (n === 1 ? '1 game' : `${n} games`);

/** What a row shows for its board. */
export function boardValue(row: LeaderboardRow, board: LeaderboardBoard): string {
  if (board === 'goals') return row.goals === 1 ? '1 goal' : `${row.goals} goals`;
  if (board === 'motm') return row.motm === 1 ? '1 award' : `${row.motm} awards`;
  return `${row.win_pct}%`;
}

export function LeaderboardList({
  state,
  board,
  minAppearances,
  onRetry,
  viewerId = null,
}: {
  state: LeaderboardState;
  board: LeaderboardBoard;
  minAppearances: number | null;
  onRetry: () => void;
  /** The signed-in player: their own row is highlighted. */
  viewerId?: string | null;
}) {
  const openPlayer = useOpenPlayer();
  const styles = useStyles();
  if (state.status === 'loading') {
    return (
      <Card>
        <View testID="leaderboard-skeleton">
          <SkeletonText lines={5} />
        </View>
      </Card>
    );
  }
  if (state.status === 'error') {
    return <Banner tone="danger" message="Couldn’t load the leaderboard." action={{ label: 'Try again', onPress: onRetry }} />;
  }
  if (state.rows.length === 0) {
    return (
      <EmptyState
        icon="trophy.fill"
        message={
          minAppearances && minAppearances > 1
            ? `Nobody has played ${minAppearances} confirmed games here this year yet`
            : 'No confirmed games here this year yet'
        }
      />
    );
  }
  return (
    <View style={styles.list}>
      {state.rows.map((row) => (
        <LeaderRow
          key={row.profile_id}
          row={row}
          board={board}
          me={viewerId != null && row.profile_id === viewerId}
          onPress={() => openPlayer(row.profile_id)}
        />
      ))}
    </View>
  );
}

/** One pill row: the rank in a circle, the player's circle, the name and games, the value pill and a chevron. */
function LeaderRow({ row, board, me, onPress }: { row: LeaderboardRow; board: LeaderboardBoard; me: boolean; onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const ink = me ? styles.onSelected : undefined;
  return (
    <Pressable
      testID="leaderboard-row"
      accessibilityRole="button"
      accessibilityLabel={`${row.rank}. ${row.name}, ${boardValue(row, board)}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, me && styles.me, pressed && styles.pressed]}>
      <View testID={me ? 'leaderboard-row-me' : undefined} style={styles.inner}>
        <View style={[styles.rank, me && styles.rankMe]} testID={`leaderboard-rank-${row.profile_id}`}>
          <Text variant="headline" tabular style={ink}>
            {String(row.rank)}
          </Text>
        </View>
        <Avatar name={row.name} kit={row.kit} size={controlSize.circle.md} />
        <View style={styles.text}>
          <Text variant="body" style={ink}>
            {row.name}
          </Text>
          <Text variant="caption" tone="inkMuted" tabular style={ink}>
            {games(row.appearances)}
          </Text>
        </View>
        <View style={[styles.value, me && styles.valueMe]} testID={`leaderboard-value-${row.profile_id}`}>
          <Text variant="callout" tabular style={ink}>
            {boardValue(row, board)}
          </Text>
        </View>
        <View style={[styles.chevron, me && styles.rankMe]}>
          <IconSymbol name="chevron.right" size={ICON.small} color={me ? colors.onSelected : colors.ink} />
        </View>
      </View>
    </Pressable>
  );
}

/** The trailing chevron's circle, as on ListRow's pill rows. */
const CHEVRON = 36;

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.sm },
  row: {
    minHeight: MIN_TOUCH,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    paddingLeft: space.sm,
    paddingRight: space.sm,
    paddingVertical: space.sm,
  },
  me: { backgroundColor: colors.selectedFill },
  pressed: { opacity: 0.85 },
  inner: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  rank: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankMe: { backgroundColor: colors.onNightPill },
  text: { flex: 1, gap: 2 },
  value: { paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.pill, backgroundColor: colors.fill },
  valueMe: { backgroundColor: colors.onNightPill },
  onSelected: { color: colors.onSelected },
  chevron: {
    width: CHEVRON,
    height: CHEVRON,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
