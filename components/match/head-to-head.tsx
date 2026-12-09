// Head-to-head between two named teams (05 section 3, match-record.md
// section 7 and decision 1c.7): played, won, drawn, lost, goals and the last
// 3 meetings, exactly as the head_to_head view gives them, from the
// viewer's team's side. A forfeit is a win or a loss with no goals.
// R4c (Futty Redesign 2): the stats are rings; each meeting is a pill row
// with the result circle in front and the score in the night score pill.
import { StyleSheet, View } from 'react-native';

import { ScorePill } from '@/components/competition/score-pill';
import { spokenForm } from '@/components/match/form-chips';
import { ResultCircle } from '@/components/match/result-circle';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonText } from '@/components/ui/skeleton';
import { StatRing, type StatRingTone } from '@/components/ui/stat-ring';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { formatMatchDate } from '@/lib/match/format';
import { formatScore } from '@/lib/match/score-format';
import { makeStyles } from '@/lib/theme';
import type { HeadToHeadMeeting, HeadToHeadRow } from '@/lib/match/types';
import { useHeadToHead } from '@/lib/match/use-profile-matches';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';

export type HeadToHeadState =
  | { status: 'loading' }
  | { status: 'error'; message?: string }
  | { status: 'ready'; record: HeadToHeadRow | null };

export type HeadToHeadProps = {
  state: HeadToHeadState;
  teamName: string;
  opponentName: string;
  onRetry: () => void;
};

/** One stat as a ring; the wrapper speaks it as before ("Won 2"). */
function Stat({ label, value, tone, testID }: { label: string; value: number | string; tone: StatRingTone; testID: string }) {
  const { t } = useTranslation();
  return (
    <View testID={testID} style={styles.stat} accessible accessibilityLabel={t('stats.rankings.headToHead.statLabel', { label, value })}>
      <StatRing value={String(value)} label={label} tone={tone} />
    </View>
  );
}

function Meeting({ meeting }: { meeting: HeadToHeadMeeting }) {
  const rowStyles = useRowStyles();
  const { t } = useTranslation();
  const forfeit = meeting.goalsFor === null || meeting.goalsAgainst === null;
  const score = forfeit ? t('match.forfeit') : formatScore(meeting.goalsFor, meeting.goalsAgainst);
  const date = formatMatchDate(meeting.kickoffAt);
  return (
    <View
      testID="h2h-meeting"
      style={rowStyles.meeting}
      accessible
      accessibilityLabel={t('stats.rankings.headToHead.meetingLabel', { date, result: spokenForm(meeting.result), score })}>
      <ResultCircle result={meeting.result} />
      <View style={styles.meetingScore}>
        <ScorePill text={score} />
      </View>
      <StatusPill label={date} size="sm" />
    </View>
  );
}

export function HeadToHead({ state, teamName, opponentName, onRetry }: HeadToHeadProps) {
  const { t } = useTranslation();
  if (state.status === 'loading') {
    return (
      <Card>
        <View testID="h2h-skeleton">
          <SkeletonText lines={3} />
        </View>
      </Card>
    );
  }
  if (state.status === 'error') {
    return (
      <Banner tone="danger" message={t('stats.rankings.headToHead.loadFailed')} action={{ label: t('stats.rankings.tryAgain'), onPress: onRetry }} />
    );
  }
  const r = state.record;
  if (!r || r.played === 0) {
    return <EmptyState icon="sportscourt.fill" message={t('stats.rankings.headToHead.never', { team: teamName, opponent: opponentName })} />;
  }
  return (
    <Card>
      <View testID="head-to-head" style={styles.wrap}>
        <Text variant="callout" tone="inkMuted">
          {t('match.versus', { a: teamName, b: opponentName })}
        </Text>
        <View style={styles.stats}>
          <Stat label={t('stats.rankings.headToHead.played')} value={r.played} tone="info" testID="h2h-played" />
          <Stat label={t('stats.rankings.headToHead.won')} value={r.won} tone="green" testID="h2h-won" />
          <Stat label={t('stats.rankings.headToHead.drawn')} value={r.drawn} tone="neutral" testID="h2h-drawn" />
          <Stat label={t('stats.rankings.headToHead.lost')} value={r.lost} tone="neutral" testID="h2h-lost" />
          <Stat
            label={t('stats.rankings.headToHead.goals')}
            value={formatScore(r.goals_for, r.goals_against)}
            tone="warning"
            testID="h2h-goals"
          />
        </View>
        {r.last_3.length > 0 ? (
          <View style={styles.last}>
            <Text variant="caption" tone="inkMuted">
              {tCount('stats.rankings.headToHead.last', r.last_3.length)}
            </Text>
            {r.last_3.map((m) => (
              <Meeting key={m.matchId} meeting={m} />
            ))}
          </View>
        ) : null}
      </View>
    </Card>
  );
}

/** HeadToHead loading its own data, for a screen that knows the two teams. */
export function TeamHeadToHead({
  teamId,
  opponentTeamId,
  teamName,
  opponentName,
}: {
  teamId: string;
  opponentTeamId: string;
  teamName: string;
  opponentName: string;
}) {
  const h2h = useHeadToHead(teamId, opponentTeamId);
  return <HeadToHead state={h2h} teamName={teamName} opponentName={opponentName} onRetry={h2h.reload} />;
}

const styles = StyleSheet.create({
  wrap: { gap: space.md },
  stats: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', rowGap: space.md },
  stat: { flexBasis: '20%', alignItems: 'center' },
  last: { gap: space.sm },
  meetingScore: { flex: 1, alignItems: 'flex-start' },
});

const useRowStyles = makeStyles(({ colors }) => ({
  meeting: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.md,
    padding: space.xs,
    paddingRight: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.canvas,
  },
}));
