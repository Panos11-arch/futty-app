import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { BookSearchView } from '@/components/booking/book-search-view';
import { AskAiButton } from '@/components/futty-ai/ask-ai-button';
import { Text } from '@/components/ui';
import { DISABLED_OPACITY, MIN_TOUCH } from '@/components/ui/foundation';
import { space } from '@/constants/futty-theme';
import {
  defaultBookQuery,
  fetchBookSearch,
  fetchSearchOptions,
  loadLastFormat,
  loadRecentPlaces,
  openTimeSlot,
  openVenue,
  playersPerSideFor,
  requestVenue,
  saveLastFormat,
  saveRecentPlace,
  setFavourite,
  useLoad,
  type BookPlace,
  type BookResult,
  type BookSearchQuery,
  type LoadState,
} from '@/lib/booking-search';
import { armBookingPreselect } from '@/lib/booking-preselect';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { armStartMatch } from '@/lib/start-match';
import { fetchSearchPlaces } from '@/lib/saved-searches';
import { useDebtBlock } from '@/lib/use-owed';
import { useRules } from '@/lib/use-rules';
import { fetchBookVenues } from '@/lib/use-venues';
import {
  distanceKm,
  distanceLabel,
  fetchVenueCoordinates,
  locateMe,
  sortByDistance,
  type Coordinates,
} from '@/lib/venue-location';

/** S17: why Around me couldn't start, and the one thing to do about it. */

/** What the search is keyed on: a venue by its id only (its name is just for show). */
function searchKey(q: BookSearchQuery): string {
  const place = q.place.kind === 'venue' ? { kind: 'venue', venueId: q.place.venueId } : q.place;
  return JSON.stringify({ ...q, place });
}

/** Book a pitch (S4; image 02): the server's free venues and times for the
 *  search, with each card's cheapest per-player price. A time opens that
 *  slot (openTimeSlot), a card the venue page. From a venue page (venueId),
 *  the search starts on that venue.
 *
 *  S17: "Around me" asks for the location only when tapped (locateMe rounds
 *  it to about 1 km) and sorts the results by distance here on the phone:
 *  the location is never sent to the server. "View map" in the header shows
 *  the same results as pins.
 *
 *  Book names only venues the player can book (book_venues; decided by
 *  Panos, 16 December, replacing the 1 December "Coming soon" list): the
 *  live venues, and the demo venue only when the server opens it to this
 *  player. With none, Book shows only "Venues coming soon", with the search
 *  controls and View map greyed. If that list can't be read, Book works as
 *  before. */
export default function BookScreen() {
  // Spec 13's rules for the numbers in this screen's text (P10).
  useRules();
  const { t } = useTranslation();
  const { venueId, startMatch, inviteProfileId, oppositionTeamId } = useLocalSearchParams<{
    venueId?: string;
    startMatch?: string;
    inviteProfileId?: string;
    oppositionTeamId?: string;
  }>();
  // S6: opened from Find a match's "Start a match": once paid, Publish starts
  // on. Armed while this screen is open, whichever way the player goes to pay.
  const fromStartMatch = startMatch === '1';
  useEffect(() => {
    if (!fromStartMatch) return;
    armStartMatch(true);
    return () => armStartMatch(false);
  }, [fromStartMatch]);
  // S20: opened from a friend chat ("Book together", "Team vs team"): the
  // friend or the friend's team is preselected after paying. Armed while
  // this screen is open, like Start a match.
  useEffect(() => {
    if (!inviteProfileId && !oppositionTeamId) return;
    armBookingPreselect({ inviteProfileId, oppositionTeamId });
    return () => armBookingPreselect(null);
  }, [inviteProfileId, oppositionTeamId]);
  const options = useLoad('options', fetchSearchOptions);
  const places = useLoad('places', fetchSearchPlaces);
  // The server decides what this player can book: never a guess on the phone.
  // Kept on screen while pull to refresh asks again, so "coming soon" doesn't flicker.
  const bookable = useLoad('book-venues', fetchBookVenues, { keepOnReload: true });
  // Only once the server has said "none": loading or a failed read is Book as before.
  const noneLive = bookable.state.status === 'ready' && bookable.state.data.length === 0;
  // Only debt blocks booking (spec 13, "Debt"); checked again on return.
  const debt = useDebtBlock();

  const [query, setQuery] = useState<BookSearchQuery | null>(null);
  const [recents, setRecents] = useState<BookPlace[]>([]);
  const [draft, setDraft] = useState<BookSearchQuery | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [view, setView] = useState<'list' | 'map'>('list');
  const [here, setHere] = useState<Coordinates | null>(null);
  const [locationProblem, setLocationProblem] = useState<'denied' | 'failed' | null>(null);

  const optionsData = options.state.status === 'ready' ? options.state.data : null;
  const six = optionsData?.six_on_five_available ?? false;
  const venues = bookable.state.status === 'ready' ? bookable.state.data : [];
  const towns = places.state.status === 'ready' ? places.state.data.map((p) => p.city) : [];

  // The opening search: the last format used (on the phone), today, all day.
  useEffect(() => {
    if (!optionsData || query) return;
    let cancelled = false;
    loadLastFormat().then((last) => {
      if (cancelled) return;
      const q = defaultBookQuery(optionsData, last);
      setQuery(venueId ? { ...q, place: { kind: 'venue', venueId, name: '' } } : q);
    });
    return () => {
      cancelled = true;
    };
  }, [optionsData, query, venueId]);

  useEffect(() => {
    loadRecentPlaces().then(setRecents);
  }, []);

  const results = useLoad(query ? searchKey(query) : null, () => fetchBookSearch(query!, six));
  const count = useLoad(draft ? `count:${searchKey(draft)}` : null, () => fetchBookSearch(draft!, six));

  // While pulling to refresh, keep showing the last results.
  const lastReady = useRef<BookResult[] | null>(null);
  if (results.state.status === 'ready') lastReady.current = results.state.data;
  const shownResults: LoadState<BookResult[]> =
    refreshing && results.state.status === 'loading' && lastReady.current
      ? { status: 'ready', data: lastReady.current }
      : results.state;

  // S17: the results' coordinates, for Around me and the map.
  const resultIds = shownResults.status === 'ready' ? shownResults.data.map((r) => r.venue_id) : null;
  const coordsKey = resultIds ? `coords:${resultIds.join(',')}` : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the ids are the key
  const loadCoords = useCallback(() => fetchVenueCoordinates(resultIds ?? []), [coordsKey]);
  const coords = useLoad(coordsKey, loadCoords);
  const coordinates = coords.state.status === 'ready' ? coords.state.data : {};
  const sortedResults: LoadState<BookResult[]> =
    here && shownResults.status === 'ready'
      ? { status: 'ready', data: sortByDistance(shownResults.data, coordinates, here) }
      : shownResults;
  const distances: Record<string, string> = {};
  if (here) {
    for (const [id, at] of Object.entries(coordinates)) distances[id] = distanceLabel(distanceKm(here, at));
  }

  async function aroundMe() {
    setLocationProblem(null);
    const found = await locateMe();
    if (found.status === 'ready') setHere(found.here);
    else setLocationProblem(found.status);
  }

  // A venue from a venue page shows its name once the venues are in.
  const shownQuery =
    query && query.place.kind === 'venue' && !query.place.name
      ? { ...query, place: { ...query.place, name: venues.find((v) => v.id === venueId)?.name ?? '' } }
      : query;

  function changeQuery(next: BookSearchQuery) {
    if (query && next.format !== query.format) void saveLastFormat(next.format);
    // R5a fix 6: an area picked in Filters is the place, as if picked in the
    // search bar (Around me goes off; the town goes into Recent).
    if (query && next.place.kind === 'town' && !(query.place.kind === 'town' && query.place.town === next.place.town)) {
      setHere(null);
      setLocationProblem(null);
      void saveRecentPlace(next.place).then(setRecents);
    }
    setQuery(next);
  }

  async function refresh() {
    setRefreshing(true);
    await Promise.all([results.reload(), bookable.reload()]);
    setRefreshing(false);
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: t('ui.icons.search'),
          headerRight: () => (
            <View testID="book-header-actions" style={styles.header}>
              <Pressable
                testID="book-view-map"
                accessibilityRole="button"
                accessibilityLabel={view === 'map' ? t('bookSearch.viewList') : t('bookSearch.viewMap')}
                accessibilityState={{ disabled: noneLive }}
                disabled={noneLive}
                onPress={() => setView(view === 'map' ? 'list' : 'map')}
                style={[styles.headerButton, noneLive && styles.greyed]}>
                <Text variant="body">{view === 'map' ? t('bookSearch.viewList') : t('bookSearch.viewMap')}</Text>
              </Pressable>
              <AskAiButton testID="book-ask-ai" />
            </View>
          ),
        }}
      />
      <BookSearchView
        options={options.state}
        query={shownQuery}
        onQueryChange={changeQuery}
        results={sortedResults}
        refreshing={refreshing}
        onRefresh={refresh}
        onRetryOptions={options.reload}
        onRetryResults={results.reload}
        filterCount={draft && count.state.status === 'ready' ? count.state.data.length : null}
        onFilterDraft={setDraft}
        towns={towns}
        venues={venues}
        recents={recents}
        onPickPlace={(place) => {
          setHere(null);
          setLocationProblem(null);
          if (query) setQuery({ ...query, place });
          void saveRecentPlace(place).then(setRecents);
        }}
        onOpenVenue={(id) => openVenue(id, router)}
        onTime={(venue, slot) => {
          if (!query) return;
          haptic.tap();
          openTimeSlot(
            {
              venueId: venue.venue_id,
              venueName: venue.name,
              day: slot.day,
              start: slot.start,
              end: slot.end,
              format: query.format,
              playersPerSide: playersPerSideFor(query.format, query.playersPerSide, six),
            },
            router,
          );
        }}
        onFavourite={setFavourite}
        onRequestVenue={requestVenue}
        debtMessage={debt.message}
        onPayOwed={() => router.push('/account/payments/owed')}
        view={view}
        onViewChange={setView}
        onAroundMe={() => void aroundMe()}
        nearMe={here !== null}
        distances={distances}
        coordinates={coordinates}
        noneLive={noneLive}
        locationProblem={
          locationProblem === 'denied'
            ? {
                message: t('bookSearch.location.off'),
                action: { label: t('bookSearch.location.openSettings'), onPress: () => void Linking.openSettings() },
              }
            : locationProblem === 'failed'
            ? { message: t('bookSearch.location.notFound'), action: { label: t('ui.tryAgain'), onPress: () => void aroundMe() } }
            : null
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  // Bug hunt 15 December (player 17): a gap from the title, at 200% too.
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginStart: space.md },
  headerButton: { minHeight: MIN_TOUCH, justifyContent: 'center', paddingHorizontal: space.xs },
  greyed: { opacity: DISABLED_OPACITY },
});
