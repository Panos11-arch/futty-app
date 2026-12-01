// My Bookings: each upcoming booking opens its detail (app/booking/[id].tsx).
// The list and the ?booking= link are components/booking/my-bookings-view.tsx.
// S24: pull to refresh, and Book a pitch when there's nothing booked.
import { router, useLocalSearchParams } from 'expo-router';
import { RefreshControl, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MyBookingsView } from '@/components/booking/my-bookings-view';
import { space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { linkedBookingId, openBookingDetail } from '@/lib/booking-navigation';
import { useMyBookings } from '@/lib/use-my-bookings';
import { useVenues } from '@/lib/use-venues';

export default function MyBookingsScreen() {
  // "Open in Futty" from a calendar event (lib/calendar, BOOKING_LINK_PATH).
  const styles = useStyles();
  const { colors } = useTheme();
  const { booking } = useLocalSearchParams<{ booking?: string }>();
  const bookings = useMyBookings();
  const venuesState = useVenues();
  const venues = venuesState.status === 'ready' ? venuesState.venues : [];

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      <ScrollView
        testID="my-bookings-scroll"
        contentContainerStyle={styles.content}
        refreshControl={
          // Each reload shows the list's own skeleton, so the spinner only marks the pull.
          <RefreshControl refreshing={false} onRefresh={() => void bookings.reload()} tintColor={colors.muted} />
        }>
        <MyBookingsView
          bookings={bookings}
          venues={venues}
          linkedBooking={linkedBookingId(booking)}
          onOpen={(id) => openBookingDetail(id, router)}
          onBook={() => router.push('/book')}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, paddingBottom: space.xxl },
}));
