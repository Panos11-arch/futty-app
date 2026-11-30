// G5: the full Futty Games leaderboard (from the hub's "Today's leaderboard"
// and a friend's "beat your score" notification). All games or one game,
// Today or This week, and who it ranks: Friends, one of your teams, your
// city or Futty. Ties share a place; the server scores, ranks and names.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LeaderboardRowView } from '@/components/games/leaderboard-row';
import { ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import { ScopePicker } from '@/components/games/scope-sheet';
import { Banner } from '@/components/ui/banner';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { GAME_ROUTES } from '@/lib/games';
import {
  ALL_GAMES,
  type LeaderboardPeriod,
  type LeaderboardRow,
  type LeaderboardScope,
  periodLabel,
  scopeFromParams,
} from '@/lib/games-leaderboard';
import { haptic } from '@/lib/haptics';
import { makeStyles, useTheme } from '@/lib/theme';
import { useGamesHub } from '@/lib/use-games';
import { useGamesLeaderboard, useLeaderboardScopes } from '@/lib/use-games-leaderboard';

type Params = { game?: string; period?: string; scope?: string; team?: string };

function back() {
  if (router.canGoBack()) router.back();
  else router.replace('/games');
}

const PERIODS: { value: LeaderboardPeriod; label: string; testID: string }[] = [
  { value: 'day', label: periodLabel('day'), testID: 'leaderboard-period-day' },
  { value: 'week', label: periodLabel('week'), testID: 'leaderboard-period-week' },
];

export default function GamesLeaderboardScreen() {
  return (
    <ProfileSheetHost>
      <GamesLeaderboardScreenContent />
    </ProfileSheetHost>
  );
}

/** S22: the screen inside its profile sheet host. */
function GamesLeaderboardScreenContent() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<Params>();

  const [gameId, setGameId] = useState<string | null>(params.game && params.game !== ALL_GAMES ? params.game : null);
  const [period, setPeriod] = useState<LeaderboardPeriod>(params.period === 'week' ? 'week' : 'day');
  const options = useLeaderboardScopes();
  const fallback = useMemo<LeaderboardScope[]>(() => [{ kind: 'friends' }, { kind: 'futty' }], []);
  const [scope, setScope] = useState<LeaderboardScope>(() => scopeFromParams(params.scope, params.team, fallback));

  // Once your teams and city are known, a team or city from the route can be picked (once).
  const appliedParams = useRef(false);
  useEffect(() => {
    if (!options || appliedParams.current) return;
    appliedParams.current = true;
    setScope(scopeFromParams(params.scope, params.team, options));
  }, [options, params.scope, params.team]);

  const hub = useGamesHub();
  const games = hub.status === 'ready' ? hub.today.games.filter((g) => g.available && GAME_ROUTES[g.id]) : [];

  const board = useGamesLeaderboard(gameId, period, scope);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await board.reload();
    setRefreshing(false);
  }, [board]);

  const pickGame = (id: string | null) => {
    haptic.tap();
    setGameId(id);
  };

  const openPlayer = useOpenPlayer();
  const renderRow = useCallback(
    ({ item }: { item: LeaderboardRow }) => <LeaderboardRowView row={item} onOpen={openPlayer} testID="leaderboard-row" />,
    [openPlayer],
  );

  return (
    <View style={styles.screen} testID="leaderboard-screen">
      <Stack.Screen options={{ headerShown: false, title: 'Leaderboard' }} />
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <View style={styles.headerRow}>
          <Pressable onPress={back} accessibilityRole="button" accessibilityLabel="Back" testID="leaderboard-back" style={styles.back}>
            <IconSymbol name="chevron.left" size={space.lg} color={colors.onNight} />
            <Text variant="body" tone="onNight">
              Games
            </Text>
          </Pressable>
          <ScopePicker
            options={options ?? fallback}
            value={scope}
            onChange={setScope}
            scopeTestID="leaderboard-scope"
            onDark
          />
        </View>
        <Text variant="display" tone="onNight" accessibilityRole="header">
          Leaderboard
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Chip label="All games" selected={gameId === null} onPress={() => pickGame(null)} onDark testID={`leaderboard-game-${ALL_GAMES}`} />
          {games.map((g) => (
            <Chip
              key={g.id}
              label={g.title}
              selected={gameId === g.id}
              onPress={() => pickGame(g.id)}
              onDark
              testID={`leaderboard-game-${g.id}`}
            />
          ))}
        </ScrollView>
        <SegmentedControl
          options={PERIODS}
          value={period}
          onChange={(p) => {
            haptic.tap();
            setPeriod(p);
          }}
          accessibilityLabel="Period"
          onDark
        />
      </View>

      {board.status === 'loading' ? (
        <View style={styles.content} testID="leaderboard-skeleton">
          {[0, 1, 2, 3, 4].map((i) => (
            <SkeletonBlock key={i} width="100%" height={space.xl + space.sm} />
          ))}
        </View>
      ) : board.status === 'error' ? (
        <View style={styles.content}>
          <Banner tone="danger" message={board.message} action={{ label: 'Try again', onPress: board.retry }} />
        </View>
      ) : (
        <FlatList
          data={board.board.rows}
          keyExtractor={(row) => row.profileId}
          renderItem={renderRow}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.muted} />}
          ListEmptyComponent={
            <EmptyState icon="trophy.fill" message="No scores yet" action={{ label: 'Play now', onPress: () => router.replace('/games') }} />
          }
          testID="leaderboard-list"
        />
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { backgroundColor: colors.night, paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.md },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
  chips: { gap: space.sm },
  content: { padding: space.lg, gap: space.sm },
}));
