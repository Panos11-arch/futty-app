// Step 1, Score (image 07): both sides' scores, entered by the captain, with
// the two sides' names (Bibs and Non-bibs, or the team names).
// R4c: each score sits in a 48 pt pill, as R4b's fixture score form; the
// day, venue and pitch are small grey pills; names wrap, never cut.
import { View } from 'react-native';

import { StepButton } from '@/components/match/log-score/step-button';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { formatMatchDate } from '@/lib/match/format';
import { SIDES, setScore, sideLabel, type Draft, type MatchLog } from '@/lib/match/log-score';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

/** Each side's + (Bibs' keeps the scorers editor's old add-goal id). */
const PLUS_IDS = { a: { testID: 'add-goal' }, b: { testID: 'log-score-b-plus' } } as const;

export function ScoreStep({ log, draft, onChange }: { log: MatchLog; draft: Draft; onChange: (d: Draft) => void }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const facts = [formatMatchDate(log.kickoffAt), log.venueName, log.pitchName].filter((f): f is string => Boolean(f));
  return (
    <View style={styles.wrap} testID="post-match-step-score">
      <View style={styles.head}>
        <Text variant="display" accessibilityRole="header" style={styles.centre}>
          {t('match.log.steps.score')}
        </Text>
        {facts.length > 0 ? (
          <View style={styles.facts} testID="log-score-facts">
            {facts.map((fact, i) => (
              <StatusPill key={`${i}-${fact}`} label={fact} size="sm" testID={`log-score-fact-${i}`} />
            ))}
          </View>
        ) : null}
      </View>
      <View style={styles.row}>
        {SIDES.map((side, i) => (
          <View key={side} style={styles.rowPart}>
            {i > 0 ? (
              <Text variant="title" tone="inkMuted" accessible={false}>
                :
              </Text>
            ) : null}
            <View style={styles.side}>
              <View style={styles.stepper}>
                <StepButton
                  kind="minus"
                  accessibilityLabel={t('match.log.sideGoalFewer', { side: sideLabel(log, side) })}
                  disabled={draft.score[side] === 0}
                  onPress={() => onChange(setScore(draft, side, draft.score[side] - 1))}
                  testID={`log-score-${side}-minus`}
                />
                <View style={styles.scorePill} testID={`log-score-${side}-pill`}>
                  <Text
                    variant="title"
                    tabular
                    style={styles.number}
                    testID={`log-score-${side}-value`}
                    accessibilityLabel={t('match.log.sideScore', { side: sideLabel(log, side), score: draft.score[side] })}>
                    {String(draft.score[side])}
                  </Text>
                </View>
                <StepButton
                  kind="plus"
                  accessibilityLabel={t('match.log.sideGoalMore', { side: sideLabel(log, side) })}
                  onPress={() => onChange(setScore(draft, side, draft.score[side] + 1))}
                  {...PLUS_IDS[side]}
                />
              </View>
              <Text variant="headline" style={styles.centre}>
                {sideLabel(log, side)}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A score pill's width at 100% text, as R4b's fixture score form. */
const SCORE_WIDTH = space.xxl * 2;

const useStyles = makeStyles(({ colors }) => ({
  wrap: { gap: space.xxl, paddingVertical: space.xl },
  head: { gap: space.sm, alignItems: 'center' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs },
  centre: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center' },
  rowPart: { flex: 1, flexDirection: 'row', alignItems: 'flex-start' },
  side: { flex: 1, alignItems: 'center', gap: space.lg },
  stepper: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: space.xs },
  scorePill: {
    minHeight: controlSize.input,
    minWidth: SCORE_WIDTH,
    paddingHorizontal: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  number: { textAlign: 'center' },
}));
