// Android re-check, 12 December (N2): an unpaid booking or share, with the
// server's deadline and the time left, at the top of «Οι κρατήσεις σου».
// The rows are my_owed's payment_due items, shown as they are: the amount is
// the server's, and Pay opens Pay my share, where the server prices it.
// Once the deadline passes the row says the booking (or spot) expired.
import { View } from 'react-native';

import { Button, Card, SectionHeader, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { deadlineLine } from '@/lib/booking-pay-window';
import { useNow } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { makeStyles } from '@/lib/theme';
import { owedWhen, paymentActionLabel, type OwedPayment } from '@/lib/use-owed';

export type UnpaidPaymentsProps = {
  /** my_owed's payments; only payment_due items are shown. */
  payments: OwedPayment[];
  /** Opens Pay my share for that booking. */
  onPay: (bookingId: string) => void;
  /** For tests; the screen uses the clock, every second while counting down. */
  now?: Date;
};

export function UnpaidPayments({ payments, onPay, now: nowOverride }: UnpaidPaymentsProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const due = payments.filter((p) => p.kind === 'payment_due');
  const clock = useNow(due.some((p) => p.pay_by) ? 1000 : 30_000);
  const now = nowOverride ?? clock;
  if (due.length === 0) return null;

  return (
    <View testID="unpaid-payments" style={styles.section}>
      <SectionHeader title={t('payWindow.unpaidTitle')} />
      {due.map((payment) => {
        const deadline = payment.pay_by ? deadlineLine(payment.pay_by, now, payment.is_booker === false ? 'spot' : 'booking') : null;
        return (
          <Card key={`${payment.booking_id}:${payment.share_id ?? ''}`} testID={`unpaid-${payment.booking_id}`} style={styles.card}>
            <View style={styles.titleRow}>
              <View style={styles.titleText}>
                <Text variant="headline">{payment.venue_name}</Text>
                <Text variant="callout" tone="inkMuted" tabular>
                  {owedWhen(payment)}
                </Text>
              </View>
              {payment.amount_cents !== null ? (
                <Text variant="headline" tabular>
                  {formatEuros(payment.amount_cents)}
                </Text>
              ) : null}
            </View>
            {deadline ? (
              <Text variant="callout" tone="danger" tabular>
                {deadline.text}
              </Text>
            ) : null}
            {deadline?.expired ? null : <Button label={paymentActionLabel(payment)} onPress={() => onPay(payment.booking_id)} />}
          </Card>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  section: { gap: space.md, marginBottom: space.xl },
  card: { gap: space.md },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  titleText: { flex: 1, gap: space.xs },
}));
