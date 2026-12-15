import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BookingResultForm } from '@/components/booking-result-form';
import { factsOf } from '@/components/match/competition-row';
import { ProfileHistoryList } from '@/components/match/profile-history-list';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { dateKeyAndTimeToDate } from '@/lib/days';
import { cyprusWallTime } from '@/lib/calendar/cyprus-time';
import { formatMatchWhen } from '@/lib/match/format';
import { useMatchLinks } from '@/lib/match/use-match-result';
import { useMyUnscoredBookings } from '@/lib/use-my-bookings';
import { useVenues } from '@/lib/use-venues';

/** A booking with a match (Futty Redesign 2, R4b): a pill row with the pitch
 *  circle, the venue, the date as a grey pill and a circle chevron. */
function MatchLinkRow({ venue, when, onPress }: { venue: string; when: string; onPress: () => void }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      testID="previous-games-row"
      accessibilityRole="button"
      accessibilityLabel={venue}
      accessibilityHint={t('match.previous.rowHint')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.circle}>
        <IconSymbol name="sportscourt.fill" size={ICON.small} color={colors.ink} />
      </View>
      <View style={styles.texts}>
        <Text variant="headline">{venue}</Text>
        <View style={styles.facts}>
          {factsOf(when).map((fact) => (
            <StatusPill key={fact} label={fact} size="sm" testID="previous-games-when" />
          ))}
        </View>
        <Text variant="caption" tone="inkMuted">
          {t('match.previous.rowLine')}
        </Text>
      </View>
      <View style={styles.chevron}>
        <IconSymbol name="chevron.right" size={ICON.small} color={colors.ink} />
      </View>
    </Pressable>
  );
}

/** Every plain booking (no opponent team) you've made that's ended with no
 *  result logged yet. No scrolling of its own: the screen below (the
 *  overflow behind Home's "View all" link) and Play's Matches segment
 *  (app/(tabs)/play.tsx) each wrap it. */
export function PreviousGamesList() {
  const { t } = useTranslation();
  const styles = useStyles();
  const unscoredBookings = useMyUnscoredBookings();
  const venuesState = useVenues();
  const matchLinks = useMatchLinks({
    bookingIds: unscoredBookings.status === 'ready' ? unscoredBookings.bookings.map((b) => b.id) : [],
  });

  useFocusEffect(
    useCallback(() => {
      unscoredBookings.reload();
      matchLinks.reload();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  function venueNameFor(venueId: string) {
    return venuesState.status === 'ready'
      ? (venuesState.venues.find((v) => v.id === venueId)?.name ?? t('match.previous.bookedVenue'))
      : t('match.previous.bookedVenue');
  }

  // A booking with a match (made since A2) is scored in the match screen,
  // never with the old form; wait until we know which ones have one.
  const sorted =
    unscoredBookings.status === 'ready' && matchLinks.status === 'ready'
      ? [...unscoredBookings.bookings].sort(
          (a, b) =>
            dateKeyAndTimeToDate(b.booking_day, b.start_time).getTime() -
            dateKeyAndTimeToDate(a.booking_day, a.start_time).getTime()
        )
      : [];

  return (
    <View style={styles.list}>
      {unscoredBookings.status === 'loading' || matchLinks.status === 'loading' ? (
        <Card testID="previous-games-skeleton">
          <SkeletonText lines={3} />
        </Card>
      ) : null}
      {unscoredBookings.status === 'error' ? (
        <Banner
          tone="danger"
          message={t('match.previous.loadError')}
          action={{ label: t('ui.tryAgain'), onPress: unscoredBookings.reload }}
        />
      ) : null}
      {matchLinks.status === 'error' ? (
        <Banner
          tone="danger"
          message={t('match.previous.linksError')}
          action={{ label: t('ui.tryAgain'), onPress: matchLinks.reload }}
        />
      ) : null}
      {unscoredBookings.status === 'ready' && matchLinks.status === 'ready' && sorted.length === 0 ? (
        <EmptyState icon="checkmark.circle.fill" message={t('match.previous.empty')} />
      ) : null}
      {sorted.map((booking) => {
        const matchId = matchLinks.links.byBookingId.get(booking.id);
        return matchId ? (
          <MatchLinkRow
            key={booking.id}
            venue={venueNameFor(booking.venue_id)}
            when={formatMatchWhen(cyprusWallTime(booking.booking_day, booking.start_time.slice(0, 5)).toISOString())}
            onPress={() => router.push({ pathname: '/match/[id]', params: { id: matchId } })}
          />
        ) : (
          <Card key={booking.id}>
            <BookingResultForm
              booking={booking}
              venueName={venueNameFor(booking.venue_id)}
              onSubmitted={unscoredBookings.reload}
            />
          </Card>
        );
      })}
    </View>
  );
}

/** The overflow behind the home screen's "View all" link, not just the
 *  couple shown inline there. */
/** Previous games (Home's "View all": the games still to log), or with
 *  view=all the player's whole history (Profile's "All games", bug hunt 15
 *  Dec, bug 10). One route, so both keep the branded header. */
export default function PreviousGamesScreen() {
  const { view } = useLocalSearchParams<{ view?: string }>();
  return view === 'all' ? <ProfileHistoryList /> : <ToLogScreen />;
}

function ToLogScreen() {
  const styles = useStyles();
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <PreviousGamesList />
      </ScrollView>
    </SafeAreaView>
  );
}

const CHEVRON = space.xxl + space.xs;

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, paddingBottom: space.xxl * 3 },
  list: { gap: space.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH,
    padding: space.sm,
    paddingRight: space.md,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.7 },
  circle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texts: { flex: 1, gap: space.xs },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  chevron: { width: CHEVRON, height: CHEVRON, borderRadius: radius.pill, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
}));
