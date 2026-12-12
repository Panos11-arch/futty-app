// Find a match (S6; image 05): Home → "Find a match" (and Home's "Find a
// game" links, which still open /squads). The public open games from the
// server (find_matches), priced as B4 prices them, grouped by Cyprus day.
// A card opens the existing B4 join or "Accept as opponent" screen; "Start a
// match" opens Book a pitch with Publish preselected after paying. The old
// posts list (Your games, older opposition offers) is app/squad-posts.tsx.
// With no filters kept, every open game shows at once (bug hunt 22).
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';

import { FindMatchView } from '@/components/booking/find-match/find-match-view';
import { ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import {
  fetchSearchOptions,
  loadRecentPlaces,
  requestVenue,
  saveRecentPlace,
  useLoad,
  useNow,
  type BookPlace,
  type LoadState,
} from '@/lib/booking-search';
import {
  cardHref,
  emptyFilters,
  fetchMatches,
  filtersToday,
  groupByDay,
  loadMatchFilters,
  saveMatchFilters,
  withoutPastDays,
  type MatchFilters,
  type MatchSection,
} from '@/lib/find-match';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { teamHref } from '@/lib/messages';
import { fetchSearchPlaces } from '@/lib/saved-searches';
import { useRules } from '@/lib/use-rules';
import { useVenues } from '@/lib/use-venues';

// S22 (b): players on the cards open in one profile sheet.
export default function FindMatchScreen() {
  return (
    <ProfileSheetHost>
      <FindMatch />
    </ProfileSheetHost>
  );
}

function FindMatch() {
  const openPlayer = useOpenPlayer();
  const { t } = useTranslation();
  // Spec 13's rules for any numbers in the text (P10).
  useRules();
  const options = useLoad('options', fetchSearchOptions);
  const places = useLoad('places', fetchSearchPlaces);
  const live = useVenues({ liveOnly: true });
  const today = options.state.status === 'ready' ? options.state.data.today : null;
  const windowDays = options.state.status === 'ready' ? options.state.data.window_days : 0;
  const towns = places.state.status === 'ready' ? places.state.data.map((p) => p.city) : [];
  const venues = live.status === 'ready' ? live.venues.map((v) => ({ id: v.id, name: v.name, city: v.city })) : [];

  // undefined: still reading the phone; null: none chosen yet (every open game).
  const [filters, setFilters] = useState<MatchFilters | null | undefined>(undefined);
  const [recents, setRecents] = useState<BookPlace[]>([]);
  useEffect(() => {
    let current = true;
    void loadMatchFilters().then((saved) => {
      if (current) setFilters(saved);
    });
    void loadRecentPlaces().then((saved) => {
      if (current) setRecents(saved);
    });
    return () => {
      current = false;
    };
  }, []);

  // Days already gone drop off: against the later of the server's today and
  // the clock's Cyprus day, so a screen left open past midnight never shows
  // yesterday on the chip (community polish, 30 November).
  const now = useNow(60_000);
  const dropBefore = filtersToday(today, now);
  const shown = filters ? withoutPastDays(filters, dropBefore) : filters;
  // What the server is asked: the chosen filters, or with none yet any
  // format, all places, any day, all day (find_matches returns at most the
  // next 200 games by kickoff).
  const asked = filters === undefined ? undefined : shown ?? emptyFilters();
  const key = asked && today ? JSON.stringify(asked) : null;
  const load = useCallback(async () => (asked ? fetchMatches(asked) : []), [asked]);
  const results = useLoad(key, load);

  const [refreshing, setRefreshing] = useState(false);
  const lastReady = useRef<LoadState<MatchSection[]> | null>(null);
  const sectionsState: LoadState<MatchSection[]> =
    options.state.status === 'error'
      ? options.state
      : results.state.status === 'ready' && today
      ? { status: 'ready', data: groupByDay(results.state.data, today) }
      : results.state.status === 'error'
        ? results.state
        : { status: 'loading' };
  if (sectionsState.status === 'ready') lastReady.current = sectionsState;
  // While refreshing, the list stays as it was.
  const resultsShown = refreshing && sectionsState.status === 'loading' ? lastReady.current ?? sectionsState : sectionsState;

  // Bug hunt 21: Android Back did nothing here, only the header arrow did.
  // Nothing in the code showed why (a plain stack screen, no listener), so
  // Back now does what the arrow does while this screen is focused. An open
  // sheet is a Modal, which takes Back first and closes itself.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (router.canGoBack()) router.back();
        else router.replace('/');
        return true;
      });
      return () => sub.remove();
    }, []),
  );

  function apply(next: MatchFilters) {
    setFilters(next);
    void saveMatchFilters(next);
  }

  return (
    <>
      <Stack.Screen options={{ title: t('nav.play.matches') }} />
      <FindMatchView
        today={today}
        windowDays={windowDays}
        towns={towns}
        venues={venues}
        recents={recents}
        // Until the phone has answered, the screen shows skeletons.
        filters={filters === undefined ? emptyFilters() : shown ?? null}
        results={resultsShown}
        refreshing={refreshing}
        onRefresh={async () => {
          setRefreshing(true);
          await results.reload();
          setRefreshing(false);
        }}
        onRetry={() => {
          options.reload();
          void results.reload();
        }}
        onApplyFilters={apply}
        onPickPlace={(place) => {
          apply({ ...(shown ?? emptyFilters()), place });
          void saveRecentPlace(place).then(setRecents);
        }}
        onRequestVenue={requestVenue}
        onOpenCard={(card) => router.push(cardHref(card))}
        onOpenPlayer={openPlayer}
        onOpenTeam={(teamId) => router.push(teamHref(teamId))}
        onStartMatch={() => {
          haptic.tap();
          router.push({ pathname: '/book', params: { startMatch: '1' } });
        }}
        onFindOpponent={() => router.push('/find-opponent')}
        onBrowseTeams={() => router.push('/browse-teams')}
      />
    </>
  );
}
