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
  SHORT_DAYS,
  spokenChange,
  type Better,
  type HourOccupancy,
  type WeeklyKpis,
  weekLabel,
} from '@/lib/venue-insights';
import { fetchWeeklyEmailSettings, setWeeklyReport } from '@/lib/venue-contact';
import { cyprusToday } from '@/lib/venue-today';

type View_ = 'last' | 'four';

const VIEWS: { value: View_; label: string; testID: string }[] = [
  { value: 'last', label: 'Last week', testID: 'insights-segment-last' },
  { value: 'four', label: '4 weeks', testID: 'insights-segment-four' },
];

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
        <SegmentedControl accessibilityLabel="Weeks" options={VIEWS} value={view} onChange={setView} />
      </View>
      {state.status === 'loading' ? <SkeletonBlock width="100%" height={space.xxl * 10} /> : null}
      {state.status === 'error' ? (
        <Banner tone="danger" message={state.message} action={{ label: 'Try again', onPress: reload }} />
      ) : null}
      {state.status === 'ready' && isEmpty(state.data) ? (
        <SectionCard testID="insights-empty">
          <Text variant="body" tone="inkMuted">
            No bookings in these weeks yet.
          </Text>
          <Button
            testID="insights-empty-action"
            label="Open bookings"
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
    count('made', 'Bookings made', week.bookings.made, before.bookings.made),
    count('played', 'Played', week.bookings.played, before.bookings.played),
    count('cancelled', 'Cancelled', week.bookings.cancelled, before.bookings.cancelled, 'down'),
    count('app', 'Booked in Futty', week.app_bookings, before.app_bookings),
    count('walk_in', 'Walk-in', week.counter_bookings.walk_in, before.counter_bookings.walk_in, 'either'),
    count('phone', 'Phone', week.counter_bookings.phone, before.counter_bookings.phone, 'either'),
    count('no_shows', 'No-shows', week.no_shows, before.no_shows, 'down'),
    {
      key: 'full',
      label: 'How full',
      now: percent(o.pct),
      before: percent(before.occupancy.pct),
      change: pointsChange(o.pct, before.occupancy.pct),
    },
  ];
  // The Money screen's words: its Total, and each source by name.
  const moneyRows: Row[] = [
    money('total', 'Total', week.revenue_cents, before.revenue_cents, true),
    money('app_card', 'App card', week.revenue_sources.app_card, before.revenue_sources.app_card),
    money('app_cash', 'App cash', week.revenue_sources.app_cash, before.revenue_sources.app_cash),
    money('walk_in', 'Walk-in', week.revenue_sources.walk_in, before.revenue_sources.walk_in),
    money('phone', 'Phone', week.revenue_sources.phone, before.revenue_sources.phone),
  ];

  return (
    <>
      <SectionCard title={weekLabel(week.week_start, week.week_end)} testID="insights-compare">
        <Text variant="caption" tone="inkMuted">
          Last week, the week before, and the change.
        </Text>
        {rows.map((r) => (
          <CompareRow key={r.key} row={r} large={large} />
        ))}
      </SectionCard>

      <SectionCard title="Money" testID="insights-money">
        {moneyRows.map((r) => (
          <CompareRow key={r.key} row={r} large={large} />
        ))}
        <Text variant="caption" tone="inkMuted">
          Futty and Stripe fees are not part of your revenue.
        </Text>
      </SectionCard>

      {week.rating ? (
        <SectionCard title="Rating" testID="insights-rating">
          <FactRow>
            <FactPill label={`${week.rating.average} of 5`} />
            <FactPill label={`${week.rating.count} ratings`} />
          </FactRow>
        </SectionCard>
      ) : null}

      <SectionCard
        title="By day"
        action={<FactPill label={`${percent(o.pct)} full`} testID="insights-full" />}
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
                  {SHORT_DAYS[i]}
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
                  {SHORT_DAYS[i]}
                </Text>
              </View>
            ),
          )}
        </View>
      </SectionCard>

      {o.busiest && o.quietest ? (
        <SectionCard testID="insights-busiest-quietest">
          <DayPickRow testID="insights-busiest" label="Busiest" day={o.busiest.day} pct={o.busiest.pct} large={large} />
          <DayPickRow testID="insights-quietest" label="Quietest" day={o.quietest.day} pct={o.quietest.pct} large={large} />
        </SectionCard>
      ) : null}

      <SectionCard title="By hour" testID="insights-by-hour-card">
        <HourGrid cells={o.by_hour} />
      </SectionCard>

      {o.by_pitch.length > 0 ? (
        <SectionCard title="By pitch" testID="insights-by-pitch">
          {o.by_pitch.map((p) => (
            <View key={p.pitch_id} style={large ? styles.stacked : styles.row}>
              <Text variant="body" style={styles.grow}>
                {p.name}
              </Text>
              <FactPill label={`${percent(p.pct)} full`} />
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
      accessibilityLabel={`${label}: ${dayName(day)}, ${pct}% full`}
      style={large ? styles.stacked : styles.row}>
      <Text variant="body" style={large ? undefined : styles.grow}>
        {label}
      </Text>
      <View style={styles.values}>
        <Text variant="headline">{dayName(day)}</Text>
        <FactPill label={`${pct}% full`} />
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
        <Banner tone="danger" message={state.message} action={{ label: 'Try again', onPress: reload }} />
      ) : (
        <View style={styles.emailRow}>
          <Pressable
            testID="insights-email-address"
            accessibilityRole="button"
            accessibilityLabel={
              settings?.email
                ? `Contact and weekly email: ${settings.email}. Opens Contact.`
                : 'Contact and weekly email: no contact email yet. Opens Contact.'
            }
            disabled={!settings}
            onPress={openContact}
            style={styles.grow}>
            <Text variant="body">Contact and weekly email</Text>
            {settings ? (
              <Text variant="callout" tone="inkMuted">
                {settings.email ?? 'No contact email yet. Add one in Contact.'}
              </Text>
            ) : (
              <SkeletonBlock width="60%" height={space.lg} rounded="pill" />
            )}
          </Pressable>
          <Switch
            testID="weekly-email-switch"
            accessibilityLabel="Weekly email"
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
      accessibilityLabel={`${row.label}: last week ${row.now}, the week before ${row.before}, ${spokenChange(row.change)}`}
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
        No open hours this week.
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
        {SHORT_DAYS.map((d) => (
          <Text key={d} variant="caption" tone="inkMuted" style={styles.gridDay}>
            {d.slice(0, 1)}
          </Text>
        ))}
      </View>
      {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((hour) => (
        <View key={hour} style={styles.gridRow}>
          <Text variant="caption" tone="inkMuted" tabular>
            {hourLabel(hour)}
          </Text>
          {SHORT_DAYS.map((_, d) => {
            const cell = find(d + 1, hour);
            return <View key={d} testID={`insights-cell-${d + 1}-${hour}`} style={[styles.cell, cellStyle(styles, cell)]} />;
          })}
        </View>
      ))}
      <FactRow>
        <FactPill label="Empty" />
        <FactPill label="Full" />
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
            <FactPill label={`${w.bookings.made} bookings`} />
            <FactPill label={`${w.bookings.played} played`} />
            <FactPill label={euros(w.revenue_cents)} />
            <FactPill label={`${percent(w.occupancy.pct)} full`} />
            <FactPill label={`${w.no_shows} no-shows`} />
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
