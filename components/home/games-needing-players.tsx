// Home's "Games needing players" (Futty Redesign 2, 04 Home): a horizontal row of open games
// that still have spots, from Find a match's data (S6: find_matches, priced by
// the server exactly as B4 prices them). A card opens the same screen Find a
// match opens. Hidden when no game needs players.
import { router } from 'expo-router';
import { FlatList, View } from 'react-native';

import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { InlineError } from '@/components/home/inline-error';
import { useReloadOn, useReloadOnRefocus } from '@/components/home/refresh';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';
import { TintCircle } from '@/components/home/tint-circle';
import { Card } from '@/components/ui/card';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { useLoad } from '@/lib/booking-search';
import { cardHref, cityLabel, emptyFilters, fetchMatches, type MatchCard, priceText } from '@/lib/find-match';
import { formatMatchWhen } from '@/lib/match/format';
import { tCount } from '@/lib/i18n/format';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

/** How many games the row holds; the rest are in Find a match. */
export const GAMES_SHOWN = 10;

/** Players games with a spot left, soonest first. */
export function gamesNeedingPlayers(cards: MatchCard[]): MatchCard[] {
  return cards
    .filter((c) => c.kind === 'players' && c.players_in !== null && c.capacity !== null && c.players_in < c.capacity)
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))
    .slice(0, GAMES_SHOWN);
}

/** "1 spot", "2 spots": the places still free. */
export function spotsLeftText(card: Pick<MatchCard, 'players_in' | 'capacity'>): string {
  const left = (card.capacity ?? 0) - (card.players_in ?? 0);
  return tCount('home.needPlayers.spots', left);
}

const openFindMatch = () => router.push({ pathname: '/squads', params: { view: 'players' } });
const loadGames = () => fetchMatches(emptyFilters());

/** A dot per place, filled for the players in. The words say the same. */
function SpotDots({ playersIn, capacity }: { playersIn: number; capacity: number }) {
  const styles = useStyles();
  return (
    <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: capacity }, (_, i) => (
        <View
          key={i}
          testID={i < playersIn ? 'spot-in' : 'spot-free'}
          style={[styles.dot, i < playersIn && styles.dotIn]}
        />
      ))}
    </View>
  );
}

function GameCard({ card }: { card: MatchCard }) {
  const styles = useStyles();
  const when = formatMatchWhen(card.scheduled_at);
  const facts = [gameFormatLabel(card.format), card.venue_city && cityLabel(card.venue_city)].filter((f): f is string => Boolean(f));
  const price = priceText(card.priceCents);
  const spots = spotsLeftText(card);
  return (
    <Card
      testID={`home-game-${card.post_id}`}
      feature="matches"
      style={styles.card}
      onPress={() => router.push(cardHref(card))}
      accessibilityLabel={[card.venue_name, when, ...facts, spots, price].filter(Boolean).join(', ')}
    >
      <View style={styles.top}>
        <TintCircle icon="soccerball" tone="night" />
        <View style={styles.grow}>
          <Text variant="headline" numberOfLines={1}>
            {card.venue_name}
          </Text>
          <Text variant="callout" tone="inkMuted" tabular numberOfLines={1}>
            {when}
          </Text>
        </View>
      </View>
      <FactRow>
        {facts.map((fact) => (
          <FactPill key={fact} label={fact} wrap />
        ))}
      </FactRow>
      <SpotDots playersIn={card.players_in ?? 0} capacity={card.capacity ?? 0} />
      <View style={styles.footer}>
        <Text variant="callout" tabular>
          {spots}
        </Text>
        {price ? (
          <View style={styles.price}>
            <Text variant="callout" tabular numberOfLines={1} style={styles.priceText}>
              {price}
            </Text>
          </View>
        ) : null}
      </View>
    </Card>
  );
}

export function GamesNeedingPlayers({ refreshSignal }: { refreshSignal: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const games = useLoad('home-games', loadGames);

  useReloadOnRefocus(games.reload);
  useReloadOn(refreshSignal, games.reload);
  useReloadOnReconnect(games.reload, { failed: games.state.status === 'error' });

  if (games.state.status === 'loading') {
    return (
      <View testID="home-games-skeleton" style={styles.section}>
        <SkeletonBlock width="60%" height={space.xl} />
        <SkeletonBlock width="100%" height={space.xxl * 3} />
      </View>
    );
  }
  if (games.state.status === 'error') {
    return (
      <View style={styles.section}>
        <SectionHeader title={t('home.needPlayers.title')} />
        <InlineError message={t('home.needPlayers.loadError')} onRetry={games.reload} />
      </View>
    );
  }
  const shown = gamesNeedingPlayers(games.state.data);
  if (shown.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader
        title={t('home.needPlayers.title')}
        feature="matches"
        icon="person.2.fill"
        action={{ label: t('home.seeAll'), onPress: openFindMatch }}
      />
      <FlatList
        testID="home-games-row"
        horizontal
        data={shown}
        keyExtractor={(card) => card.post_id}
        renderItem={({ item }) => <GameCard card={item} />}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        style={styles.list}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.md },
  // Bleeds to the screen edge so the next card peeks in (image 01).
  list: { marginHorizontal: -space.lg },
  row: { paddingHorizontal: space.lg, gap: space.md },
  card: { width: space.xxl * 8, gap: space.md },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
  dots: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  dot: { width: space.md, height: space.md, borderRadius: radius.pill, backgroundColor: colors.border },
  dotIn: { backgroundColor: colors.green },
  // The price drops to its own line when the two don't fit.
  footer: {
    marginTop: 'auto',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  price: {
    maxWidth: '100%',
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.selectedFill,
  },
  priceText: { color: colors.onSelected },
}));
