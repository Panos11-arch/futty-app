// G3: the Quiz questions already answered (all of them once it's over).
// Right: a tick and your answer. Wrong, or not reached: the right answer.
// Futty Games v2 (decided by Panos, 30 November 2026): SofaScore-style
// ResultIcons, a green tick or a red cross; QuizOptions shows a question's
// options once answered, yours and the right one in the positive or danger
// look; the one you tapped is filled while it's checked (Futty Redesign 2).
import { Pressable, View } from 'react-native';

import { DISABLED_OPACITY, ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { ResultIcon } from '@/components/ui/result-icon';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { quizOptionText, quizQuestionText, type QuizQuestion } from '@/lib/games';
import { t } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export function quizReviewLine(question: QuizQuestion): string {
  const right = question.answer === null ? '' : quizOptionText(question, question.answer);
  return question.chosen !== null && question.chosen === question.answer ? right : t('games.quiz.rightAnswer', { answer: right });
}

/** An option once the question is answered: the right one, the one you
 *  chose (wrong), or neither. */
export function optionState(question: QuizQuestion, option: number): 'right' | 'wrong' | 'none' {
  if (option === question.answer) return 'right';
  if (option === question.chosen) return 'wrong';
  return 'none';
}

/** One 48 pill; the icon's slot is always there, so the words never move. */
function OptionPill({ text, look }: { text: string; look: 'plain' | 'selected' | 'right' | 'wrong' }) {
  const styles = useStyles();
  return (
    <View
      testID="quiz-option-pill"
      style={[
        styles.option,
        look === 'selected' && styles.selected,
        look === 'right' && styles.right,
        look === 'wrong' && styles.wrong,
      ]}
    >
      <View style={styles.iconSlot} />
      <Text
        variant="headline"
        style={[
          styles.optionText,
          look === 'selected' && styles.onSelected,
          look === 'right' && styles.onRight,
          look === 'wrong' && styles.onWrong,
        ]}
      >
        {text}
      </Text>
      <View style={styles.iconSlot}>
        {look === 'right' || look === 'wrong' ? <ResultIcon correct={look === 'right'} size="small" /> : null}
      </View>
    </View>
  );
}

/** The current question's options. The one you tapped is filled while it's checked. */
export function QuizChoices({
  question,
  selected,
  disabled,
  onAnswer,
}: {
  question: QuizQuestion;
  selected: number | null;
  disabled: boolean;
  onAnswer: (option: number) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.options}>
      {question.options.map((_, i) => (
        <Pressable
          key={i}
          testID={`quiz-option-${i}`}
          accessibilityRole="button"
          accessibilityLabel={quizOptionText(question, i)}
          accessibilityState={{ disabled, selected: selected === i }}
          disabled={disabled}
          onPress={() => onAnswer(i)}
          style={({ pressed }) => [pressed && styles.pressed, disabled && selected !== i && styles.waiting]}
        >
          <OptionPill text={quizOptionText(question, i)} look={selected === i ? 'selected' : 'plain'} />
        </Pressable>
      ))}
    </View>
  );
}

export function QuizOptions({ question }: { question: QuizQuestion }) {
  const styles = useStyles();
  return (
    <View style={styles.options}>
      {question.options.map((_, i) => {
        const state = optionState(question, i);
        const text = quizOptionText(question, i);
        const label =
          state === 'right'
            ? t(question.chosen === i ? 'games.quiz.optionRightYours' : 'games.quiz.optionRight', { option: text })
            : state === 'wrong'
              ? t('games.quiz.optionWrong', { option: text })
              : text;
        return (
          <View key={i} accessible accessibilityLabel={label} testID={`quiz-option-${i}-${state}`}>
            <OptionPill text={text} look={state === 'none' ? 'plain' : state} />
          </View>
        );
      })}
    </View>
  );
}

export function QuizReview({ questions }: { questions: QuizQuestion[] }) {
  const styles = useStyles();
  if (questions.length === 0) return null;
  return (
    <View style={styles.list} testID="quiz-review">
      <Text variant="headline" accessibilityRole="header">
        {t('games.quiz.answers')}
      </Text>
      {questions.map((question, i) => {
        const right = question.chosen !== null && question.chosen === question.answer;
        const title = quizQuestionText(question);
        const line = quizReviewLine(question);
        return (
          <View
            key={`${i}-${title}`}
            testID="quiz-review-row"
            style={styles.row}
            accessible
            accessibilityLabel={t(right ? 'games.quiz.reviewRight' : 'games.quiz.reviewWrong', { question: title, line })}
          >
            {question.chosen === null ? <View style={styles.noIcon} /> : <ResultIcon correct={right} testID="quiz-review-icon" />}
            <View style={styles.text}>
              <Text variant="body">{title}</Text>
              <Text variant="callout" tone="inkMuted">
                {line}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  noIcon: { width: ICON.regular },
  text: { flex: 1, gap: 2 },
  options: { gap: space.sm },
  option: {
    minHeight: controlSize.input,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  optionText: { flex: 1, textAlign: 'center' },
  iconSlot: { width: ICON.small, alignItems: 'center' },
  selected: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  onSelected: { color: colors.onSelected },
  right: { backgroundColor: colors.greenSoft, borderColor: colors.positive },
  onRight: { color: colors.positive },
  wrong: { backgroundColor: colors.dangerLight, borderColor: colors.danger },
  onWrong: { color: colors.danger },
  pressed: { opacity: 0.8 },
  waiting: { opacity: DISABLED_OPACITY },
}));
