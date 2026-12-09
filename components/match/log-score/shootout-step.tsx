// S10A, after Score in a drawn knockout tournament game (decision 1o): the
// penalty shootout, 3 each then sudden death, entered like the score. Both
// captains must enter the same shootout; the server checks it can happen.
import { View } from 'react-native';

import { StepButton } from '@/components/match/log-score/step-button';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { SIDES, sideLabel, type MatchLog, type Score } from '@/lib/match/log-score';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';

export function ShootoutStep({ log, pens, onChange }: { log: MatchLog; pens: Score; onChange: (p: Score) => void }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <View style={styles.wrap} testID="post-match-step-shootout">
      <Text variant="display" accessibilityRole="header" style={styles.centre}>
        {t('match.log.steps.shootout')}
      </Text>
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
                  accessibilityLabel={t('match.log.sidePenaltyFewer', { side: sideLabel(log, side) })}
                  disabled={pens[side] === 0}
                  onPress={() => onChange({ ...pens, [side]: Math.max(0, pens[side] - 1) })}
                  testID={`log-shootout-${side}-minus`}
                />
                <View style={styles.scorePill} testID={`log-shootout-${side}-pill`}>
                  <Text
                    variant="title"
                    tabular
                    style={styles.number}
                    testID={`log-shootout-${side}-value`}
                    accessibilityLabel={tCount('match.log.sidePenalties', pens[side], { side: sideLabel(log, side) })}>
                    {String(pens[side])}
                  </Text>
                </View>
                <StepButton
                  kind="plus"
                  accessibilityLabel={t('match.log.sidePenaltyMore', { side: sideLabel(log, side) })}
                  onPress={() => onChange({ ...pens, [side]: pens[side] + 1 })}
                  testID={`log-shootout-${side}-plus`}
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

/** A score pill's width at 100% text, as on the Score step (R4c). */
const SCORE_WIDTH = space.xxl * 2;

const useStyles = makeStyles(({ colors }) => ({
  wrap: { gap: space.xxl, paddingVertical: space.xl },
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
