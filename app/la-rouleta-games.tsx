// P4b: a La Rouleta's page (spec 13 "La Rouleta quick tournaments"; design
// canvas row 2, screen 6). Param: bookingId. One night hero: the venue, the
// day, the start time and the two pitches as translucent pills, and the round
// being played ("Live", "Round 2"). Then each group round with its two games,
// the finals (with "Waiting for scores" until all 6 group games have one),
// and the table with the viewer's team filled.
//
// Everything comes from the server (la_rouleta_games_view); only which round
// is live, and its minute, is worked out here from the server's own times.
// Opened from a La Rouleta game's match page. Coming back to it (after
// logging a score) reloads it; the clock ticks every 30 seconds.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useReloadOnRefocus } from '@/components/home/refresh';
import { FinalsCard, RoundCard } from '@/components/match/la-rouleta/round-card';
import { RouletaTable } from '@/components/match/la-rouleta/rouleta-table';
import { HeroFacts } from '@/components/match/night-header';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { formatKickoff, formatMatchDate } from '@/lib/match/format';
import { liveRound, roundsOf, roundTiming, type LaRouletaGames } from '@/lib/match/la-rouleta-games';
import { useLaRouletaGames } from '@/lib/match/use-la-rouleta-games';
import { makeStyles } from '@/lib/theme';

const TICK_MS = 30_000;

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, []);
  return now;
}

function Hero({ rouleta, live }: { rouleta: LaRouletaGames; live: { round: number } | null }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const facts = [
    formatMatchDate(rouleta.kickoffAt),
    formatKickoff(rouleta.kickoffAt),
    ...rouleta.pitches.map((p) => p.name),
  ].filter((f) => f.trim());
  return (
    <View testID="la-rouleta-hero" style={styles.hero}>
      {live ? (
        <View style={styles.livePills} testID="la-rouleta-live">
          <StatusPill label={t('laRouleta.games.live')} tone="onNight" size="sm" testID="la-rouleta-live-pill" />
          <StatusPill
            label={live.round < 4 ? t('laRouleta.games.round', { number: live.round }) : t('leagues.tournament.final')}
            tone="onNight"
            size="sm"
            testID="la-rouleta-live-round"
          />
        </View>
      ) : null}
      <Text variant="title" tone="onNight" accessibilityRole="header" testID="la-rouleta-title">
        {t('laRouleta.title')}
      </Text>
      {rouleta.venueName ? (
        <Text variant="headline" tone="onNight" testID="la-rouleta-venue">
          {rouleta.venueName}
        </Text>
      ) : null}
      <HeroFacts facts={facts} testID="la-rouleta-facts" />
    </View>
  );
}

function Games({ rouleta, now }: { rouleta: LaRouletaGames; now: number }) {
  const rounds = roundsOf(rouleta.games);
  const live = liveRound(rounds, now);
  return (
    <>
      <Hero rouleta={rouleta} live={live} />
      {rounds.map((r) => {
        const timing = roundTiming(rounds, r.round, now);
        const minute = live?.round === r.round ? live.minute : null;
        return r.round < 4 ? (
          <RoundCard
            key={r.round}
            round={r}
            timing={timing}
            minute={minute}
            pitches={rouleta.pitches}
            myTeamIds={rouleta.myTeamIds}
          />
        ) : (
          <FinalsCard
            key={r.round}
            round={r}
            timing={timing}
            minute={minute}
            waiting={rouleta.waitingForScores}
            pitches={rouleta.pitches}
            myTeamIds={rouleta.myTeamIds}
          />
        );
      })}
      {rouleta.table.length > 0 ? <RouletaTable rows={rouleta.table} myTeamIds={rouleta.myTeamIds} /> : null}
    </>
  );
}

export default function LaRouletaGamesScreen() {
  const { t } = useTranslation();
  const styles = useStyles();
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const id = Array.isArray(bookingId) ? bookingId[0] : bookingId;
  const state = useLaRouletaGames(id);
  const { reload } = state;
  const now = useNow();
  const [refreshing, setRefreshing] = useState(false);
  useReloadOnRefocus(reload);

  const refresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };

  let content: React.ReactNode;
  if (!id || state.status === 'error') {
    content = (
      <Banner
        tone="danger"
        message={t('laRouleta.games.loadError')}
        action={id ? { label: t('leagues.tryAgain'), onPress: reload } : undefined}
      />
    );
  } else if (state.status === 'loading') {
    content = (
      <View testID="la-rouleta-skeleton" style={styles.stack}>
        <SkeletonBlock width="100%" height={140} />
        <SkeletonText lines={3} />
      </View>
    );
  } else if (!state.rouleta) {
    content = (
      <Card>
        <EmptyState icon="sportscourt.fill" message={t('laRouleta.games.loadError')} />
      </Card>
    );
  } else if (state.rouleta.status === 'cancelled') {
    content = (
      <Card testID="la-rouleta-cancelled">
        <EmptyState icon="sportscourt.fill" message={t('laRouleta.games.cancelled')} />
      </Card>
    );
  } else if (state.rouleta.games.length === 0) {
    content = (
      <Card testID="la-rouleta-no-games">
        <EmptyState icon="sportscourt.fill" message={t('laRouleta.games.noGames')} />
      </Card>
    );
  } else {
    content = <Games rouleta={state.rouleta} now={now} />;
  }

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      <Stack.Screen options={{ title: t('laRouleta.title') }} />
      <ScrollView
        testID="la-rouleta-games"
        contentContainerStyle={[styles.content, styles.stack]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        {content}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: { flex: 1, backgroundColor: colors.canvas },
  // The bottom padding keeps the last card clear of the home indicator.
  content: { padding: space.lg, paddingBottom: space.xxl * 2 },
  stack: { gap: space.lg },
  hero: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.lg, gap: space.sm },
  livePills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
}));
