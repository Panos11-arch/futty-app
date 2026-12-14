// My Bookings (P5b): each upcoming booking is a row that opens its detail
// (app/booking/[id].tsx), where the roster, invite, Need players / Need
// opposition and Cancel (with what happens to the money shown first) live.
// "Open in Futty" from a calendar event lands here with ?booking=<id> and
// goes straight to that booking.
//
// S24: an error is one line with Try again (never the server's message);
// empty is one line and Book a pitch.
//
// R5a (Futty Redesign 2): each booking is a card: the venue as the title,
// one fact per grey pill, a coloured status pill and a circle chevron. The
// list holds only confirmed bookings (useMyBookings asks the server for
// status confirmed), so the pill says Confirmed.
import { useEffect, useRef } from 'react';
import { View } from 'react-native';

import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { Button, Card, EmptyState, IconSymbol, SkeletonBlock, StatusPill, Text } from '@/components/ui';
import { ICON } from '@/components/ui/foundation';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { dateKeyToDate, dayLabel } from '@/lib/days';
import { cityLabel } from '@/lib/city-label';
import { useTranslation } from '@/lib/i18n';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import type { useMyBookings } from '@/lib/use-my-bookings';
import type { Venue } from '@/lib/use-venues';

export type MyBookingsViewProps = {
  bookings: ReturnType<typeof useMyBookings>;
  venues: Pick<Venue, 'id' | 'name' | 'city'>[];
  /** The ?booking= id from a calendar link, or null. */
  linkedBooking: string | null;
  onOpen: (bookingId: string) => void;
  /** S24: the empty state's Book a pitch. */
  onBook?: () => void;
};

export function MyBookingsView({ bookings, venues, linkedBooking, onOpen, onBook }: MyBookingsViewProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  useEffect(() => {
    if (linkedBooking) openRef.current(linkedBooking);
  }, [linkedBooking]);

  if (bookings.status === 'loading') {
    return (
      <View style={styles.list}>
        <SkeletonBlock width="100%" height={56} />
        <SkeletonBlock width="100%" height={56} />
      </View>
    );
  }
  if (bookings.status === 'error') {
    return (
      <EmptyState
        icon="exclamationmark.circle.fill"
        message={t('booking.myBookings.loadFailed')}
        action={{ label: t('ui.tryAgain'), onPress: bookings.reload }}
      />
    );
  }
  if (bookings.bookings.length === 0) {
    return (
      <View testID="my-bookings-empty" style={styles.empty}>
        <EmptyState icon="sportscourt.fill" message={t('booking.myBookings.empty')} />
        {onBook ? <Button testID="my-bookings-book" label={t('nav.titles.book')} variant="secondary" onPress={onBook} /> : null}
      </View>
    );
  }

  return (
    <View testID="my-bookings-list" style={styles.list}>
      {bookings.bookings.map((booking) => {
        const venue = venues.find((v) => v.id === booking.venue_id);
        const day = dayLabel(dateKeyToDate(booking.booking_day));
        const time = `${booking.start_time.slice(0, 5)}–${booking.end_time.slice(0, 5)}`;
        return (
          <Card
            key={booking.id}
            testID={`booking-${booking.id}`}
            onPress={() => onOpen(booking.id)}
            accessibilityLabel={t('booking.myBookings.open', { venue: venue?.name ?? t('booking.myBookings.venue'), day, time })}
            style={styles.card}>
            <View style={styles.head}>
              <Text variant="headline" style={styles.grow}>
                {venue?.name ?? t('bookSearch.unknownVenue')}
              </Text>
              <StatusPill status="confirmed" testID={`booking-${booking.id}-status`} />
              <View
                testID={`booking-${booking.id}-chevron`}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={styles.chevron}>
                <IconSymbol name="chevron.right" size={ICON.small} color={colors.ink} />
              </View>
            </View>
            <View testID={`booking-${booking.id}-facts`}>
              <FactRow>
                {venue?.city ? <FactPill label={cityLabel(venue.city)} wrap /> : null}
                <FactPill label={day} />
                <FactPill label={time} />
                <FactPill label={gameFormatLabel(booking.format)} />
              </FactRow>
            </View>
          </Card>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.sm },
  empty: { alignItems: 'center', gap: space.md },
  card: { gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  grow: { flex: 1 },
  chevron: {
    width: controlSize.pill.sm,
    height: controlSize.pill.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
