// The venue dashboard's Money screen (P6d; docs/specs/13-payments-bookings.md
// "Venue dashboard", Revenue). Revenue by source (app card, app cash, walk-in,
// phone) for a day, a week or a month, with Futty's and Stripe's figures
// beside the venue's, the totals, and the walk-ins charged at a price other
// than the venue's. Every amount is a field venue_revenue returned, shown as
// it came: the screen adds nothing up. "Export CSV" calls
// venue_revenue_export once and shares the file; "Export payouts CSV" does
// the same with venue_payouts_export, for the payouts sent in the same period
// (lib/revenue-export.ts).
//
// R5b (Futty Redesign 2, like 16 Payments and 18 Your payments): a night hero
// with the period, its arrows and the venue's total, Futty's and Stripe's
// figures as translucent pills; then each source as a pill row with its
// circle in front and the venue's amount at the end, the other figures as
// small pills under it. The exports are two pills sharing a row.
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import {
  Banner,
  Button,
  EmptyState,
  IconButton,
  ListRow,
  SectionHeader,
  SegmentedControl,
  SkeletonBlock,
  Text,
  type IconSymbolName,
} from '@/components/ui';
import { FactPill, FactRow, IconCircle, NightHero } from '@/components/venue/venue-parts';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { spokenEuros } from '@/lib/payments-activity';
import { useLoad } from '@/lib/booking-search';
import { formatEuros } from '@/lib/money/format';
import type { RevenueSource, RevenueTotals } from '@/lib/money/revenue-csv';
import { exportPayoutsCsv, exportRevenueCsv } from '@/lib/revenue-export';
import {
  appFeeSummary,
  canStepForward,
  describeMoneyError,
  fetchRevenue,
  formatDay,
  periodLabel,
  periodStart,
  revenueSourceLabel,
  stepPeriod,
  type Period,
  type PriceOverride,
  type RevenueScreen,
} from '@/lib/venue-money';
import { cyprusToday, hhmm } from '@/lib/venue-today';

const PERIODS: Period[] = ['day', 'week', 'month'];

const SOURCE_ICON: Record<RevenueSource, IconSymbolName> = {
  app_card: 'creditcard.fill',
  app_cash: 'bag.fill',
  walk_in: 'person.fill',
  phone: 'phone.fill',
};

const entries = (n: number) => tCount('venueMoney.money.entries', n);

/** A figure as a small pill: "Futty €0.45", the amount read as words. */
function FigurePill({ label, cents, testID, onNight }: { label: string; cents: number; testID: string; onNight?: boolean }) {
  return (
    <FactPill
      testID={testID}
      onNight={onNight}
      label={t('venueMoney.money.figure', { label, amount: formatEuros(cents) })}
      accessibilityLabel={t('venueMoney.money.figure', { label, amount: spokenEuros(cents) })}
    />
  );
}

/** A source: its circle, name and entries, the venue's amount at the end, Futty's and Stripe's under it. */
function SourceRow({ source, totals }: { source: RevenueSource; totals: RevenueTotals }) {
  const styles = useStyles();
  const label = revenueSourceLabel(source);
  return (
    <View testID={`revenue-row-${source}`} style={styles.row}>
      <View style={styles.rowTop}>
        <IconCircle icon={SOURCE_ICON[source]} tone={totals.venue_cents > 0 ? 'positive' : 'neutral'} />
        <View style={styles.grow}>
          <Text variant="headline">{label}</Text>
          <Text variant="caption" tone="inkMuted" tabular>
            {entries(totals.rows)}
          </Text>
        </View>
        <Text
          variant="headline"
          tabular
          tone={totals.venue_cents > 0 ? 'positive' : 'ink'}
          testID={`revenue-${source}-venue`}
          accessibilityLabel={t('venueMoney.money.sourceSpoken', { source: label, amount: spokenEuros(totals.venue_cents) })}>
          {formatEuros(totals.venue_cents)}
        </Text>
      </View>
      <FactRow>
        <FigurePill label={t('venueMoney.money.futty')} cents={totals.futty_cents} testID={`revenue-${source}-futty`} />
        <FigurePill label={t('venueMoney.money.stripeFee')} cents={totals.stripe_fee_cents} testID={`revenue-${source}-stripe`} />
      </FactRow>
    </View>
  );
}

/** F1: Futty's €0.05 per player booked in the app, taken from the payouts.
 *  Already in App card's figures, so it's shown on its own, not added again. */
function AppFeeRow({ fee }: { fee: RevenueScreen['app_fee'] }) {
  const styles = useStyles();
  const summary = appFeeSummary(fee);
  if (!summary || !fee) return null;
  return (
    <View testID="revenue-app-fee" style={styles.card}>
      <ListRow
        title={summary.label}
        subtitle={t('venueMoney.money.appFeeNote')}
        trailing={
          <Text variant="headline" tabular accessibilityLabel={t('venueMoney.money.appFeeSpoken', { amount: spokenEuros(fee.cents) })}>
            {summary.amount}
          </Text>
        }
      />
    </View>
  );
}

function priceWords(venuePrice: number | null, charged: number | null): string {
  const yours =
    venuePrice === null ? t('venueToday.list.noPrice') : t('venueToday.list.yourPrice', { amount: formatEuros(venuePrice) });
  return charged === null ? yours : [yours, t('venueToday.list.charged', { amount: formatEuros(charged) })].join(' · ');
}

function OverrideRow({ o }: { o: PriceOverride }) {
  return (
    <View testID={`override-${o.booking_id}`}>
      <ListRow
        title={o.contact_name}
        subtitle={[
          t('venueMoney.money.overrideWhen', {
            source: revenueSourceLabel(o.source),
            day: formatDay(o.booking_day),
            time: hhmm(o.start_time),
          }),
          priceWords(o.venue_price_cents, o.charged_cents),
        ].join('\n')}
      />
    </View>
  );
}

export function MoneyView({ venueId }: { venueId: string }) {
  const themed = useStyles();
  const today = cyprusToday();
  const [period, setPeriod] = useState<Period>('day');
  const [day, setDay] = useState(today);
  const [exporting, setExporting] = useState(false);
  const [exportingPayouts, setExportingPayouts] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'danger' | 'warning'; message: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await fetchRevenue(venueId, period, day);
    if (error || !data) throw new Error(describeMoneyError(error?.message ?? ''));
    return data as RevenueScreen;
  }, [venueId, period, day]);
  const { state, reload } = useLoad(`${venueId}|${period}|${day}`, load);
  const ready = state.status === 'ready' ? state.data : null;

  function choosePeriod(next: Period) {
    setPeriod(next);
    setDay(periodStart(next, today));
    setNotice(null);
  }

  function step(n: number) {
    setDay((d) => stepPeriod(period, d, n));
    setNotice(null);
  }

  async function exportCsv() {
    if (!ready) return;
    setExporting(true);
    setNotice(null);
    const result = await exportRevenueCsv(venueId, period, day, ready);
    setExporting(false);
    if (result.status === 'changed') {
      setNotice({ tone: 'warning', message: describeMoneyError('revenue_changed') });
      reload();
    } else if (result.status === 'error') {
      setNotice({ tone: 'danger', message: result.message });
    }
  }

  async function exportPayouts() {
    setExportingPayouts(true);
    setNotice(null);
    const result = await exportPayoutsCsv(venueId, period, day);
    setExportingPayouts(false);
    if (result.status === 'error') setNotice({ tone: 'danger', message: result.message });
  }

  const title = ready ? periodLabel(period, ready.from, ready.to, today) : periodLabel(period, day, day, today);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <SegmentedControl
        accessibilityLabel={t('venueMoney.money.period')}
        options={PERIODS.map((value) => ({ value, label: t(`venueMoney.money.${value}`) }))}
        value={period}
        onChange={choosePeriod}
      />
      <NightHero testID="money-hero">
        <View style={styles.stepper}>
          <IconButton icon="chevron.left" variant="surface" accessibilityLabel={t('venueMoney.money.previous')} onPress={() => step(-1)} />
          <Text variant="headline" tone="onNight" tabular style={styles.stepperTitle} testID="period-title">
            {title}
          </Text>
          <IconButton
            icon="chevron.right"
            variant="surface"
            accessibilityLabel={t('venueMoney.money.next')}
            disabled={!canStepForward(period, day, today)}
            onPress={() => step(1)}
          />
        </View>
        {ready ? (
          <>
            <Text variant="callout" tone="onNightMuted">
              {t('ui.total')}
            </Text>
            <Text
              variant="display"
              tone="onNight"
              tabular
              testID="revenue-total-venue"
              accessibilityLabel={t('venueMoney.money.totalSpoken', { amount: spokenEuros(ready.totals.venue_cents) })}>
              {formatEuros(ready.totals.venue_cents)}
            </Text>
            <FactRow>
              <FactPill onNight label={entries(ready.totals.rows)} />
              <FigurePill onNight label={t('venueMoney.money.futty')} cents={ready.totals.futty_cents} testID="revenue-total-futty" />
              <FigurePill
                onNight
                label={t('venueMoney.money.stripeFee')}
                cents={ready.totals.stripe_fee_cents}
                testID="revenue-total-stripe"
              />
            </FactRow>
          </>
        ) : null}
      </NightHero>

      <Text variant="callout" tone="inkMuted">
        {t('venueMoney.money.feesNote')}
      </Text>

      {notice ? <Banner tone={notice.tone} message={notice.message} /> : null}

      {state.status === 'loading' ? <SkeletonBlock width="100%" height={space.xxl * 10} /> : null}
      {state.status === 'error' ? (
        <Banner tone="danger" message={state.message} action={{ label: t('venueToday.sheet.tryAgain'), onPress: reload }} />
      ) : null}

      {ready ? (
        <>
          <View style={themed.card}>
            {ready.sources.map((s) => (
              <SourceRow key={s.source} source={s.source} totals={s} />
            ))}
          </View>

          <AppFeeRow fee={ready.app_fee} />

          <View style={styles.exports}>
            <Button
              label={t('venueMoney.money.exportCsv')}
              variant="secondary"
              loading={exporting}
              disabled={exporting}
              onPress={exportCsv}
            />
            <Button
              label={t('venueMoney.money.exportPayouts')}
              variant="secondary"
              loading={exportingPayouts}
              disabled={exportingPayouts}
              onPress={exportPayouts}
            />
          </View>

          <View style={styles.section}>
            <SectionHeader title={t('venueMoney.money.overridesTitle')} />
            {ready.overrides.length === 0 ? (
              <EmptyState icon="list.clipboard.fill" message={t('venueMoney.money.overridesEmpty')} />
            ) : (
              <View style={themed.card}>
                {ready.overrides.map((o) => (
                  <OverrideRow key={o.booking_id} o={o} />
                ))}
              </View>
            )}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepperTitle: { flex: 1, textAlign: 'center' },
  section: { gap: space.sm, marginTop: space.xl },
  exports: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});

const useStyles = makeStyles(({ colors }) => ({
  row: { gap: space.sm, paddingVertical: space.sm },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' },
  grow: { flex: 1, minWidth: space.xxl * 3 },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, paddingHorizontal: space.lg, paddingVertical: space.sm },
}));
