// Pieces shared by checkout and Pay my share. Every number comes from the
// server; these only put it into words.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { CancelTimeline } from '@/components/booking/cancel-timeline';
import { Banner, Chip, Sheet, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { checkoutCancellationLine } from '@/lib/booking-v2';
import { cancelTimeline, type BackLines, type MomentsData } from '@/lib/cancel-moments';
import { t, useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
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
  freeMinutes,
  title,
  testID = 'if-you-pay-now',
}: {
  moments: MomentsData;
  kickoffAt: string;
  now: Date;
  back?: BackLines;
  feePerPlayer?: boolean;
  /** Bug 8: before paying, the rule's free minutes (see cancelTimeline). */
  freeMinutes?: number;
  title?: string;
  testID?: string;
}) {
  const { t: tr } = useTranslation();
  return (
    <CancelTimeline
      testID={testID}
      title={title ?? tr('cancel.ifYouPayNow')}
      rows={cancelTimeline(moments, kickoffAt, now, { back, feePerPlayer, freeMinutes })}
    />
  );
}

/** A player in debt can't book or pay into a booking (spec 13, "Debt").
 *  N4b-4c: a function (was the constant DEBT_LINE). */
export function debtLine(): string {
  return t('payments.checkout.debt');
}

/** The debt line's link to "Pay what I owe", when the screen gives one. */
export function payOwedAction(onPayOwed: (() => void) | undefined) {
  return onPayOwed ? { label: t('home.owed.pay'), onPress: onPayOwed } : undefined;
}

/** 6 -> "6 hours", «6 ώρες» (cancel.hours). */
function hoursWords(hours: number): string {
  return tCount('cancel.hours', hours);
}

/** 60 -> "1 hour", 90 -> "90 minutes". */
function minutesWords(minutes: number): string {
  if (minutes % 60 === 0) return hoursWords(minutes / 60);
  return tCount('cancel.minutes', minutes);
}

/** The cancellation rules on checkout and Pay my share, in three lines that
 *  hold in every mode (spec 13, "Cancellations and refunds"): the free window
 *  ends after the free minutes or at the cutoff, whichever is first; the fee
 *  is kept per player; a cash player only risks the service fee. Every number
 *  is the server's. */
export function checkoutCancellationLines(terms: CancellationTerms): [string, string, string] {
  const free = minutesWords(terms.free_minutes);
  const cutoff = hoursWords(terms.refund_cutoff_hours);
  const fee = formatEuros(terms.fee_cents);
  // Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
  // section 2: "until kickoff" (0 hours) says so in place of a cutoff time.
  if (terms.refund_cutoff_hours === 0) {
    return [
      t('cancel.untilKickoff.checkoutFree', { free }),
      t('cancel.untilKickoff.checkoutCard', { fee }),
      t('cancel.untilKickoff.late'),
    ];
  }
  return [
    t('payments.checkout.rulesFree', { free, cutoff }),
    terms.no_credit_refunds ? t('payments.checkout.rulesCard', { cutoff, fee }) : t('payments.checkout.rulesCredit', { cutoff, fee }),
    t('cancel.rules.late', { cutoff }),
  ];
}

/** The cancellation line with its "Rules" link (spec 15 0.7, place 2), as on
 *  the payment sheet: one line, and "Rules" opens all three. */
export function CancellationRules({ terms, testID = 'cancellation' }: { terms: CancellationTerms; testID?: string }) {
  const [open, setOpen] = useState(false);
  const { t: tr } = useTranslation();
  return (
    <View style={styles.row} testID={testID}>
      <Text variant="callout" tone="inkMuted" style={styles.line}>
        {checkoutCancellationLine(terms)}
      </Text>
      <Pressable
        testID={`${testID}-rules`}
        accessibilityRole="link"
        accessibilityLabel={tr('payments.checkout.rules')}
        hitSlop={space.md}
        onPress={() => setOpen(true)}>
        <Text variant="callout" tone="brand">
          {tr('payments.checkout.rules')}
        </Text>
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={tr('cancel.title')}>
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
  const { t: tr } = useTranslation();
  const hours = hoursWords(terms.refund_cutoff_hours);
  return (
    <View style={styles.section}>
      <Banner
        tone="warning"
        title={tr('payments.checkout.nonRefundable')}
        message={tr('payments.checkout.nonRefundableLine', { hours })}
      />
      <Chip label={tr('payments.checkout.acceptNonRefundable')} selected={accepted} onPress={onToggle} />
    </View>
  );
}

/** Who pays what and when, for a cash player (spec 13, "Cash at the venue"):
 *  the line under that way to pay, at most 10 words. */
export function cashSentence(cardCents: number, cashCents: number): string {
  return cardCents > 0
    ? t('payments.checkout.cashFee', { fee: formatEuros(cardCents), cash: formatEuros(cashCents) })
    : t('payments.checkout.cashOnly', { cash: formatEuros(cashCents) });
}

/** "Pay €6.80"; with nothing to charge, the card is only saved. */
export function payLabel(totalCents: number, nothingToCharge?: string): string {
  return totalCents > 0 ? t('booking.detail.pay', { amount: formatEuros(totalCents) }) : (nothingToCharge ?? t('payments.checkout.bookSaveCard'));
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  line: { flex: 1 },
});
