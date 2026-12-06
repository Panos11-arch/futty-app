// N1: the dashboard's Insights card: this week so far beside last week
// (bookings made, the Money screen's Total, how full), each with its change
// as a small pill, and "Open" for the Insights screen. Every number is a
// field venue_weekly_kpis returned (lib/venue-insights.ts). The card keeps
// its tiles while it loads, so nothing below it moves.
import { View } from 'react-native';

import { Banner, Button, SkeletonText, StatusPill, Text } from '@/components/ui';
import { useTextScale } from '@/components/games/use-text-scale';
import { SectionCard } from '@/components/venue/venue-parts';
import { radius, space } from '@/constants/futty-theme';
import { useLoad } from '@/lib/booking-search';
import { makeStyles } from '@/lib/theme';
import {
  type Change,
  countChange,
  euros,
  fetchThisWeek,
  isEmpty,
  moneyChange,
  percent,
  pointsChange,
  spokenChange,
} from '@/lib/venue-insights';
import { cyprusToday } from '@/lib/venue-today';

type Tile = { key: string; label: string; value: string; change: Change };

export function InsightsCard({ venueId, onOpen }: { venueId: string; onOpen: () => void }) {
  const styles = useStyles();
  const { large } = useTextScale();
  const today = cyprusToday();
  const { state, reload } = useLoad(`insights-card|${venueId}|${today}`, () => fetchThisWeek(venueId, today));

  const ready = state.status === 'ready' ? state.data : null;
  const tiles: Tile[] = [
    {
      key: 'made',
      label: 'Bookings made',
      value: ready ? String(ready.now.bookings.made) : '',
      change: ready ? countChange(ready.now.bookings.made, ready.before.bookings.made) : null,
    },
    {
      key: 'total',
      label: 'Total',
      value: ready ? euros(ready.now.revenue_cents) : '',
      change: ready ? moneyChange(ready.now.revenue_cents, ready.before.revenue_cents) : null,
    },
    {
      key: 'full',
      label: 'How full',
      value: ready ? percent(ready.now.occupancy.pct) : '',
      change: ready ? pointsChange(ready.now.occupancy.pct, ready.before.occupancy.pct) : null,
    },
  ];

  return (
    <SectionCard
      testID="insights-card"
      title="Insights"
      action={
        <Button
          testID="insights-open"
          label="Open"
          accessibilityLabel="Open insights"
          variant="secondary"
          size="sm"
          onPress={onOpen}
        />
      }>
      <Text variant="caption" tone="inkMuted">
        This week so far, and the change since last week.
      </Text>
      {state.status === 'error' ? (
        <Banner tone="danger" message={state.message} action={{ label: 'Try again', onPress: reload }} />
      ) : ready && isEmpty([ready.now, ready.before]) ? (
        <Text variant="body" tone="inkMuted" testID="insights-card-empty">
          No bookings this week or last week yet.
        </Text>
      ) : (
        <View style={large ? styles.tilesStacked : styles.tiles}>
          {tiles.map((t) => (
            <View
              key={t.key}
              testID={`insights-tile-${t.key}`}
              accessible
              accessibilityLabel={ready ? `${t.label}: ${t.value}, ${spokenChange(t.change)} since last week` : t.label}
              style={[styles.tile, !large && styles.tileRow]}>
              <Text variant="caption" tone="inkMuted">
                {t.label}
              </Text>
              {ready ? (
                <>
                  <Text variant="title" tabular>
                    {t.value}
                  </Text>
                  {t.change ? <StatusPill size="sm" label={t.change.label} tone={t.change.tone} /> : null}
                </>
              ) : (
                <SkeletonText lines={1} variant="title" />
              )}
            </View>
          ))}
        </View>
      )}
    </SectionCard>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // Two to a row (an amount needs the room), the third under them.
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tilesStacked: { gap: space.sm },
  tile: { backgroundColor: colors.fill, borderRadius: radius.card, padding: space.md, gap: space.xs, alignItems: 'flex-start' },
  tileRow: { flexGrow: 1, flexBasis: '45%' },
}));
