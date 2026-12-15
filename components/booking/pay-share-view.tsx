// Pay my share: a player paying their spot in a booking that already exists
// (a "payment due" notification, a joiner, a booker coming back). Every
// amount is booking_detail's `me`, shown as it is.
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import {
  CancellationRules,
  cashSentence,
  debtLine,
  IfYouPayNow,
  NonRefundableNotice,
  payLabel,
  payOwedAction,
} from '@/components/booking/checkout-parts';
import { FactPill, FactRow, formatFact } from '@/components/booking/booking-pills';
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
import { PaymentConfirming as ConfirmingLine } from '@/components/booking/payment-confirming';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { deadlineLine, expiredLine, isPastDeadline, type ExpiryKind } from '@/lib/booking-pay-window';
import { makeStyles } from '@/lib/theme';
import type { PayOptions } from '@/lib/booking-checkout';
import type { PaymentConfirming } from '@/lib/payment-in-flight';
import { showNonRefundable, slotLabel, useNow, type LoadState, type PayShareData } from '@/lib/booking-search';

export type PayShareViewProps = {
  data: LoadState<PayShareData>;
  onRetry: () => void;
  onPay: (pay: PayOptions) => void;
  paying: boolean;
  error: string | null;
  /** Opens "Pay what I owe" from the debt line. */
  onPayOwed?: () => void;
  /** Re-check N2: when this share must be paid (my_share_payment's pay_by:
   *  the booker's 15 minutes, or an invited player's), shown with a countdown. */
  payBy?: string | null;
  /** The server says this share's payment window ran out unpaid. */
  expired?: boolean;
  /** Whose words the expiry uses: the booker's booking, or a player's spot. */
  expiryKind?: ExpiryKind;
  /** Stripe's sheet succeeded but the server still says pending (its
   *  webhook is on its way): one processing line in place of Pay. */
  confirming?: PaymentConfirming | null;
  /** For tests; the screen uses the clock. */
  now?: Date;
};

// N4b-4c: keys in lib/i18n's words files.
const SETTLED: Record<string, string> = {
  authorized: 'payments.share.settled.authorized',
  paid: 'payments.share.settled.paid',
  covered: 'payments.share.settled.covered',
};

export function PayShareView(props: PayShareViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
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
        <EmptyState icon="exclamationmark.circle.fill" message={data.message} action={{ label: t('ui.tryAgain'), onPress: props.onRetry }} />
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
  payBy = null,
  expired = false,
  expiryKind = 'booking',
  confirming = null,
  now: nowOverride,
}: Omit<PayShareViewProps, 'data' | 'onRetry'> & { data: PayShareData }) {
  const styles = useStyles();
  // Every second while a deadline counts down.
  const clock = useNow(payBy ? 1000 : 30_000);
  const now = nowOverride ?? clock;
  const [accepted, setAccepted] = useState(false);
  const { t } = useTranslation();

  const [cash, setCash] = useState(false);

  const { detail, blocked, cancellation } = data;
  const { booking, venue, me } = detail;
  const pending = me?.status === 'pending';
  // Paid at Stripe, not confirmed by the webhook yet: nothing to pay here.
  const inFlight = pending && confirming !== null;
  // Re-check N2: the 15 minutes ran out (the server says so, or its deadline passed).
  const lapsed = !inFlight && (expired || (pending && isPastDeadline(payBy, now)));
  const payable = pending && !inFlight && !lapsed;
  // The demo venue (spec 13 "Demo venue"): Pay at venue only, nothing by card.
  const demo = data.demo === true;
  const demoCashCents = me?.cash?.cash_cents ?? me?.cash_cents ?? 0;
  // A share the server already records as cash is shown with the server's
  // card and cash amounts.
  const alreadyCash = me?.payment_method === 'cash';
  // Cash only when booking_detail says so, with its amounts (spec 13, "Cash
  // at the venue"); never for a player who owes money.
  const cashOption = payable && !alreadyCash && !blocked && detail.cash_allowed ? (me?.cash ?? null) : null;
  const cashOn = cash && cashOption !== null;
  const cardNow = cashOn ? cashOption.card_cents : (me?.amount_cents ?? 0);
  // Bug hunt 15 December, bug 3 (spec 13 example 14): paying the pitch in
  // cash, only the card fee is paid now; after the free time that is what's
  // kept and nothing comes back.
  const cashNow = cashOn || (alreadyCash && pending);
  const nonRefundable = payable && !demo && showNonRefundable(booking, now);
  // my_owed says the player owes money: they can't pay into a booking (spec 13, "Debt").
  const canPay = payable && !blocked && (!nonRefundable || accepted) && !paying;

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
            {/* Re-check 23: the format once, as the booking screen shows it. */}
            <FactRow>
              <FactPill label={formatFact(booking.format, booking.players_per_side)} />
            </FactRow>
          </View>
        </View>

        {!me ? <Text variant="body">{t('payments.share.noSpot')}</Text> : null}
        {me && lapsed ? (
          <Text testID="pay-share-expired" variant="headline">
            {expiredLine(expiryKind)}
          </Text>
        ) : me && !pending ? (
          <Text variant="headline">{SETTLED[me.status] ? t(SETTLED[me.status]) : t('payments.share.nothingToPay')}</Text>
        ) : null}

        {me && payable && blocked ? <Banner tone="danger" message={debtLine()} action={payOwedAction(onPayOwed)} /> : null}
        {me && payable && payBy ? (
          <View testID="pay-share-deadline">
            <Banner tone="warning" message={deadlineLine(payBy, now, expiryKind).text} />
          </View>
        ) : null}

        {me && pending && !lapsed && demo ? (
          <View style={styles.section}>
            <Text variant="callout">{cashSentence(0, demoCashCents)}</Text>
          </View>
        ) : me && pending && !lapsed ? (
          <View style={styles.section}>
            {cashOption ? (
              <Chip label={t('payments.share.cashAtVenue')} selected={cashOn} onPress={() => setCash((c) => !c)} />
            ) : null}
            {alreadyCash ? (
              <>
                <PriceBreakdown lines={[{ label: t('bookSearch.join.serviceFee'), cents: me.fee_cents }]} totalCents={me.amount_cents} totalLabel={t('payments.checkout.byCardNow')} />
                <Text variant="callout">{cashSentence(me.amount_cents, me.cash_cents)}</Text>
              </>
            ) : cashOn ? (
              <>
                <PriceBreakdown
                  lines={[{ label: t('bookSearch.join.serviceFee'), cents: cashOption.card_cents }]}
                  totalCents={cashOption.card_cents}
                  totalLabel={t('payments.checkout.byCardNow')}
                />
                <Text variant="callout">{cashSentence(cashOption.card_cents, cashOption.cash_cents)}</Text>
              </>
            ) : (
              <PriceBreakdown
                lines={[
                  { label: t('payments.share.pitchPart'), cents: me.pitch_cents },
                  { label: t('bookSearch.join.serviceFee'), cents: me.fee_cents },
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
        {demo || lapsed ? null : data.moments ? (
          <IfYouPayNow
            testID="cancellation"
            moments={cashNow ? { ...data.moments, fee_cents: cardNow, card_back_cents: 0, credit_back_cents: 0 } : data.moments}
            kickoffAt={booking.kickoff_at}
            now={now}
            back={cashNow ? 'cash' : alreadyCash ? 'cashPaid' : 'money'}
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
        {me && inFlight && confirming ? (
          <View style={styles.confirming}>
            <ConfirmingLine {...confirming} />
          </View>
        ) : null}
        {me && payable ? (
          <StickyActionBar
            totalCents={demo ? undefined : cardNow}
            totalLabel={alreadyCash || cashOn ? t('payments.checkout.byCardNow') : t('ui.total')}
            actionLabel={demo ? t('payments.checkout.book') : payLabel(cardNow, t('payments.share.saveCard'))}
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
  confirming: { padding: space.lg, paddingBottom: space.xxl },
}));
