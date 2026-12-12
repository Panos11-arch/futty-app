// "Pay what I owe" (spec 15 section 5, "Debt and credit"; spec 13 "Cash,
// debt and venue credit"): each debt with who it's owed to, each payment to
// finish, and credit per venue with its expiry. Every amount is
// my_owed's or my_credit's, shown as it is: paying a debt adds no fee.
import { ScrollView, View } from 'react-native';

import { PaymentConfirming } from '@/components/booking/payment-confirming';
import { Banner, Button, Card, EmptyState, SectionHeader, SkeletonBlock, SkeletonText, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { useNow, type LoadState } from '@/lib/booking-search';
import { deadlineLine, toFinishLine } from '@/lib/booking-pay-window';
import { formatEuros } from '@/lib/money/format';
import type { PaymentConfirming as PaymentConfirmingState } from '@/lib/payment-in-flight';
import {
  debtReasonLabel,
  expiryLabel,
  holdLabel,
  isPaymentInFlight,
  owedItemKey,
  owedToName,
  owedWhen,
  paymentActionLabel,
  paymentAmountCents,
  paymentRowSentence,
  type Owed,
  type OwedItem,
  type OwedMessage,
  type VenueCredit,
} from '@/lib/use-owed';

export type OwedViewProps = {
  owed: LoadState<Owed>;
  credit: LoadState<VenueCredit[]>;
  onRetryOwed: () => void;
  onRetryCredit: () => void;
  onPay: (item: OwedItem) => void;
  /** owedItemKey of the item being paid, or null. */
  payingKey: string | null;
  /** After paying (info) or when it failed (danger). */
  message: OwedMessage | null;
  /** Shares Stripe already has, their webhook on its way (lib/payment-in-
   *  flight): their rows show the payment being confirmed, never Pay. */
  inFlight?: ({ shareIds: ReadonlySet<string> } & PaymentConfirmingState) | null;
  /** For tests; the screen uses the clock (every second while a deadline counts down). */
  now?: Date;
};

export function OwedView(props: OwedViewProps) {
  const styles = useStyles();
  const { message } = props;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {message ? <Banner tone={message.tone} message={message.text} /> : null}
      <OwedSections {...props} />
      <CreditSection credit={props.credit} onRetry={props.onRetryCredit} />
    </ScrollView>
  );
}

function OwedSections({ owed, onRetryOwed, onPay, payingKey, inFlight = null, now: nowOverride }: OwedViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const counting = owed.status === 'ready' && owed.data.payments.some((p) => p.kind === 'payment_due' && p.pay_by);
  const clock = useNow(counting ? 1000 : 30_000);
  const now = nowOverride ?? clock;
  if (owed.status === 'loading') {
    return (
      <View testID="owed-skeleton" style={styles.section}>
        <SkeletonText lines={1} variant="headline" />
        <SkeletonBlock width="100%" height={96} />
      </View>
    );
  }
  if (owed.status === 'error') {
    return (
      <EmptyState icon="exclamationmark.circle.fill" message={owed.message} action={{ label: t('ui.tryAgain'), onPress: onRetryOwed }} />
    );
  }
  const { debts, payments, debt_cents } = owed.data;
  const busy = payingKey !== null;
  // Re-check N3: a payment still to finish is owed too; "You owe nothing"
  // only when there's nothing at all (a payment being confirmed is paid).
  const toFinish = payments.filter((p) => !(inFlight !== null && isPaymentInFlight(p, inFlight.shareIds))).length;
  return (
    <>
      <View style={styles.section}>
        <SectionHeader title={t('payments.owed.whatYouOwe')} />
        {debts.length === 0 && toFinish > 0 ? (
          <Text testID="owed-to-finish" variant="body">
            {toFinishLine(toFinish)}
          </Text>
        ) : debts.length === 0 ? (
          <Text variant="body" tone="inkMuted">
            {t('payments.owed.nothing')}
          </Text>
        ) : (
          <>
            <Text variant="headline" tabular>
              {t('payments.owed.total', { amount: formatEuros(debt_cents) })}
            </Text>
            <Text variant="callout" tone="inkMuted">
              {t('payments.owed.payToBook')}
            </Text>
            {debts.map((debt) => {
              const item: OwedItem = { type: 'debt', debt };
              const key = owedItemKey(item);
              return (
                <Card key={key} testID={`debt-${debt.debt_id}`} style={styles.card}>
                  <View style={styles.titleRow}>
                    <View style={styles.titleText}>
                      <Text variant="headline">{owedToName(debt)}</Text>
                      <Text variant="callout" tone="inkMuted">
                        {debtReasonLabel(debt.reason)}
                      </Text>
                    </View>
                    <Text variant="headline" tabular>
                      {formatEuros(debt.amount_cents)}
                    </Text>
                  </View>
                  <Button
                    label={t('booking.detail.pay', { amount: formatEuros(debt.amount_cents) })}
                    loading={payingKey === key}
                    disabled={busy}
                    onPress={() => onPay(item)}
                  />
                </Card>
              );
            })}
          </>
        )}
      </View>

      {payments.length > 0 ? (
        <View style={styles.section}>
          <SectionHeader title={t('payments.owed.toFinish')} />
          {payments.map((payment) => {
            const item: OwedItem = { type: 'payment', payment };
            const key = owedItemKey(item);
            // A failed guarantee's amount is the hold, not money owed.
            const amount = paymentAmountCents(payment);
            const hold = holdLabel(payment);
            const confirming = inFlight !== null && isPaymentInFlight(payment, inFlight.shareIds);
            // Re-check N2: the server's deadline and the time left; once it
            // passes, the expiry line and no Pay.
            const deadline =
              payment.kind === 'payment_due' && payment.pay_by
                ? deadlineLine(payment.pay_by, now, payment.is_booker === false ? 'spot' : 'booking')
                : null;
            return (
              <Card key={key} testID={`payment-${key}`} style={styles.card}>
                <View style={styles.titleRow}>
                  <View style={styles.titleText}>
                    <Text variant="headline">{payment.venue_name}</Text>
                    <Text variant="callout" tone="inkMuted" tabular>
                      {owedWhen(payment)}
                    </Text>
                  </View>
                  {amount !== null ? (
                    <Text variant="headline" tabular>
                      {formatEuros(amount)}
                    </Text>
                  ) : null}
                </View>
                {confirming && inFlight ? (
                  <PaymentConfirming phase={inFlight.phase} onRetry={inFlight.onRetry} />
                ) : deadline?.expired ? (
                  <Text testID={`payment-expired-${key}`} variant="body" tone="danger">
                    {deadline.text}
                  </Text>
                ) : (
                  <>
                    <Text variant="body">{paymentRowSentence(payment)}</Text>
                    {deadline ? (
                      <Text testID={`payment-deadline-${key}`} variant="callout" tone="danger" tabular>
                        {deadline.text}
                      </Text>
                    ) : null}
                    {hold ? (
                      <Text variant="caption" tone="inkMuted" tabular>
                        {hold}
                      </Text>
                    ) : null}
                    <Button
                      label={paymentActionLabel(payment)}
                      loading={payingKey === key}
                      disabled={busy}
                      onPress={() => onPay(item)}
                    />
                  </>
                )}
              </Card>
            );
          })}
        </View>
      ) : null}
    </>
  );
}

function CreditSection({ credit, onRetry }: { credit: LoadState<VenueCredit[]>; onRetry: () => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.section}>
      <SectionHeader title={t('booking.v2.yourCredit')} />
      {credit.status === 'loading' ? <SkeletonBlock width="100%" height={72} /> : null}
      {credit.status === 'error' ? (
        <EmptyState icon="exclamationmark.circle.fill" message={credit.message} action={{ label: t('ui.tryAgain'), onPress: onRetry }} />
      ) : null}
      {credit.status === 'ready' && credit.data.length === 0 ? (
        <Text variant="body" tone="inkMuted">
          {t('payments.owed.noCredit')}
        </Text>
      ) : null}
      {credit.status === 'ready' && credit.data.length > 0 ? (
        <>
          {credit.data.map((venue) => (
            <Card key={venue.venue_id} testID={`credit-${venue.venue_id}`} style={styles.card}>
              <View style={styles.titleRow}>
                <Text variant="headline" style={styles.titleText}>
                  {venue.venue_name}
                </Text>
                <Text variant="headline" tabular>
                  {formatEuros(venue.available_cents)}
                </Text>
              </View>
              {venue.credits.map((c) => (
                <View key={c.credit_id} style={styles.titleRow}>
                  <Text variant="callout" tone="inkMuted" tabular style={styles.titleText}>
                    {expiryLabel(c.expires_at)}
                  </Text>
                  <Text variant="callout" tabular>
                    {formatEuros(c.remaining_cents)}
                  </Text>
                </View>
              ))}
            </Card>
          ))}
        </>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl },
  section: { gap: space.md },
  card: { gap: space.md },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  titleText: { flex: 1, gap: space.xs },
}));
