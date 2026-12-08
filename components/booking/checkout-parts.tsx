// Pieces shared by checkout and Pay my share. Every number comes from the
// server; these only put it into words.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { CancelTimeline } from '@/components/booking/cancel-timeline';
import { Banner, Chip, Sheet, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { checkoutCancellationLine } from '@/lib/booking-v2';
import { cancelTimeline, type BackLines, type MomentsData } from '@/lib/cancel-moments';
import { useTranslation } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import type { CancellationTerms } from '@/lib/venue-page';

/** P1b (spec 13 "Venue cancellation policy", "What players see"): the
 *  server's three moments under "If you pay now", above Pay, in Cyprus time,
 *  in place of the relative lines. `title` is "Cancelling" once paid (Pay my
 *  share for a share already paid). */
export function IfYouPayNow({
  moments,
  kickoffAt,
  now,
  back = 'money',
  feePerPlayer = false,
  title,
  testID = 'if-you-pay-now',
}: {
  moments: MomentsData;
  kickoffAt: string;
  now: Date;
  back?: BackLines;
  feePerPlayer?: boolean;
  title?: string;
  testID?: string;
}) {
  const { t } = useTranslation();
  return (
    <CancelTimeline
      testID={testID}
      title={title ?? t('cancel.ifYouPayNow')}
      rows={cancelTimeline(moments, kickoffAt, now, { back, feePerPlayer })}
    />
  );
}

/** A player in debt can't book or pay into a booking (spec 13, "Debt"). */
export const DEBT_LINE = 'You owe money to a venue. Pay it before booking.';

/** The debt line's link to "Pay what I owe", when the screen gives one. */
export function payOwedAction(onPayOwed: (() => void) | undefined) {
  return onPayOwed ? { label: 'Pay what I owe', onPress: onPayOwed } : undefined;
}

function hoursWords(hours: number): string {
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

/** 60 -> "1 hour", 90 -> "90 minutes". */
function minutesWords(minutes: number): string {
  if (minutes % 60 === 0) return hoursWords(minutes / 60);
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

/** The cancellation rules on checkout and Pay my share, in three lines that
 *  hold in every mode (spec 13, "Cancellations and refunds"): the free window
 *  ends after the free minutes or at the cutoff, whichever is first; the fee
 *  is kept per player; a cash player only risks the service fee. Every number
 *  is the server's. */
export function checkoutCancellationLines(terms: CancellationTerms): [string, string, string] {
  const free = minutesWords(terms.free_minutes);
  const cutoff = hoursWords(terms.refund_cutoff_hours);
  return [
    `Cancel for a full refund until ${free} after paying or ${cutoff} before kickoff, whichever comes first.`,
    terms.no_credit_refunds
      ? `After that, until ${cutoff} before kickoff, ${formatEuros(terms.fee_cents)} is kept for each player paid for and the rest goes back to your card (credit you paid with goes back to your credit). Paying the pitch in cash, at most ${formatEuros(terms.fee_cents)} is kept and the venue hands back the rest.`
      : `After that, until ${cutoff} before kickoff, ${formatEuros(terms.fee_cents)} is kept for each player paid for and the rest becomes credit at this venue. Paying the pitch in cash, only the service fee is at stake.`,
    `Less than ${cutoff} before kickoff, there are no refunds.`,
  ];
}

/** The cancellation line with its "Rules" link (spec 15 0.7, place 2), as on
 *  the payment sheet: one line, and "Rules" opens all three. */
export function CancellationRules({ terms, testID = 'cancellation' }: { terms: CancellationTerms; testID?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.row} testID={testID}>
      <Text variant="callout" tone="inkMuted" style={styles.line}>
        {checkoutCancellationLine(terms)}
      </Text>
      <Pressable
        testID={`${testID}-rules`}
        accessibilityRole="link"
        accessibilityLabel="Rules"
        hitSlop={space.md}
        onPress={() => setOpen(true)}>
        <Text variant="callout" tone="brand">
          Rules
        </Text>
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title="Cancelling">
        {checkoutCancellationLines(terms).map((line) => (
          <Text key={line} variant="body">
            {line}
          </Text>
        ))}
      </Sheet>
    </View>
  );
}

/** Spec 13: kickoff less than 6 hours away, so the payment is taken straight
 *  away and the player must accept the notice before paying. */
export function NonRefundableNotice({
  terms,
  accepted,
  onToggle,
}: {
  terms: CancellationTerms;
  accepted: boolean;
  onToggle: () => void;
}) {
  const hours = terms.refund_cutoff_hours === 1 ? '1 hour' : `${terms.refund_cutoff_hours} hours`;
  return (
    <View style={styles.section}>
      <Banner
        tone="warning"
        title="Non-refundable"
        message={`Under ${hours} to kickoff: charged now, no refund if cancelled.`}
      />
      <Chip label="Accept non-refundable" selected={accepted} onPress={onToggle} />
    </View>
  );
}

/** Who pays what and when, for a cash player (spec 13, "Cash at the venue"):
 *  the line under that way to pay, at most 10 words. */
export function cashSentence(cardCents: number, cashCents: number): string {
  return cardCents > 0
    ? `${formatEuros(cardCents)} fee by card now, ${formatEuros(cashCents)} cash at the venue.`
    : `You pay ${formatEuros(cashCents)} in cash at the venue.`;
}

/** "Pay €6.80"; with nothing to charge, the card is only saved. */
export function payLabel(totalCents: number, nothingToCharge = 'Book, save card'): string {
  return totalCents > 0 ? `Pay ${formatEuros(totalCents)}` : nothingToCharge;
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  line: { flex: 1 },
});
