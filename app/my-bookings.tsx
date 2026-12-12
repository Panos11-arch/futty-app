// My Bookings: each upcoming booking opens its detail (app/booking/[id].tsx).
// The list and the ?booking= link are components/booking/my-bookings-view.tsx.
// S24: pull to refresh, and Book a pitch when there's nothing booked.
// Re-check N2: a booking or share still waiting for payment (my_owed's
// payment_due) sits at the top with its deadline and the time left.
import { router, useLocalSearchParams } from 'expo-router';
import { RefreshControl, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MyBookingsView } from '@/components/booking/my-bookings-view';
import { UnpaidPayments } from '@/components/booking/unpaid-payments';
import { space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { linkedBookingId, openBookingDetail } from '@/lib/booking-navigation';
import { useMyBookings } from '@/lib/use-my-bookings';
import { splitInFlight, useOwed, useReloadOnReturn } from '@/lib/use-owed';
import { useSharesInFlight } from '@/lib/payment-in-flight';
import { useVenues } from '@/lib/use-venues';

export default function MyBookingsScreen() {
  // "Open in Futty" from a calendar event (lib/calendar, BOOKING_LINK_PATH).
  const styles = useStyles();
  const { colors } = useTheme();
  const { booking } = useLocalSearchParams<{ booking?: string }>();
  const bookings = useMyBookings();
  const venuesState = useVenues();
  const venues = venuesState.status === 'ready' ? venuesState.venues : [];
  const owed = useOwed();
  useReloadOnReturn(owed.reload);
  // A payment Stripe already has (its webhook on its way) isn't waiting.
  const inFlight = useSharesInFlight();
  const unpaid = owed.state.status === 'ready' ? splitInFlight(owed.state.data, inFlight).owed.payments : [];

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      <ScrollView
        testID="my-bookings-scroll"
        contentContainerStyle={styles.content}
        refreshControl={
          // Each reload shows the list's own skeleton, so the spinner only marks the pull.
          <RefreshControl
            refreshing={false}
            onRefresh={() => {
              void bookings.reload();
              owed.reload();
            }}
            tintColor={colors.muted}
          />
        }>
        <UnpaidPayments
          payments={unpaid}
          onPay={(bookingId) => router.push({ pathname: '/booking-payment', params: { bookingId } })}
        />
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
