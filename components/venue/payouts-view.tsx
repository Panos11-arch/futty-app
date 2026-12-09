// The venue dashboard's Payouts screen (P4d; spec 05 section 12 item 10):
// Stripe onboarding and its status, the money on its way or owed, the list
// of payouts, and, for each, what each booking paid. Every amount is the
// server's (lib/payouts.ts puts it into words). R5b (like 16 Payments): a
// night hero with the venue's circle and name and what isn't sent yet, then
// each payout as a pill row with a card circle in front and its amount and
// status at the end.
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import {
  Banner,
  Button,
  EmptyState,
  ListRow,
  SectionHeader,
  Sheet,
  SkeletonBlock,
  SkeletonText,
  StatusPill,
  Text,
} from '@/components/ui';
import { IconCircle, NightHero, VenueCircle } from '@/components/venue/venue-parts';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import type { LoadState } from '@/lib/booking-search';
import {
  accountWords,
  balanceWords,
  beforePayoutsWords,
  bookingMoneyLines,
  cyprusWhen,
  owedRowWords,
  payoutRowWords,
  payoutStatus,
  purchaseMoneyLines,
  type PayoutDetail,
  type PayoutsOverview,
  type StripeAction,
} from '@/lib/payouts';
import { t } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';

export type PayoutsViewProps = {
  state: LoadState<PayoutsOverview>;
  venueName: string;
  onRetry: () => void;
  /** Opens Stripe; resolves to an error message, or null once it closed. */
  onStripe: (action: StripeAction) => Promise<string | null>;
  /** One payout's bookings. */
  onOpenPayout: (payoutId: string) => Promise<{ detail: PayoutDetail } | { error: string }>;
};

type Opened = { id: string; step: 'loading' } | { id: string; step: 'ready'; detail: PayoutDetail } | { id: string; step: 'error'; message: string };

export function PayoutsView({ state, venueName, onRetry, onStripe, onOpenPayout }: PayoutsViewProps) {
  const styles = useStyles();
  const [busy, setBusy] = useState(false);
  const [stripeError, setStripeError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  // Only the payout opened last may fill the sheet.
  const openRef = useRef(0);

  if (state.status === 'loading') {
    return (
      <View style={styles.screen}>
        <View style={styles.content}>
          <SkeletonText lines={2} variant="headline" />
          <SkeletonBlock width="100%" height={space.xxl * 4} />
        </View>
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={styles.screen}>
        <EmptyState
          icon="exclamationmark.circle.fill"
          message={state.message}
          action={{ label: t('venueToday.sheet.tryAgain'), onPress: onRetry }}
        />
      </View>
    );
  }

  const overview = state.data;
  const account = accountWords(overview.account, overview.payouts_from);
  const balance = balanceWords(overview);

  async function stripe(action: StripeAction) {
    if (busy) return;
    setBusy(true);
    setStripeError(null);
    const message = await onStripe(action);
    setBusy(false);
    setStripeError(message);
  }

  async function open(id: string) {
    const ask = ++openRef.current;
    setOpened({ id, step: 'loading' });
    const result = await onOpenPayout(id);
    if (openRef.current !== ask) return;
    setOpened('detail' in result ? { id, step: 'ready', detail: result.detail } : { id, step: 'error', message: result.error });
  }

  function close() {
    openRef.current += 1;
    setOpened(null);
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <NightHero testID="payouts-hero">
          <View style={styles.heroTop}>
            <VenueCircle name={venueName} />
            <Text variant="title" tone="onNight" accessibilityRole="header" style={styles.grow}>
              {venueName}
            </Text>
          </View>
          {balance.length > 0 ? (
            <View testID="payouts-balance" style={styles.list}>
              <Text variant="callout" tone="onNightMuted">
                {t('venueMoney.payouts.notSentYet')}
              </Text>
              {balance.map((line) => (
                <Text key={line} variant="headline" tone="onNight" tabular>
                  {line}
                </Text>
              ))}
            </View>
          ) : null}
        </NightHero>

        <View style={styles.section}>
          <Banner tone={account.tone} title={account.title} message={account.body} />
          {account.action ? (
            <Button
              label={account.action.label}
              variant={account.action.kind === 'onboard' ? 'primary' : 'secondary'}
              onPress={() => stripe(account.action!.kind)}
              loading={busy}
            />
          ) : null}
          {stripeError ? <Banner tone="danger" message={stripeError} /> : null}
        </View>

        {(overview.owed ?? []).length > 0 ? (
          <View style={styles.section} testID="payouts-owed">
            <SectionHeader title={t('payouts.owedTitle')} />
            <View style={styles.list}>
              {(overview.owed ?? []).map((row) => {
                const words = owedRowWords(row);
                return (
                  <ListRow
                    variant="pill"
                    leading={{ circle: <IconCircle icon="creditcard.fill" tone="warning" /> }}
                    key={row.id}
                    testID={`payouts-owed-${row.id}`}
                    title={words.title}
                    subtitle={words.subtitle}
                    trailing={
                      <Text variant="headline" tabular>
                        {words.amount}
                      </Text>
                    }
                    accessibilityLabel={`${words.title}, ${words.subtitle}, ${words.amount}`}
                  />
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionHeader title={t('venueToday.dashboard.sections.payouts')} />
          {overview.payouts.length === 0 ? (
            <Text variant="body" tone="inkMuted">
              {t('venueMoney.payouts.empty')}
            </Text>
          ) : (
            <View style={styles.list}>
              {overview.payouts.map((row) => {
                const words = payoutRowWords(row);
                const status = payoutStatus(row.status, row.waiting);
                return (
                  <ListRow
                    variant="pill"
                    leading={{ circle: <IconCircle icon="creditcard.fill" tone={status.pill === 'paid' ? 'positive' : 'neutral'} /> }}
                    key={row.id}
                    testID={`payout-${row.id}`}
                    title={words.title}
                    subtitle={`${status.words} · ${words.subtitle}`}
                    trailing={
                      <View style={styles.trailing}>
                        <Text variant="headline" tabular tone={status.pill === 'paid' ? 'positive' : 'ink'}>
                          {words.amount}
                        </Text>
                        <StatusPill status={status.pill} />
                      </View>
                    }
                    chevron
                    onPress={() => open(row.id)}
                    accessibilityLabel={`${words.title}, ${words.amount}, ${status.words}`}
                  />
                );
              })}
            </View>
          )}
        </View>

        {overview.before_payouts.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader title={t('venueMoney.payouts.beforeTitle')} />
            <Text variant="callout" tone="inkMuted">
              {t(overview.payouts_from ? 'venueMoney.payouts.beforeStarted' : 'venueMoney.payouts.beforeNotStarted')}
            </Text>
            <View style={styles.list}>
              {overview.before_payouts.map((row) => {
                const words = beforePayoutsWords(row);
                return (
                  <ListRow
                    variant="pill"
                    key={row.booking_id}
                    testID={`before-payouts-${row.booking_id}`}
                    title={words.title}
                    subtitle={words.subtitle}
                    trailing={
                      <Text variant="callout" tone="inkMuted" tabular>
                        {words.amount}
                      </Text>
                    }
                  />
                );
              })}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <Sheet
        visible={opened !== null}
        onClose={close}
        title={
          opened?.step === 'ready'
            ? t('venueMoney.payouts.sheetTitle', { amount: formatEuros(opened.detail.amount_cents) })
            : t('venueMoney.payouts.sheetTitleLoading')
        }
        secondaryAction={{ label: t('ui.close') }}>
        {opened?.step === 'loading' ? <SkeletonText lines={4} variant="body" /> : null}
        {opened?.step === 'error' ? <Banner tone="danger" message={opened.message} /> : null}
        {opened?.step === 'ready' ? (
          <>
            <Text variant="callout" tone="inkMuted">
              {`${payoutStatus(opened.detail.status).words} · ${cyprusWhen(opened.detail.sent_at ?? opened.detail.created_at)}`}
            </Text>
            {(opened.detail.purchases ?? []).map((purchase) => (
              <View
                key={purchase.credit_purchase_id}
                style={styles.booking}
                testID={`payout-purchase-${purchase.credit_purchase_id}`}>
                <Text variant="headline">{t('venueMoney.payouts.creditBoughtBy', { name: purchase.name })}</Text>
                <Text variant="callout" tabular>
                  {t('venueMoney.payouts.inThisPayout', { amount: formatEuros(purchase.this_payout_cents) })}
                </Text>
                {purchaseMoneyLines(purchase).map((line) => (
                  <View key={line.label} style={styles.line}>
                    <Text variant="callout" tone="inkMuted">
                      {line.label}
                    </Text>
                    <Text variant="callout" tabular>
                      {line.amount}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
            {opened.detail.bookings.map((booking) => (
              <View key={booking.booking_id} style={styles.booking} testID={`payout-booking-${booking.booking_id}`}>
                <Text variant="headline">{booking.label}</Text>
                {booking.this_payout_cents !== undefined ? (
                  <Text variant="callout" tabular>
                    {t('venueMoney.payouts.inThisPayout', { amount: formatEuros(booking.this_payout_cents) })}
                  </Text>
                ) : null}
                {bookingMoneyLines(booking).map((line) => (
                  <View key={line.label} style={styles.line}>
                    <Text variant="callout" tone="inkMuted">
                      {line.label}
                    </Text>
                    <Text variant="callout" tabular>
                      {line.amount}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </>
        ) : null}
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl * 2 },
  section: { gap: space.md, alignItems: 'stretch' },
  list: { gap: space.xs },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
  booking: { gap: space.xs, padding: space.md, borderRadius: radius.card, backgroundColor: colors.fill },
  trailing: { alignItems: 'flex-end', gap: space.xs },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
}));
