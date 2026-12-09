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
import { t } from '@/lib/i18n';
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
      label: t('venueMoney.insights.made'),
      value: ready ? String(ready.now.bookings.made) : '',
      change: ready ? countChange(ready.now.bookings.made, ready.before.bookings.made) : null,
    },
    {
      key: 'total',
      label: t('ui.total'),
      value: ready ? euros(ready.now.revenue_cents) : '',
      change: ready ? moneyChange(ready.now.revenue_cents, ready.before.revenue_cents) : null,
    },
    {
      key: 'full',
      label: t('venueMoney.insights.full'),
      value: ready ? percent(ready.now.occupancy.pct) : '',
      change: ready ? pointsChange(ready.now.occupancy.pct, ready.before.occupancy.pct) : null,
    },
  ];

  return (
    <SectionCard
      testID="insights-card"
      title={t('venueMoney.insights.title')}
      action={
        <Button
          testID="insights-open"
          label={t('venueMoney.insights.open')}
          accessibilityLabel={t('venueMoney.insights.openLabel')}
          variant="secondary"
          size="sm"
          onPress={onOpen}
        />
      }>
      <Text variant="caption" tone="inkMuted">
        {t('venueMoney.insights.cardNote')}
      </Text>
      {state.status === 'error' ? (
        <Banner tone="danger" message={state.message} action={{ label: t('venueToday.sheet.tryAgain'), onPress: reload }} />
      ) : ready && isEmpty([ready.now, ready.before]) ? (
        <Text variant="body" tone="inkMuted" testID="insights-card-empty">
          {t('venueMoney.insights.cardEmpty')}
        </Text>
      ) : (
        <View style={large ? styles.tilesStacked : styles.tiles}>
          {tiles.map((tile) => (
            <View
              key={tile.key}
              testID={`insights-tile-${tile.key}`}
              accessible
              accessibilityLabel={
                ready
                  ? t('venueMoney.insights.tileSpoken', { label: tile.label, value: tile.value, change: spokenChange(tile.change) })
                  : tile.label
              }
              style={[styles.tile, !large && styles.tileRow]}>
              <Text variant="caption" tone="inkMuted">
                {tile.label}
              </Text>
              {ready ? (
                <>
                  <Text variant="title" tabular>
                    {tile.value}
                  </Text>
                  {tile.change ? <StatusPill size="sm" label={tile.change.label} tone={tile.change.tone} /> : null}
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
