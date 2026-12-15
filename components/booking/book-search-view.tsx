// Book a pitch (S4; image 02; Playtomic 01, 02, 05, 12, 13, 14): the
// search field (a place, and a heart for favourites only), the chips
// Filters · format · day · time, and the venues with their free times and
// "from €X.XX per player" (the server's cheapest price among the times the
// card shows). A time opens that slot; a card opens the venue page.
//
// S17: "Around me" in the picker sorts by distance (on the phone; the
// screen passes the sorted list and each card's distance), and "View map"
// (the screen's header) shows the same venues as pins (VenuesMap).
//
// A player in debt (my_owed says blocked) sees a banner linking to "Pay
// what I owe" and can't pick a time (spec 13, "Debt"); book_slot refuses
// anyway.
//
// Venues that aren't live yet (decided by Panos, 1 December) follow the
// live ones as greyed "Coming soon" cards that take no taps, unfiltered.
// With no venue live, the search, date, format and filters show greyed and
// take no taps, and there is no "No venues found".
import { memo, type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, Pressable, ScrollView, View } from 'react-native';

import { AmenitiesSheet } from '@/components/booking/book-search/amenities-sheet';
import { ComingSoonCard } from '@/components/booking/book-search/coming-soon-card';
import { ChooseDaysSheet } from '@/components/booking/book-search/choose-days-sheet';
import { FilterSheet } from '@/components/booking/book-search/filter-sheet';
import { FormatSheet } from '@/components/booking/book-search/format-sheet';
import { MissingVenueSheet } from '@/components/booking/book-search/missing-venue-sheet';
import { TimeSheet } from '@/components/booking/book-search/time-sheet';
import { VenueResultCard } from '@/components/booking/book-search/venue-result-card';
import { VenuesMap } from '@/components/booking/book-search/venues-map';
import { WherePicker } from '@/components/booking/book-search/where-picker';
import { Banner, Button, Chip, EmptyState, SkeletonBlock, Text } from '@/components/ui';
import { DISABLED_OPACITY, ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { radius, space } from '@/constants/futty-theme';
import {
  daysChipLabel,
  defaultBookQuery,
  offeredLengths,
  placeLabel,
  timeChipLabel,
  type BookPlace,
  type BookResult,
  type BookSearchQuery,
  type BookSlot,
  type LoadState,
  type PlaceVenue,
  type SearchOptions,
} from '@/lib/booking-search';
import { makeStyles, useTheme } from '@/lib/theme';
import { cityLabel } from '@/lib/find-match';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { useTranslation } from '@/lib/i18n';
import type { ComingSoonVenue } from '@/lib/use-venues';
import type { Coordinates } from '@/lib/venue-location';

export type BookSearchViewProps = {
  options: LoadState<SearchOptions>;
  /** The search; null until the screen has read the last format used. */
  query: BookSearchQuery | null;
  onQueryChange: (query: BookSearchQuery) => void;
  results: LoadState<BookResult[]>;
  refreshing: boolean;
  onRefresh: () => void;
  onRetryOptions: () => void;
  onRetryResults: () => void;
  /** The Filter sheet's live count for its draft; null while counting. */
  filterCount: number | null;
  /** The Filter sheet's draft to count, or null when the sheet closes. */
  onFilterDraft: (draft: BookSearchQuery | null) => void;
  towns: string[];
  venues: PlaceVenue[];
  recents: BookPlace[];
  onPickPlace: (place: BookPlace) => void;
  onOpenVenue: (venueId: string) => void;
  onTime: (venue: BookResult, slot: BookSlot) => void;
  /** Saves or removes a favourite; rejects with the words to show. */
  onFavourite: (venueId: string, on: boolean) => Promise<void>;
  /** "Missing a venue?"; rejects with the words to show. */
  onRequestVenue: (venueName: string, town: string) => Promise<void>;
  /** The debt banner's words when my_owed says the player is blocked. */
  debtMessage?: string | null;
  onPayOwed?: () => void;
  /** S17: the list, or the venues as pins (the header's View map). */
  view?: 'list' | 'map';
  onViewChange?: (view: 'list' | 'map') => void;
  /** S17: the picker's Around me; the screen asks for the location. */
  onAroundMe?: () => void;
  /** S17: Around me is on: the results come nearest first. */
  nearMe?: boolean;
  /** S17: each venue's distance ("3 km") while Around me is on. */
  distances?: Record<string, string>;
  /** S17: the results' coordinates, for the map. */
  coordinates?: Record<string, Coordinates>;
  /** S17: why Around me couldn't start, and what to do (one line). */
  locationProblem?: { message: string; action: { label: string; onPress: () => void } } | null;
  /** Venues that aren't live yet: greyed cards after the live ones, never filtered. */
  comingSoon?: ComingSoonVenue[];
  /** No venue is live: the search, date, format and filters are greyed and
   *  take no taps, and there is no "No venues found". */
  noneLive?: boolean;
};

type ListItem =
  | { kind: 'live'; result: BookResult }
  | { kind: 'none' }
  | { kind: 'soon'; venue: ComingSoonVenue };

type Open = 'where' | 'format' | 'days' | 'time' | 'amenities' | 'filter' | 'missing' | null;

export function BookSearchView(props: BookSearchViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { options, query } = props;
  if (options.status === 'error') {
    return (
      <View style={styles.screen}>
        <EmptyState
          icon="exclamationmark.circle.fill"
          message={options.message}
          action={{ label: t('ui.tryAgain'), onPress: props.onRetryOptions }}
        />
      </View>
    );
  }
  if (options.status === 'loading' || !query) {
    return (
      <View testID="book-loading" style={[styles.screen, styles.pad]}>
        <SkeletonBlock width="100%" height={MIN_TOUCH} rounded="control" />
        <ResultSkeletons />
      </View>
    );
  }
  return <BookSearchReady {...props} options={options.data} query={query} />;
}

/** What a venue card does, kept in a ref so each card stays memoised. */
type CardHandlers = {
  open: (venueId: string) => void;
  time: (result: BookResult, slot: BookResult['slots'][number]) => void;
  favourite: (venueId: string, on: boolean) => void;
};

/**
 * S24 (performance): one live venue card, rendered again only when its own
 * venue, the days, the debt block or its distance change, never when a
 * sheet opens or a banner shows. Its taps go through the screen's latest
 * handlers (the ref), so a card that didn't re-render still books with
 * today's state.
 */
const LiveVenueRow = memo(function LiveVenueRow({
  result,
  severalDays,
  blocked,
  distance,
  handlers,
}: {
  result: BookResult;
  severalDays: boolean;
  blocked: boolean;
  distance: string | undefined;
  handlers: RefObject<CardHandlers | null>;
}) {
  return (
    <VenueResultCard
      result={result}
      severalDays={severalDays}
      timesDisabled={blocked}
      onOpen={() => handlers.current?.open(result.venue_id)}
      onTime={(slot) => handlers.current?.time(result, slot)}
      onFavourite={(on) => handlers.current?.favourite(result.venue_id, on)}
      distance={distance}
    />
  );
});

function ResultSkeletons() {
  const styles = useStyles();
  return (
    <View testID="book-results-loading" style={styles.list}>
      <SkeletonBlock width="100%" height={300} />
      <SkeletonBlock width="100%" height={300} />
    </View>
  );
}

function BookSearchReady({
  options,
  query,
  onQueryChange,
  results,
  refreshing,
  onRefresh,
  onRetryResults,
  filterCount,
  onFilterDraft,
  towns,
  venues,
  recents,
  onPickPlace,
  onOpenVenue,
  onTime,
  onFavourite,
  onRequestVenue,
  debtMessage,
  onPayOwed,
  view = 'list',
  onViewChange,
  onAroundMe,
  nearMe = false,
  distances = {},
  coordinates = {},
  locationProblem = null,
  comingSoon = [],
  noneLive = false,
}: Omit<BookSearchViewProps, 'options' | 'query'> & { options: SearchOptions; query: BookSearchQuery }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [open, setOpen] = useState<Open>(null);
  const missingAfterPicker = useRef(false);
  // Favourites change at once on screen; the server catches up.
  const [favourites, setFavourites] = useState<Record<string, boolean>>({});
  const [favouriteError, setFavouriteError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const blocked = Boolean(debtMessage);
  // Bug hunt 15 December, bug 4: Reset goes back to the format the screen
  // opened with (the last one used), not to whichever format is chosen now,
  // or «Μορφή» never reset.
  const openingFormat = useRef(query.format).current;
  const defaults = useMemo(() => defaultBookQuery(options, openingFormat), [options, openingFormat]);
  const filtersOn =
    query.includeUnavailable ||
    query.types.length > 0 ||
    query.playersPerSide !== defaults.playersPerSide ||
    query.minutes !== defaults.minutes;
  const severalDays = query.days.length > 1;

  const close = () => setOpen(null);
  const where = nearMe ? t('bookSearch.aroundMe') : placeLabel(query.place);
  // The town in the language shown (re-check, r18); the server keeps its own name.
  const placeLine = (r: BookResult) => [distances[r.venue_id], r.area && cityLabel(r.area), r.town && cityLabel(r.town)].filter(Boolean).join(' · ');

  async function toggleFavourite(venueId: string, on: boolean) {
    setFavouriteError(null);
    setFavourites((f) => ({ ...f, [venueId]: on }));
    try {
      await onFavourite(venueId, on);
    } catch (e) {
      setFavourites((f) => ({ ...f, [venueId]: !on }));
      setFavouriteError(e instanceof Error ? e.message : t('bookSearch.errors.favouriteFailed'));
    }
  }

  // S24: a result keeps its identity unless its own heart changed here, so
  // only that card renders again.
  const data = useMemo(
    () =>
      results.status === 'ready'
        ? results.data.map((r) => {
            const on = favourites[r.venue_id];
            return on === undefined || on === r.is_favourite ? r : { ...r, is_favourite: on };
          })
        : [],
    [results, favourites],
  );
  // The live results (none at all when no venue is live), then the
  // coming-soon cards. "No venues found" shows only when venues are live
  // but none fits the search.
  const items: ListItem[] = useMemo(
    () => [
      ...(noneLive ? [] : data.map((result) => ({ kind: 'live' as const, result }))),
      ...(!noneLive && data.length === 0 && comingSoon.length > 0 ? [{ kind: 'none' as const }] : []),
      ...comingSoon.map((venue) => ({ kind: 'soon' as const, venue })),
    ],
    [data, noneLive, comingSoon],
  );
  const cardHandlers = useRef<CardHandlers | null>(null);
  useLayoutEffect(() => {
    cardHandlers.current = {
      open: onOpenVenue,
      time: (result, slot) => {
        if (!blocked) onTime(result, slot);
      },
      favourite: (venueId, on) => void toggleFavourite(venueId, on),
    };
  });

  const header = (
    <View style={styles.banners}>
      {debtMessage ? (
        <View testID="debt-banner">
          <Banner
            tone="danger"
            message={debtMessage}
            action={onPayOwed ? { label: t('venuePage.book.payOwed'), onPress: onPayOwed } : undefined}
          />
        </View>
      ) : null}
      {favouriteError ? <Banner tone="danger" message={favouriteError} /> : null}
      {sent ? <Banner tone="info" message={t('bookSearch.venueSent')} /> : null}
      {locationProblem ? (
        <View testID="book-location-banner">
          <Banner tone="warning" message={locationProblem.message} action={locationProblem.action} />
        </View>
      ) : null}
    </View>
  );

  const noResults = (
    <View style={styles.empty}>
      <IconSymbol name="sportscourt.fill" size={ICON.regular * 2} color={colors.inkMuted} />
      <Text variant="headline">{t('bookSearch.noVenues')}</Text>
      <Text variant="callout" tone="inkMuted">
        {t('bookSearch.tryOther')}
      </Text>
      <Button
        testID="book-missing-venue"
        label={t('bookSearch.suggestVenue')}
        variant="secondary"
        onPress={() => setOpen('missing')}
      />
    </View>
  );

  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <View testID="book-search-bar" style={[styles.field, noneLive && styles.greyed]}>
          <Pressable
            testID="book-search-field"
            accessibilityRole="search"
            accessibilityLabel={t('bookSearch.whereLabel', { place: where })}
            accessibilityState={{ disabled: noneLive }}
            disabled={noneLive}
            onPress={() => setOpen('where')}
            style={styles.fieldPress}>
            <IconSymbol name="magnifyingglass" size={ICON.small} color={colors.inkMuted} />
            <Text variant="body" tone="inkMuted" numberOfLines={1} style={styles.fieldText}>
              {where}
            </Text>
          </Pressable>
          <Pressable
            testID="book-favourites"
            accessibilityRole="button"
            accessibilityLabel={t('bookSearch.favouritesOnly')}
            accessibilityState={{ selected: query.favouritesOnly, disabled: noneLive }}
            disabled={noneLive}
            onPress={() => onQueryChange({ ...query, favouritesOnly: !query.favouritesOnly })}
            style={styles.heart}>
            <IconSymbol name={query.favouritesOnly ? 'heart.fill' : 'heart'} size={ICON.regular} color={colors.ink} />
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Chip
            testID="book-chip-filters"
            label={t('bookSearch.filters')}
            selected={filtersOn}
            disabled={noneLive}
            onPress={() => {
              setOpen('filter');
              onFilterDraft(query);
            }}
          />
          <Chip
            testID="book-chip-format"
            label={gameFormatLabel(query.format)}
            selected
            disabled={noneLive}
            onPress={() => setOpen('format')}
          />
          <Chip
            testID="book-chip-date"
            label={daysChipLabel(query.days, options.today)}
            selected={query.days.length !== 1 || query.days[0] !== options.today}
            disabled={noneLive}
            onPress={() => setOpen('days')}
          />
          <Chip
            testID="book-chip-time"
            label={timeChipLabel(query.window)}
            selected={query.window.preset !== 'all_day'}
            disabled={noneLive}
            onPress={() => setOpen('time')}
          />
          <Chip
            testID="book-chip-amenities"
            label={t('bookSearch.amenities')}
            selected={query.amenities.length > 0}
            disabled={noneLive}
            onPress={() => setOpen('amenities')}
          />
        </ScrollView>
      </View>

      {results.status === 'error' ? (
        <View>
          {header}
          <EmptyState
            icon="exclamationmark.circle.fill"
            message={results.message}
            action={{ label: t('ui.tryAgain'), onPress: onRetryResults }}
          />
        </View>
      ) : results.status === 'loading' && !refreshing ? (
        <View style={styles.pad}>
          {header}
          <ResultSkeletons />
        </View>
      ) : view === 'map' ? (
        <View style={styles.map}>
          {header}
          <VenuesMap
            results={data}
            coordinates={coordinates}
            placeLine={placeLine}
            onOpenVenue={onOpenVenue}
            onList={() => onViewChange?.('list')}
          />
        </View>
      ) : (
        <FlatList
          testID="book-results"
          data={items}
          keyExtractor={(item) =>
            item.kind === 'live' ? item.result.venue_id : item.kind === 'soon' ? `soon:${item.venue.id}` : 'none'
          }
          contentContainerStyle={styles.list}
          ListHeaderComponent={header}
          onRefresh={onRefresh}
          refreshing={refreshing}
          ListEmptyComponent={noResults}
          renderItem={({ item }) =>
            item.kind === 'soon' ? (
              <ComingSoonCard venue={item.venue} />
            ) : item.kind === 'none' ? (
              noResults
            ) : (
              <LiveVenueRow
                result={item.result}
                severalDays={severalDays}
                blocked={blocked}
                distance={distances[item.result.venue_id]}
                handlers={cardHandlers}
              />
            )
          }
        />
      )}

      <WherePicker
        visible={open === 'where'}
        onClose={close}
        towns={towns}
        venues={venues}
        comingSoon={comingSoon}
        recents={recents}
        onPick={(place) => {
          close();
          onPickPlace(place);
        }}
        onAroundMe={
          onAroundMe
            ? () => {
                close();
                onAroundMe();
              }
            : undefined
        }
        onMissingVenue={() => {
          // iOS can't show the sheet while the full-screen picker is still
          // closing: it opens once the picker has gone (onDismissed).
          if (Platform.OS === 'ios') {
            missingAfterPicker.current = true;
            setOpen(null);
          } else {
            setOpen('missing');
          }
        }}
        onDismissed={() => {
          if (missingAfterPicker.current) {
            missingAfterPicker.current = false;
            setOpen('missing');
          }
        }}
      />
      <FormatSheet
        visible={open === 'format'}
        onClose={close}
        value={query.format}
        onPick={(format) => {
          close();
          if (format !== query.format) onQueryChange({ ...query, format, playersPerSide: 5 });
        }}
      />
      <ChooseDaysSheet
        visible={open === 'days'}
        onClose={close}
        today={options.today}
        windowDays={options.window_days}
        selected={query.days}
        onApply={(days) => {
          close();
          onQueryChange({ ...query, days });
        }}
      />
      <AmenitiesSheet
        visible={open === 'amenities'}
        onClose={close}
        value={query.amenities}
        onApply={(amenities) => {
          close();
          onQueryChange({ ...query, amenities });
        }}
      />
      <TimeSheet
        visible={open === 'time'}
        onClose={close}
        value={query.window}
        onApply={(window) => {
          close();
          onQueryChange({ ...query, window });
        }}
      />
      <FilterSheet
        visible={open === 'filter'}
        onClose={() => {
          close();
          onFilterDraft(null);
        }}
        value={query}
        defaults={defaults}
        lengths={offeredLengths(options)}
        sixOnFiveAllowed={options.six_on_five_available}
        count={filterCount}
        towns={towns}
        onDraftChange={onFilterDraft}
        onApply={(draft) => {
          close();
          onFilterDraft(null);
          onQueryChange(draft);
        }}
      />
      <MissingVenueSheet
        visible={open === 'missing'}
        onClose={close}
        onSend={async (name, town) => {
          await onRequestVenue(name, town);
          setSent(true);
        }}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  pad: { padding: space.lg, gap: space.md },
  top: {
    backgroundColor: colors.surface,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.md,
    gap: space.md,
    borderBottomWidth: hairline,
    borderBottomColor: colors.border,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.fill,
    borderRadius: radius.control,
    minHeight: MIN_TOUCH + space.sm,
    paddingLeft: space.lg,
  },
  fieldPress: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH },
  fieldText: { flex: 1 },
  heart: { minWidth: MIN_TOUCH, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  chips: { gap: space.sm },
  banners: { gap: space.md },
  list: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  map: { flex: 1 },
  empty: { alignItems: 'center', gap: space.md, paddingVertical: space.xxl },
  greyed: { opacity: DISABLED_OPACITY },
}));
