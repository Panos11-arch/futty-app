// "Played venues" (Panos, 26 November; renamed and sortable 1 December): the
// venues of the signed-in player's own confirmed games (my_venues), sorted
// Recent (the default, last played first), Most played or Least played. Each
// row: the name, the city, the games there and the last-played day; it opens
// the venue's page.
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SkeletonText } from '@/components/ui/skeleton';
import { hairline, space } from '@/constants/futty-theme';
import { i18n, useTranslation } from '@/lib/i18n';
import { formatMatchDate } from '@/lib/match/format';
import { cityName, venueGamesLabel, type MyVenue } from '@/lib/match/profile-summary-api';
import { makeStyles } from '@/lib/theme';

export type VenuesState = { status: 'loading' } | { status: 'error'; message?: string } | { status: 'ready'; venues: MyVenue[] };

export type VenueSort = 'recent' | 'most' | 'least';

/** The sort options, read when shown (N4b-5c). */
const sorts = (): { value: VenueSort; label: string; testID: string }[] => [
  { value: 'recent', label: i18n.t('stats.profile.venues.recent'), testID: 'venues-sort-recent' },
  { value: 'most', label: i18n.t('stats.profile.venues.most'), testID: 'venues-sort-most' },
  { value: 'least', label: i18n.t('stats.profile.venues.least'), testID: 'venues-sort-least' },
];

const lastPlayed = (v: MyVenue) => (v.last_played_at ? Date.parse(v.last_played_at) : -Infinity);

/** A sorted copy. Recent: last played first (no date last), then most games.
 *  Most and Least played: by games, then the latest game. Then the name. */
export function sortVenues(venues: MyVenue[], sort: VenueSort): MyVenue[] {
  const byRecent = (a: MyVenue, b: MyVenue) => {
    const x = lastPlayed(a);
    const y = lastPlayed(b);
    return x === y ? 0 : y > x ? 1 : -1;
  };
  const byName = (a: MyVenue, b: MyVenue) => a.name.localeCompare(b.name);
  return [...venues].sort((a, b) => {
    if (sort === 'recent') return byRecent(a, b) || b.games - a.games || byName(a, b);
    const games = sort === 'most' ? b.games - a.games : a.games - b.games;
    return games || byRecent(a, b) || byName(a, b);
  });
}

/** "Larnaca · 9 games · Sat 14 Nov": the city (when known), the games there
 *  and the last-played day (Cyprus). */
export function venueLine(v: MyVenue): string {
  return [v.city ? cityName(v.city) : null, venueGamesLabel(v.games), v.last_played_at ? formatMatchDate(v.last_played_at) : null]
    .filter(Boolean)
    .join(' · ');
}

export function VenuesList({ state, onRetry }: { state: VenuesState; onRetry: () => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [sort, setSort] = useState<VenueSort>('recent');
  const venues = state.status === 'ready' ? state.venues : null;
  const sorted = useMemo(() => (venues ? sortVenues(venues, sort) : []), [venues, sort]);

  if (state.status === 'loading') {
    return (
      <Card>
        <View testID="venues-skeleton">
          <SkeletonText lines={3} />
        </View>
      </Card>
    );
  }
  if (state.status === 'error') {
    return <Banner tone="danger" message={t('stats.profile.venues.loadFailed')} action={{ label: t('stats.profile.tryAgain'), onPress: onRetry }} />;
  }
  if (sorted.length === 0) {
    return <EmptyState icon="sportscourt.fill" message={t('stats.profile.venues.empty')} />;
  }
  return (
    <View style={styles.list}>
      <SegmentedControl accessibilityLabel={t('stats.profile.venues.sortLabel')} options={sorts()} value={sort} onChange={setSort} />
      <Card padded={false}>
        <FlatList
          scrollEnabled={false}
          data={sorted}
          keyExtractor={(v) => v.venue_id}
          ItemSeparatorComponent={() => <View style={styles.divider} />}
          renderItem={({ item }) => (
            <ListRow
              testID={`my-venue-row-${item.venue_id}`}
              title={item.name}
              subtitle={venueLine(item)}
              leading={{ icon: 'sportscourt.fill' }}
              chevron
              onPress={() => router.push({ pathname: '/venue/[id]', params: { id: item.venue_id } })}
            />
          )}
        />
      </Card>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.md },
  divider: { height: hairline, backgroundColor: colors.border, marginLeft: space.lg },
}));
