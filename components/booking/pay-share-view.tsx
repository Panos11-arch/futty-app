// Pay my share: a player paying their spot in a booking that already exists
// (a "payment due" notification, a joiner, a booker coming back). Every
// amount is booking_detail's `me`, shown as it is.
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import {
  CancellationRules,
  cashSentence,
  DEBT_LINE,
  IfYouPayNow,
  NonRefundableNotice,
  payLabel,
  payOwedAction,
} from '@/components/booking/checkout-parts';
import { FactPill, FactRow } from '@/components/booking/booking-pills';
import {
  Banner,
  Chip,
  EmptyState,
  PriceBreakdown,
  SkeletonBlock,
  SkeletonText,
  StickyActionBar,
  Text,
} from '@/components/ui';
import { PayErrorLine } from '@/components/booking/pay-error-line';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import type { PayOptions } from '@/lib/booking-checkout';
import { showNonRefundable, slotLabel, useNow, type LoadState, type PayShareData } from '@/lib/booking-search';

export type PayShareViewProps = {
  data: LoadState<PayShareData>;
  onRetry: () => void;
  onPay: (pay: PayOptions) => void;
  paying: boolean;
  error: string | null;
  /** Opens "Pay what I owe" from the debt line. */
  onPayOwed?: () => void;
  /** S20A (b): "Pay by HH:MM or your spot is released." while an invited card player's spot waits. */
  payByLine?: string | null;
  /** For tests; the screen uses the clock. */
  now?: Date;
};

const SETTLED: Record<string, string> = {
  authorized: 'Your payment is held.',
  paid: 'Paid.',
  covered: 'The booker paid for your spot.',
};

export function PayShareView(props: PayShareViewProps) {
  const styles = useStyles();
  const { data } = props;
  if (data.status === 'loading') {
    return (
      <View style={styles.screen}>
        <View style={styles.content}>
          <SkeletonText lines={2} variant="headline" />
          <SkeletonBlock width="100%" height={120} />
        </View>
      </View>
    );
  }
  if (data.status === 'error') {
    return (
      <View style={styles.screen}>
        <EmptyState icon="exclamationmark.circle.fill" message={data.message} action={{ label: 'Try again', onPress: props.onRetry }} />
      </View>
    );
  }
  return <PayShareReady {...props} data={data.data} />;
}

function PayShareReady({
  data,
  onPay,
  paying,
  error,
  onPayOwed,
  payByLine = null,
  now: nowOverride,
}: Omit<PayShareViewProps, 'data' | 'onRetry'> & { data: PayShareData }) {
  const styles = useStyles();
  const clock = useNow();
  const now = nowOverride ?? clock;
  const [accepted, setAccepted] = useState(false);
  const { t } = useTranslation();

  const [cash, setCash] = useState(false);

  const { detail, blocked, cancellation } = data;
  const { booking, venue, me } = detail;
  const pending = me?.status === 'pending';
  // The demo venue (spec 13 "Demo venue"): Pay at venue only, nothing by card.
  const demo = data.demo === true;
  const demoCashCents = me?.cash?.cash_cents ?? me?.cash_cents ?? 0;
  // A share the server already records as cash is shown with the server's
  // card and cash amounts.
  const alreadyCash = me?.payment_method === 'cash';
  // Cash only when booking_detail says so, with its amounts (spec 13, "Cash
  // at the venue"); never for a player who owes money.
  const cashOption = pending && !alreadyCash && !blocked && detail.cash_allowed ? (me?.cash ?? null) : null;
  const cashOn = cash && cashOption !== null;
  const cardNow = cashOn ? cashOption.card_cents : (me?.amount_cents ?? 0);
  const nonRefundable = pending && !demo && showNonRefundable(booking, now);
  // my_owed says the player owes money: they can't pay into a booking (spec 13, "Debt").
  const canPay = pending && !blocked && (!nonRefundable || accepted) && !paying;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.section}>
          <Text variant="title" accessibilityRole="header">
            {venue.name}
          </Text>
          <Text variant="body" tone="inkMuted" tabular>
            {slotLabel(booking.booking_day, booking.start_time, booking.end_time)}
          </Text>
          {/* R5a: one fact per grey pill. */}
          <View testID="pay-share-facts">
            <FactRow>
              <FactPill label={booking.format} />
              <FactPill label={`${booking.players_per_side} v ${booking.players_per_side}`} />
            </FactRow>
          </View>
        </View>

        {!me ? <Text variant="body">You don’t have a spot in this booking.</Text> : null}
        {me && !pending ? <Text variant="headline">{SETTLED[me.status] ?? 'Nothing to pay for this spot.'}</Text> : null}

        {me && pending && blocked ? <Banner tone="danger" message={DEBT_LINE} action={payOwedAction(onPayOwed)} /> : null}
        {me && pending && payByLine ? <Banner tone="warning" message={payByLine} /> : null}

        {me && pending && demo ? (
          <View style={styles.section}>
            <Text variant="callout">{cashSentence(0, demoCashCents)}</Text>
          </View>
        ) : me && pending ? (
          <View style={styles.section}>
            {cashOption ? (
              <Chip label="Pay the pitch in cash at the venue" selected={cashOn} onPress={() => setCash((c) => !c)} />
            ) : null}
            {alreadyCash ? (
              <>
                <PriceBreakdown lines={[{ label: 'Service fee', cents: me.fee_cents }]} totalCents={me.amount_cents} totalLabel="By card now" />
                <Text variant="callout">{cashSentence(me.amount_cents, me.cash_cents)}</Text>
              </>
            ) : cashOn ? (
              <>
                <PriceBreakdown
                  lines={[{ label: 'Service fee', cents: cashOption.card_cents }]}
                  totalCents={cashOption.card_cents}
                  totalLabel="By card now"
                />
                <Text variant="callout">{cashSentence(cashOption.card_cents, cashOption.cash_cents)}</Text>
              </>
            ) : (
              <PriceBreakdown
                lines={[
                  { label: 'Your part of the pitch', cents: me.pitch_cents },
                  { label: 'Service fee', cents: me.fee_cents },
                ]}
                totalCents={me.amount_cents}
              />
            )}
          </View>
        ) : null}

        {nonRefundable ? <NonRefundableNotice terms={cancellation} accepted={accepted} onToggle={() => setAccepted((a) => !a)} /> : null}

        {/* Nothing is at stake at the demo venue: free to cancel at any time.
            P1b: a booking under the 7 December policy shows the server's three
            moments ("If you pay now" while unpaid); one made before it keeps
            its rules lines. */}
        {demo ? null : data.moments ? (
          <IfYouPayNow
            testID="cancellation"
            moments={data.moments}
            kickoffAt={booking.kickoff_at}
            now={now}
            back={cashOn || alreadyCash ? 'cash' : 'money'}
            title={pending ? undefined : t('cancel.title')}
          />
        ) : (
          <CancellationRules terms={cancellation} />
        )}
      </ScrollView>
      <View testID="pay-share-footer">
        {error ? (
          <View style={styles.errorLine}>
            <PayErrorLine testID="pay-share-error" message={error} />
          </View>
        ) : null}
        {me && pending ? (
          <StickyActionBar
            totalCents={demo ? undefined : cardNow}
            totalLabel={alreadyCash || cashOn ? 'By card now' : 'Total'}
            actionLabel={demo ? 'Book' : payLabel(cardNow, 'Save my card')}
            loading={paying}
            disabled={!canPay}
            onPress={() => {
              if (!canPay) return;
              onPay({
                method: demo || alreadyCash || cashOn ? 'cash' : 'card',
                acceptNonRefundable: nonRefundable && accepted,
                useCredit: false,
              });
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
