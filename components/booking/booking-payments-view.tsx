// R6: Your payments, what the player paid for one booking (Futty Redesign
// 2, 18 Your payments; spec 13 "Seeing your money (Payments)": "a €6.80
// share + a €54.00 top-up = €60.80"). The night hero with the venue, day
// and format; a card with one row per line and Total paid (the server's
// total_paid_cents); spec 13's short-game sentence; Receipt and Open booking.
//
// YourPaymentsRow is the booking page's pill row: "Your payments" with the
// total, shown only when the viewer has a line on the booking.
import { router } from 'expo-router';
import { useState } from 'react';
import { type LayoutChangeEvent, Pressable, ScrollView, View } from 'react-native';

import { FactPill } from '@/components/booking/booking-pills';
import { TonePill } from '@/components/booking/payments-view';
import { Button, EmptyState, IconSymbol, initials, SkeletonBlock, SkeletonText, Text } from '@/components/ui';
import { ICON } from '@/components/ui/foundation';
import { controlSize, hairline, radius, space } from '@/constants/futty-theme';
import type { LoadState } from '@/lib/booking-search';
import { formatEuros } from '@/lib/money/format';
import {
  bookingWhen,
  heldLabel,
  heldOnCardLabel,
  lineAmount,
  linePill,
  lineTitle,
  shortGameSentence,
  spokenEuros,
  spokenHeld,
  useBookingPayments,
  type BookingPayments,
  type BookingPaymentLine,
} from '@/lib/payments-activity';
import { useTranslation } from '@/lib/i18n';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { makeStyles, useTheme } from '@/lib/theme';
import { useReloadOnReturn } from '@/lib/use-owed';

export type BookingPaymentsViewProps = {
  state: LoadState<BookingPayments>;
  onRetry: () => void;
  onReceipt: (payments: BookingPayments) => void;
  onOpenBooking: (bookingId: string) => void;
  onBack: () => void;
};

export function BookingPaymentsView({ state, onRetry, onReceipt, onOpenBooking, onBack }: BookingPaymentsViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (state.status === 'loading') {
    return (
      <View style={[styles.screen, styles.content]} testID="booking-payments-skeleton">
        <SkeletonBlock width="100%" height={controlSize.circle.md * 2} />
        <SkeletonText lines={3} />
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={[styles.screen, styles.content]} testID="booking-payments-error">
        <EmptyState icon="exclamationmark.circle.fill" message={state.message} action={{ label: t('ui.tryAgain'), onPress: onRetry }} />
        <View style={styles.center}>
          <Button testID="booking-payments-back" label={t('payments.bookingPayments.back')} variant="secondary" onPress={onBack} />
        </View>
      </View>
    );
  }
  const p = state.data;
  // Bug 4: nothing taken yet, only held (the free hour): lead with the held
  // amount, not "Total paid 0,00 €" (the server's held_cents and total).
  const onlyHeld = p.total_paid_cents === 0 && p.held_cents > 0;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} testID="booking-payments">
      <Hero payments={p} />
      <View style={styles.card} testID="booking-payments-lines">
        {p.lines.map((line, i) => (
          <Line key={`${line.kind}-${line.method}-${line.status}-${i}`} line={line} index={i} />
        ))}
        <View style={styles.divider} />
        <View
          style={styles.totalRow}
          accessible
          accessibilityLabel={
            onlyHeld
              ? t('payments.bookingPayments.heldTotalLabel', { amount: spokenEuros(p.held_cents) })
              : t('payments.bookingPayments.totalPaidLabel', { amount: spokenEuros(p.total_paid_cents) })
          }
          testID="booking-payments-total">
          <Text variant="headline" style={styles.grow}>
            {onlyHeld ? t('payments.bookingPayments.heldTotal') : t('payments.bookingPayments.totalPaid')}
          </Text>
          <Text variant="title" tabular>
            {formatEuros(onlyHeld ? p.held_cents : p.total_paid_cents)}
          </Text>
        </View>
        {onlyHeld ? (
          <Text testID="booking-payments-held" variant="callout" tone="inkMuted">
            {t('payments.bookingPayments.nothingTaken')}
          </Text>
        ) : p.held_cents > 0 ? (
          <Text
            testID="booking-payments-held"
            variant="callout"
            tone="inkMuted"
            tabular
            accessibilityLabel={t('payments.receipt.heldOnCard', { amount: spokenEuros(p.held_cents) })}>
            {heldOnCardLabel(p.held_cents)}
          </Text>
        ) : null}
      </View>
      {p.short_game ? <ShortGame /> : null}
      <View style={styles.actions}>
        <Button
          testID="booking-payments-receipt"
          label={t('payments.bookingPayments.receipt')}
          icon="square.and.arrow.up"
          variant="secondary"
          onPress={() => onReceipt(p)}
        />
        <Button testID="booking-payments-open" label={t('payments.bookingPayments.openBooking')} variant="dark" onPress={() => onOpenBooking(p.booking_id)} />
      </View>
    </ScrollView>
  );
}

function Hero({ payments }: { payments: BookingPayments }) {
  const styles = useStyles();
  return (
    <View style={styles.hero} testID="booking-payments-hero">
      <View style={styles.initials} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text variant="headline" tone="greenInk">
          {initials(payments.venue_name)}
        </Text>
      </View>
      <View style={styles.grow}>
        <Text variant="title" tone="onNight" accessibilityRole="header">
          {payments.venue_name}
        </Text>
        <View style={styles.pills}>
          <FactPill onNight testID="booking-payments-when" label={bookingWhen(payments)} />
          <FactPill onNight testID="booking-payments-format" label={gameFormatLabel(payments.format)} />
        </View>
      </View>
    </View>
  );
}

function Line({ line, index }: { line: BookingPaymentLine; index: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const pill = linePill(line);
  const title = lineTitle(line);
  const amount = lineAmount(line);
  const spoken =
    line.sign === -1 ? t('payments.spoken.minus', { amount: spokenEuros(line.amount_cents) }) : spokenEuros(line.amount_cents);
  return (
    <View
      style={styles.line}
      testID={`booking-payments-line-${index}`}
      accessible
      accessibilityLabel={
        pill
          ? t('payments.bookingPayments.linePillLabel', { title, pill: pill.label, amount: spoken })
          : t('payments.bookingPayments.lineLabel', { title, amount: spoken })
      }>
      <View style={styles.grow}>
        <Text variant="body">{title}</Text>
        {pill ? <TonePill testID={`booking-payments-line-${index}-pill`} label={pill.label} tone={pill.tone} /> : null}
      </View>
      <Text variant="headline" tabular testID={`booking-payments-line-${index}-amount`}>
        {amount}
      </Text>
    </View>
  );
}

function ShortGame() {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.info} testID="booking-payments-short-game">
      <View style={styles.infoCircle} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <IconSymbol name="info.circle.fill" size={ICON.regular} color={colors.info} />
      </View>
      <Text variant="body" style={styles.grow}>
        {shortGameSentence()}
      </Text>
    </View>
  );
}

/** The booking page's row: "Your payments" and the total ("€6.80 held" when
 *  nothing is taken yet but a hold is); hidden until the server says the
 *  viewer has a line on this booking (and if it can't say). Reads again when
 *  the screen comes back into focus, after a hold is taken or a payment made.
 *
 *  UI-WRAP (phone test, 11 December): Greek "6,00 € σε δέσμευση" beside
 *  the label squeezed "Οι πληρωμές σου" into a one-syllable column. A hidden
 *  copy measures both on one line before the row shows (layout lesson 9):
 *  side by side while both fit, else the amount under the label (my call),
 *  each wrapping between words. */
export function YourPaymentsRow({ bookingId }: { bookingId: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { state, reload } = useBookingPayments(bookingId);
  const [rowWidth, setRowWidth] = useState(0);
  const [measured, setMeasured] = useState<{ key: string; widths: Record<string, number> }>({ key: '', widths: {} });
  useReloadOnReturn(() => void reload());
  if (state.status !== 'ready' || state.data.lines.length === 0) return null;
  const { total_paid_cents: total, held_cents: held } = state.data;
  const onlyHeld = total === 0 && held > 0;
  const label = t('payments.titles.booking');
  const amount = onlyHeld ? heldLabel(held) : formatEuros(total);
  // What the hidden copy measured, for these words (a new amount or language measures again).
  const measureKey = `${label}|${amount}`;
  const widths = measured.key === measureKey ? measured.widths : {};
  const ready = rowWidth > 0 && label in widths && amount in widths;
  // Between the circle and the chevron, a gap after and before them.
  const middle = rowWidth - space.sm - space.md - 2 * controlSize.circle.md - 2 * space.md;
  const sideBySide = !ready || widths[label] + space.md + widths[amount] <= middle;

  const onCopy = (text: string) => (e: LayoutChangeEvent) => {
    const width = e.nativeEvent.layout.width;
    setMeasured((current) => {
      const base = current.key === measureKey ? current.widths : {};
      return base[text] === width ? current : { key: measureKey, widths: { ...base, [text]: width } };
    });
  };

  return (
    <Pressable
      testID="booking-detail-your-payments"
      accessibilityRole="button"
      accessibilityLabel={t('payments.bookingPayments.yourPaymentsLabel', { amount: onlyHeld ? spokenHeld(held) : spokenEuros(total) })}
      onPress={() => router.push({ pathname: '/account/payments/booking/[id]', params: { id: bookingId } })}
      onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}
      style={[styles.row, !ready && styles.hidden]}>
      {/* The hidden copy: the label and the amount each on one line, out of the flow, never seen or read. */}
      <View
        key={measureKey}
        style={styles.measure}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {[label, amount].map((text) => (
          <View key={text} style={styles.measureCopy}>
            <Text testID="your-payments-measure" variant="headline" tabular={text === amount} onLayout={onCopy(text)}>
              {text}
            </Text>
          </View>
        ))}
      </View>
      <View style={styles.rowCircle} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <IconSymbol name="creditcard.fill" size={ICON.regular} color={colors.ink} />
      </View>
      <View testID="booking-detail-your-payments-text" style={[styles.rowText, !sideBySide && styles.rowTextStacked]}>
        <Text variant="headline" style={sideBySide && styles.grow}>
          {label}
        </Text>
        <Text variant="headline" tabular>
          {amount}
        </Text>
      </View>
      <View style={styles.chevron} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <IconSymbol name="chevron.right" size={ICON.small} color={colors.ink} />
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  grow: { flex: 1, gap: space.xs },
  center: { alignItems: 'center' },
  hero: {
    backgroundColor: colors.night,
    borderRadius: radius.hero,
    padding: space.xl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
  },
  initials: {
    width: controlSize.circle.quick,
    height: controlSize.circle.quick,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space.lg, gap: space.lg },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  divider: { height: hairline, backgroundColor: colors.border },
  totalRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  info: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  infoCircle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.infoLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.sm,
    paddingRight: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  hidden: { opacity: 0 },
  measure: { position: 'absolute', left: 0, top: 0, opacity: 0 },
  measureCopy: { alignSelf: 'flex-start' },
  // Side by side, the label takes what the amount leaves; stacked, the amount sits under it.
  rowText: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowTextStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.xs },
  rowCircle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevron: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
