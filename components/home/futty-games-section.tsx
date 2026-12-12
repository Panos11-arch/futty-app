// Home's last section (spec 15 section 0.6): Futty Games (G1). Your streak
// and today's games with Play or Done; Play opens the game, "See all" the hub
// (image 21). Then the Grid for two, as on the hub (Panos, 1 December).
// Hidden when there's no game today. Home polish (Panos, 11 December; spec
// 15 section 0.2.1): the section in teamOfWeek, a circle on the header and a
// teamOfWeek hairline on its cards. No games or puzzle symbol in
// icon-mapping.ts: lightbulb.fill, the closest.
import { router } from 'expo-router';
import { View } from 'react-native';

import { InlineError } from '@/components/home/inline-error';
import { useReloadOn, useReloadOnRefocus } from '@/components/home/refresh';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';
import { DuoCard } from '@/components/games/duo-card';
import { GameCard } from '@/components/games/game-card';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { space } from '@/constants/futty-theme';
import { GAME_ROUTES, streakText } from '@/lib/games';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { useGamesHub } from '@/lib/use-games';

const openGames = () => router.push('/games');

export function FuttyGamesSection({ refreshSignal }: { refreshSignal: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const hub = useGamesHub();

  useReloadOnRefocus(hub.reload);
  useReloadOn(refreshSignal, hub.reload);
  useReloadOnReconnect(hub.reload, { failed: hub.status === 'error' });

  if (hub.status === 'loading') {
    return (
      <View testID="home-futty-games-skeleton" style={styles.section}>
        <SkeletonBlock width="60%" height={space.xl} />
        <SkeletonBlock width="100%" height={space.xxl * 3} />
      </View>
    );
  }
  if (hub.status === 'error') {
    return (
      <View style={styles.section}>
        <SectionHeader title={t('home.games.title')} />
        <InlineError message={t('home.games.loadError')} onRetry={hub.reload} />
      </View>
    );
  }
  const games = hub.today.games.filter((g) => g.available && GAME_ROUTES[g.id]);
  if (games.length === 0) return null;

  return (
    <View style={styles.section} testID="home-futty-games">
      <SectionHeader
        title={t('home.games.title')}
        feature="teamOfWeek"
        icon="lightbulb.fill"
        action={{ label: t('home.seeAll'), onPress: openGames }}
      />
      {hub.today.streak > 0 ? (
        <StatusPill
          testID="home-futty-games-streak"
          label={streakText(hub.today.streak)}
          tone="warning"
          icon="flame.fill"
        />
      ) : null}
      {games.map((game) => (
        <GameCard
          key={game.id}
          game={game}
          livesPerDay={hub.today.livesPerDay}
          feature="teamOfWeek"
          onOpen={() => router.push(GAME_ROUTES[game.id])}
        />
      ))}
      <DuoCard testID="home-futty-games-duo" feature="teamOfWeek" />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  section: { gap: space.md },
}));
