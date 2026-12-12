// S10A: a tournament's competition page (image 13; SofaScore 07-20), from
// the server's reads (match-record.md 1o). A fixed night header and one
// scrolling child per tab, never nested: Overview, Matches (By group),
// Standings (the group tables), Player stats (Premium), Knockout, Stats and
// Power rankings. Before sign-up opens the page is Coming soon (image 17), even
// from a link. ?tab= opens a tab.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { ProfileSheetHost } from '@/components/friends/profile-sheet';
import {
  CompetitionHeader,
  FINISHED_TOURNAMENT_TABS,
  tournamentTabs,
  type CompetitionTab,
} from '@/components/competition/competition-header';
import { OverviewSkeleton } from '@/components/competition/overview-tab';
import { PlayerStatsTab } from '@/components/competition/player-stats-tab';
import { PowerTab } from '@/components/competition/power-tab';
import { StatsTab } from '@/components/competition/stats-tab';
import { AwardsTab } from '@/components/competition/tournament/awards-tab';
import { GroupStandingsTab } from '@/components/competition/tournament/group-standings';
import { KnockoutTab } from '@/components/competition/tournament/knockout-tab';
import { RegistrationSheet, type RegistrationMode } from '@/components/competition/tournament/registration-sheet';
import { TournamentMatchesTab } from '@/components/competition/tournament/tournament-matches-tab';
import { TournamentOverview } from '@/components/competition/tournament/tournament-overview';
import { NewTeamSheet } from '@/components/community/new-team-sheet';
import { EfekCard } from '@/components/match/efek-card';
import { EfekTeams } from '@/components/match/efek-teams';
import { NightHeader } from '@/components/match/night-header';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { SkeletonText } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { areaLabel, formatLabel, ISLAND_WIDE, normaliseScope } from '@/lib/match/league-directory';
import { tournamentHref } from '@/lib/match/league-routes';
import { registrationAction, tournamentBadge, type Tournament } from '@/lib/match/tournament-api';
import { useCompetitionPins } from '@/lib/match/use-competition-pins';
import { useEfekTournament } from '@/lib/match/use-efek';
import { t, useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { useTournament, useTournamentKnockout, useTournamentStandings } from '@/lib/match/use-tournament';
import { makeStyles } from '@/lib/theme';
import { useMyTeams } from '@/lib/use-my-teams';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';
import { EventTimeProvider } from '@/lib/calendar/event-time-context';

// Android re-check (12 December): opened from Home, the page sits alone in the
// hidden leagues stack, so back went Home. dismissTo goes back to the Leagues
// screen when it is in the stack and otherwise opens it in this page's place.
function backToLeagues() {
  router.dismissTo('/leagues');
}

const isTab = (t: unknown): t is CompetitionTab => FINISHED_TOURNAMENT_TABS.some((x) => x.value === t);

/** The hero's facts, one per pill: ["Limassol", "5-a-side tournament"]. An
 *  area typed in capitals keeps them: "UK" for EFEK, not "Uk" (Panos, 7 December). */
export function tournamentFacts(tour: Pick<Tournament, 'area' | 'format'>): string[] {
  const typed = tour.area.trim();
  const area =
    normaliseScope(tour.area) === ISLAND_WIDE
      ? t('leagues.area.cyprus')
      : /^[A-Z]{2,3}$/.test(typed)
        ? typed
        : areaLabel(tour.area);
  return [area, t('leagues.tournament.facts', { format: formatLabel(tour.format) })];
}

/** A finished tournament's facts (Panos, 11 December), one per pill: the
 *  teams, the format and the winners, all from the server's tournament. */
export function finishedTournamentFacts(
  tour: Pick<Tournament, 'format' | 'teamsCount' | 'championTeamId' | 'teams'>,
): string[] {
  const champion = (tour.teams ?? []).find((x) => x.teamId === tour.championTeamId)?.teamName ?? null;
  return [
    tCount('leagues.tournament.teams', tour.teamsCount),
    // The status line already says «Τουρνουά»: the format alone («5x5»), as the design.
    formatLabel(tour.format),
    ...(champion ? [t('leagues.awards.champion', { team: champion })] : []),
  ];
}

function Body({
  tournament,
  reload,
  initialTab,
}: {
  tournament: Tournament;
  reload: () => Promise<void>;
  initialTab: CompetitionTab;
}) {
  const styles = useStyles();
  // Re-renders on a language switch: the finished header's words are read here.
  const { t } = useTranslation();
  const finished = tournament.status === 'finished';
  const tabs = tournamentTabs(finished);
  // ?tab=awards on a tournament that hasn't finished opens the Overview.
  const [tab, setTab] = useState<CompetitionTab>(tabs.some((x) => x.value === initialTab) ? initialTab : 'overview');
  const [visited, setVisited] = useState<Set<CompetitionTab>>(new Set([tab]));
  const [sheet, setSheet] = useState<RegistrationMode | null>(null);
  const [makingTeam, setMakingTeam] = useState(false);
  // Panos, 1 December: iOS can't show a sheet while another is leaving, so
  // the next sheet opens once the first has gone (each sheet's onDismissed).
  // Opening both at once hung the screen.
  const afterSheet = useRef<(() => void) | null>(null);
  const [newTeamId, setNewTeamId] = useState<string | null>(null);
  const runAfterSheet = () => {
    const next = afterSheet.current;
    afterSheet.current = null;
    next?.();
  };
  const pins = useCompetitionPins();
  const myTeams = useMyTeams();
  const standings = useTournamentStandings(tournament.id);
  const knockout = useTournamentKnockout(tournament.id);

  const teams = useMemo(() => (myTeams.status === 'ready' ? myTeams.teams : []), [myTeams]);
  const myTeamIds = useMemo(() => new Set(teams.map(({ team }) => team.id)), [teams]);
  const captainIds = teams.filter((m) => m.role === 'captain' && !m.team.deleted_at).map((m) => m.team.id);
  const action = registrationAction(tournament, captainIds);
  const registered = useMemo(
    () => [...(tournament.teams ?? [])].sort((a, b) => a.teamName.localeCompare(b.teamName)),
    [tournament.teams],
  );

  const go = (next: CompetitionTab) => {
    setTab(next);
    setVisited((v) => (v.has(next) ? v : new Set(v).add(next)));
  };

  const refreshAll = async () => {
    await Promise.all([reload(), standings.reload(), knockout.reload(), myTeams.reload()]);
  };
  useReloadOnReconnect(refreshAll);

  const panel = (key: CompetitionTab, node: React.ReactNode) =>
    visited.has(key) ? (
      <View key={key} style={[styles.panel, tab !== key && styles.hidden]} testID={`competition-panel-${key}`}>
        {node}
      </View>
    ) : null;

  // Bug hunt 12 Dec (bug 11): an EFEK tournament shows its days and times in UK time.
  return (
    <EventTimeProvider efek={tournament.efek === true}>
      <CompetitionHeader
        name={tournament.name}
        facts={finished ? finishedTournamentFacts(tournament) : tournamentFacts(tournament)}
        badge={tournamentBadge(tournament.name)}
        finished={finished ? { status: t('leagues.awards.status') } : null}
        onBack={backToLeagues}
        pin={{ pinned: pins.isTournamentPinned(tournament.id), onToggle: () => void pins.toggleTournament(tournament.id) }}
        season={null}
        tab={tab}
        onTab={go}
        tabs={tabs}
      />
      {pins.toggleError ? (
        <Text variant="callout" tone="danger" style={styles.pinError} accessibilityLiveRegion="polite">
          {pins.toggleError}
        </Text>
      ) : null}
      {panel(
        'overview',
        <TournamentOverview
          tournament={tournament}
          action={action}
          onAction={() => action && setSheet(action)}
          onRefresh={refreshAll}
          onGoTab={go}
        />,
      )}
      {panel('matches', <TournamentMatchesTab tournamentId={tournament.id} teams={registered} onSeeStandings={() => go('standings')} />)}
      {panel('standings', <GroupStandingsTab standings={standings} myTeamIds={myTeamIds} onSeeMatches={() => go('matches')} />)}
      {finished
        ? panel(
            'awards',
            <AwardsTab
              tournamentId={tournament.id}
              onOpenScorers={() => router.push({ pathname: '/leagues/tournament/scorers/[id]', params: { id: tournament.id } })}
            />,
          )
        : null}
      {panel(
        'player-stats',
        <PlayerStatsTab seasonId={tournament.id} teams={registered.map((t) => ({ id: t.teamId, name: t.teamName }))} />,
      )}
      {panel('knockout', <KnockoutTab knockout={knockout} championTeamId={tournament.championTeamId} />)}
      {panel('stats', <StatsTab seasonId={tournament.id} onSeeMatches={() => go('matches')} />)}
      {panel('power', <PowerTab seasonId={tournament.id} format={tournament.format} onSeeStandings={() => go('standings')} />)}
      <RegistrationSheet
        visible={sheet !== null}
        mode={sheet ?? 'register'}
        tournament={tournament}
        myTeams={teams}
        onClose={() => setSheet(null)}
        onDone={() => void refreshAll()}
        onMakeTeam={() => {
          afterSheet.current = () => setMakingTeam(true);
          setSheet(null);
        }}
        onDismissed={runAfterSheet}
        preferTeamId={newTeamId}
      />
      <NewTeamSheet
        visible={makingTeam}
        onClose={() => setMakingTeam(false)}
        onCreated={(teamId) => {
          // Back to registration with the new team picked, once New team has
          // gone and my teams include it.
          const loaded = myTeams.reload();
          afterSheet.current = () =>
            void loaded.then(() => {
              setNewTeamId(teamId);
              setSheet('register');
            });
        }}
        onDismissed={runAfterSheet}
      />
    </EventTimeProvider>
  );
}

/** E1 (Panos, 7 December): the running EFEK tournament has no structure yet
 *  (no groups, knockout, fixtures or team limit) and its teams sign up through
 *  the EFEK screens, so its page is its card and Teams signed up, as at the
 *  top of Leagues, not the 16-team tabs with Edit squad and Withdraw team.
 *  null when it isn't the running EFEK tournament: the normal page then. */
function EfekBody({ tournament, fallback }: { tournament: Tournament; fallback: React.ReactNode }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const efek = useEfekTournament();
  useReloadOnReconnect(efek.reload, { failed: efek.state.status === 'error' });
  const [refreshing, setRefreshing] = useState(false);
  const state = efek.state;
  if (state.status === 'ready' && state.data?.id !== tournament.id) return <>{fallback}</>;
  const refresh = () => {
    setRefreshing(true);
    efek.reload();
    setRefreshing(false);
  };
  return (
    <View style={styles.screen} testID="efek-tournament-page">
      <NightHeader
        title={tournament.name}
        facts={tournamentFacts(tournament)}
        badge={tournamentBadge(tournament.name)}
        back={{ label: t('leagues.back'), onPress: backToLeagues, testID: 'league-page-back' }}
      />
      <ScrollView
        contentContainerStyle={[styles.content, styles.efek]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        {state.status === 'loading' ? (
          <Card testID="efek-tournament-skeleton">
            <SkeletonText lines={4} />
          </Card>
        ) : state.status === 'error' ? (
          <Banner tone="danger" message={t('efek.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: efek.reload }} />
        ) : state.data ? (
          <>
            <EfekCard tournament={state.data} signUp={tournament.signUp} />
            <EfekTeams teams={state.data.teams} myTeamId={state.data.myTeamId} />
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

export default function TournamentPage() {
  return (
    <ProfileSheetHost>
      <TournamentPageContent />
    </ProfileSheetHost>
  );
}

/** S22: the screen inside its profile sheet host. */
function TournamentPageContent() {
  const styles = useStyles();
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id: string; tab?: string }>();
  const tournament = useTournament(params.id);
  // A page that couldn't load loads again; a loaded one refreshes in its body.
  useReloadOnReconnect(() => (tournament.status === 'error' ? tournament.reload() : undefined), {
    failed: tournament.status === 'error',
  });
  const initialTab = isTab(params.tab) ? params.tab : 'overview';
  const tour = tournament.status === 'ready' ? tournament.tournament : null;

  // Coming soon, even from a link: the same screen as the Leagues list opens.
  useEffect(() => {
    if (tour?.comingSoon) router.replace(tournamentHref(tour));
  }, [tour]);

  const notFound =
    (tournament.status === 'error' && tournament.message === 'tournament_not_found') ||
    (tournament.status === 'ready' && !tour);

  return (
    <View testID="tournament-page" style={styles.screen}>
      {tour && !tour.comingSoon && tour.efek ? (
        <EfekBody
          key={tour.id}
          tournament={tour}
          fallback={<Body tournament={tour} reload={tournament.reload} initialTab={initialTab} />}
        />
      ) : tour && !tour.comingSoon ? (
        <Body key={tour.id} tournament={tour} reload={tournament.reload} initialTab={initialTab} />
      ) : (
        <>
          <NightHeader title={t('leagues.page.tournament')} back={{ label: t('leagues.back'), onPress: backToLeagues, testID: 'league-page-back' }} />
          {tournament.status === 'loading' || tour?.comingSoon ? <OverviewSkeleton /> : null}
          {notFound ? (
            <EmptyState
              icon="trophy.fill"
              message={t('leagues.page.tournamentNotFound')}
              action={{ label: t('leagues.backToLeagues'), onPress: backToLeagues }}
            />
          ) : null}
          {tournament.status === 'error' && !notFound ? (
            <View style={styles.content}>
              <Banner
                tone="danger"
                message={t('leagues.page.tournamentLoadFailed')}
                action={{ label: t('ui.tryAgain'), onPress: tournament.reload }}
              />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg },
  panel: { flex: 1 },
  hidden: { display: 'none' },
  pinError: { paddingHorizontal: space.lg, paddingTop: space.sm },
  efek: { gap: space.md },
}));
