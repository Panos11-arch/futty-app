// R6: Your payments for one booking (Futty Redesign 2, 18 Your payments):
// what the player paid for it, from my_booking_payments. Receipt shares a
// plain-text receipt of the server's values through the system share sheet.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Share } from 'react-native';

import { BookingPaymentsView } from '@/components/booking/booking-payments-view';
import { bookingDetailHref } from '@/lib/booking-navigation';
import { useTranslation } from '@/lib/i18n';
import { notFoundMessage, receiptText, useBookingPayments } from '@/lib/payments-activity';
import { useTheme } from '@/lib/theme';
import { useReloadOnReturn } from '@/lib/use-owed';

export default function YourPaymentsScreen() {
  const { colors, type } = useTheme();
  const { t } = useTranslation();
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const payments = useBookingPayments(id || null);
  // Back from the booking or paying: a hold may have been taken since.
  useReloadOnReturn(() => void payments.reload());

  return (
    <>
      <Stack.Screen
        options={{
          title: t('payments.titles.booking'),
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: type.headline.fontFamily, color: colors.ink },
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <BookingPaymentsView
        state={id ? payments.state : { status: 'error', message: notFoundMessage() }}
        onRetry={() => void payments.reload()}
        onReceipt={(p) => void Share.share({ message: receiptText(p) }).catch(() => undefined)}
        onOpenBooking={(bookingId) => router.push(bookingDetailHref(bookingId))}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/account/payments'))}
      />
    </>
  );
}
