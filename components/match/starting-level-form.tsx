// The five starting questions (docs/specs/match-record.md decision 1f.2;
// 05-product section 4.1), one per step. Finishing sends the five answers to
// set_starting_level; skipping sends nothing, and the server gives a
// provisional default the first time it is needed. S13B: the self-rating is
// the starting level (1.0-8.0: never above 8, only matches go higher) if it
// is within 1 of what the server expects from the answers; otherwise the player stays on the rating question, with
// every answer kept, and is told the range the server allows.
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { NightHero } from '@/components/venue/venue-parts';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { describeLevelError, selfRatingRange, selfRatingRangeLine } from '@/lib/match/level-errors';
import { formatLevel, STARTING_QUESTIONS, type StartingAnswers } from '@/lib/match/levels';
import { setStartingLevel } from '@/lib/match/levels-api';
import { t, useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

export type StartingLevelFormProps = {
  /** Skip, or Done after the level is shown. */
  onClose: () => void;
};

type Draft = Partial<StartingAnswers>;

export function StartingLevelForm({ onClose }: StartingLevelFormProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  useTranslation();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Draft>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ level: number } | null>(null);

  if (result) {
    return (
      <View style={styles.stack} testID="starting-level-done">
        <Text variant="title">{t('stats.teams.starting.done')}</Text>
        <Text variant="display" tabular testID="starting-level-value">
          {formatLevel(result.level)}
        </Text>
        <Text variant="body" tone="inkMuted">
          {t('stats.teams.starting.provisionalNote')}
        </Text>
        <Button label={t('ui.close')} onPress={onClose} fullWidth testID="starting-level-close" />
      </View>
    );
  }

  const question = STARTING_QUESTIONS[step];
  const last = step === STARTING_QUESTIONS.length - 1;
  const value = answers[question.key];
  const choose = (v: string) => {
    setAnswers((a) => ({ ...a, [question.key]: v }));
    setError(null);
  };

  const finish = async () => {
    const complete = STARTING_QUESTIONS.every((q) => answers[q.key] !== undefined);
    if (!complete) return;
    setSending(true);
    setError(null);
    const { data, error: sendError } = await setStartingLevel(answers as StartingAnswers);
    setSending(false);
    if (sendError) {
      const range = selfRatingRange(sendError);
      setError(range ? selfRatingRangeLine(range) : describeLevelError(sendError));
      return;
    }
    setResult({ level: Number((data as { level: number | string } | null)?.level ?? 0) });
  };

  return (
    <View style={styles.stack} testID="starting-level-form">
      {/* R5c part 2 (image 24, look only): the question in the one night hero
          with a five-step bar under it. */}
      <NightHero testID="starting-level-hero">
        <Text variant="callout" tone="onNight" tabular testID="starting-level-step">
          {t('modal.step', { step: step + 1, total: STARTING_QUESTIONS.length })}
        </Text>
        <Text variant="title" tone="onNight" accessibilityRole="header">
          {question.question}
        </Text>
        <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {STARTING_QUESTIONS.map((q, i) => (
            <View
              key={q.key}
              testID={`starting-level-bar-${i}`}
              style={[styles.barStep, { backgroundColor: i <= step ? colors.green : colors.onNightPill }]}
            />
          ))}
        </View>
      </NightHero>

      {question.key === 'selfRating' ? (
        <View style={styles.chips}>
          {question.options.map((o) => (
            <Chip
              key={o.value}
              label={o.label}
              selected={value === o.value}
              onPress={() => choose(o.value)}
              tabular
              testID={`answer-${o.value}`}
            />
          ))}
        </View>
      ) : (
        <View style={styles.answers}>
          {question.options.map((o) => {
            const picked = value === o.value;
            return (
              <Pressable
                key={o.value}
                accessibilityRole="button"
                accessibilityLabel={picked ? t('stats.teams.starting.pickedSpoken', { label: o.label }) : o.label}
                onPress={() => choose(o.value)}
                testID={`answer-${o.value}`}
                style={[styles.answer, picked && styles.answerPicked]}>
                <Text variant="body" style={[styles.answerText, picked && styles.pickedText]}>
                  {o.label}
                </Text>
                {picked ? (
                  <>
                    <Text variant="callout" style={styles.pickedText}>
                      {t('match.motm.picked')}
                    </Text>
                    <View testID={`answer-${o.value}-check`} style={styles.check}>
                      <IconSymbol name="checkmark" size={space.lg} color={colors.greenInk} />
                    </View>
                  </>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}

      {error ? <Banner tone="danger" message={error} /> : null}

      {/* Back and Continue share a row; Back appears from the second question, as before. */}
      <View style={styles.actions} testID="starting-level-actions">
        {step > 0 ? (
          <View style={styles.grow}>
            <Button
              label={t('match.log.back')}
              variant="secondary"
              size="lg"
              onPress={() => setStep(step - 1)}
              fullWidth
              testID="starting-level-back"
            />
          </View>
        ) : null}
        <View style={styles.grow}>
          <Button
            label={last ? t('stats.teams.starting.seeLevel') : t('match.log.continue')}
            onPress={last ? finish : () => setStep(step + 1)}
            disabled={value === undefined}
            loading={sending}
            size="lg"
            fullWidth
            testID="starting-level-next"
          />
        </View>
      </View>
      <View style={styles.skip}>
        <Button label={t('stats.teams.starting.skip')} variant="secondary" size="sm" onPress={onClose} testID="starting-level-skip" />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  stack: { gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  bar: { flexDirection: 'row', gap: space.xs },
  barStep: { flex: 1, height: space.xs, borderRadius: radius.pill },
  answers: { gap: space.sm },
  answer: {
    minHeight: controlSize.input,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.surface,
    backgroundColor: colors.surface,
  },
  answerPicked: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  answerText: { flex: 1 },
  pickedText: { color: colors.onSelected },
  check: {
    width: ICON.regular,
    height: ICON.regular,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  grow: { flexGrow: 1, flexBasis: 0, minWidth: '40%' },
  skip: { alignItems: 'center' },
}));
