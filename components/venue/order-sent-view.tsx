// Order sent (P3b; spec 13 "In-app orders from the venue's menu"; the
// "Futty new features" canvas, row 3): "Demo Arena has your order for after
// the match on Pitch 2, Sat 12 Dec", what was ordered, the service fee, the
// total paid in the app and the cancellation line, all from the server. The
// order is paid once Stripe's verified webhook says so; until the server
// shows it paid, the screen says it is confirming the payment.
//
// OrderLines is also the order's body on the booking (BookingOrders).
import { View } from 'react-native';

import { Banner, Button, SkeletonBlock, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { makeStyles } from '@/lib/theme';
import { lineName, linePrice, type VenueOrder } from '@/lib/venue-orders';

/** Each line as the server sent it, the service fee and the total paid. */
export function OrderLines({ order }: { order: Pick<VenueOrder, 'items' | 'service_fee_cents' | 'total_cents'> }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.lines}>
      {order.items.map((line, i) => (
        <View key={`${line.name}-${i}`} style={styles.row}>
          <Text variant="body" style={styles.grow}>
            {lineName(line)}
          </Text>
          <Text variant="body" tabular>
            {linePrice(line)}
          </Text>
        </View>
      ))}
      <View style={styles.row}>
        <Text variant="body" tone="inkMuted" style={styles.grow}>
          {t('venueOrders.sent.serviceFee')}
        </Text>
        <Text variant="body" tone="inkMuted" tabular>
          {formatEuros(order.service_fee_cents)}
        </Text>
      </View>
      <View style={[styles.row, styles.total]}>
        <Text variant="headline" style={styles.grow}>
          {t('venueOrders.sent.paid')}
        </Text>
        <Text variant="headline" tabular testID="order-total">
          {formatEuros(order.total_cents)}
        </Text>
      </View>
    </View>
  );
}

export type OrderSentState =
  | { status: 'confirming' }
  | { status: 'not_confirmed' }
  | { status: 'error' }
  | { status: 'ready'; order: VenueOrder; intro: string | null; cancelLine: string | null };

export function OrderSentView({
  state,
  onBooking,
  onRetry,
}: {
  state: OrderSentState;
  onBooking: () => void;
  onRetry: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.screen} testID="order-sent">
      <Text variant="title" accessibilityRole="header">
        {t('venueOrders.sent.title')}
      </Text>
      {state.status === 'confirming' ? (
        <View style={styles.stack}>
          <Text variant="callout" tone="inkMuted" accessibilityLiveRegion="polite">
            {t('venueOrders.sent.confirming')}
          </Text>
          <SkeletonBlock width="100%" height={160} />
        </View>
      ) : null}
      {state.status === 'not_confirmed' ? (
        <Banner tone="info" message={t('venueOrders.sent.notConfirmed')} action={{ label: t('venueToday.sheet.tryAgain'), onPress: onRetry }} />
      ) : null}
      {state.status === 'error' ? (
        <Banner tone="danger" message={t('venueOrders.sent.loadFailed')} action={{ label: t('venueToday.sheet.tryAgain'), onPress: onRetry }} />
      ) : null}
      {state.status === 'ready' ? (
        <View style={styles.stack}>
          {state.intro ? (
            <Text variant="body" testID="order-sent-intro">
              {state.intro}
            </Text>
          ) : null}
          <OrderLines order={state.order} />
          {state.cancelLine ? (
            <Text variant="callout" tone="inkMuted" testID="order-sent-cancel">
              {state.cancelLine}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Button label={t('venueOrders.sent.seeBooking')} variant="secondary" fullWidth onPress={onBooking} />
    </View>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  screen: { flex: 1, padding: space.lg, gap: space.lg, backgroundColor: colors.canvas },
  stack: { gap: space.md },
  lines: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  total: { paddingTop: space.sm, borderTopWidth: hairline, borderTopColor: colors.border },
  grow: { flex: 1 },
}));
