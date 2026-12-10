// The player's food and drink orders on the booking (P3b; spec 13 "In-app
// orders from the venue's menu": "Cancelling: an order follows the
// booking's cancellation policy"). Each paid or cancelled order the server
// has (my_venue_orders): when it comes, what was ordered, the service fee,
// the total paid, the cancellation line and Cancel order, whose confirm says
// what comes back, from the server's moments and the order's own total. An
// order the venue marked done shows Done and can't be cancelled. Read again
// whenever the booking comes back into view.
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, SectionHeader, StatusPill, Text } from '@/components/ui';
import { ConfirmStep } from '@/components/venue/setup-parts';
import { OrderLines } from '@/components/venue/order-sent-view';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import {
  cancelBackLine,
  cancelLine,
  cancelOrder,
  fetchMyOrders,
  orderErrorLine,
  refundedLine,
  timingWords,
  type MyOrder,
} from '@/lib/venue-orders';

export function BookingOrders({ bookingId, kickoffAt, now }: { bookingId: string; kickoffAt: string | null; now?: Date }) {
  const { t } = useTranslation();
  const [orders, setOrders] = useState<MyOrder[]>([]);
  const call = useRef(0);

  const load = useCallback(() => {
    const id = ++call.current;
    void fetchMyOrders(bookingId).then(({ data }) => {
      if (id === call.current) setOrders(data ?? []);
    });
  }, [bookingId]);

  useFocusEffect(load);

  if (orders.length === 0) return null;
  return (
    <View style={styles.stack} testID="booking-orders">
      <SectionHeader title={t('venueOrders.booking.title')} />
      {orders.map((order) => (
        <OrderCard key={order.id} order={order} kickoffAt={kickoffAt} now={now ?? new Date()} onChanged={load} />
      ))}
    </View>
  );
}

function OrderCard({
  order,
  kickoffAt,
  now,
  onChanged,
}: {
  order: MyOrder;
  kickoffAt: string | null;
  now: Date;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const refunded = refundedLine(order);
  const rule = order.status === 'paid' ? cancelLine(order.cancellation_moments, kickoffAt, now) : null;
  const back = cancelBackLine(order, kickoffAt, now);

  async function cancel() {
    setBusy(true);
    setError(null);
    const { data, code } = await cancelOrder(order.id);
    setBusy(false);
    if (!data) {
      setError(orderErrorLine(code ?? 'unknown'));
      return;
    }
    setConfirming(false);
    setDone(
      data.refundCents > 0
        ? t('venueOrders.cancel.cancelledBack', { amount: formatEuros(data.refundCents) })
        : t('venueOrders.cancel.cancelledNothing'),
    );
    onChanged();
  }

  return (
    <Card testID={`my-order-${order.id}`}>
      <View style={styles.stack}>
        <View style={styles.titleRow}>
          <Text variant="headline" style={styles.grow}>
            {t('venueOrders.booking.order', { timing: timingWords(order.timing) })}
          </Text>
          {order.done_at ? <StatusPill tone="neutral" size="sm" label={t('venueOrders.status.done')} /> : null}
        </View>
        <OrderLines order={order} />
        {refunded ? (
          <Text variant="callout" tone="warning">
            {refunded}
          </Text>
        ) : null}
        {rule ? (
          <Text variant="callout" tone="inkMuted" testID={`my-order-${order.id}-rule`}>
            {rule}
          </Text>
        ) : null}
        {done ? (
          <Text variant="callout" tone="success" accessibilityLiveRegion="polite">
            {done}
          </Text>
        ) : null}
        {back ? (
          confirming ? (
            <ConfirmStep
              message={back}
              confirmLabel={t('venueOrders.cancel.yes')}
              busy={busy}
              onConfirm={() => void cancel()}
              onBack={() => setConfirming(false)}
            />
          ) : (
            <Button
              testID={`my-order-${order.id}-cancel`}
              label={t('venueOrders.cancel.button')}
              variant="destructive"
              onPress={() => setConfirming(true)}
            />
          )
        ) : null}
        {error ? (
          <Text tone="danger" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  grow: { flex: 1 },
});
