import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonText } from '@/components/ui/skeleton';
import { StatusPill, type Status } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { hairline, radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { useVenues } from '@/lib/use-venues';

type Transaction = {
  id: string;
  booking_id: string;
  amount_cents: number;
  status: string;
  paid_at: string | null;
  is_booker: boolean;
  venue_id: string;
  booking_day: string;
  start_time: string;
  format: string;
};

/** Each share state as a StatusPill. A state with no pill keeps its words. */
const STATUS_PILL: Record<string, Status> = {
  paid: 'paid',
  pending: 'pending',
  refunded: 'refunded',
};

/** Words shown next to the pill, or in place of one (no pill for cancelled). */
const STATUS_NOTE: Record<string, string> = {
  pending: 'Awaiting payment',
  refunded: 'Booking cancelled',
  cancelled: 'Cancelled',
};

/** What the signed-in user themselves has paid or owes — one row per
 *  booking_payment_shares row that's theirs, whether they booked it or just
 *  joined it (see supabase/booking-payment-splits.sql). This is genuinely
 *  "your" transactions now that a booking's total is split across players,
 *  unlike a plain list of venue_bookings you created.
 *
 *  Fetched via list_my_transactions() (supabase/transactions-list.sql)
 *  rather than a client-side join+filter: it already excludes expired
 *  'pending' shares (kickoff passed, display-layer safeguard alongside the
 *  real cancel-unpaid-bookings cleanup) while always returning every paid/
 *  refunded/cancelled share regardless of age — filtering that lives in one
 *  place instead of being re-derived here.
 *
 *  Amounts are the server's integer cents, formatted only (right-aligned,
 *  tabular figures).
 *
 *  S24: a virtualised list (it grows with every booking) with pull to
 *  refresh; one error line with Try again (never the server's message);
 *  empty is one line and Book a pitch. */
export default function TransactionsScreen() {
  const styles = useStyles();
  const venuesState = useVenues();
  const [transactions, setTransactions] = useState<Transaction[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('list_my_transactions');
    if (error) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setTransactions((data ?? []) as Transaction[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const venueNames = useMemo(
    () => new Map(venuesState.status === 'ready' ? venuesState.venues.map((v) => [v.id, v.name] as const) : []),
    [venuesState],
  );

  if (failed && !transactions) {
    return (
      <SafeAreaView style={[styles.screen, styles.content]} edges={['bottom']}>
        <EmptyState
          icon="exclamationmark.circle.fill"
          message="Couldn’t load your payments."
          action={{ label: 'Try again', onPress: () => void load() }}
        />
      </SafeAreaView>
    );
  }

  if (!transactions) {
    return (
      <SafeAreaView style={[styles.screen, styles.content]} edges={['bottom']}>
        <Card testID="transactions-skeleton">
          <SkeletonText lines={4} />
        </Card>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <FlatList
        testID="transactions-list"
        data={transactions}
        keyExtractor={(tx) => tx.id}
        contentContainerStyle={styles.content}
        refreshing={refreshing}
        onRefresh={() => void refresh()}
        // A refresh that fails keeps the rows, with the line above them.
        ListHeaderComponent={
          failed ? (
            <View style={styles.header}>
              <Banner
                tone="danger"
                message="Couldn’t load your payments."
                action={{ label: 'Try again', onPress: () => void load() }}
              />
            </View>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <EmptyState icon="doc.text.fill" message="No booking payments yet." />
            <Button testID="transactions-book" label="Book a pitch" variant="secondary" onPress={() => router.push('/book')} />
          </View>
        }
        ItemSeparatorComponent={() => (
          <View style={styles.dividerRow}>
            <View style={styles.divider} />
          </View>
        )}
        renderItem={({ item: tx, index }) => {
          const pill = STATUS_PILL[tx.status];
          return (
            <View
              style={[styles.row, index === 0 && styles.first, index === transactions.length - 1 && styles.last]}
              testID="transaction">
              <View style={styles.rowMain}>
                <Text variant="body" style={styles.flex}>
                  {venueNames.get(tx.venue_id) ?? 'Venue'}
                  {tx.is_booker ? ' (your booking)' : ''}
                </Text>
                <Text variant="headline" tabular style={styles.amount}>
                  {formatEuros(tx.amount_cents)}
                </Text>
              </View>
              <View style={styles.rowMain}>
                <Text variant="callout" tone="inkMuted" tabular style={styles.flex}>
                  {tx.booking_day} · {tx.start_time.slice(0, 5)} · {tx.format}
                  {STATUS_NOTE[tx.status] ? ` · ${STATUS_NOTE[tx.status]}` : pill ? '' : ` · ${tx.status}`}
                </Text>
                {pill ? <StatusPill status={pill} /> : null}
              </View>

              {tx.status === 'pending' ? (
                <Button
                  label="Finish payment"
                  variant="plain"
                  onPress={() => router.push({ pathname: '/booking-payment', params: { bookingId: tx.booking_id } })}
                />
              ) : null}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { padding: space.lg, paddingBottom: space.xxl },
  // The rows read as one card, as before: a surface with a hairline border.
  row: {
    gap: space.xs,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colors.surface,
    borderLeftWidth: hairline * 2,
    borderRightWidth: hairline * 2,
    borderColor: colors.border,
  },
  first: { borderTopWidth: hairline * 2, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  last: { borderBottomWidth: hairline * 2, borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  rowMain: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  amount: { textAlign: 'right' },
  header: { paddingBottom: space.md },
  empty: { alignItems: 'center', gap: space.md },
  dividerRow: {
    backgroundColor: colors.surface,
    borderLeftWidth: hairline * 2,
    borderRightWidth: hairline * 2,
    borderColor: colors.border,
  },
  divider: { height: hairline, backgroundColor: colors.border, marginLeft: space.lg },
}));
