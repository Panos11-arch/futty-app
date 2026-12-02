// G1: Futty Games (image 21), from Home's last section and Account. A dark
// header with your streak and when the day resets, then today's games with
// your lives and Play, Continue or Done, then yesterday's answers. Every
// fact comes from the server (games_today, games_yesterday), on Cyprus days.
// The Watch card is G4's (extra lives). G5: "Today's leaderboard" after the
// games (image 21), and Watch instead of Done on a held game. Futty Games
// v2 (decided by Panos, 30 November 2026): the Grid for two after the daily
// games ("Play a friend", "Play the bot"); not a daily game.
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProfileSheetHost } from '@/components/friends/profile-sheet';
import { AdBanner } from '@/components/ads/ad-banner';
import { DuoCard } from '@/components/games/duo-card';
import { GameCard } from '@/components/games/game-card';
import { LeaderboardCard, type LeaderboardCardHandle } from '@/components/games/leaderboard-card';
import { Banner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { useAdsLive } from '@/lib/ads';
import { GAME_ROUTES, PREMIUM_PLUS_LINE, resetsText, streakText, type YesterdayAnswer } from '@/lib/games';
import { makeStyles, useTheme } from '@/lib/theme';
import { useGamesHub } from '@/lib/use-games';

function back() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

function yesterdayLine(row: YesterdayAnswer): string {
  const how = row.yourStatus === 'won' ? 'Got it' : row.yourStatus === 'lost' ? 'Missed' : 'Not played';
  return `${row.title} · ${how}`;
}

export default function FuttyGamesScreen() {
  return (
    <ProfileSheetHost>
      <FuttyGamesScreenContent />
    </ProfileSheetHost>
  );
}

/** S22: the screen inside its profile sheet host. */
function FuttyGamesScreenContent() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const hub = useGamesHub();
  // Watch and Premium Plus only while ads are live (app_rules.ads_live).
  const adsLive = useAdsLive();
  const [refreshing, setRefreshing] = useState(false);
  const { reload } = hub;
  const leaderboard = useRef<LeaderboardCardHandle>(null);

  // Back from a game: show its new status. Not on the first focus (it loads on mount).
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current) {
        reload();
        leaderboard.current?.reload();
      }
      seen.current = true;
    }, [reload]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    leaderboard.current?.reload();
    await reload();
    setRefreshing(false);
  }, [reload]);

  const today = hub.status === 'ready' ? hub.today : null;
  const games = today ? today.games.filter((g) => g.available && GAME_ROUTES[g.id]) : [];
  const yesterday = hub.status === 'ready' ? hub.yesterday.filter((y) => GAME_ROUTES[y.gameId]) : [];
  const resets = today ? resetsText(today.resetsAt) : null;

  return (
    <View style={styles.screen} testID="games-screen">
      <Stack.Screen options={{ headerShown: false, title: 'Futty Games' }} />
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <View style={styles.headerRow}>
          <Pressable
            onPress={back}
            accessibilityRole="button"
            accessibilityLabel="Back"
            testID="games-back"
            style={styles.back}
          >
            <IconSymbol name="chevron.left" size={space.lg} color={colors.onNight} />
            <Text variant="body" tone="onNight">
              Back
            </Text>
          </Pressable>
          {today ? (
            <View style={styles.streak} accessible accessibilityLabel={streakText(today.streak)} testID="games-streak">
              <IconSymbol name="flame.fill" size={space.lg} color={colors.green} />
              <Text variant="callout" tone="onNightMuted" tabular>
                {streakText(today.streak)}
              </Text>
            </View>
          ) : null}
        </View>
        <Text variant="display" tone="onNight" accessibilityRole="header">
          Futty Games
        </Text>
        {resets ? (
          <Text variant="callout" tone="onNightMuted" tabular testID="games-resets">
            {resets}
          </Text>
        ) : null}
      </View>

      <ScrollView
        style={styles.body}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.muted} />}
        testID="games-scroll"
      >
        {hub.status === 'loading' ? (
          <View style={styles.list} testID="games-skeleton">
            <SkeletonBlock width="100%" height={space.xxl * 3} />
            <SkeletonBlock width="100%" height={space.xxl * 3} />
          </View>
        ) : hub.status === 'error' ? (
          <Banner tone="danger" message={hub.message} action={{ label: 'Try again', onPress: reload }} />
        ) : games.length === 0 ? (
          <EmptyState icon="soccerball" message="No games today" action={{ label: 'Try again', onPress: reload }} />
        ) : (
          <View style={styles.list}>
            {games.map((game) => (
              <GameCard
                key={game.id}
                game={game}
                livesPerDay={today!.livesPerDay}
                adsLive={adsLive}
                onOpen={() => router.push(GAME_ROUTES[game.id])}
              />
            ))}
          </View>
        )}

        {/* Futty Games v2: the Grid for two, once there are footballers to play with. */}
        {games.length > 0 ? <DuoCard testID="games-duo" /> : null}

        {/* G5 (image 21): today's leaderboard, once there are games. */}
        {games.length > 0 ? <LeaderboardCard ref={leaderboard} /> : null}

        {yesterday.length > 0 ? (
          <View style={styles.section} testID="games-yesterday">
            <SectionHeader title="Yesterday's answers" />
            {yesterday.map((row) => (
              <ListRow
                key={row.gameId}
                testID="games-yesterday-row"
                leading={{ icon: 'person.fill' }}
                title={row.answer.name}
                subtitle={yesterdayLine(row)}
                accessibilityLabel={`${row.answer.name}, ${yesterdayLine(row)}`}
              />
            ))}
          </View>
        ) : null}

        {/* G4b (image 21): Premium Plus, for everyone who isn't on it, while ads are live. */}
        {today && !today.unlimitedLives && adsLive ? (
          <Pressable
            onPress={() => router.push({ pathname: '/premium-plan', params: { plan: 'personal' } })}
            accessibilityRole="link"
            accessibilityLabel={PREMIUM_PLUS_LINE}
            testID="games-premium-plus"
            style={styles.premium}
          >
            <Text variant="callout" tone="inkMuted">
              {PREMIUM_PLUS_LINE}
            </Text>
          </Pressable>
        ) : null}

        {/* G4a: the banner ad (none on Premium Plus). */}
        <AdBanner testID="games-ad" />
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: {
    backgroundColor: colors.night,
    paddingHorizontal: space.lg,
    paddingBottom: space.xl,
    gap: space.sm,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
  streak: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  body: { flex: 1 },
  content: { padding: space.lg, gap: space.xl },
  list: { gap: space.md },
  section: { gap: space.sm },
  premium: { minHeight: MIN_TOUCH, justifyContent: 'center', alignItems: 'center' },
}));
