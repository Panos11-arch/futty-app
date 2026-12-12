// The venue page's Home tab (S5): the venue on a map and today's weather
// there (S17), then opening hours, offers, top players and recent results,
// each hidden when empty (spec 15 section 0.6). R5b (Futty Redesign 2):
// each section a white card; the hours as rows with a clock circle in front;
// top players with their circle and the rating as a small pill; the score
// as a pill between the two sides. R7b: "Your credit here" for a signed-in
// player while Add credit is on (never at the demo venue), first.
// N3b: the venue's public reviews after the recent results, with "See all".
import { Image } from 'expo-image';
import { Pressable, View } from 'react-native';

import { Avatar, Banner, Button, EmptyState, SkeletonBlock, Text } from '@/components/ui';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { FactPill, IconCircle, SectionCard } from '@/components/venue/venue-parts';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import type { LoadState } from '@/lib/booking-search';
import { VenueMiniMap } from '@/components/venue/venue-mini-map';
import { WeatherStrip } from '@/components/venue/weather-strip';
import type { ReviewReport } from '@/components/venue/review-item';
import { VenueReviewsSection } from '@/components/venue/venue-reviews-section';
import type { VenueReviewsPage } from '@/lib/venue-reviews';
import type { Coordinates } from '@/lib/venue-location';
import type { GameWeather } from '@/lib/weather';
import { formatScore } from '@/lib/match/score-format';
import { formatEuros } from '@/lib/money/format';
import type { VenueHighlights, VenueResult } from '@/lib/venue-highlights';
import { offerWhen, openingHours, type VenuePageData } from '@/lib/venue-page';

export type VenueHomeProps = {
  highlights: LoadState<VenueHighlights>;
  onRetry: () => void;
  onPlayer: (profileId: string) => void;
  onTeam: (teamId: string) => void;
  /** S17: the venue's coordinates; no map without them. */
  coordinates?: Coordinates | null;
  /** S17: the weather at the venue this hour (venue-weather). */
  weather?: { weather: GameWeather | null; loading: boolean };
  /** S17: a tap on the map: Directions. */
  onMap?: () => void;
  /** R7b: the player's credit here (the server's), and Add credit where the
   *  venue sells it; no row when absent (signed out, off, the demo venue). */
  credit?: { availableCents: number; canAdd: boolean; onAdd: () => void } | null;
  /** N3b: the venue's newest reviews (venue_reviews); no section without it. */
  reviews?: { state: LoadState<VenueReviewsPage>; onRetry: () => void; onReport?: ReviewReport };
};

export function VenueHomeTab({
  data,
  photoUrls,
  home,
  onBookTab,
}: {
  data: VenuePageData;
  photoUrls: Record<string, string>;
  home: VenueHomeProps;
  onBookTab: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const hours = openingHours(data.hours);
  const closed = t('venuePage.closed');
  const { highlights } = home;
  const h = highlights.status === 'ready' ? highlights.data : null;
  const at = home.coordinates ?? null;
  const status = home.weather?.weather?.window.status;
  // The weather shows when it's loading or there's something to show (WeatherStrip).
  const weatherShown =
    home.weather?.loading === true || (status !== undefined && status !== 'unavailable' && status !== 'past');
  const credit = home.credit ?? null;
  const reviews = home.reviews ?? null;
  const noReviews = !reviews || (reviews.state.status === 'ready' && reviews.state.data.reviews.length === 0);
  const empty =
    !credit &&
    noReviews &&
    !at &&
    !weatherShown &&
    hours.length === 0 && data.offers.length === 0 && h !== null && h.topPlayers.length === 0 && h.results.length === 0;

  if (empty) {
    return <EmptyState icon="building.2.fill" message={t('venuePage.home.empty')} action={{ label: t('venuePage.home.bookTime'), onPress: onBookTab }} />;
  }

  return (
    <View style={styles.tab}>
      {credit ? (
        <SectionCard title={t('venuePage.home.credit')} testID="venue-credit">
          <View style={styles.creditRow}>
            <View
              style={styles.creditInfo}
              accessible
              // Bug hunt 1a, bug 31: the amount as shown («0,00 €»), which the
              // screen reader reads as money; spoken words said «0 λεπτά».
              accessibilityLabel={t('venuePage.home.creditLabel', { amount: formatEuros(credit.availableCents) })}>
              <IconCircle icon="creditcard.fill" />
              <Text variant="headline" tabular testID="venue-credit-amount">
                {formatEuros(credit.availableCents)}
              </Text>
            </View>
            {credit.canAdd ? (
              <Button testID="venue-credit-add" label={t('venuePage.home.addCredit')} variant="secondary" size="sm" onPress={credit.onAdd} />
            ) : null}
          </View>
        </SectionCard>
      ) : null}
      {at ? (
        <View style={styles.mapCard}>
          <VenueMiniMap name={data.venue.name} at={at} onPress={() => home.onMap?.()} />
        </View>
      ) : null}
      {home.weather ? <WeatherStrip weather={home.weather.weather} loading={home.weather.loading} title={t('venuePage.home.weather')} /> : null}

      {hours.length > 0 ? (
        <SectionCard title={t('venueToday.dashboard.setup.hours')} testID="venue-hours">
          <View style={styles.hoursRow}>
            <IconCircle icon="clock.fill" />
            <View style={styles.flex}>
              {hours.map((row) => (
                <View key={row.day} style={styles.hour} accessible accessibilityLabel={t('venuePage.home.hoursLabel', { day: row.day, hours: row.hours })}>
                  <Text variant="body" style={styles.flex}>
                    {row.day}
                  </Text>
                  <Text variant="body" tabular tone={row.hours === closed ? 'inkMuted' : 'ink'}>
                    {row.hours}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </SectionCard>
      ) : null}

      {data.offers.length > 0 ? (
        <SectionCard title={t('venuePage.home.afterGame')}>
          {data.offers.map((o) => (
            <Offer key={o.id} offer={o} photoUrl={o.photo_path ? photoUrls[o.photo_path] : undefined} />
          ))}
        </SectionCard>
      ) : null}

      {highlights.status === 'loading' ? (
        <View testID="venue-highlights-loading" style={styles.section}>
          <SkeletonBlock width="100%" height={space.xxl * 3} />
        </View>
      ) : null}
      {highlights.status === 'error' ? (
        <View testID="venue-highlights-error">
          <Banner tone="danger" message={highlights.message} action={{ label: t('ui.tryAgain'), onPress: home.onRetry }} />
        </View>
      ) : null}

      {h && h.topPlayers.length > 0 ? (
        <SectionCard title={t('venuePage.home.topPlayers')}>
          {h.topPlayers.map((p) => (
            <Pressable
              key={p.profileId}
              testID={`venue-top-player-${p.profileId}`}
              accessibilityRole="button"
              accessibilityLabel={t('venuePage.home.playerLabel', { name: p.name, rating: p.rating })}
              onPress={() => home.onPlayer(p.profileId)}
              style={({ pressed }) => [styles.pillRow, pressed && styles.pressed]}>
              <Avatar name={p.name} kit={p.kit} size={controlSize.circle.md} />
              <Text variant="body" style={styles.flex}>
                {p.name}
              </Text>
              <FactPill label={String(p.rating)} />
            </Pressable>
          ))}
        </SectionCard>
      ) : null}

      {h && h.results.length > 0 ? (
        <SectionCard title={t('venuePage.home.recentResults')}>
          {h.results.map((r) => (
            <ResultRow key={r.matchId} result={r} onTeam={home.onTeam} />
          ))}
        </SectionCard>
      ) : null}

      {reviews ? (
        <VenueReviewsSection venueId={data.venue.id} state={reviews.state} onRetry={reviews.onRetry} onReport={reviews.onReport} />
      ) : null}
    </View>
  );
}

function ResultRow({ result, onTeam }: { result: VenueResult; onTeam: (teamId: string) => void }) {
  const styles = useStyles();
  const [a, b] = result.sides;
  const side = (s: VenueResult['sides'][number], align: 'left' | 'right', key: 'a' | 'b') => {
    const label = (
      <Text variant="body" style={{ textAlign: align }}>
        {s.label}
      </Text>
    );
    return s.teamId ? (
      <Pressable
        testID={`venue-result-team-${result.matchId}-${key}`}
        accessibilityRole="button"
        accessibilityLabel={s.label}
        onPress={() => onTeam(s.teamId!)}
        style={styles.team}>
        {label}
      </Pressable>
    ) : (
      <View style={styles.team}>{label}</View>
    );
  };
  return (
    <View testID={`venue-result-${result.matchId}`} style={styles.result}>
      <Text variant="caption" tone="inkMuted">
        {result.day}
      </Text>
      <View style={styles.resultLine}>
        {side(a, 'right', 'a')}
        <View style={styles.score}>
          <Text variant="headline" tone="onNight" tabular>
            {formatScore(a.score, b.score)}
          </Text>
        </View>
        {side(b, 'left', 'b')}
      </View>
    </View>
  );
}

function Offer({ offer, photoUrl }: { offer: VenuePageData['offers'][number]; photoUrl?: string }) {
  const styles = useStyles();
  const price = offer.offer_price_cents ?? offer.price_cents;
  const when = offerWhen(offer);
  return (
    <View testID={`venue-offer-${offer.id}`} style={styles.offer}>
      {photoUrl ? (
        <Image source={{ uri: photoUrl }} contentFit="cover" accessibilityLabel={offer.name} style={styles.offerPhoto} />
      ) : null}
      <View style={styles.offerBody}>
        <View style={styles.offerTitle}>
          <Text variant="headline" style={styles.flex}>
            {offer.name}
          </Text>
          {price !== null ? (
            <Text variant="body" tabular>
              {formatEuros(price)}
            </Text>
          ) : null}
        </View>
        {offer.offer_text ? <Text variant="callout">{offer.offer_text}</Text> : null}
        {when ? (
          <Text variant="caption" tone="inkMuted">
            {when}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  tab: { gap: space.lg },
  section: { gap: space.md },
  mapCard: { borderRadius: radius.card, overflow: 'hidden' },
  creditRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  creditInfo: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  hoursRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  hour: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, minHeight: controlSize.chip },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH,
    padding: space.xs,
    borderRadius: radius.pill,
  },
  pressed: { backgroundColor: colors.fill },
  result: { gap: space.xs },
  resultLine: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  score: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
  },
  team: { flex: 1, minHeight: MIN_TOUCH, justifyContent: 'center' },
  offer: { borderRadius: radius.card, backgroundColor: colors.fill, overflow: 'hidden' },
  offerPhoto: { width: '100%', aspectRatio: 16 / 9 },
  offerBody: { padding: space.lg, gap: space.xs },
  offerTitle: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  flex: { flex: 1 },
}));
