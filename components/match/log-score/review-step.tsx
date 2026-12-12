// Step 4, Review (image 09): text only, no lineup picture. The score, each
// scorer with their goals, each assister with their assists. A side the
// caller doesn't log shows its score only.
// R4c: the final score sits in the night score pill ("4 : 0"); names wrap.
import { View } from 'react-native';

import { ScorePill } from '@/components/competition/score-pill';
import { Card } from '@/components/ui/card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ICON } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { formatScore, scoreSpeech } from '@/lib/match/score-format';
import { useTranslation } from '@/lib/i18n';
import { allCaps, tCount } from '@/lib/i18n/format';
import { lockedLine, reviewSides, sideLabel, winner, type Draft, type MatchLog, type ReviewSide } from '@/lib/match/log-score';
import type { Side } from '@/lib/match/types';
import { makeStyles, useTheme } from '@/lib/theme';

export function ReviewStep({ log, draft }: { log: MatchLog; draft: Draft }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const sides = reviewSides(log, draft);
  const won = winner(draft.score);
  const anyAssists = sides.some((one) => one.assistsTotal > 0);
  return (
    <View style={styles.wrap} testID="post-match-step-review">
      <Text variant="display" accessibilityRole="header">
        {t('match.log.steps.review')}
      </Text>
      <Card testID="log-score-review-score">
        <View style={styles.section}>
          <Text variant="caption" tone="inkMuted" style={styles.caps}>
            {allCaps(t('match.log.finalScore'))}
          </Text>
          <View style={styles.scoreRow}>
            <SideName log={log} side="a" won={won === 'a'} />
            <ScorePill
              text={formatScore(draft.score.a, draft.score.b)}
              accessibilityLabel={scoreSpeech(sideLabel(log, 'a'), draft.score.a, draft.score.b, sideLabel(log, 'b'))}
              testID="log-score-review-pill"
            />
            <SideName log={log} side="b" won={won === 'b'} alignEnd />
          </View>
        </View>
      </Card>
      <Card testID="log-score-review-goals">
        <View style={styles.section}>
          <Text variant="caption" tone="inkMuted" style={styles.caps}>
            {allCaps(t('match.log.steps.goals'))}
          </Text>
          {sides.map((s, i) => (
            <SideBlock key={s.side} side={s} first={i === 0} kind="goals" score={draft.score[s.side]} />
          ))}
        </View>
      </Card>
      {anyAssists ? (
        <Card testID="log-score-review-assists">
          <View style={styles.section}>
            <Text variant="caption" tone="inkMuted" style={styles.caps}>
              {allCaps(t('match.log.steps.assists'))}
            </Text>
            {sides
              .filter((one) => one.logged)
              .map((s, i) => (
                <SideBlock key={s.side} side={s} first={i === 0} kind="assists" score={draft.score[s.side]} />
              ))}
          </View>
        </Card>
      ) : null}
    </View>
  );
}

function SideName({ log, side, won, alignEnd = false }: { log: MatchLog; side: Side; won: boolean; alignEnd?: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <View style={[styles.sideName, alignEnd && styles.end]}>
      <View style={[styles.dot, side === 'a' ? styles.dotA : styles.dotB]} />
      <Text variant="headline" style={styles.shrink}>
        {sideLabel(log, side)}
      </Text>
      {won ? (
        <Text variant="caption" tone="greenInk" style={styles.win} testID={`log-score-win-${side}`}>
          {t('match.log.win')}
        </Text>
      ) : null}
    </View>
  );
}

function SideBlock({ side, first, kind, score }: { side: ReviewSide; first: boolean; kind: 'goals' | 'assists'; score: number }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  const lines = kind === 'goals' ? side.goals : side.assists;
  const total = kind === 'goals' ? side.goalsTotal : side.assistsTotal;
  let right: string;
  if (!side.logged) right = tCount('match.log.goals', score);
  else if (kind === 'goals') right = t('match.log.goalsCounter', { logged: total, score });
  else right = tCount('match.log.assisted', score, { total });
  const complete = side.logged && kind === 'goals' && total === score;
  return (
    <View style={[styles.block, !first && styles.divided]} testID={`log-score-review-${kind}-${side.side}`}>
      <View style={styles.blockHead}>
        <View style={styles.sideName}>
          <View style={[styles.dot, side.side === 'a' ? styles.dotA : styles.dotB]} />
          <Text variant="headline">{side.label}</Text>
        </View>
        <View style={styles.sideName}>
          <Text variant="callout" tone={complete ? 'positive' : 'inkMuted'} tabular>
            {right}
          </Text>
          {complete ? <IconSymbol name="checkmark" size={ICON.small} color={colors.positive} /> : null}
        </View>
      </View>
      {side.logged ? null : (
        <Text variant="callout" tone="inkMuted">
          {lockedLine()}
        </Text>
      )}
      {lines.map((l) => (
        <View key={l.name} style={styles.line}>
          <Text variant="body">{l.name}</Text>
          <Text variant="headline" tabular>
            {String(l.count)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { gap: space.lg, paddingHorizontal: space.lg, paddingTop: space.lg },
  section: { gap: space.md },
  // Capitals from allCaps, never textTransform uppercase: Greek capitals carry no accents (Panos, 12 December).
  caps: { letterSpacing: 1 },
  scoreRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  sideName: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  end: { justifyContent: 'flex-end' },
  shrink: { flexShrink: 1 },
  dot: { width: space.md, height: space.md, borderRadius: radius.pill },
  dotA: { backgroundColor: colors.green },
  dotB: { borderWidth: 2, borderColor: colors.muted },
  win: {
    backgroundColor: colors.green,
    borderRadius: radius.chip,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    overflow: 'hidden',
  },
  block: { gap: space.sm },
  divided: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.md },
  blockHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
}));
