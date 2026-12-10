// Order sent (P3b): after Stripe's sheet, the order as the server has it
// (my_venue_orders). It is paid only once Stripe's verified webhook said so,
// which can take a moment: until then the screen asks the server again a
// few times, then says it isn't confirmed yet.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { OrderSentView, type OrderSentState } from '@/components/venue/order-sent-view';
import { useTranslation } from '@/lib/i18n';
import { cancelLine, fetchMyOrders, fetchOrderGame, sentLine } from '@/lib/venue-orders';

/** How often, and how many times, to ask whether the webhook marked it paid. */
const CHECK_EVERY_MS = 2000;
const CHECKS = 6;

export default function OrderSentScreen() {
  const { t } = useTranslation();
  const { bookingId, orderId } = useLocalSearchParams<{ bookingId: string; orderId: string }>();
  const [state, setState] = useState<OrderSentState>({ status: 'confirming' });
  const call = useRef(0);

  const check = useCallback(
    async (attempt: number) => {
      const id = ++call.current;
      const [orders, game] = await Promise.all([fetchMyOrders(bookingId), fetchOrderGame(bookingId)]);
      if (id !== call.current) return;
      if (orders.error || !orders.data) {
        setState({ status: 'error' });
        return;
      }
      const order = orders.data.find((o) => o.id === orderId);
      if (!order) {
        if (attempt + 1 >= CHECKS) setState({ status: 'not_confirmed' });
        else setTimeout(() => void check(attempt + 1), CHECK_EVERY_MS);
        return;
      }
      setState({
        status: 'ready',
        order,
        intro: game ? sentLine(game, order.timing) : null,
        cancelLine: cancelLine(order.cancellation_moments, game?.kickoffAt ?? null, new Date()),
      });
    },
    [bookingId, orderId],
  );

  useEffect(() => {
    void check(0);
    return () => {
      call.current += 1;
    };
  }, [check]);

  return (
    <>
      <Stack.Screen options={{ title: t('venueOrders.sent.title') }} />
      <OrderSentView
        state={state}
        onBooking={() => router.replace({ pathname: '/booking/[id]', params: { id: bookingId } })}
        onRetry={() => {
          setState({ status: 'confirming' });
          void check(0);
        }}
      />
    </>
  );
}
