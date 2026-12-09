// N1: the venue's Insights screen, opened from the dashboard's Insights card.
// Last week beside the week before with the change as a small pill, how full
// by day (a bar chart), by hour (a grid) and by pitch; or the last 4 weeks.
// Every number is a field venue_weekly_kpis returned, shown as it came
// (lib/venue-insights.ts). The rating shows only once the venue has enough
// (N3: venue_rating, as its page). Busiest and Quietest are last week's
// fullest and emptiest open day (decision 6, Panos, 6 December), left out
// when nothing was booked. The "Contact and weekly email" row (decision 7,
// Panos, 6 December) shows where the Monday report goes and holds the one
// on/off switch; the address opens Venue > Contact.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, Switch, View } from 'react-native';

import { Banner, Button, SegmentedControl, SkeletonBlock, StatusPill, Text } from '@/components/ui';
import { useTextScale } from '@/components/games/use-text-scale';
import { FactPill, FactRow, SectionCard } from '@/components/venue/venue-parts';
import { radius, space } from '@/constants/futty-theme';
import { useLoad } from '@/lib/booking-search';
import { t } from '@/lib/i18n';
import { formatDecimal, tCount } from '@/lib/i18n/format';
import { makeStyles } from '@/lib/theme';
import {
  byDayLabel,
  byHourLabel,
  type Change,
  countChange,
  dayName,
  euros,
  fetchLastWeeks,
  hourLabel,
  isEmpty,
  moneyChange,
  percent,
  pointsChange,
  shortDay,
  spokenChange,
  type Better,
  type HourOccupancy,
  type WeeklyKpis,
  weekLabel,
} from '@/lib/venue-insights';
import { fetchWeeklyEmailSettings, setWeeklyReport } from '@/lib/venue-contact';
import { revenueSourceLabel } from '@/lib/venue-money';
import { cyprusToday } from '@/lib/venue-today';

type View_ = 'last' | 'four';

const VIEWS: { value: View_; key: string; testID: string }[] = [
  { value: 'last', key: 'lastWeek', testID: 'insights-segment-last' },
  { value: 'four', key: 'fourWeeks', testID: 'insights-segment-four' },
];

/** Monday to Sunday, as the charts' columns. */
const WEEK = [0, 1, 2, 3, 4, 5, 6];

/** "4.6" ("4,6" in Greek): the server's average, with the decimals it has. */
const ratingText = (average: number) => formatDecimal(average, (String(average).split('.')[1] ?? '').length);

/** The bars' full height: 100%. */
const BAR_HEIGHT = space.xxl * 3;

export function InsightsView({ venueId }: { venueId: string }) {
  const styles = useStyles();
  const today = cyprusToday();
  const { state, reload } = useLoad(`insights|${venueId}|${today}`, () => fetchLastWeeks(venueId, today));
  const [view, setView] = useState<View_>('last');

  return (
    <ScrollView contentContainerStyle={styles.content} testID="insights-screen">
      <View testID="insights-segment">
        <SegmentedControl
          accessibilityLabel={t('venueMoney.insights.weeks')}
          options={VIEWS.map(({ value, key, testID }) => ({ value, testID, label: t(`venueMoney.insights.${key}`) }))}
          value={view}
          onChange={setView}
        />
      </View>
      {state.status === 'loading' ? <SkeletonBlock width="100%" height={space.xxl * 10} /> : null}
      {state.status === 'error' ? (
        <Banner tone="danger" message={state.message} action={{ label: t('venueToday.sheet.tryAgain'), onPress: reload }} />
      ) : null}
      {state.status === 'ready' && isEmpty(state.data) ? (
        <SectionCard testID="insights-empty">
          <Text variant="body" tone="inkMuted">
            {t('venueMoney.insights.empty')}
          </Text>
          <Button
            testID="insights-empty-action"
            label={t('venueMoney.insights.openBookings')}
            variant="secondary"
            size="md"
            onPress={() => router.push({ pathname: '/venue-bookings', params: { venueId } })}
          />
        </SectionCard>
      ) : null}
      {state.status === 'ready' && !isEmpty(state.data) ? (
        view === 'last' ? (
          <LastWeek week={state.data[0]} before={state.data[1]} />
        ) : (
          <FourWeeks weeks={state.data} />
        )
      ) : null}
      <WeeklyEmailRow venueId={venueId} />
    </ScrollView>
  );
}

function ChangePill({ change, testID }: { change: Change; testID?: string }) {
  if (!change) return <StatusPill size="sm" label="–" tone="neutral" testID={testID} />;
  return <StatusPill size="sm" label={change.label} tone={change.tone} testID={testID} />;
}

type Row = { key: string; label: string; now: string; before: string; change: Change };

function count(key: string, label: string, now: number, before: number, better: Better = 'up'): Row {
  return { key, label, now: String(now), before: String(before), change: countChange(now, before, better) };
}

function money(key: string, label: string, now: number, before: number, withChange = false): Row {
  return {
    key,
    label,
    now: euros(now),
    before: euros(before),
    change: withChange ? moneyChange(now, before) : null,
  };
}

function LastWeek({ week, before }: { week: WeeklyKpis; before: WeeklyKpis }) {
  const styles = useStyles();
  const { large } = useTextScale();
  const o = week.occupancy;

  const rows: Row[] = [
    count('made', t('venueMoney.insights.made'), week.bookings.made, before.bookings.made),
    count('played', t('venueMoney.insights.played'), week.bookings.played, before.bookings.played),
    count('cancelled', t('venueMoney.insights.cancelled'), week.bookings.cancelled, before.bookings.cancelled, 'down'),
    count('app', t('venueMoney.insights.app'), week.app_bookings, before.app_bookings),
    count('walk_in', t('venueToday.kinds.walkIn'), week.counter_bookings.walk_in, before.counter_bookings.walk_in, 'either'),
    count('phone', t('venueToday.kinds.phone'), week.counter_bookings.phone, before.counter_bookings.phone, 'either'),
    count('no_shows', t('venueMoney.insights.noShows'), week.no_shows, before.no_shows, 'down'),
    {
      key: 'full',
      label: t('venueMoney.insights.full'),
      now: percent(o.pct),
      before: percent(before.occupancy.pct),
      change: pointsChange(o.pct, before.occupancy.pct),
    },
  ];
  // The Money screen's words: its Total, and each source by name.
  const moneyRows: Row[] = [
    money('total', t('ui.total'), week.revenue_cents, before.revenue_cents, true),
    money('app_card', revenueSourceLabel('app_card'), week.revenue_sources.app_card, before.revenue_sources.app_card),
    money('app_cash', revenueSourceLabel('app_cash'), week.revenue_sources.app_cash, before.revenue_sources.app_cash),
    money('walk_in', revenueSourceLabel('walk_in'), week.revenue_sources.walk_in, before.revenue_sources.walk_in),
    money('phone', revenueSourceLabel('phone'), week.revenue_sources.phone, before.revenue_sources.phone),
  ];

  return (
    <>
      <SectionCard title={weekLabel(week.week_start, week.week_end)} testID="insights-compare">
        <Text variant="caption" tone="inkMuted">
          {t('venueMoney.insights.compareNote')}
        </Text>
        {rows.map((r) => (
          <CompareRow key={r.key} row={r} large={large} />
        ))}
      </SectionCard>

      <SectionCard title={t('venueToday.dashboard.sections.money')} testID="insights-money">
        {moneyRows.map((r) => (
          <CompareRow key={r.key} row={r} large={large} />
        ))}
        <Text variant="caption" tone="inkMuted">
          {t('venueMoney.money.feesNote')}
        </Text>
      </SectionCard>

      {week.rating ? (
        <SectionCard title={t('venueMoney.insights.rating')} testID="insights-rating">
          <FactRow>
            <FactPill label={t('venueMoney.insights.ratingOf', { rating: ratingText(week.rating.average) })} />
            <FactPill label={tCount('venueMoney.insights.ratings', week.rating.count)} />
          </FactRow>
        </SectionCard>
      ) : null}

      <SectionCard
        title={t('venueMoney.insights.byDay')}
        action={<FactPill label={t('venueMoney.insights.fullPct', { pct: percent(o.pct) })} testID="insights-full" />}
        testID="insights-by-day-card">
        <View
          testID="insights-by-day"
          accessible
          accessibilityRole="image"
          accessibilityLabel={byDayLabel(o.by_day)}
          style={large ? styles.barRows : styles.bars}>
          {o.by_day.map((d, i) =>
            large ? (
              // From 120% text the bars lie down, so a % never runs out of its column.
              <View key={d.day} style={styles.barRow}>
                <Text variant="caption" tone="inkMuted">
                  {shortDay(i)}
                </Text>
                <View style={styles.barTrackFlat}>
                  <View style={[styles.bar, { width: `${Math.min(d.pct ?? 0, 100)}%` }]} />
                </View>
                <Text variant="caption" tone="inkMuted" tabular>
                  {percent(d.pct)}
                </Text>
              </View>
            ) : (
              <View key={d.day} style={styles.barColumn}>
                <Text variant="caption" tone="inkMuted" tabular>
                  {percent(d.pct)}
                </Text>
                <View style={styles.barTrack}>
                  <View style={[styles.bar, { height: (BAR_HEIGHT * Math.min(d.pct ?? 0, 100)) / 100 }]} />
                </View>
                <Text variant="caption" tone="inkMuted">
                  {shortDay(i)}
                </Text>
              </View>
            ),
          )}
        </View>
      </SectionCard>

      {o.busiest && o.quietest ? (
        <SectionCard testID="insights-busiest-quietest">
          <DayPickRow testID="insights-busiest" label={t('venueMoney.insights.busiest')} day={o.busiest.day} pct={o.busiest.pct} large={large} />
          <DayPickRow testID="insights-quietest" label={t('venueMoney.insights.quietest')} day={o.quietest.day} pct={o.quietest.pct} large={large} />
        </SectionCard>
      ) : null}

      <SectionCard title={t('venueMoney.insights.byHour')} testID="insights-by-hour-card">
        <HourGrid cells={o.by_hour} />
      </SectionCard>

      {o.by_pitch.length > 0 ? (
        <SectionCard title={t('venueMoney.insights.byPitch')} testID="insights-by-pitch">
          {o.by_pitch.map((p) => (
            <View key={p.pitch_id} style={large ? styles.stacked : styles.row}>
              <Text variant="body" style={styles.grow}>
                {p.name}
              </Text>
              <FactPill label={t('venueMoney.insights.fullPct', { pct: percent(p.pct) })} />
            </View>
          ))}
        </SectionCard>
      ) : null}
    </>
  );
}

function DayPickRow({ testID, label, day, pct, large }: { testID: string; label: string; day: string; pct: number; large: boolean }) {
  const styles = useStyles();
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={t('venueMoney.insights.dayPickSpoken', { label, day: dayName(day), pct: percent(pct) })}
      style={large ? styles.stacked : styles.row}>
      <Text variant="body" style={large ? undefined : styles.grow}>
        {label}
      </Text>
      <View style={styles.values}>
        <Text variant="headline">{dayName(day)}</Text>
        <FactPill label={t('venueMoney.insights.fullPct', { pct: percent(pct) })} />
      </View>
    </View>
  );
}

/** Decision 7: where the Monday report goes, and the one switch for it. */
function WeeklyEmailRow({ venueId }: { venueId: string }) {
  const styles = useStyles();
  const { state, reload } = useLoad(`insights-email|${venueId}`, () => fetchWeeklyEmailSettings(venueId));
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settings = state.status === 'ready' ? state.data : null;
  const value = on ?? settings?.weekly_report_on ?? true;
  const openContact = () => router.push({ pathname: '/venue-contact', params: { venueId } });
  // Back from Contact with a new address: read it again (not on the first focus, which the load covers).
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) {
        setOn(null);
        void reload();
      }
      focused.current = true;
    }, [reload]),
  );

  async function change(next: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setOn(next);
    const refused = await setWeeklyReport(venueId, next);
    setBusy(false);
    if (refused) {
      setOn(!next);
      setError(refused);
    }
  }

  return (
    <SectionCard testID="insights-email-row">
      {state.status === 'error' ? (
        <Banner tone="danger" message={state.message} action={{ label: t('venueToday.sheet.tryAgain'), onPress: reload }} />
      ) : (
        <View style={styles.emailRow}>
          <Pressable
            testID="insights-email-address"
            accessibilityRole="button"
            accessibilityLabel={
              settings?.email
                ? t('venueMoney.insights.emailSpoken', { email: settings.email })
                : t('venueMoney.insights.emailNoneSpoken')
            }
            disabled={!settings}
            onPress={openContact}
            style={styles.grow}>
            <Text variant="body">{t('venueMoney.insights.emailTitle')}</Text>
            {settings ? (
              <Text variant="callout" tone="inkMuted">
                {settings.email ?? t('venueMoney.insights.noEmail')}
              </Text>
            ) : (
              <SkeletonBlock width="60%" height={space.lg} rounded="pill" />
            )}
          </Pressable>
          <Switch
            testID="weekly-email-switch"
            accessibilityLabel={t('venueMoney.insights.weeklyEmail')}
            value={value}
            disabled={!settings || busy}
            onValueChange={(next) => void change(next)}
          />
        </View>
      )}
      {error ? <Banner tone="danger" message={error} /> : null}
    </SectionCard>
  );
}

function CompareRow({ row, large }: { row: Row; large: boolean }) {
  const styles = useStyles();
  return (
    <View
      testID={`insights-row-${row.key}`}
      accessible
      accessibilityLabel={t('venueMoney.insights.rowSpoken', {
        label: row.label,
        now: row.now,
        before: row.before,
        change: spokenChange(row.change),
      })}
      style={large ? styles.stacked : styles.row}>
      <Text variant="body" style={large ? undefined : styles.grow}>
        {row.label}
      </Text>
      <View style={styles.values}>
        <Text variant="headline" tabular>
          {row.now}
        </Text>
        <Text variant="body" tone="inkMuted" tabular>
          {row.before}
        </Text>
        {row.change ? <ChangePill change={row.change} /> : null}
      </View>
    </View>
  );
}

/** Rows are hours, columns Monday to Sunday; the darker, the fuller. */
function HourGrid({ cells }: { cells: HourOccupancy[] }) {
  const styles = useStyles();
  if (cells.length === 0) {
    return (
      <Text variant="body" tone="inkMuted" testID="insights-by-hour" accessibilityLabel={byHourLabel(cells)}>
        {t('venueMoney.insights.noOpenHours')}
      </Text>
    );
  }
  const hours = cells.map((c) => c.hour);
  const first = Math.min(...hours);
  const last = Math.max(...hours);
  const find = (isodow: number, hour: number) => cells.find((c) => c.isodow === isodow && c.hour === hour);
  return (
    <View testID="insights-by-hour" accessible accessibilityRole="image" accessibilityLabel={byHourLabel(cells)}>
      <View style={styles.gridRow}>
        {/* As wide as an hour's label, so the days line up with the cells. */}
        <Text
          variant="caption"
          tabular
          style={styles.hidden}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          00:00
        </Text>
        {WEEK.map((d) => (
          <Text key={d} variant="caption" tone="inkMuted" style={styles.gridDay}>
            {shortDay(d).slice(0, 1)}
          </Text>
        ))}
      </View>
      {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((hour) => (
        <View key={hour} style={styles.gridRow}>
          <Text variant="caption" tone="inkMuted" tabular>
            {hourLabel(hour)}
          </Text>
          {WEEK.map((d) => {
            const cell = find(d + 1, hour);
            return <View key={d} testID={`insights-cell-${d + 1}-${hour}`} style={[styles.cell, cellStyle(styles, cell)]} />;
          })}
        </View>
      ))}
      <FactRow>
        <FactPill label={t('venueMoney.insights.emptyLegend')} />
        <FactPill label={t('venueMoney.insights.fullLegend')} />
      </FactRow>
    </View>
  );
}

function cellStyle(styles: ReturnType<typeof useStyles>, cell: HourOccupancy | undefined) {
  if (!cell || cell.open_h === 0 || cell.pct === null) return styles.cellClosed;
  if (cell.pct === 0) return styles.cellEmpty;
  if (cell.pct < 50) return styles.cellLow;
  if (cell.pct < 100) return styles.cellHigh;
  return styles.cellFull;
}

function FourWeeks({ weeks }: { weeks: WeeklyKpis[] }) {
  return (
    <>
      {weeks.map((w, i) => (
        <SectionCard key={w.week_start} title={weekLabel(w.week_start, w.week_end)} testID={`insights-week-${i}`}>
          <FactRow>
            <FactPill label={tCount('venueMoney.insights.bookings', w.bookings.made)} />
            <FactPill label={tCount('venueMoney.insights.playedCount', w.bookings.played)} />
            <FactPill label={euros(w.revenue_cents)} />
            <FactPill label={t('venueMoney.insights.fullPct', { pct: percent(w.occupancy.pct) })} />
            <FactPill label={tCount('venueMoney.insights.noShowsCount', w.no_shows)} />
          </FactRow>
        </SectionCard>
      ))}
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  stacked: { gap: space.xs, paddingVertical: space.xs },
  grow: { flex: 1 },
  values: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.md },
  bars: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.xs },
  barColumn: { flex: 1, alignItems: 'center', gap: space.xs },
  barTrack: { height: BAR_HEIGHT, width: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', minHeight: 0, borderRadius: radius.chip, backgroundColor: colors.selectedFill },
  barRows: { gap: space.sm },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  barTrackFlat: { flex: 1, height: space.md, borderRadius: radius.pill, backgroundColor: colors.fill, overflow: 'hidden' },
  gridRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginBottom: space.xs },
  hidden: { opacity: 0 },
  emailRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  gridDay: { flex: 1, textAlign: 'center' },
  cell: { flex: 1, height: space.md, borderRadius: radius.pill },
  cellClosed: { backgroundColor: colors.canvas },
  cellEmpty: { backgroundColor: colors.fill },
  cellLow: { backgroundColor: colors.greenSoft },
  cellHigh: { backgroundColor: colors.green },
  cellFull: { backgroundColor: colors.selectedFill },
}));
