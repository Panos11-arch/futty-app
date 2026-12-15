// S20C: Find me an opponent, from Find a match, the booking detail, and the
// opponent_none_left / opponent_search_resumed notifications (bookingId).
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { NewTeamSheet } from '@/components/community/new-team-sheet';
import { FindOpponentView } from '@/components/match/opponent/find-opponent-view';
import { fetchPlayAsTeams, publishBooking, type PlayAsTeam } from '@/lib/booking-opposition';
import { useLoad, type LoadState } from '@/lib/booking-search';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import {
  fetchEligibleOpponentBookings,
  fetchOpponentRequestStatus,
  requestOpponent,
  setMySideATeam,
  stopLooking,
  widenOpponentSearch,
  type OpponentRequest,
} from '@/lib/match/opponent';

export default function FindOpponentScreen() {
  const { bookingId: param = '' } = useLocalSearchParams<{ bookingId: string }>();
  const [picked, setPicked] = useState<string | null>(param || null);
  const bookings = useLoad('bookings', fetchEligibleOpponentBookings);
  const list = bookings.state.status === 'ready' ? bookings.state.data : [];
  // The one booking, when there is exactly one.
  const only = list.length > 1 ? null : (list[0]?.booking_id ?? null);
  const selectedId = picked ?? only;
  // A booking from a notification may have left the list (matched): its search still shows.
  const selected = list.find((b) => b.booking_id === selectedId) ?? null;

  const loadStatus = useCallback(() => fetchOpponentRequestStatus(selectedId ?? ''), [selectedId]);
  const status = useLoad(selectedId, loadStatus);
  const [override, setOverride] = useState<OpponentRequest | null>(null);
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [postedNow, setPostedNow] = useState(false);
  // PR 287 Play as: only after the server says side A has no team.
  const [playAs, setPlayAs] = useState<LoadState<PlayAsTeam[]> | null>(null);
  const [playAsTeamId, setPlayAsTeamId] = useState<string | null>(null);
  // R1: Make a team (he captains none): the existing new-team sheet, then
  // back here with the Play as teams loaded again and the new team picked.
  const [makingTeam, setMakingTeam] = useState(false);
  const afterSheet = useRef<(() => void) | null>(null);
  const runAfterSheet = () => {
    const next = afterSheet.current;
    afterSheet.current = null;
    next?.();
  };

  const reloadAll = useCallback(async () => {
    setOverride(null);
    await Promise.all([bookings.reload(), status.reload()]);
  }, [bookings, status]);

  // Back from the offer card: the search may have moved on (the first focus
  // is the first load).
  const focused = useRef(false);
  const reloadStatus = useRef(status.reload);
  reloadStatus.current = status.reload;
  useFocusEffect(
    useCallback(() => {
      if (!focused.current) {
        focused.current = true;
        return;
      }
      setOverride(null);
      reloadStatus.current();
    }, []),
  );

  async function run(call: (id: string) => Promise<{ request: OpponentRequest } | { error: string; code: string }>) {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    const result = await call(selectedId);
    setBusy(false);
    if ('error' in result) {
      if (result.code === 'no_side_a_team') {
        openPlayAs(selectedId);
        return;
      }
      haptic.error();
      setError(result.error);
      // Stop looking refused: the search moved on (agreed, or ended), so show
      // where it is now.
      if (result.code === 'no_search' || result.code === 'offer_agreed') {
        setOverride(null);
        status.reload();
      }
      return;
    }
    haptic.success();
    setPlayAs(null);
    setOverride(result.request);
  }

  /** prefer: a team just made, picked if the server lists it. */
  function openPlayAs(bookingId: string, prefer: string | null = null) {
    setPlayAs({ status: 'loading' });
    setPlayAsTeamId(null);
    fetchPlayAsTeams(bookingId).then(
      (teams) => {
        setPlayAs({ status: 'ready', data: teams });
        const picked =
          teams.find((team) => team.team_id === prefer) ??
          teams.find((team) => team.is_default) ??
          (teams.length > 1 ? null : (teams[0] ?? null));
        setPlayAsTeamId(picked?.team_id ?? null);
      },
      (e: Error) => setPlayAs({ status: 'error', message: e.message }),
    );
  }

  function confirmStop() {
    Alert.alert(t('bookSearch.findOpponent.stopTitle'), undefined, [
      { text: t('bookSearch.posts.cancel'), style: 'cancel' },
      { text: t('bookSearch.findOpponent.stop'), style: 'destructive', onPress: () => run(stopLooking) },
    ]);
  }

  // Set the team he plays as, then start the search.
  async function playAsStart() {
    if (!selectedId || !playAsTeamId) return;
    setBusy(true);
    setError(null);
    const set = await setMySideATeam(selectedId, playAsTeamId);
    setBusy(false);
    if ('error' in set) {
      haptic.error();
      setError(set.error);
      return;
    }
    await run(requestOpponent);
  }

  async function post() {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    const failed = await publishBooking(selectedId, 'opposition');
    setBusy(false);
    if (failed) {
      haptic.error();
      setError(failed);
      return;
    }
    haptic.success();
    setPostedNow(true);
  }

  const shownStatus = override ? ({ status: 'ready', data: override } as const) : selectedId ? status.state : null;
  const posted = postedNow || Boolean(list.find((b) => b.booking_id === selectedId)?.opposition_post_id);

  return (
    <>
      <Stack.Screen options={{ title: t('stats.opponent.find.findOpponent') }} />
      <FindOpponentView
        bookings={bookings.state}
        selectedId={selectedId}
        selected={selected}
        status={shownStatus}
        busy={busy}
        error={error}
        posted={posted}
        canChange={list.length > 1}
        refreshing={refreshing}
        onRefresh={async () => {
          setRefreshing(true);
          await reloadAll();
          setRefreshing(false);
        }}
        onRetry={reloadAll}
        onSelect={(id) => {
          setError(null);
          setPlayAs(null);
          setOverride(null);
          setPostedNow(false);
          setPicked(id);
        }}
        onChange={() => {
          setError(null);
          setPlayAs(null);
          setOverride(null);
          setPostedNow(false);
          setPicked(null);
        }}
        onStart={() => run(requestOpponent)}
        onWiden={() => run(widenOpponentSearch)}
        onPost={post}
        onStop={confirmStop}
        onChangePlayAs={() => {
          if (!selectedId) return;
          setError(null);
          openPlayAs(selectedId);
        }}
        onOpenOffer={(offerId) => router.push({ pathname: '/opponent-offer', params: { offerId } })}
        onOpenBooking={(id) => router.push({ pathname: '/booking/[id]', params: { id } })}
        onBook={() => router.push('/book')}
        onFindMatch={() => router.push('/squads')}
        playAs={playAs}
        playAsTeamId={playAsTeamId}
        onSelectPlayAs={setPlayAsTeamId}
        onPlayAsStart={playAsStart}
        onMakeTeam={() => setMakingTeam(true)}
      />
      <NewTeamSheet
        visible={makingTeam}
        onClose={() => setMakingTeam(false)}
        onCreated={(teamId) => {
          afterSheet.current = () => {
            if (selectedId) openPlayAs(selectedId, teamId);
          };
        }}
        onDismissed={runAfterSheet}
      />
    </>
  );
}
