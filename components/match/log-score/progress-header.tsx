// The progress at the top of the logging screens: 0% on Score, 33% on
// Goals, 66% on Assists, 100% on Review (decided 22 November).
// R4c (Futty Redesign 2): the four steps are pills. The current step is
// filled (night, white text); a done step has a small green check circle; a
// step still to come is white with a thin border. Screen readers hear one
// progress bar with its value, as before.
import { View } from 'react-native';

import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, hairline, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { LOG_STEPS, STEP_PROGRESS, stepTitle, type LogStep } from '@/lib/match/log-score';
import { makeStyles, useTheme } from '@/lib/theme';

/** The done step's check circle, as on a selected chip. */
const CHECK = 18;

export function ProgressHeader({ step }: { step: LogStep }) {
  useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  const progress = STEP_PROGRESS[step];
  // The shootout (S10A) is part of Score.
  const current = step === 'shootout' ? 'score' : step;
  const at = LOG_STEPS.indexOf(current);
  return (
    <View style={styles.wrap} testID="log-score-progress">
      <View
        style={styles.pills}
        testID="log-score-progress-bar"
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={stepTitle(step)}
        accessibilityValue={{ min: 0, max: 100, now: progress }}>
        {LOG_STEPS.map((s, i) => {
          const state = i === at ? 'current' : i < at ? 'done' : 'next';
          return (
            <View key={s} testID={`log-score-step-${s}`} style={[styles.pill, state === 'current' ? styles.current : styles.other]}>
              {state === 'done' ? (
                <View testID={`log-score-step-${s}-check`} style={styles.check}>
                  <IconSymbol name="checkmark" size={CHECK / 1.5} color={colors.greenInk} />
                </View>
              ) : null}
              <Text variant="callout" tone={state === 'next' ? 'inkMuted' : 'ink'} style={state === 'current' && styles.currentText}>
                {stepTitle(LOG_STEPS[i])}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: controlSize.chip,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
  },
  current: { backgroundColor: colors.selectedFill },
  currentText: { color: colors.onSelected },
  other: { backgroundColor: colors.surface, borderWidth: hairline * 2, borderColor: colors.border },
  check: {
    width: CHECK,
    height: CHECK,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
