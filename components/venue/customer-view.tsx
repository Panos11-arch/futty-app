// One customer of the venue (P6d; docs/specs/13-payments-bookings.md "Venue
// dashboard", Customers). A player: their name, the debt and credit at this
// venue as venue_customer returned them, every booking here with its status,
// their debts here (open and settled, read only: settling is on the Debts
// list), their credits with expiry, and their no-shows here (P6e: the
// server's count and a tag on each booking they didn't show for). Never their
// email or phone, and never another venue's no-shows. A walk-in or phone
// contact: the name and phone staff entered and their bookings. R5b: a night
// hero with the customer's circle and name, what they owe and their credit
// here as translucent pills with the amounts read as words; then pill rows.
import { useCallback } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Avatar, Banner, EmptyState, ListRow, SectionHeader, SkeletonBlock, Text } from '@/components/ui';
import { BookingStatusMark } from '@/components/venue/bookings-list-view';
import { FactPill, FactRow, NightHero } from '@/components/venue/venue-parts';
import { controlSize, space } from '@/constants/futty-theme';
import { t } from '@/lib/i18n';
import { spokenEuros } from '@/lib/payments-activity';
import { useLoad } from '@/lib/booking-search';
import { formatEuros } from '@/lib/money/format';
import {
  bookingSourceLabel,
  cyprusDateOf,
  debtReasonLabel,
  describeMoneyError,
  fetchCustomer,
  formatDay,
  noShowsLine,
  shareStatusLabel,
  type ContactBooking,
  type CustomerCredit,
  type CustomerDetail,
  type CustomerKind,
  type PlayerBooking,
} from '@/lib/venue-money';
import { formatLabel, hhmm } from '@/lib/venue-today';

function when(b: { booking_day: string; start_time: string; end_time: string }) {
  return `${formatDay(b.booking_day)} · ${hhmm(b.start_time)}–${hhmm(b.end_time)}`;
}

/** A share still in the game, whose card and cash parts have a state worth showing. */
const IN_GAME = ['pending', 'authorized', 'paid'];

/** "Player · €0.80 by card, pending · €6.00 cash, not yet received": the
 *  amounts and states as the server sent them. A share no longer in the game
 *  shows its state in words and the amounts alone. */
function playerShare(b: PlayerBooking): string {
  const role = t(b.is_booker ? 'venueMoney.customer.booker' : 'venueMoney.customer.player');
  if (!b.share_status) return [role, formatLabel(b.format)].join(' · ');
  const inGame = IN_GAME.includes(b.share_status);
  const cardKey = !inGame ? 'card' : b.share_status === 'paid' ? 'cardPaid' : 'cardPending';
  const cashKey = !inGame ? 'cash' : b.cash_received ? 'cashReceived' : 'cashNotReceived';
  const card = b.amount_cents ? t(`venueMoney.customer.${cardKey}`, { amount: formatEuros(b.amount_cents) }) : null;
  const cash = b.cash_cents ? t(`venueMoney.customer.${cashKey}`, { amount: formatEuros(b.cash_cents) }) : null;
  return [role, inGame ? null : shareStatusLabel(b.share_status), card, cash].filter(Boolean).join(' · ');
}

/** A credit's state from the server: Expired once its expiry has passed, Used up when spent, else Expires. */
function creditLine(cr: CustomerCredit): string {
  const day = formatDay(cyprusDateOf(cr.expires_at));
  const leftOf = t('venueMoney.customer.leftOf', { left: formatEuros(cr.remaining_cents), amount: formatEuros(cr.amount_cents) });
  if (cr.expired) return [leftOf, t('venueMoney.customer.expiredOn', { day })].join(' · ');
  if (cr.remaining_cents === 0) return [formatEuros(cr.amount_cents), t('venueMoney.customer.usedUp')].join(' · ');
  return [leftOf, t('venueMoney.customer.expiresOn', { day })].join(' · ');
}

function contactBooking(b: ContactBooking): string {
  const yours =
    b.venue_price_cents === null
      ? t('venueMoney.customer.noPrice')
      : t('venueMoney.customer.yourPrice', { amount: formatEuros(b.venue_price_cents) });
  const charged = b.charged_cents === null ? null : t('venueToday.list.charged', { amount: formatEuros(b.charged_cents) });
  const paid = t(
    b.paid_method === 'cash'
      ? 'venueToday.list.paidCash'
      : b.paid_method === 'card'
        ? 'venueToday.list.paidCard'
        : 'venueToday.list.notPaidYet',
  );
  return [bookingSourceLabel(b.source), yours, charged, paid].filter(Boolean).join(' · ');
}

function Figure({ label, cents, testID }: { label: string; cents: number; testID: string }) {
  return (
    <View style={styles.figure} accessible accessibilityLabel={`${label}, ${spokenEuros(cents)}`}>
      <Text variant="caption" tone="onNightMuted">
        {label}
      </Text>
      <Text variant="headline" tone="onNight" tabular testID={testID}>
        {formatEuros(cents)}
      </Text>
    </View>
  );
}

function Detail({ c }: { c: CustomerDetail }) {
  return (
    <>
      <NightHero testID="customer-hero">
        <View style={styles.heroTop}>
          <Avatar name={c.name} size={controlSize.circle.fab} />
          <Text variant="title" tone="onNight" accessibilityRole="header" style={styles.grow}>
            {c.name}
          </Text>
        </View>
        {c.kind === 'contact' ? (
          c.phone ? (
            <FactRow>
              <FactPill onNight label={c.phone} />
            </FactRow>
          ) : null
        ) : (
          <>
            <View style={styles.figures}>
              <Figure label={t('venueMoney.customer.owes')} cents={c.debt_cents} testID="customer-debt" />
              <Figure label={t('venueMoney.customer.credit')} cents={c.credit_cents} testID="customer-credit" />
            </View>
            <FactRow>
              <FactPill onNight label={noShowsLine(c.no_show_count)} testID="customer-no-shows" />
            </FactRow>
          </>
        )}
      </NightHero>

      <View style={styles.section}>
        <SectionHeader title={t('venueToday.dashboard.sections.bookings')} />
        {c.bookings.length === 0 ? <EmptyState icon="calendar" message={t('venueMoney.customer.noBookings')} /> : null}
        {c.bookings.map((b) => (
          <View key={b.booking_id} testID={`customer-booking-${b.booking_id}`}>
            <ListRow
              variant="pill"
              title={when(b)}
              subtitle={c.kind === 'player' ? playerShare(b as PlayerBooking) : contactBooking(b as ContactBooking)}
              trailing={
                c.kind === 'player' && (b as PlayerBooking).no_show ? (
                  <View style={styles.trailing}>
                    <Text variant="caption" tone="danger">
                      {t('venueToday.attendance.noShow')}
                    </Text>
                    <BookingStatusMark status={b.booking_status} />
                  </View>
                ) : (
                  <BookingStatusMark status={b.booking_status} />
                )
              }
            />
          </View>
        ))}
      </View>

      {c.kind === 'player' ? (
        <>
          <View style={styles.section}>
            <SectionHeader title={t('venueToday.dashboard.sections.debts')} />
            {c.debts.length === 0 ? (
              <Text variant="callout" tone="inkMuted">
                {t('venueMoney.customer.neverOwed')}
              </Text>
            ) : null}
            {c.debts.map((d) => (
              <View key={d.debt_id} testID={`customer-debt-${d.debt_id}`}>
                <ListRow
                  variant="pill"
                  title={[
                    formatEuros(d.amount_cents),
                    debtReasonLabel(d.reason),
                    d.settled_at
                      ? t('venueMoney.customer.debtSettled', { day: formatDay(cyprusDateOf(d.settled_at)) })
                      : t('venueMoney.customer.debtOpen'),
                  ].join(' · ')}
                  subtitle={t('venueMoney.customer.since', { day: formatDay(cyprusDateOf(d.created_at)) })}
                />
              </View>
            ))}
          </View>
          <View style={styles.section}>
            <SectionHeader title={t('venueMoney.customer.creditTitle')} />
            {c.credits.length === 0 ? (
              <Text variant="callout" tone="inkMuted">
                {t('venueMoney.customer.noCredit')}
              </Text>
            ) : null}
            {c.credits.map((cr) => (
              <View key={cr.credit_id} testID={`customer-credit-${cr.credit_id}`}>
                <ListRow variant="pill" title={creditLine(cr)} />
              </View>
            ))}
          </View>
        </>
      ) : null}
    </>
  );
}

export function CustomerView({ venueId, kind, id }: { venueId: string; kind: CustomerKind; id: string }) {
  const load = useCallback(async () => {
    const { data, error } = await fetchCustomer(venueId, kind, id);
    if (error || !data) throw new Error(describeMoneyError(error?.message ?? ''));
    return data as CustomerDetail;
  }, [venueId, kind, id]);
  const { state, reload } = useLoad(`${venueId}|${kind}|${id}`, load);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {state.status === 'loading' ? <SkeletonBlock width="100%" height={space.xxl * 8} /> : null}
      {state.status === 'error' ? (
        <Banner tone="danger" message={state.message} action={{ label: t('venueToday.sheet.tryAgain'), onPress: reload }} />
      ) : null}
      {state.status === 'ready' ? <Detail c={state.data} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl * 2 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  figure: { flexGrow: 1, flexBasis: space.xxl * 4, gap: space.xs },
  trailing: { alignItems: 'flex-end', gap: space.xs },
  section: { gap: space.sm, marginTop: space.xl },
});
