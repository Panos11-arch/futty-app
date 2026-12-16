import type { PropsWithChildren, ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { Animated, Dimensions, Modal, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { MIN_TOUCH, MOTION, useReduceMotion } from '@/components/ui/foundation';
import { IconButton } from '@/components/ui/icon-button';
import { Text } from '@/components/ui/text';
import { controlSize, hairline, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { useScreenCover } from '@/lib/screen-covers';
import { makeStyles } from '@/lib/theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

/**
 * The shared step-wizard shell (League matchmaking's Date/Time/Venue flow
 * renders through this) — title, a "Step X of Y · name" line, the step's own
 * content, and one full-width Continue button pinned at the bottom. There is
 * deliberately no close/X: the header's only control is a back chevron,
 * which the caller wires to either "previous step" or "exit the wizard"
 * depending on whether it's on the first step.
 *
 * Progress is plain text, not a coloured bar (U7, docs/specs/15-design.md).
 * The step slide is 250 ms and skipped when Reduce motion is on.
 *
 * Insets are applied manually via useSafeAreaInsets() rather than
 * <SafeAreaView>, same reasoning as PopupModal: SafeAreaView's automatic
 * detection is unreliable inside a React Native <Modal>.
 */
export function WizardModal({
  visible,
  title,
  stepIndex,
  stepCount,
  stepName,
  onBack,
  continueLabel,
  onContinue,
  continueDisabled,
  continueBusy,
  footerNote,
  children,
}: PropsWithChildren<{
  visible: boolean;
  title: string;
  /** 0-based. */
  stepIndex: number;
  stepCount: number;
  stepName: string;
  /** Always shown as a back chevron — on the first step this should exit
   *  the wizard instead of going to a (nonexistent) previous step. */
  onBack: () => void;
  /** Continue (modal.continue) when not given. */
  continueLabel?: string;
  onContinue: () => void;
  continueDisabled?: boolean;
  continueBusy?: boolean;
  /** Small line under the Continue button — e.g. a charge disclaimer. */
  footerNote?: ReactNode;
}>) {
  const styles = useStyles();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  useScreenCover(visible);

  const slideAnim = useRef(new Animated.Value(0)).current;
  const prevIndexRef = useRef(stepIndex);
  const isFirstRenderRef = useRef(true);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    const direction = stepIndex > prevIndexRef.current ? 1 : -1;
    prevIndexRef.current = stepIndex;
    if (reduceMotion) {
      slideAnim.setValue(0);
      return;
    }
    slideAnim.setValue(direction * SCREEN_WIDTH * 0.4);
    Animated.timing(slideAnim, {
      toValue: 0,
      duration: MOTION.duration,
      easing: MOTION.easing,
      useNativeDriver: true,
    }).start();
  }, [stepIndex, slideAnim, reduceMotion]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onBack}>
      <View style={styles.screen}>
        <View style={[styles.flex, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <View style={styles.header}>
            <IconButton icon="chevron.left" accessibilityLabel={t('modal.back')} onPress={onBack} />
            <Text variant="headline" accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
            <View style={styles.placeholder} />
          </View>

          {/* R4c (Futty Redesign 2): the steps as pills. Done steps are green, the
              current one is filled with its name, the rest are outlined. */}
          <View
            style={styles.progressSection}
            testID="wizard-step"
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t('modal.stepNamed', { step: stepIndex + 1, total: stepCount, name: stepName })}
            accessibilityValue={{ min: 1, max: stepCount, now: stepIndex + 1 }}>
            <View style={styles.steps}>
              {Array.from({ length: stepCount }, (_, i) =>
                i === stepIndex ? (
                  <View key={i} style={[styles.step, styles.stepCurrent]} testID={`wizard-step-${i}`}>
                    <Text variant="callout" style={styles.stepCurrentText}>
                      {stepName}
                    </Text>
                  </View>
                ) : (
                  <View key={i} style={[styles.stepDot, i < stepIndex ? styles.stepDone : styles.stepNext]} testID={`wizard-step-${i}`} />
                ),
              )}
            </View>
            <Text variant="caption" tone="inkMuted" tabular>
              {t('modal.step', { step: stepIndex + 1, total: stepCount })}
            </Text>
          </View>

          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Animated.View style={{ transform: [{ translateX: slideAnim }] }}>{children}</Animated.View>
          </ScrollView>

          <View style={styles.footer}>
            <Button
              label={continueLabel ?? t('modal.continue')}
              fullWidth
              onPress={onContinue}
              disabled={continueDisabled}
              loading={continueBusy}
            />
            {footerNote}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  placeholder: { width: MIN_TOUCH, height: MIN_TOUCH },
  title: { flex: 1, textAlign: 'center' },
  progressSection: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.xs },
  steps: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs },
  step: { minHeight: controlSize.chip, paddingHorizontal: space.md, borderRadius: radius.pill, justifyContent: 'center' },
  stepCurrent: { backgroundColor: colors.selectedFill },
  stepCurrentText: { color: colors.onSelected },
  stepDot: { width: space.xl, height: space.sm, borderRadius: radius.pill },
  stepDone: { backgroundColor: colors.green },
  stepNext: { borderWidth: hairline * 2, borderColor: colors.border },
  body: { flexGrow: 1, paddingHorizontal: space.lg, paddingBottom: space.lg },
  footer: {
    backgroundColor: colors.surface,
    borderTopWidth: hairline,
    borderTopColor: colors.border,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    gap: space.sm,
  },
}));
