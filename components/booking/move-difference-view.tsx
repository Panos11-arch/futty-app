// Pay the difference (spec 13, moving bookings, section 4; worked examples
// E and F): the booker of a booking the venue is moving to a bigger format,
// when the off-session charge needed 3-D Secure or failed. The amount and
// the deadline are the server's (my_share_payment's move_difference), with
// the countdown from the 15-minute payment window. Past it, nothing changed.
import { ScrollView, View } from 'react-native';

import { payLabel } from '@/components/booking/checkout-parts';
import { PayErrorLine } from '@/components/booking/pay-error-line';
import { Banner, StickyActionBar, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import {
  canPayDifference,
  chargingLine,
  differenceExpiredLine,
  differenceLine,
  type MoveDifferenceState,
} from '@/lib/booking-move-difference';
import { isPastDeadline, payByLabel, countdownLabel, msLeft } from '@/lib/booking-pay-window';
import { slotLabel, useNow } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export type MoveDifferenceViewProps = {
  difference: MoveDifferenceState;
  venueName: string;
  /** The booking as it is now (it moves once the difference is paid). */
  booking: { booking_day: string; start_time: string; end_time: string };
  onPay: () => void;
  paying: boolean;
  error: string | null;
  /** For tests; the screen uses the clock. */
  now?: Date;
};

export function MoveDifferenceView({ difference, venueName, booking, onPay, paying, error, now: nowOverride }: MoveDifferenceViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const clock = useNow(1000);
  const now = nowOverride ?? clock;
  const lapsed = difference.expired || difference.status === 'expired' || isPastDeadline(difference.pay_by, now);
  const payable = canPayDifference(difference) && !lapsed;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.section}>
          <Text variant="title" accessibilityRole="header">
            {t('payWindow.moveDifference.title')}
          </Text>
          <Text variant="body" tone="inkMuted">
            {venueName}
          </Text>
          <Text variant="body" tone="inkMuted" tabular>
            {slotLabel(booking.booking_day, booking.start_time, booking.end_time)}
          </Text>
        </View>

        {lapsed ? (
          <Text testID="move-difference-expired" variant="headline">
            {differenceExpiredLine()}
          </Text>
        ) : (
          <>
            <Text variant="body">{differenceLine()}</Text>
            <View testID="move-difference-deadline">
              <Banner
                tone="warning"
                message={`${payByLabel(difference.pay_by)} · ${countdownLabel(msLeft(difference.pay_by, now))}`}
              />
            </View>
            {difference.status === 'charging' ? <Text variant="callout">{chargingLine()}</Text> : null}
          </>
        )}
      </ScrollView>
      <View>
        {error ? (
          <View style={styles.errorLine}>
            <PayErrorLine testID="move-difference-error" message={error} />
          </View>
        ) : null}
        {payable ? (
          <StickyActionBar
            totalCents={difference.amount_cents}
            actionLabel={payLabel(difference.amount_cents)}
            loading={paying}
            disabled={paying}
            onPress={() => {
              if (!paying) onPay();
            }}
          />
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl },
  section: { gap: space.md },
  errorLine: { paddingHorizontal: space.lg, paddingTop: space.sm },
}));
