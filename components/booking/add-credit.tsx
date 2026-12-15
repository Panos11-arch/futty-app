// R7b: Add credit (spec 13 "Credit pays the service fee; adding credit",
// decided by Panos on 2 December; R6 Payments' look). A player buys credit
// at one venue: €10, €20, €50, €100 or another amount within the server's
// limits, by card, Apple Pay or Google Pay (Stripe's payment sheet). No fee
// now: the fee is paid when they book. The credit is issued by the verified
// webhook, so after the sheet the screen waits for the server to say paid.
// Every amount, limit and date shown is the server's; the app sends only
// the venue and the amount chosen.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import {
  Avatar,
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  SectionHeader,
  SkeletonText,
  Text,
  TextField,
} from '@/components/ui';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { payOwedAction } from '@/components/booking/checkout-parts';
import {
  addedTitle,
  amountAllowed,
  expiresAtLine,
  expiresLine,
  fetchCreditVenues,
  limitsLine,
  owedMessage,
  parseEuros,
  payError,
  payLabel,
  slowCredit,
  startCreditPurchase,
  startError,
  summaryTitle,
  useCreditOptions,
  waitForCredit,
  type CreditOptions,
  type CreditVenue,
  type MyCreditPurchase,
} from '@/lib/credit-purchase';
import { haptic } from '@/lib/haptics';
import { cityLabel } from '@/lib/city-label';
import { useTranslation } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { spokenEuros } from '@/lib/payments-activity';
import { makeStyles, useTheme } from '@/lib/theme';
import { walletPayOptions } from '@/lib/wallet-pay';

/** Stripe's payment sheet, as usePaymentSheet gives it (tests pass a fake). */
export type CreditSheet = {
  init: (
    params: {
      paymentIntentClientSecret: string;
      customerId: string;
      customerEphemeralKeySecret: string;
      merchantDisplayName: string;
    } & typeof walletPayOptions,
  ) => Promise<{ error?: { message: string } }>;
  present: () => Promise<{ error?: { code: string; message: string } }>;
};

export type AddCreditProps = {
  /** Opened from a venue (its page, or its row in Payments); else the picker. */
  venueId: string | null;
  sheet: CreditSheet;
  onPayOwed: () => void;
  onDone: () => void;
  /** For tests: how the screen waits for the credit. */
  wait?: typeof waitForCredit;
};

type Picked = { venue_id: string; venue_name: string };

type Phase =
  | { step: 'choose' }
  | { step: 'paying' }
  | { step: 'adding' }
  | { step: 'added'; purchase: MyCreditPurchase }
  | { step: 'slow' };

export function AddCredit({ venueId, sheet, onPayOwed, onDone, wait = waitForCredit }: AddCreditProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [picked, setPicked] = useState<Picked | null>(null);
  const shownVenue = venueId ?? picked?.venue_id ?? null;
  const options = useCreditOptions(shownVenue);
  const [preset, setPreset] = useState<number | null>(null);
  const [other, setOther] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ step: 'choose' });
  const [error, setError] = useState<string | null>(null);
  const [owed, setOwed] = useState<string | null>(null);

  if (options.state.status === 'loading') {
    return (
      <View testID="add-credit-skeleton" style={styles.screen}>
        <View style={styles.content}>
          <SkeletonText lines={3} />
        </View>
      </View>
    );
  }
  if (options.state.status === 'error') {
    return (
      <View style={styles.screen}>
        <View style={styles.content}>
          <Banner tone="danger" message={options.state.message} action={{ label: t('ui.tryAgain'), onPress: () => void options.reload() }} />
        </View>
      </View>
    );
  }
  const rules = options.state.data;
  if (!rules.enabled) {
    return (
      <View style={styles.screen} testID="add-credit-off">
        <EmptyState icon="creditcard.fill" message={t('payments.credit.errors.credit_purchase_disabled')} />
      </View>
    );
  }

  if (phase.step === 'adding') {
    return (
      <View style={[styles.screen, styles.center]} testID="add-credit-adding">
        <AddingIndicator />
        <Text variant="headline" accessibilityLiveRegion="polite">
          {t('payments.credit.adding')}
        </Text>
      </View>
    );
  }
  if (phase.step === 'added' || phase.step === 'slow') {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        {phase.step === 'added' ? (
          <View testID="add-credit-added" style={styles.hero} accessible accessibilityLiveRegion="polite">
            <Text variant="display" tone="onNight" tabular>
              {addedTitle(phase.purchase.amount_cents)}
            </Text>
            <Text variant="headline" tone="onNight">
              {phase.purchase.venue_name}
            </Text>
            <Text variant="callout" tone="onNightMuted" accessibilityLabel={t('payments.credit.creditHereLabel', { amount: spokenEuros(phase.purchase.available_cents) })}>
              {t('payments.credit.creditHere', { amount: formatEuros(phase.purchase.available_cents) })}
            </Text>
            {phase.purchase.credit_expires_at ? (
              <Text variant="callout" tone="onNightMuted">
                {expiresAtLine(phase.purchase.credit_expires_at)}
              </Text>
            ) : null}
          </View>
        ) : (
          <Banner tone="info" message={slowCredit()} />
        )}
        <Button testID="add-credit-done" label={t('ui.close')} onPress={onDone} />
      </ScrollView>
    );
  }

  const venue: Picked | null = rules.venue ?? picked;
  const amount = other !== null ? parseEuros(other) : preset;
  const allowed = amountAllowed(rules, amount);
  const sells = rules.venue?.sells_credit ?? false;
  const otherError = other !== null && other.trim() !== '' && !allowed ? t('payments.credit.errors.credit_amount_invalid') : undefined;

  async function pay() {
    if (!venue || !allowed || amount === null || phase.step !== 'choose') return;
    setError(null);
    setOwed(null);
    setPhase({ step: 'paying' });
    const started = await startCreditPurchase(venue.venue_id, amount);
    if (!started.ok) {
      setPhase({ step: 'choose' });
      haptic.error();
      if (started.code === 'player_in_debt') {
        setOwed(owedMessage(rules.owed_cents));
        void options.reload();
      } else {
        setError(started.message);
      }
      return;
    }
    const { error: initError } = await sheet.init({
      merchantDisplayName: 'Futty',
      ...walletPayOptions,
      paymentIntentClientSecret: started.clientSecret,
      customerId: started.customerId,
      customerEphemeralKeySecret: started.ephemeralKey,
    });
    if (initError) {
      setPhase({ step: 'choose' });
      setError(startError());
      return;
    }
    const { error: presentError } = await sheet.present();
    if (presentError) {
      setPhase({ step: 'choose' });
      if (presentError.code !== 'Canceled') {
        haptic.error();
        setError(payError());
      }
      return;
    }
    setPhase({ step: 'adding' });
    const result = await wait(started.purchaseId);
    if (result.status === 'paid') {
      haptic.success();
      setPhase({ step: 'added', purchase: result.purchase });
    } else {
      setPhase({ step: 'slow' });
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {venue ? (
        <VenueRow
          name={venue.venue_name}
          availableCents={rules.venue?.available_cents ?? null}
          onChange={venueId ? undefined : () => setPicked(null)}
        />
      ) : (
        <VenuePicker onPick={setPicked} />
      )}

      {rules.in_debt || owed ? (
        <Banner
          tone="warning"
          message={owed ?? owedMessage(rules.owed_cents)}
          action={payOwedAction(onPayOwed)}
        />
      ) : null}

      {venue && rules.venue && !sells ? (
        <Banner tone="info" message={t('payments.credit.errors.venue_not_selling_credit')} />
      ) : null}

      {venue && sells && !rules.in_debt ? (
        <>
          <View style={styles.section}>
            <SectionHeader title={t('payments.credit.amount')} />
            <View style={styles.chips} testID="add-credit-presets">
              {rules.presets.map((cents) => (
                <Chip
                  key={cents}
                  testID={`add-credit-preset-${cents}`}
                  label={formatEuros(cents)}
                  selected={other === null && preset === cents}
                  onPress={() => {
                    setPreset(cents);
                    setOther(null);
                  }}
                />
              ))}
              <Chip
                testID="add-credit-other"
                label={t('payments.credit.otherAmount')}
                selected={other !== null}
                onPress={() => setOther((value) => value ?? '')}
              />
            </View>
            {other !== null ? (
              <TextField
                testID="add-credit-other-input"
                label={t('payments.credit.otherAmountEuros')}
                value={other}
                onChangeText={setOther}
                keyboardType="decimal-pad"
                helper={limitsLine(rules)}
                error={otherError}
                autoFocus
              />
            ) : (
              <Text variant="callout" tone="inkMuted" testID="add-credit-limits">
                {limitsLine(rules)}
              </Text>
            )}
          </View>

          {allowed ? <Summary amount={amount} venueName={venue.venue_name} rules={rules} /> : null}

          {error ? (
            <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="add-credit-error">
              {error}
            </Text>
          ) : null}

          <Button
            testID="add-credit-pay"
            label={allowed ? payLabel(amount) : t('payments.credit.chooseAmount')}
            onPress={() => void pay()}
            loading={phase.step === 'paying'}
            disabled={!allowed || phase.step === 'paying'}
          />
        </>
      ) : null}
    </ScrollView>
  );
}

function AddingIndicator() {
  const { colors } = useTheme();
  return <ActivityIndicator color={colors.ink} accessibilityElementsHidden />;
}

function VenueRow({ name, availableCents, onChange }: { name: string; availableCents: number | null; onChange?: () => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.section}>
      <View
        testID="add-credit-venue"
        style={styles.pillRow}
        accessible
        accessibilityLabel={
          availableCents === null ? name : t('payments.credit.venueLabel', { name, amount: spokenEuros(availableCents) })
        }>
        <Avatar name={name} size={controlSize.circle.md} />
        <View style={styles.grow}>
          <Text variant="headline">{name}</Text>
          {availableCents !== null ? (
            <Text variant="callout" tone="inkMuted" testID="add-credit-venue-credit">
              {t('payments.credit.creditHere', { amount: formatEuros(availableCents) })}
            </Text>
          ) : null}
        </View>
      </View>
      {onChange ? (
        <Button testID="add-credit-change-venue" label={t('payments.credit.changeVenue')} variant="secondary" size="sm" onPress={onChange} />
      ) : null}
    </View>
  );
}

function VenuePicker({ onPick }: { onPick: (venue: Picked) => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [venues, setVenues] = useState<CreditVenue[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setFailed(false);
    fetchCreditVenues(query).then(
      (list) => live && setVenues(list),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [query, attempt]);

  return (
    <View style={styles.section} testID="add-credit-picker">
      <SectionHeader title={t('payments.credit.chooseVenue')} />
      <TextField
        testID="add-credit-search"
        label={t('payments.credit.searchVenues')}
        variant="search"
        value={query}
        onChangeText={setQuery}
        onClear={() => setQuery('')}
      />
      {failed ? (
        <Banner tone="danger" message={t('payments.credit.venuesLoadFailed')} action={{ label: t('ui.tryAgain'), onPress: () => setAttempt((n) => n + 1) }} />
      ) : venues === null ? (
        <SkeletonText lines={3} />
      ) : venues.length === 0 ? (
        <Text variant="callout" tone="inkMuted" testID="add-credit-no-venues">
          {t('payments.credit.noVenues')}
        </Text>
      ) : (
        venues.map((v) => (
          <Pressable
            key={v.venue_id}
            testID={`add-credit-venue-${v.venue_id}`}
            accessibilityRole="button"
            accessibilityLabel={
              v.available_cents > 0 ? t('payments.credit.pickLabel', { name: v.venue_name, amount: spokenEuros(v.available_cents) }) : v.venue_name
            }
            onPress={() => onPick({ venue_id: v.venue_id, venue_name: v.venue_name })}
            style={styles.pillRow}>
            <Avatar name={v.venue_name} size={controlSize.circle.md} />
            <View style={styles.grow}>
              <Text variant="headline">{v.venue_name}</Text>
              {v.city ? (
                <Text variant="callout" tone="inkMuted">
                  {cityLabel(v.city)}
                </Text>
              ) : null}
            </View>
            {v.available_cents > 0 ? (
              <Text variant="headline" tabular>
                {formatEuros(v.available_cents)}
              </Text>
            ) : null}
          </Pressable>
        ))
      )}
    </View>
  );
}

function Summary({ amount, venueName, rules }: { amount: number; venueName: string; rules: CreditOptions }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <Card testID="add-credit-summary" style={styles.summary}>
      <Text variant="headline" testID="add-credit-summary-title">
        {summaryTitle(amount, venueName)}
      </Text>
      <Text variant="callout" tone="inkMuted">
        {t('payments.credit.onlyHere')}
      </Text>
      <Text variant="callout" tone="inkMuted" testID="add-credit-expiry">
        {expiresLine(rules.expires_on)}
      </Text>
      <Text variant="callout" tone="inkMuted">
        {t('payments.credit.noFeeNow')}
      </Text>
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.lg, padding: space.lg, paddingBottom: space.xxl },
  center: { alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.lg },
  section: { gap: space.md },
  grow: { flex: 1, gap: space.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.sm,
    paddingRight: space.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  summary: { gap: space.sm },
  // The one night hero (radius 28), as Payments.
  hero: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.xl, gap: space.sm },
}));
