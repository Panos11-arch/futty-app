// Home's "Upcoming matches" (image 01): the player's next bookings, each a
// NextBookingCard (P5; S5A adds its amenity icons and "After-game offers").
// A card opens the booking. Hidden when nothing is booked: Book a pitch is
// right above. Home polish (Panos, 11 December): one booking, with «See
// all» (My bookings) when there are more; the section in pitches (spec 15
// section 0.2.1): a calendar circle on the header and a pitches hairline.
import { router } from 'expo-router';
import { View } from 'react-native';

import { NextBookingCard } from '@/components/booking/next-game-card';
import { InlineError } from '@/components/home/inline-error';
import { useReloadOn, useReloadOnRefocus } from '@/components/home/refresh';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { cityLabel } from '@/lib/find-match';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { useMyBookings } from '@/lib/use-my-bookings';
import { useProfile } from '@/lib/use-profile';
import { useVenues } from '@/lib/use-venues';

/** How many of the next bookings Home shows; the rest are in My bookings. */
export const UPCOMING_SHOWN = 1;

export function UpcomingMatches({ refreshSignal }: { refreshSignal: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const myBookings = useMyBookings();
  const venuesState = useVenues();
  // Community polish: my own avatar in who's in, not a "Y".
  const profile = useProfile();
  const me =
    profile.status === 'ready' && profile.profile
      ? { name: profile.profile.full_name, kit: avatarLook(profile.profile) }
      : null;

  // Home stays mounted behind My bookings: a cancel there must show here.
  useReloadOnRefocus(myBookings.reload);
  useReloadOnReconnect(myBookings.reload, { failed: myBookings.status === 'error' });
  useReloadOn(refreshSignal, () => {
    myBookings.reload();
    venuesState.reload();
  });

  function venueFor(venueId: string) {
    const venue = venuesState.status === 'ready' ? venuesState.venues.find((v) => v.id === venueId) : null;
    // Android retest (14 December): the city in the app's language, as the
    // venue screens show it; a city Futty has no words for shows as sent.
    return venue ? { name: venue.name, city: venue.city ? cityLabel(venue.city) : venue.city } : null;
  }

  if (myBookings.status === 'loading') {
    return (
      <View testID="next-game-skeleton" style={styles.section}>
        <SkeletonText lines={1} variant="headline" />
        <SkeletonBlock width="100%" height={space.xxl * 5} />
      </View>
    );
  }
  if (myBookings.status === 'error') {
    return (
      <View style={styles.section}>
        <SectionHeader title={t('home.upcoming.title')} />
        <InlineError message={t('home.upcoming.loadError')} onRetry={myBookings.reload} />
      </View>
    );
  }
  if (myBookings.bookings.length === 0) return null;

  const shown = myBookings.bookings.slice(0, UPCOMING_SHOWN);
  return (
    <View testID="home-upcoming" style={styles.section}>
      <SectionHeader
        title={t('home.upcoming.title')}
        feature="pitches"
        icon="calendar"
        action={
          myBookings.bookings.length > shown.length
            ? { label: t('home.seeAll'), onPress: () => router.push('/my-bookings') }
            : undefined
        }
      />
      {shown.map((booking) => (
        // No photo block on Home (image 01; Dimitris, 26 November).
        <NextBookingCard
          key={booking.id}
          testID={`home-upcoming-${booking.id}`}
          booking={booking}
          venue={venueFor(booking.venue_id)}
          showPhoto={false}
          me={me}
          feature="pitches"
        />
      ))}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  section: { gap: space.md },
}));
