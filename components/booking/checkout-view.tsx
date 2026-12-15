// Checkout, Booking v2 (B2; spec 13 "Booking modes (Booking v2)", "How each
// side pays"; spec 15 Words rules; the agreed 04-payment-sheet design). The
// pitch list, whole or half pitch, the ways to pay, cash, credit, the
// cancellation line and Pay. Every amount is the server's (booking_quote_v2,
// venue_free_pitches; credit from booking_quote), shown as it is. The player
// only chooses; the app never sends a price.
import { type ReactNode, useState } from 'react';
import { ScrollView, Switch, useWindowDimensions, View } from 'react-native';

import { ChoiceCard, PitchRow, WayRow } from '@/components/booking/checkout-choice';
import { FactPill, FactRow } from '@/components/booking/booking-pills';
import {
  cashSentence,
  debtLine,
  IfYouPayNow,
  NonRefundableNotice,
  payLabel,
  payOwedAction,
} from '@/components/booking/checkout-parts';
import {
  Banner,
  Button,
  Chip,
  EmptyState,
  PriceBreakdown,
  SectionHeader,
  SkeletonBlock,
  SkeletonText,
  StickyActionBar,
  Text,
} from '@/components/ui';
import { PayErrorLine } from '@/components/booking/pay-error-line';
import { AskTinaButton } from '@/components/futty-ai/tina-avatar';
import { space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { timeToMin } from '@/lib/booking';
import type { PaymentMode } from '@/lib/booking-actions';
import type { PayOptions } from '@/lib/booking-checkout';
import { cyprusDateLabel, showNonRefundable, useNow, type LoadState } from '@/lib/booking-search';
import {
  cashOffered,
  checkoutAmountsV2,
  checkoutMoments,
  creditOffered,
  guaranteeCents,
  guaranteeLine,
  KIND_LINES,
  losersPayLine,
  losersPayOffered,
  modeForWay,
  pitchDetails,
  wayLine,
  wayPriceParts,
  type BookingKind,
  type CheckoutData,
  type FreePitch,
  type WayToPay,
} from '@/lib/booking-v2';
import { formatEuros } from '@/lib/money/format';
import { t, useTranslation } from '@/lib/i18n';
import { minutesWords, ruleText } from '@/lib/rules';
import { formatDate } from '@/lib/i18n/format';
import { gameFormatLabel } from '@/lib/i18n/game-format';

export type CheckoutPayChoice = {
  mode: PaymentMode;
  kind: BookingKind;
  pitchIds: string[];
  pay: PayOptions;
  /** B1d: Losers pay on a half pitch. */
  losersPay?: boolean;
};

/** The choice sent with the Pay that created a held booking, with its pitch
 *  (null when the list didn't have it): the checkout starts from it when it's
 *  opened again while the booking is held. */
export type HeldChoice = CheckoutPayChoice & { pitch: FreePitch | null };

export type CheckoutViewProps = {
  venueName: string;
  quote: LoadState<CheckoutData>;
  /** venue_free_pitches for the slot; reloaded when a pitch is taken. */
  pitches: LoadState<FreePitch[]>;
  onRetry: () => void;
  onPay: (choice: CheckoutPayChoice) => void;
  paying: boolean;
  /** A Pay error: one line right above Pay (PayErrorLine). */
  error: string | null;
  /** Where the error line goes when tapped ("See My bookings"); none: not a link. */
  onErrorPress?: () => void;
  /** Opens "Pay what I owe" from the debt line. */
  onPayOwed?: () => void;
  /** A booking is already held for this checkout, so the choices are fixed. */
  bookingHeld: boolean;
  /** While a booking is held: the choice it was made with. The checkout shows
   *  exactly that, locked, and Pay resumes the booking with it. */
  heldChoice?: HeldChoice | null;
  /** For tests; the screen uses the clock. */
  now?: Date;
  /** The weather strip for the game's hours (P11). Nothing renders until one is passed in. */
  weather?: ReactNode;
  /** 'sheet': the payment sheet on the venue page (S5, 04-payment-sheet).
   *  The sheet titles itself with the day and time, and the pitch was chosen
   *  on the venue page (pitchKey), so there is no pitch list; Pay is a
   *  full-width button instead of the sticky bar. */
  variant?: 'screen' | 'sheet';
  /** The chosen pitch's ids, joined with commas (the sheet). */
  pitchKey?: string | null;
  /** The "?" beside the booking line (S13A, the payment sheet): opens a new Futty AI chat. */
  onHelp?: () => void;
  /** S20, Team vs team: the choice the checkout starts on ('whole' by
   *  default). Half applies only while the server offers it. */
  initialKind?: BookingKind;
  /** Back from the phone ask (retest 14 December): the choice it
   *  interrupted, chosen again when the checkout opens: the pitch, the kind,
   *  the way to pay, Losers pay, credit and cash. Nothing is locked (no
   *  booking was made), and the non-refundable tick isn't carried over. */
  startChoice?: CheckoutPayChoice | null;
};

/** "Thu 26 Nov · 20:00" (a Cyprus calendar day, read as such). */
export function dayTimeLabel(day: string, start: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = formatDate(new Date(Date.UTC(y, m - 1, d)), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  return `${date.replace(',', '')} · ${start.slice(0, 5)}`;
}

// Spec 13, "When money is held and taken" rule 5: an unpaid booking is
// released when the payment window (app_rules.payment_window_minutes) ends.
export function heldLine(): string {
  return ruleText(
    (r) => t('payments.checkout.held', { minutes: minutesWords(r.payment_window_minutes) }),
    t('payments.checkout.heldAny'),
  );
}

/** How much of the screen the sheet's choices may fill before they scroll. */
const SHEET_SCROLL_SHARE = 0.6;

// N4b-4c: titleKey is a key in lib/i18n's words files.
const WAYS: { way: WayToPay; titleKey: string; testID: string }[] = [
  // These testIDs are the ones .maestro/flows have always used.
  { way: 'pay_all', titleKey: 'payments.checkout.payAll', testID: 'checkout-who-pay-all' },
  { way: 'pay_for_myself', titleKey: 'payments.checkout.payMine', testID: 'checkout-who-each-pays' },
];

export function CheckoutView(props: CheckoutViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { quote } = props;
  if (quote.status === 'loading') {
    return (
      <View style={styles.screen}>
        <View style={styles.content}>
          <SkeletonText lines={2} variant="headline" />
          <SkeletonBlock width="100%" height={56} rounded="control" />
          <SkeletonBlock width="100%" height={120} />
        </View>
      </View>
    );
  }
  if (quote.status === 'error') {
    return (
      <View style={styles.screen}>
        <EmptyState icon="exclamationmark.circle.fill" message={quote.message} action={{ label: t('ui.tryAgain'), onPress: props.onRetry }} />
      </View>
    );
  }
  return <CheckoutReady {...props} data={quote.data} />;
}

function CheckoutReady({
  venueName,
  data,
  pitches,
  onRetry,
  onPay,
  paying,
  error,
  onErrorPress,
  onPayOwed,
  bookingHeld,
  heldChoice = null,
  now: nowOverride,
  weather,
  variant = 'screen',
  pitchKey: chosenKey = null,
  onHelp,
  initialKind = 'whole',
  startChoice = null,
}: Omit<CheckoutViewProps, 'quote'> & { data: CheckoutData }) {
  const inSheet = variant === 'sheet';
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { quote } = data;
  const clock = useNow();
  const now = nowOverride ?? clock;

  const [pitchKey, setPitchKey] = useState<string | null>(() => startChoice?.pitchIds.join(',') ?? null);
  const [kindChoice, setKind] = useState<BookingKind>(startChoice?.kind ?? initialKind);
  const [wayChoice, setWay] = useState<WayToPay | null>(() =>
    startChoice ? (startChoice.mode === 'pay_all' ? 'pay_all' : 'pay_for_myself') : null,
  );
  const [losersChoice, setLosers] = useState(startChoice?.losersPay === true);
  const [credit, setCredit] = useState(startChoice?.pay.useCredit === true);
  const [cash, setCash] = useState(startChoice?.pay.method === 'cash');
  const [accepted, setAccepted] = useState(false);

  // A booking held for this checkout: exactly the choice it was made with,
  // even when the checkout was mounted again since (the sheet closed and
  // opened). Only the non-refundable tick isn't carried over.
  const held = bookingHeld ? heldChoice : null;
  const heldKey = held ? held.pitchIds.join(',') : null;

  // The chosen pitch, or the first free one (also when the chosen one was
  // taken). In the sheet the venue page chose it: none if it's gone. A held
  // booking's pitch is no longer free (the booking has it), so it comes from
  // the held choice.
  const free = pitches.status === 'ready' ? pitches.data : [];
  const heldPitch: FreePitch | null = held
    ? (free.find((p) => p.pitch_ids.join(',') === heldKey) ??
      held.pitch ?? { pitch_ids: held.pitchIds, label: '', kind: 'pitch', surface: null, indoor: null, price_cents: 0 })
    : null;
  const listed = heldPitch && !free.includes(heldPitch) ? [heldPitch, ...free] : free;
  const pitch =
    heldPitch ??
    (inSheet
      ? (free.find((p) => p.pitch_ids.join(',') === chosenKey) ?? null)
      : (free.find((p) => p.pitch_ids.join(',') === pitchKey) ?? free[0] ?? null));
  const pitchGone = inSheet && pitches.status === 'ready' && pitch === null;
  // The demo venue (spec 13 "Demo venue"): Pay at venue is the only way to
  // pay: Pay for myself with the pitch in cash at the venue, nothing by card.
  const demo = quote.demo === true;
  // Half only while the server offers it.
  const kind: BookingKind = held ? held.kind : quote.half.available ? kindChoice : 'whole';
  const way: WayToPay | null = held ? (held.mode === 'pay_all' ? 'pay_all' : 'pay_for_myself') : demo ? 'pay_for_myself' : wayChoice;

  // B1d: Losers pay, a half pitch only, where the server offers it.
  const losersPay = held ? held.losersPay === true : losersChoice && losersPayOffered(quote, kind);
  const creditOn = held ? held.pay.useCredit : !demo && credit && !losersPay && creditOffered(data.credit, { kind, way });
  const cashShown = (held?.pay.method === 'cash') || (cashOffered(quote, { kind, way }) && !creditOn);
  const cashOn = held ? held.pay.method === 'cash' : demo || (cash && cashShown);
  const choice = { kind, way, cash: cashOn, credit: creditOn, losersPay };
  const amounts = checkoutAmountsV2(data, choice);
  const guarantee = guaranteeCents(quote, choice);
  const nonRefundable = showNonRefundable(quote, now);
  // QA 24 November, T2: Losers pay takes nothing before the result, so its
  // bar says what's held, not paid.
  const holding = losersPay && kind === 'half';
  const totalLabel = holding
    ? t('payments.checkout.heldUntilResult')
    : amounts && (amounts.cashCents !== null || creditOn)
      ? t('payments.checkout.byCardNow')
      : t('ui.total');

  const canPay =
    way !== null && amounts !== null && pitch !== null && !quote.in_debt && (!nonRefundable || accepted) && !paying;
  const actionLabel = amounts
    ? holding
      ? t('booking.detail.hold', { amount: formatEuros(amounts.totalCents) })
      : payLabel(amounts.totalCents, demo ? t('payments.checkout.book') : undefined)
    : t('booking.opposition.chooseWhoPays');

  const submit = () => {
    if (!canPay || !way || !pitch) return;
    onPay({
      mode: modeForWay(way),
      kind,
      pitchIds: pitch.pitch_ids,
      pay: { method: cashOn ? 'cash' : 'card', acceptNonRefundable: nonRefundable && accepted, useCredit: creditOn },
      ...(losersPay ? { losersPay: true } : {}),
    });
  };

  const choose = <T,>(set: (v: T) => void) => (v: T) => {
    if (!bookingHeld) set(v);
  };

  const sheetHeight = useWindowDimensions().height * SHEET_SCROLL_SHARE;
  const minutes = timeToMin(quote.end_time) - timeToMin(quote.start_time);
  // R5a: one fact per grey pill.
  const facts = [venueName, pitch?.label || null, gameFormatLabel(quote.format), t('cancel.duration.minutes', { m: minutes })].filter((f): f is string => Boolean(f));

  return (
    <View style={inSheet ? styles.sheet : styles.screen}>
      <ScrollView
        style={inSheet ? { maxHeight: sheetHeight } : undefined}
        contentContainerStyle={inSheet ? styles.sheetContent : styles.content}>
        <View style={styles.header}>
          {inSheet ? null : (
            <Text variant="title" accessibilityRole="header" tabular>
              {dayTimeLabel(quote.day, quote.start_time)}
            </Text>
          )}
          <View style={styles.subtitleRow}>
            <View testID="checkout-facts" style={styles.subtitle}>
              <FactRow>
                {facts.map((fact) => (
                  <FactPill key={fact} label={fact} />
                ))}
              </FactRow>
            </View>
            {onHelp ? (
              <AskTinaButton testID="checkout-ask-ai" accessibilityLabel={t('ai.ask')} onPress={onHelp} />
            ) : null}
          </View>
        </View>

        {quote.in_debt ? <Banner tone="danger" message={debtLine()} action={payOwedAction(onPayOwed)} /> : null}

        {weather ? <View testID="checkout-weather">{weather}</View> : null}

        {pitchGone ? (
          <View testID="checkout-pitch-gone">
            <Banner tone="danger" message={t('payments.checkout.pitchGone')} />
          </View>
        ) : null}

        {inSheet ? null : (
          <View style={styles.section}>
            <SectionHeader title={t('booking.v2.pitch')} />
            {pitches.status === 'loading' ? (
              <SkeletonBlock width="100%" height={56} rounded="control" />
            ) : pitches.status === 'error' ? (
              <Banner tone="danger" message={pitches.message} action={{ label: t('ui.tryAgain'), onPress: onRetry }} />
            ) : listed.length === 0 ? (
              <View testID="checkout-pitches-empty">
                <Text variant="body" tone="inkMuted">
                  {t('venuePage.book.noPitch')}
                </Text>
              </View>
            ) : (
              listed.map((p, i) => (
                <PitchRow
                  key={p.pitch_ids.join(',')}
                  testID={`checkout-pitch-${i + 1}`}
                  label={p.label}
                  details={pitchDetails(p)}
                  price={formatEuros(p.price_cents)}
                  selected={p === pitch}
                  locked={bookingHeld}
                  onPress={() => choose(setPitchKey)(p.pitch_ids.join(','))}
                />
              ))
            )}
          </View>
        )}

        {inSheet ? <SectionHeader title={t('booking.v2.pitch')} /> : null}
        <View style={styles.row}>
          <ChoiceCard
            testID="checkout-kind-whole"
            title={t('booking.v2.wholePitch')}
            line={KIND_LINES.whole}
            selected={kind === 'whole'}
            locked={bookingHeld}
            onPress={() => choose(setKind)('whole')}
          />
          {quote.half.available ? (
            <ChoiceCard
              testID="checkout-kind-half"
              title={t('payments.checkout.halfPitch')}
              line={KIND_LINES.half}
              selected={kind === 'half'}
              locked={bookingHeld}
              onPress={() => choose(setKind)('half')}
            />
          ) : null}
        </View>

        {losersPayOffered(quote, kind) ? (
          <View style={styles.option}>
            <View style={styles.switchRow}>
              <Text variant="body" style={styles.switchLabel}>
                {t('payments.activity.losersPay')}
              </Text>
              <Switch
                testID="checkout-losers-pay"
                accessibilityLabel={t('payments.activity.losersPay')}
                value={losersPay}
                disabled={bookingHeld}
                onValueChange={(on) => choose(setLosers)(on)}
                trackColor={{ true: colors.brand, false: colors.border }}
                thumbColor={colors.surface}
              />
            </View>
            {losersPay ? (
              <View testID="checkout-losers-pay-line">
                <Text variant="callout" tone="inkMuted">
                  {losersPayLine(quote, way)}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionHeader title={t('payments.checkout.whoPays')} />
          <View style={styles.ways}>
            {WAYS.filter((w) => !demo || w.way === 'pay_for_myself').map((w) => (
              <WayRow
                key={w.way}
                testID={w.testID}
                title={t(w.titleKey)}
                price={demo ? undefined : wayPriceParts(quote, kind, w.way, losersPay)}
                line={wayLine(kind, w.way, losersPay)}
                selected={way === w.way}
                locked={bookingHeld}
                onPress={() => choose(setWay)(w.way)}
              />
            ))}
          </View>
          {guarantee !== null ? (
            <View testID="checkout-guarantee">
              <Text variant="callout" tone="inkMuted">
                {guaranteeLine(guarantee)}
              </Text>
            </View>
          ) : null}
          {cashShown ? (
            <View style={styles.switchRow}>
              <Text variant="body" style={styles.switchLabel}>
                {t('payments.checkout.cash')}
              </Text>
              <Switch
                testID="checkout-cash"
                accessibilityLabel={t('payments.checkout.cash')}
                value={cashOn}
                disabled={bookingHeld || demo}
                onValueChange={(on) => choose(setCash)(on)}
                trackColor={{ true: colors.brand, false: colors.border }}
                thumbColor={colors.surface}
              />
            </View>
          ) : null}
          {!demo && creditOffered(data.credit, { kind, way }) && !cashOn && !losersPay ? (
            <View style={styles.option}>
              <Chip
                testID="checkout-credit"
                label={t('payments.checkout.useCredit', { amount: formatEuros(data.credit!.available_cents) })}
                selected={creditOn}
                onPress={() => choose(setCredit)(!credit)}
              />
              {data.credit!.expires_at ? (
                <Text variant="caption" tone="inkMuted">
                  {t('payments.checkout.creditExpires', { date: cyprusDateLabel(data.credit!.expires_at) })}
                </Text>
              ) : null}
            </View>
          ) : null}
          {bookingHeld ? (
            <Text variant="callout" tone="inkMuted">
              {heldLine()}
            </Text>
          ) : null}
        </View>

        {amounts ? (
          <View style={styles.section} testID="checkout-price">
            {demo ? null : <PriceBreakdown lines={amounts.lines} totalCents={amounts.totalCents} totalLabel={totalLabel} />}
            {amounts.cashCents !== null ? (
              <Text variant="callout">{cashSentence(amounts.totalCents, amounts.cashCents)}</Text>
            ) : null}
          </View>
        ) : null}

        {nonRefundable ? (
          <NonRefundableNotice terms={quote.cancellation} accepted={accepted} onToggle={() => setAccepted((a) => !a)} />
        ) : null}

        {/* Nothing is at stake at the demo venue: free to cancel at any time.
            P1b: the server's three moments "If you pay now", above Pay. */}
        {demo || !quote.cancellation_moments ? null : (
          <IfYouPayNow
            testID="checkout-cancellation"
            kickoffAt={quote.kickoff_at}
            now={now}
            // Bug 8: counted from the payment, as app_rules' free minutes.
            freeMinutes={quote.cancellation.free_minutes}
            {...checkoutMoments(quote.cancellation_moments, choice, quote.whole.cash)}
          />
        )}
      </ScrollView>
      <View testID="checkout-footer" style={inSheet ? styles.sheetFooter : undefined}>
        {error ? (
          <View style={inSheet ? undefined : styles.errorLine}>
            <PayErrorLine testID="checkout-error" message={error} onPress={onErrorPress} />
          </View>
        ) : null}
        {inSheet ? (
          <Button testID="checkout-pay" label={actionLabel} onPress={submit} loading={paying} disabled={!canPay} fullWidth />
        ) : (
          <StickyActionBar
            actionTestID="checkout-pay"
            totalCents={demo ? undefined : amounts?.totalCents}
            totalLabel={totalLabel}
            actionLabel={actionLabel}
            loading={paying}
            disabled={!canPay}
            onPress={submit}
          />
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl },
  sheet: { gap: space.lg },
  sheetContent: { gap: space.xl, paddingBottom: space.md },
  header: { gap: space.xs },
  subtitleRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  subtitle: { flex: 1 },
  section: { gap: space.md },
  row: { flexDirection: 'row', gap: space.md },
  ways: { gap: space.sm },
  option: { gap: space.xs },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  switchLabel: { flex: 1 },
  sheetFooter: { gap: space.sm },
  errorLine: { paddingHorizontal: space.lg, paddingTop: space.sm },
}));
