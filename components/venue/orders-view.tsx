// The venue's food and drink orders for today (P3b; spec 13 "In-app orders
// from the venue's menu"; the "Futty new features" canvas, row 3, "Orders ·
// today"). One card per order, by kickoff: the pitch and when to bring it
// (by kickoff, or about when the game ends), the player and their game, the
// items, and what was paid in the app for them; Mark as done, or Done once
// it is; Refund order, whose confirm says what the player gets back (the
// order's total, from the server) and that the venue pays Stripe's fee from
// its next payout. Today is the Cyprus day. Every amount is the server's.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Banner, Button, Card, EmptyState, SectionHeader, SkeletonBlock, StatusPill, Text } from '@/components/ui';
import { ConfirmStep } from '@/components/venue/setup-parts';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';
import { cyprusToday, fetchDayBoard, formatLabel, hhmm, type DayBoard } from '@/lib/venue-today';
import {
  fetchOrdersForDay,
  itemsText,
  markOrderDone,
  orderErrorLine,
  refundedLine,
  refundOrder,
  timingWords,
  type OrdersForDay,
  type StaffOrder,
} from '@/lib/venue-orders';

/** What the day board adds to an order: when its game ends, and its format. */
type GameInfo = Record<string, { end_time: string; format: string | null }>;

type State =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; data: OrdersForDay; games: GameInfo };

/** Can Refund order be offered: paid, nothing refunded yet, not in a payout. */
export function canRefund(order: StaffOrder): boolean {
  return order.paid_at !== null && order.refund_cents === 0 && !order.paid_out;
}

export function OrdersView({ venueId, now }: { venueId: string; now?: Date }) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ status: 'loading' });
  const request = useRef(0);
  const day = cyprusToday(now ?? new Date());

  const load = useCallback(async () => {
    const id = ++request.current;
    const [orders, board] = await Promise.all([fetchOrdersForDay(venueId, day), fetchDayBoard(venueId, day)]);
    if (id !== request.current) return;
    if (orders.error || !orders.data) {
      setState({ status: 'error' });
      return;
    }
    // The board only adds the end time and format; without it the card
    // shows the start time alone.
    const games: GameInfo = {};
    for (const b of ((board.data as DayBoard | null)?.bookings ?? [])) {
      games[b.id] = { end_time: b.end_time, format: b.format };
    }
    setState({ status: 'ready', data: orders.data, games });
  }, [venueId, day]);

  useEffect(() => {
    void load();
    return () => {
      request.current += 1;
    };
  }, [load]);

  // Bug hunt 15 December (venue 7): the page's side margin, as every venue
  // screen keeps it, and a list that scrolls.
  if (state.status === 'loading') {
    return (
      <ScrollView testID="orders-scroll" contentContainerStyle={styles.content}>
        <View style={styles.stack} testID="orders-loading">
          <SkeletonBlock width="100%" height={120} />
          <SkeletonBlock width="100%" height={120} />
        </View>
      </ScrollView>
    );
  }
  if (state.status === 'error') {
    return (
      <ScrollView testID="orders-scroll" contentContainerStyle={styles.content}>
        <Banner
          tone="danger"
          message={t('venueOrders.staff.loadFailed')}
          action={{ label: t('ui.tryAgain'), onPress: () => void load() }}
        />
      </ScrollView>
    );
  }

  const { data, games } = state;
  return (
    <ScrollView testID="orders-scroll" contentContainerStyle={styles.content}>
      <SectionHeader
        title={t('venueOrders.staff.today')}
        count={data.new_count > 0 ? tCount('venueOrders.staff.newCount', data.new_count) : undefined}
        countTone="positive"
      />
      {data.orders.length === 0 ? <EmptyState icon="cup.and.saucer.fill" message={t('venueOrders.staff.empty')} /> : null}
      {data.orders.map((order) => (
        <OrderCard key={order.id} order={order} game={games[order.booking_id] ?? null} onChanged={() => void load()} />
      ))}
    </ScrollView>
  );
}

function OrderCard({
  order,
  game,
  onChanged,
}: {
  order: StaffOrder;
  game: { end_time: string; format: string | null } | null;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<'done' | 'refund' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timing = timingWords(order.timing);
  const where = order.pitch ? t('venueOrders.staff.where', { pitch: order.pitch, timing }) : timing;
  // Bring it by kickoff, or about when the game ends.
  const bringAt =
    order.timing === 'before_kickoff'
      ? order.start_time
      : game
        ? t('venueOrders.staff.about', { time: hhmm(game.end_time) })
        : null;
  const player = order.player_name ?? t('venueOrders.staff.aPlayer');
  const who = game?.format
    ? t('venueOrders.staff.who', { name: player, format: formatLabel(game.format), time: order.start_time })
    : t('venueOrders.staff.whoNoFormat', { name: player, time: order.start_time });
  const refunded = refundedLine(order);

  async function markDone() {
    setBusy('done');
    setError(null);
    const { error: refusal } = await markOrderDone(order.id);
    setBusy(null);
    if (refusal) setError(orderErrorLine(refusal.message));
    else onChanged();
  }

  async function refund() {
    setBusy('refund');
    setError(null);
    const { code } = await refundOrder(order.id);
    setBusy(null);
    if (code) {
      setError(orderErrorLine(code));
      return;
    }
    setConfirming(false);
    onChanged();
  }

  return (
    <Card testID={`order-${order.id}`}>
      <View style={styles.card}>
        <View style={styles.titleRow}>
          <Text variant="headline" style={styles.grow}>
            {where}
          </Text>
          {bringAt ? (
            <Text variant="callout" tone="inkMuted" tabular>
              {bringAt}
            </Text>
          ) : null}
        </View>
        <Text variant="callout" tone="inkMuted">
          {who}
        </Text>
        <Text variant="body">{itemsText(order.items)}</Text>
        <Text variant="callout" tabular>
          {t('venueOrders.staff.paidInApp', { amount: formatEuros(order.items_cents) })}
        </Text>
        {refunded ? (
          <Text variant="callout" tone="warning" testID={`order-${order.id}-refunded`}>
            {refunded}
          </Text>
        ) : null}

        {order.status === 'paid' && order.done_at === null ? (
          <Button
            testID={`order-${order.id}-done`}
            label={t('venueOrders.staff.markDone')}
            loading={busy === 'done'}
            disabled={busy !== null}
            onPress={() => void markDone()}
          />
        ) : order.done_at !== null ? (
          <StatusPill testID={`order-${order.id}-is-done`} tone="neutral" label={t('venueOrders.status.done')} />
        ) : null}

        {canRefund(order) ? (
          confirming ? (
            <ConfirmStep
              message={`${t('venueOrders.staff.refundConfirm', { amount: formatEuros(order.total_cents) })} ${t('venueOrders.staff.refundStripeFee')}`}
              confirmLabel={t('venueOrders.staff.refundYes')}
              busy={busy === 'refund'}
              onConfirm={() => void refund()}
              onBack={() => setConfirming(false)}
            />
          ) : (
            <Button
              testID={`order-${order.id}-refund`}
              label={t('venueOrders.staff.refund')}
              variant="plain"
              disabled={busy !== null}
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
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl * 2 },
  stack: { gap: space.md },
  card: { gap: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  grow: { flex: 1 },
});
