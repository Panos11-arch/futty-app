// S10A Overview (image 13), top to bottom: the stage card (the stage, its
// state and progress), until the groups start the sign-up card (the sign-up
// status, teams in, the dates and venue once known, the entry fee line,
// Register team or Edit squad, and my team's squad), Player of the tournament, Power rankings top 4, the
// banner ad, and Team of the tournament. Empty sections are hidden. S10B:
// each squad member shows Starter or Sub and a paid tick, then Pay (with the
// deadline), the waiting place and Withdraw team (entry-pay.tsx). T1
// (Panos, 6 December): a team registered short shows "{n} of {min}
// starters. Add players before {deadline}." under its squad while sign-up
// is open.
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { openTeam } from '@/components/competition/team-link';
import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { PlayerOfTheSeason, PowerTop, TeamOfTheSeason } from '@/components/competition/overview-tab';
import { EntryPay } from '@/components/competition/tournament/entry-pay';
import { TeamBadge } from '@/components/match/team-badge';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { competitionPlayerLook } from '@/lib/match/competition-api';
import {
  entryFeeLine,
  teamsCountLabel,
  tournamentDates,
  tournamentStatusLabel,
  type Tournament,
} from '@/lib/match/tournament-api';
import { useCompetitionAwards } from '@/lib/match/use-competition';
import { makeStyles } from '@/lib/theme';
import { t, useTranslation } from '@/lib/i18n';
import { roleChipLabel, roleLabel, startersShortLine } from '@/lib/tournament-entry';

/** The stage card's right-hand state. Before the groups the stage is still
 *  to come (image 13): "Upcoming", never "Coming soon", which is the sign-up
 *  status of a tournament not yet open (one sign-up status, 1 December). */
export function stageState(tour: Pick<Tournament, 'status' | 'startDate' | 'endDate'>): string {
  if (tour.status === 'finished') return t('leagues.tournament.stage.finished');
  if (tour.status === 'groups' || tour.status === 'knockout') return t('leagues.tournament.stage.inProgress');
  return t('leagues.tournament.stage.upcoming');
}

/** The stage card's title: before the groups, the stage to come (image 13);
 *  the sign-up status is the sign-up card's, said once. */
function stageTitle(tour: Pick<Tournament, 'status' | 'signUp'>): string {
  return tour.status === 'registration' ? t('leagues.tournament.stages.group') : tournamentStatusLabel(tour);
}

/** The dates and the venue, each once known, one fact per pill (Futty Redesign 2). */
export function datesFacts(tour: Pick<Tournament, 'startDate' | 'endDate' | 'venueName'>): string[] {
  return [tour.startDate ? tournamentDates(tour) : null, tour.venueName].filter((f): f is string => !!f);
}

function StageCard({ tournament }: { tournament: Tournament }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const progress = tournament.progress;
  const share = progress && progress.total > 0 ? progress.played / progress.total : null;
  return (
    <Card testID="tournament-stage-card">
      <View style={styles.cardHead}>
        <Text variant="title" style={styles.flex}>
          {stageTitle(tournament)}
        </Text>
        <StatusPill label={stageState(tournament)} size="sm" testID="tournament-stage-state" />
      </View>
      {share != null ? (
        <View
          testID="tournament-progress"
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t('leagues.tournament.matchesPlayed', { played: progress!.played, total: progress!.total })}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.max(share, 0.04) * 100}%` }]} />
          </View>
        </View>
      ) : null}
    </Card>
  );
}

function RegistrationCard({
  tournament,
  action,
  onAction,
  onChanged,
}: {
  tournament: Tournament;
  action: 'register' | 'edit' | null;
  onAction: () => void;
  /** S10B: paid or withdrawn. */
  onChanged: () => Promise<void>;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const openPlayer = useOpenPlayer();
  const mine = (tournament.myTeams ?? [])[0] ?? null;
  const dates = datesFacts(tournament);
  const short =
    mine && tournament.signUp === 'open'
      ? startersShortLine(
          mine.squad.filter((p) => p.role !== 'sub').length,
          tournament.squadMin ?? 0,
          tournament.registrationDeadline,
          // Bug hunt 12 Dec (bug 11): EFEK in UK time.
          tournament.efek === true,
        )
      : null;
  return (
    <Card testID="tournament-registration">
      {/* Bug hunt 12 Dec (bug 33): a gap between the status, its chips and the rest. */}
      <View testID="tournament-registration-stack" style={styles.stack}>
        <View style={styles.cardHead}>
          <Text variant="title" style={styles.flex} testID="tournament-sign-up-status">
            {tournamentStatusLabel(tournament)}
          </Text>
        </View>
        <View style={styles.pills}>
          <StatusPill label={teamsCountLabel(tournament)} size="sm" testID="tournament-teams-count" />
          <StatusPill label={entryFeeLine(tournament.entryFeeCents)} size="sm" testID="tournament-entry-fee" />
        </View>
        {dates.length > 0 ? (
          <View style={styles.pills} testID="tournament-dates">
            {dates.map((d) => (
              <StatusPill key={d} label={d} size="sm" testID="tournament-dates-fact" />
            ))}
          </View>
        ) : null}
        {mine ? (
          <View style={styles.squad} testID="tournament-my-squad">
            {/* S22: your team opens its team page. */}
            <Pressable
              testID="tournament-my-team"
              accessibilityRole="link"
              accessibilityLabel={t('leagues.open', { name: mine.teamName })}
              onPress={() => openTeam(mine.teamId)}
              style={({ pressed }) => [styles.teamRow, styles.teamLink, pressed && styles.pressed]}>
              <TeamBadge name={mine.teamName} kitColour={mine.kitColour} size={CIRCLE} />
              <Text variant="headline" style={styles.flex}>
                {mine.teamName}
              </Text>
            </Pressable>
            {mine.squad.map((p) => (
              <Pressable
                key={p.profileId}
                testID={`tournament-squad-${p.profileId}`}
                accessibilityRole="link"
                accessibilityLabel={t('leagues.open', { name: p.name })}
                onPress={() => openPlayer(p.profileId)}
                style={({ pressed }) => [styles.player, pressed && styles.pressed]}>
                <Avatar name={p.name} kit={competitionPlayerLook(p)} size={CIRCLE} />
                <Text variant="body" style={styles.flex}>
                  {p.name}
                </Text>
                {/* S10B: Starter or Sub, and Paid or Unpaid while there's a fee. */}
                {/* The pill shows the short form («Αναπλ.»); VoiceOver reads the role in full. */}
                {p.role ? (
                  <View accessible accessibilityLabel={roleLabel(p.role)} testID={`tournament-squad-${p.profileId}-role-voice`}>
                    <StatusPill label={roleChipLabel(p.role)} size="sm" testID={`tournament-squad-${p.profileId}-role`} />
                  </View>
                ) : null}
                {p.paid !== undefined && tournament.entryFeeCents > 0 ? (
                  <StatusPill status={p.paid ? 'paid' : 'unpaid'} testID={`tournament-squad-${p.profileId}-paid`} />
                ) : null}
              </Pressable>
            ))}
            {short ? (
              <Text variant="callout" tone="inkMuted" testID="tournament-my-squad-short">
                {short}
              </Text>
            ) : null}
          </View>
        ) : null}
        <EntryPay tournamentId={tournament.id} team={mine} entry={tournament.myEntry} onChanged={onChanged} />
        {action ? (
          <View style={styles.end}>
            <Button
              label={t(action === 'edit' ? 'leagues.tournament.editSquad' : 'leagues.tournament.registerTeam')}
              size="md"
              onPress={onAction}
              testID={action === 'edit' ? 'tournament-edit-squad' : 'tournament-register'}
            />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

export function TournamentOverview({
  tournament,
  action,
  onAction,
  onRefresh,
  onGoTab,
}: {
  tournament: Tournament;
  /** The registration card's main action (registrationAction). */
  action: 'register' | 'edit' | null;
  onAction: () => void;
  onRefresh: () => Promise<void>;
  onGoTab: (tab: 'stats' | 'power') => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [matchday, setMatchday] = useState<number | null>(null);
  // A tournament is its own season for the awards (S10A reads).
  const awards = useCompetitionAwards(tournament.id, matchday);
  const [refreshing, setRefreshing] = useState(false);
  const started = tournament.status !== 'registration';

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([onRefresh(), awards.reload()]);
    setRefreshing(false);
  };

  return (
    <ScrollView
      testID="tournament-overview"
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <StageCard tournament={tournament} />
      {tournament.status === 'registration' ? (
        <RegistrationCard tournament={tournament} action={action} onAction={onAction} onChanged={onRefresh} />
      ) : null}
      {started ? <PlayerOfTheSeason awards={awards} onSeeMore={() => onGoTab('stats')} noun="tournament" /> : null}
      {started ? <PowerTop seasonId={tournament.id} format={tournament.format} onGo={() => onGoTab('power')} /> : null}
      <AdBanner testID="tournament-overview-ad" />
      {started ? <TeamOfTheSeason awards={awards} matchday={matchday} onMatchday={setMatchday} noun="tournament" /> : null}
      {started && awards.status === 'error' ? (
        <Banner tone="danger" message={t('leagues.overview.awardsFailed')} action={{ label: t('ui.tryAgain'), onPress: awards.reload }} />
      ) : null}
    </ScrollView>
  );
}

const CIRCLE = space.xl + space.lg;

const useStyles = makeStyles(({ colors }) => ({
  content: { gap: space.lg, padding: space.lg, paddingBottom: space.xxl * 3 },
  flex: { flex: 1 },
  end: { alignItems: 'flex-end' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  stack: { gap: space.sm },
  cardHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  track: { height: space.sm, borderRadius: radius.pill, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.green },
  squad: { gap: space.xs },
  teamRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  teamLink: { minHeight: MIN_TOUCH },
  player: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, minHeight: MIN_TOUCH },
  pressed: { opacity: 0.7 },
}));
