// G5: the full Futty Games leaderboard (from the hub's "Today's leaderboard"
// and a friend's "beat your score" notification). All games or one game,
// Today or This week, and who it ranks: Friends, one of your teams, your
// city or Futty. Ties share a place; the server scores, ranks and names.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GameHero, HeroTitle } from '@/components/games/game-hero';
import { GamesHeader } from '@/components/games/games-header';
import { LeaderboardRowView } from '@/components/games/leaderboard-row';
import { ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import { ScopePicker } from '@/components/games/scope-sheet';
import { Banner } from '@/components/ui/banner';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { controlSize, space } from '@/constants/futty-theme';
import { GAME_ROUTES, gameTitle } from '@/lib/games';
import {
  ALL_GAMES,
  type LeaderboardPeriod,
  type LeaderboardRow,
  type LeaderboardScope,
  periodLabel,
  scopeFromParams,
} from '@/lib/games-leaderboard';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { useGamesHub } from '@/lib/use-games';
import { useGamesLeaderboard, useLeaderboardScopes } from '@/lib/use-games-leaderboard';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';

type Params = { game?: string; period?: string; scope?: string; team?: string };

function back() {
  if (router.canGoBack()) router.back();
  else router.replace('/games');
}

/** N4b-5d: built when the screen renders, in the language shown then. */
function periods(): { value: LeaderboardPeriod; label: string; testID: string }[] {
  return [
    { value: 'day', label: periodLabel('day'), testID: 'leaderboard-period-day' },
    { value: 'week', label: periodLabel('week'), testID: 'leaderboard-period-week' },
  ];
}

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
  const { t } = useTranslation();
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
  useReloadOnReconnect(board.status === 'error' ? board.retry : board.reload, { failed: board.status === 'error' });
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
      <Stack.Screen options={{ headerShown: false, title: t('games.leaderboard.title') }} />
      <GamesHeader onBack={back} backTestID="leaderboard-back" />
      <View style={styles.heroWrap}>
        <GameHero testID="leaderboard-hero">
          <HeroTitle header testID="leaderboard-title">{t('games.leaderboard.title')}</HeroTitle>
          {/* Its own row: a longer team or city never moves the title. */}
          <View style={styles.scope}>
            <ScopePicker
              options={options ?? fallback}
              value={scope}
              onChange={setScope}
              scopeTestID="leaderboard-scope"
              onDark
            />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip label={t('games.leaderboard.allGames')} selected={gameId === null} onPress={() => pickGame(null)} onDark testID={`leaderboard-game-${ALL_GAMES}`} />
            {games.map((g) => (
              <Chip
                key={g.id}
                label={gameTitle(g)}
                selected={gameId === g.id}
                onPress={() => pickGame(g.id)}
                onDark
                testID={`leaderboard-game-${g.id}`}
              />
            ))}
          </ScrollView>
          <SegmentedControl
            options={periods()}
            value={period}
            onChange={(p) => {
              haptic.tap();
              setPeriod(p);
            }}
            accessibilityLabel={t('games.leaderboard.period')}
            onDark
          />
        </GameHero>
      </View>

      {board.status === 'loading' ? (
        <View style={styles.content} testID="leaderboard-skeleton">
          {[0, 1, 2, 3, 4].map((i) => (
            <SkeletonBlock key={i} width="100%" height={controlSize.circle.md + space.sm} rounded="pill" />
          ))}
        </View>
      ) : board.status === 'error' ? (
        <View style={styles.content}>
          <Banner tone="danger" message={board.message} action={{ label: t('ui.tryAgain'), onPress: board.retry }} />
        </View>
      ) : (
        <FlatList
          data={board.board.rows}
          keyExtractor={(row) => row.profileId}
          renderItem={renderRow}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.muted} />}
          ListEmptyComponent={
            <EmptyState icon="trophy.fill" message={t('games.leaderboard.noScores')} action={{ label: t('games.leaderboard.playNow'), onPress: () => router.replace('/games') }} />
          }
          testID="leaderboard-list"
        />
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  heroWrap: { paddingHorizontal: space.lg },
  scope: { flexDirection: 'row' },
  chips: { gap: space.sm },
  content: { padding: space.lg, gap: space.sm },
}));
