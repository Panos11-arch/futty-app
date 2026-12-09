// S20C: Browse teams, from Find a match and the booking detail (bookingId:
// challenge for that booking). A challenge is the existing opposition invite
// (invite_opposition), sent to the team's captains; it also sets the team
// side A plays as, prefilled from my_play_as_teams.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { BrowseFilterSheet } from '@/components/match/opponent/browse-filter-sheet';
import { BrowseTeamsView } from '@/components/match/opponent/browse-teams-view';
import { ChallengeSheet } from '@/components/match/opponent/challenge-sheet';
import { fetchPlayAsTeams, inviteOpposition, type PlayAsTeam } from '@/lib/booking-opposition';
import { useLoad, type LoadState } from '@/lib/booking-search';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import {
  browseLookingTeams,
  fetchCityCentres,
  fetchEligibleOpponentBookings,
  type BrowseFilters,
  type LookingTeam,
} from '@/lib/match/opponent';

export default function BrowseTeamsScreen() {
  const { t } = useTranslation();
  const { bookingId: param = '' } = useLocalSearchParams<{ bookingId: string }>();
  const [filters, setFilters] = useState<BrowseFilters>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const loadTeams = useCallback(() => browseLookingTeams(filters), [filters]);
  // Step A: pull to refresh keeps the list on screen while it reloads.
  const teams = useLoad(JSON.stringify(filters), loadTeams, { keepOnReload: true });
  const cities = useLoad('cities', fetchCityCentres);
  const bookings = useLoad('bookings', fetchEligibleOpponentBookings, { keepOnReload: true });
  const [refreshing, setRefreshing] = useState(false);
  const [challenged, setChallenged] = useState<Set<string>>(new Set());

  const [team, setTeam] = useState<LookingTeam | null>(null);
  const [open, setOpen] = useState(false);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [playAs, setPlayAs] = useState<LoadState<PlayAsTeam[]> | null>(null);
  const [playAsTeamId, setPlayAsTeamId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Where to go once the sheet has gone (the team page, Book a pitch).
  const after = useRef<(() => void) | null>(null);

  const all = bookings.state.status === 'ready' ? bookings.state.data : [];
  const fitting = team ? all.filter((b) => team.formats.includes(b.format)) : [];

  function openTeam(t: LookingTeam) {
    setError(null);
    setTeam(t);
    setOpen(true);
    const choices = all.filter((b) => t.formats.includes(b.format));
    const single = choices.length === 1;
    const preset = choices.find((b) => b.booking_id === param) ?? (single ? choices[0] : null);
    setBookingId(preset?.booking_id ?? null);
  }

  // The teams he can play as on the chosen booking; the server's default first.
  useEffect(() => {
    if (!bookingId) {
      setPlayAs(null);
      setPlayAsTeamId(null);
      return;
    }
    let live = true;
    setPlayAs({ status: 'loading' });
    fetchPlayAsTeams(bookingId)
      .then((rows) => {
        if (!live) return;
        setPlayAs({ status: 'ready', data: rows });
        setPlayAsTeamId((rows.find((r) => r.is_default) ?? rows[0])?.team_id ?? null);
      })
      .catch((e: Error) => live && setPlayAs({ status: 'error', message: e.message }));
    return () => {
      live = false;
    };
  }, [bookingId]);

  async function challenge() {
    if (!team || !bookingId) return;
    setBusy(true);
    setError(null);
    const result = await inviteOpposition(bookingId, { usernames: [], teamIds: [team.team_id], sideATeamId: playAsTeamId });
    setBusy(false);
    if ('error' in result) {
      haptic.error();
      setError(result.error);
      return;
    }
    haptic.success();
    setChallenged((done) => new Set(done).add(team.team_id));
    setOpen(false);
  }

  function closeThen(next: () => void) {
    after.current = next;
    setOpen(false);
  }

  return (
    <>
      <Stack.Screen options={{ title: t('stats.opponent.browse.title') }} />
      <BrowseTeamsView
        teams={teams.state}
        filters={filters}
        challenged={challenged}
        refreshing={refreshing}
        onRefresh={async () => {
          setRefreshing(true);
          await Promise.all([teams.reload(), bookings.reload()]);
          setRefreshing(false);
        }}
        onRetry={teams.reload}
        onOpenFilters={() => setFiltersOpen(true)}
        onClearFilters={() => setFilters({})}
        onOpenTeam={openTeam}
        onOpenSearchedTeam={(found) => {
          // R1: a team from the search. One in the list opens as it is; any
          // other team can be challenged on any of my bookings, as the after-pay
          // team search allows (the server checks the invite: invite_opposition).
          const listed = teams.state.status === 'ready' ? teams.state.data.find((t) => t.team_id === found.id) : undefined;
          openTeam(
            listed ?? {
              team_id: found.id,
              name: found.name,
              city: found.city,
              kit_colour: found.kit_colour ?? null,
              level: null,
              provisional: false,
              rank: null,
              formats: [...new Set(all.map((b) => b.format))],
              days: [],
              time_from: '',
              time_to: '',
            },
          );
        }}
      />
      <BrowseFilterSheet
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        value={filters}
        cities={cities.state.status === 'ready' ? cities.state.data : []}
        onApply={(f) => {
          setFilters(f);
          setFiltersOpen(false);
        }}
      />
      <ChallengeSheet
        visible={open}
        team={team}
        onClose={() => setOpen(false)}
        bookings={fitting}
        bookingId={bookingId}
        onSelectBooking={setBookingId}
        playAs={playAs}
        playAsTeamId={playAsTeamId}
        onSelectPlayAs={setPlayAsTeamId}
        busy={busy}
        error={error}
        onChallenge={challenge}
        onViewTeam={() => {
          const id = team?.team_id;
          if (id) after.current = () => router.push({ pathname: '/team-profile', params: { teamId: id } });
        }}
        onBook={() => closeThen(() => router.push('/book'))}
        onDismissed={() => {
          const next = after.current;
          after.current = null;
          next?.();
        }}
      />
    </>
  );
}
