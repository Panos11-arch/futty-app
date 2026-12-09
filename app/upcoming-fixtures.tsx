import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScorePill } from '@/components/competition/score-pill';
import { factsOf } from '@/components/match/competition-row';
import { FixtureScoreEntry } from '@/components/match/fixture-score-entry';
import { TeamNameLink } from '@/components/match/name-links';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { keepLastWords } from '@/lib/community-feed';
import { useTranslation } from '@/lib/i18n';
import {
  canLogFixtureScore,
  FIXTURE_SCHEDULING_WINDOW_DAYS,
  formatFixtureWhen,
  resolveUnscheduledFixture,
  type Fixture,
} from '@/lib/fixtures';
import { describeLeagueError } from '@/lib/league-errors';
import { useMyCaptainTeamIds, useMyFixtures } from '@/lib/use-fixtures';

const RESOLVE_WINDOW_MS = FIXTURE_SCHEDULING_WINDOW_DAYS * 24 * 60 * 60 * 1000;

function ResolveOutcomeButton({ fixtureId, onChanged }: { fixtureId: string; onChanged: () => void }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function resolve() {
    setBusy(true);
    setError(null);
    const { error: resolveError } = await resolveUnscheduledFixture(fixtureId);
    setBusy(false);
    if (resolveError) setError(describeLeagueError(resolveError));
    else onChanged();
  }

  return (
    <View style={styles.stack}>
      <Button
        label={t('match.fixtures.resolveOutcome')}
        variant="secondary"
        size="sm"
        onPress={resolve}
        loading={busy}
      />
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function FixtureRow({
  fixture,
  myCaptainTeamIds,
  onChanged,
}: {
  fixture: Fixture;
  myCaptainTeamIds: Set<string>;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  const isCaptain = myCaptainTeamIds.has(fixture.home_team_id) || myCaptainTeamIds.has(fixture.away_team_id);
  const when = formatFixtureWhen(fixture);

  const scheduled = fixture.status === 'agreed' || fixture.status === 'completed';
  const time = scheduled ? fixture.scheduled_time?.slice(0, 5) : undefined;
  // One fact per pill (Futty Redesign 2): the time sits in the night pill between the teams.
  const facts = scheduled
    ? [factsOf(when ?? t('match.fixtures.dateTbc'))[0], fixture.venue?.name ?? t('match.fixtures.pitchTbc')]
    : fixture.status === 'proposed'
      ? [t('match.fixtures.proposed'), t('match.fixtures.waitingForCaptains')]
      : [t('match.fixtures.notScheduled')];
  const home = fixture.home_team?.name ?? t('match.fixtures.unknownTeam');
  const away = fixture.away_team?.name ?? t('match.fixtures.unknownTeam');

  const canLogScore = canLogFixtureScore(fixture, myCaptainTeamIds);

  const canResolve =
    isCaptain &&
    (fixture.status === 'unscheduled' || fixture.status === 'proposed') &&
    Date.now() > new Date(fixture.created_at).getTime() + RESOLVE_WINDOW_MS;

  // A captain can't do anything with an unscheduled/proposed fixture from
  // this read-only list — actually proposing or agreeing a date only happens
  // in Matchmaking (app/matchmaking.tsx), which already lists every fixture
  // of theirs that needsScheduling(). Without this link, "Not yet scheduled"
  // reads as a dead end even though the real next step is one tab away.
  const needsAction = isCaptain && (fixture.status === 'unscheduled' || fixture.status === 'proposed');

  return (
    <Card testID="fixture-card" style={styles.stack}>
      {/* S22: each team opens its page; with no team row ("Unknown team") it stays text. */}
      <View style={styles.teams}>
        <View style={styles.side}>
          {/* The name next to it says who it is. */}
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Avatar name={home} size={controlSize.circle.md} />
          </View>
          {/* N4b-5a (Anghelo, 9 December): names wrap between words, never cut,
              and a short last pair stays together (as Community's result card). */}
          <TeamNameLink
            teamId={fixture.home_team?.id}
            name={keepLastWords(home)}
            variant="callout"
            numberOfLines={0}
            textStyle={styles.teamName}
            testID="fixture-card-home"
          />
        </View>
        <ScorePill
          text={time ?? t('match.fixtures.vs')}
          testID="fixture-card-score"
          accessibilityLabel={time ? t('match.fixtures.kickOff', { time }) : t('match.fixtures.versus')}
        />
        <View style={styles.side}>
          {/* The name next to it says who it is. */}
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Avatar name={away} size={controlSize.circle.md} />
          </View>
          <TeamNameLink
            teamId={fixture.away_team?.id}
            name={keepLastWords(away)}
            variant="callout"
            numberOfLines={0}
            textStyle={styles.teamName}
            testID="fixture-card-away"
          />
        </View>
      </View>
      <View style={styles.facts}>
        {facts.map((fact, i) => (
          <StatusPill key={`${i}-${fact}`} label={fact} size="sm" testID="fixture-card-fact" />
        ))}
      </View>
      {fixture.score_locked ? (
        <View style={styles.iconRow}>
          <IconSymbol name="lock.fill" size={ICON.small} color={colors.inkMuted} />
          <Text variant="callout" tone="inkMuted" style={styles.flex}>
            {t('match.fixtures.scoreLocked')}
          </Text>
        </View>
      ) : null}
      {canLogScore ? <FixtureScoreEntry fixture={fixture} onSubmitted={onChanged} /> : null}
      {needsAction || canResolve || isCaptain ? (
        <View style={styles.actions}>
          {needsAction ? (
            <Button label={t('match.fixtures.goToMatchmaking')} variant="secondary" size="sm" onPress={() => router.push('/matchmaking')} />
          ) : null}
          {canResolve ? <ResolveOutcomeButton fixtureId={fixture.id} onChanged={onChanged} /> : null}
          {isCaptain ? (
            <Button
              label={t('match.fixtures.messageCaptain')}
              variant="secondary"
              size="sm"
              icon="bubble.left.fill"
              onPress={() => router.push({ pathname: '/fixture-chat', params: { fixtureId: fixture.id } })}
            />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

/** Your league fixtures still to play. No scrolling of its own: the screen
 *  below and Play's Matches segment (app/(tabs)/play.tsx) each wrap it. */
export function UpcomingFixturesList() {
  const { t } = useTranslation();
  const styles = useStyles();
  const fixtures = useMyFixtures();
  const myCaptainTeamIds = useMyCaptainTeamIds();

  // See app/(tabs)/leagues.tsx's FixturesSection for why this is needed —
  // this screen can be pushed on top of Matchmaking's stack too, so it can
  // stay mounted underneath and miss a date agreed there.
  useFocusEffect(
    useCallback(() => {
      fixtures.reload();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  // Completed fixtures aren't "upcoming" — a fixture still needing its score
  // logged stays status 'agreed' until both sides confirm, so it's unaffected.
  const upcoming = fixtures.status === 'ready' ? fixtures.fixtures.filter((f) => f.status !== 'completed') : [];

  return (
    <View style={styles.list}>
      {fixtures.status === 'loading' ? (
        <Card testID="upcoming-fixtures-skeleton">
          <SkeletonText lines={3} />
        </Card>
      ) : null}
      {fixtures.status === 'error' ? (
        <Banner
          tone="danger"
          message={t('match.fixtures.loadError')}
          action={{ label: t('match.tryAgain'), onPress: fixtures.reload }}
        />
      ) : null}
      {fixtures.status === 'ready' && upcoming.length === 0 ? (
        <EmptyState
          icon="calendar"
          message={t('match.fixtures.empty')}
        />
      ) : null}
      {upcoming.map((fixture) => (
        <FixtureRow
          key={fixture.id}
          fixture={fixture}
          myCaptainTeamIds={myCaptainTeamIds}
          onChanged={fixtures.reload}
        />
      ))}
    </View>
  );
}

export default function UpcomingFixturesScreen() {
  const styles = useStyles();
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <UpcomingFixturesList />
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { padding: space.lg, paddingBottom: space.xxl * 3 },
  list: { gap: space.md },
  stack: { gap: space.sm },
  iconRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  // Community's score block: both teams' circles and names, the time in a night pill.
  teams: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.card, backgroundColor: colors.fill },
  side: { flex: 1, alignItems: 'center', gap: space.sm },
  teamName: { textAlign: 'center' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.sm },
}));
