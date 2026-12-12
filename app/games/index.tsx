// G1: Futty Games (image 21), from Home's last section and Account. A night
// hero (Futty Redesign 2) with your streak and when the day resets, then today's games with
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
import { FootballerFlag } from '@/components/games/footballer-flag';
import { GameCard } from '@/components/games/game-card';
import { GameHero, HeroTitle, StreakPill } from '@/components/games/game-hero';
import { GamesHeader } from '@/components/games/games-header';
import { LeaderboardCard, type LeaderboardCardHandle } from '@/components/games/leaderboard-card';
import { Banner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, space } from '@/constants/futty-theme';
import { useAdsLive } from '@/lib/ads';
import { normalizeFlagCode } from '@/lib/flags';
import { GAME_ROUTES, gameTitle, premiumPlusLine, resetsText, type YesterdayAnswer } from '@/lib/games';
import { t, useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { useGamesHub } from '@/lib/use-games';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';

function back() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

function yesterdayHow(row: YesterdayAnswer): string {
  return row.yourStatus === 'won' ? t('games.gotIt') : row.yourStatus === 'lost' ? t('games.hub.missed') : t('games.hub.notPlayed');
}

function yesterdayTone(row: YesterdayAnswer): StatusTone {
  return row.yourStatus === 'won' ? 'positive' : row.yourStatus === 'lost' ? 'danger' : 'neutral';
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
  const { t } = useTranslation();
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
  useReloadOnReconnect(
    () => {
      reload();
      leaderboard.current?.reload();
    },
    { failed: hub.status === 'error' },
  );

  const today = hub.status === 'ready' ? hub.today : null;
  const games = today ? today.games.filter((g) => g.available && GAME_ROUTES[g.id]) : [];
  const yesterday = hub.status === 'ready' ? hub.yesterday.filter((y) => GAME_ROUTES[y.gameId]) : [];
  const resets = today ? resetsText(today.resetsAt) : null;

  return (
    <View style={styles.screen} testID="games-screen">
      <Stack.Screen options={{ headerShown: false, title: t('games.title') }} />
      <GamesHeader onBack={back} backTestID="games-back" />

      <ScrollView
        style={styles.body}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.muted} />}
        testID="games-scroll"
      >
        <GameHero
          testID="games-hero"
          pills={
            <>
              <StreakPill streak={today ? today.streak : null} testID="games-streak" />
              {resets ? <StatusPill tone="onNight" icon="clock.fill" label={resets} testID="games-resets" /> : null}
            </>
          }
        >
          <HeroTitle header testID="games-title">{t('games.title')}</HeroTitle>
        </GameHero>

        {hub.status === 'loading' ? (
          <View style={styles.list} testID="games-skeleton">
            <SkeletonBlock width="100%" height={space.xxl * 3} />
            <SkeletonBlock width="100%" height={space.xxl * 3} />
          </View>
        ) : hub.status === 'error' ? (
          <Banner tone="danger" message={hub.message} action={{ label: t('ui.tryAgain'), onPress: reload }} />
        ) : games.length === 0 ? (
          <EmptyState icon="soccerball" message={t('games.hub.noGames')} action={{ label: t('ui.tryAgain'), onPress: reload }} />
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
            <SectionHeader title={t('games.hub.yesterday')} />
            {yesterday.map((row) => (
              <ListRow
                key={row.gameId}
                variant="pill"
                testID="games-yesterday-row"
                leading={
                  normalizeFlagCode(row.answer.countryCode)
                    ? { circle: <FootballerFlag footballer={row.answer} size={controlSize.circle.md} /> }
                    : undefined
                }
                title={row.answer.name}
                subtitle={gameTitle({ id: row.gameId, title: row.title })}
                trailing={
                  <View>
                    <StatusPill label={yesterdayHow(row)} tone={yesterdayTone(row)} />
                  </View>
                }
              />
            ))}
          </View>
        ) : null}

        {/* G4b (image 21): Premium Plus, for everyone who isn't on it, while ads are live. */}
        {today && !today.unlimitedLives && adsLive ? (
          <Pressable
            onPress={() => router.push({ pathname: '/premium-plan', params: { plan: 'personal' } })}
            accessibilityRole="link"
            accessibilityLabel={premiumPlusLine()}
            testID="games-premium-plus"
            style={styles.premium}
          >
            <Text variant="callout" tone="inkMuted">
              {premiumPlusLine()}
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
  body: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.xl },
  list: { gap: space.md },
  section: { gap: space.sm },
  premium: { minHeight: MIN_TOUCH, justifyContent: 'center', alignItems: 'center' },
}));
