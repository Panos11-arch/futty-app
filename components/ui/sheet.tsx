import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Dimensions, Modal, PanResponder, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { MOTION, useReduceMotion } from '@/components/ui/foundation';
import { IconButton } from '@/components/ui/icon-button';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { useKeyboardHeight } from '@/lib/keyboard';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { useScreenCover } from '@/lib/screen-covers';

/** Drag further than this, in points, to close. */
const SWIPE_CLOSE_DISTANCE = 80;
/** Or flick down faster than this, in points per millisecond. */
const SWIPE_CLOSE_VELOCITY = 0.5;
export function shouldCloseOnSwipe(dy: number, vy: number): boolean {
  return dy > SWIPE_CLOSE_DISTANCE || (dy > 0 && vy > SWIPE_CLOSE_VELOCITY);
}

/** testID: for end-to-end tests (.maestro). */
export type SheetAction = { label: string; onPress?: () => void; loading?: boolean; disabled?: boolean; testID?: string };

export type SheetProps = {
  visible: boolean;
  /** Called on the close button, the backdrop, a swipe down (closeOnSwipe) and the secondary action. */
  onClose: () => void;
  title: string;
  children?: ReactNode;
  /** Does not close the sheet by itself (it may be "Pay €6.80"). */
  primaryAction?: SheetAction & { onPress: () => void };
  /** Runs its onPress, if any, then closes the sheet. */
  secondaryAction?: SheetAction;
  /** Where a swipe down closes it. 'anywhere' (the default): the whole sheet.
   *  'handle': the drag handle and title only, so a list in the sheet scrolls
   *  and never closes it. */
  closeOnSwipe?: 'anywhere' | 'handle';
  /** Once the sheet has closed and left the screen (its Modal is gone). iOS
   *  can't show another Modal while this one is up, so a sheet that leads to
   *  another sheet opens it here. */
  onDismissed?: () => void;
};

/** Bottom sheet. Slides up in 250 ms, or appears at once with Reduce Motion on.
 *  When the keyboard opens it rises above it (on iPhone moving with the
 *  keyboard, at once with Reduce Motion on), and its height is limited to
 *  what's left above the keyboard: the content shrinks, so a search field
 *  and the first results stay in sight and the list under them scrolls (the
 *  content's own ScrollView or FlatList). */
export function Sheet({ visible, onClose, title, children, primaryAction, secondaryAction, closeOnSwipe = 'anywhere', onDismissed }: SheetProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const offscreen = Dimensions.get('window').height;
  const windowHeight = useWindowDimensions().height;
  const keyboard = useKeyboardHeight({ follow: !reduceMotion });
  const translateY = useRef(new Animated.Value(offscreen)).current;
  const [mounted, setMounted] = useState(visible);
  // Counts as a cover until its Modal is gone (lib/screen-covers).
  useScreenCover(mounted);
  // Whether the owner wants it shown now (read when a slide ends).
  const wanted = useRef(visible);
  wanted.current = visible;

  // Latest values for the long-lived PanResponder callbacks.
  const latest = useRef({ onClose, reduceMotion, onDismissed });
  latest.current = { onClose, reduceMotion, onDismissed };
  // Whether it has been on screen, so a sheet that was never open isn't "dismissed".
  const shown = useRef(visible);

  const slideTo = (toValue: number, done?: () => void) => {
    if (latest.current.reduceMotion) {
      translateY.setValue(toValue);
      done?.();
      return;
    }
    Animated.timing(translateY, {
      toValue,
      duration: MOTION.duration,
      easing: MOTION.easing,
      useNativeDriver: true,
    }).start(({ finished }) => {
      // A slide-out that something interrupted (a re-render of the content,
      // Panos 6 December) still ends closed while the owner wants it closed:
      // a closed sheet never stays on screen.
      if (finished || (toValue !== 0 && !wanted.current)) {
        if (!finished) translateY.setValue(toValue);
        done?.();
      }
    });
  };
  const slideRef = useRef(slideTo);
  slideRef.current = slideTo;

  useEffect(() => {
    if (visible) {
      shown.current = true;
      setMounted(true);
      slideRef.current(0);
    } else {
      slideRef.current(offscreen, () => setMounted(false));
    }
  }, [visible, offscreen]);

  // Off screen: tell the owner once the Modal is gone.
  useEffect(() => {
    if (!mounted && shown.current) {
      shown.current = false;
      latest.current.onDismissed?.();
    }
  }, [mounted]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dy > 4 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: () => {},
        // Following the finger is direct manipulation, not animation, so it stays on with Reduce Motion.
        onPanResponderMove: (_, g) => translateY.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (shouldCloseOnSwipe(g.dy, g.vy)) latest.current.onClose();
          else slideRef.current(0);
        },
        onPanResponderTerminate: () => slideRef.current(0),
      }),
    [translateY],
  );

  const runSecondary = () => {
    secondaryAction?.onPress?.();
    onClose();
  };

  if (!mounted) return null;

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View testID="sheet-keyboard" style={[styles.root, { paddingBottom: keyboard }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('ui.close')}
          testID="sheet-scrim"
          importantForAccessibility="no"
          accessibilityElementsHidden
          onPress={onClose}
          style={styles.scrim}
        />
        <Animated.View
          testID="sheet"
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              // Above the keyboard the home indicator is out of the way.
              paddingBottom: keyboard > 0 ? space.md : Math.max(insets.bottom, space.lg),
              maxHeight: windowHeight - keyboard - insets.top - space.lg,
              transform: [{ translateY }],
            },
          ]}
          {...(closeOnSwipe === 'anywhere' ? pan.panHandlers : undefined)}>
          <View
            testID="sheet-handle"
            collapsable={false}
            style={styles.handle}
            {...(closeOnSwipe === 'handle' ? pan.panHandlers : undefined)}>
            <View style={styles.grabber} />
            <View style={styles.header}>
              <Text variant="title" accessibilityRole="header" style={styles.title}>
                {title}
              </Text>
              <IconButton icon="xmark" accessibilityLabel={t('ui.close')} tone="inkMuted" onPress={onClose} />
            </View>
          </View>
          {children ? (
            <View testID="sheet-content" style={styles.content}>
              {children}
            </View>
          ) : null}
          {primaryAction || secondaryAction ? (
            <View style={styles.actions}>
              {primaryAction ? (
                <Button
                  testID={primaryAction.testID}
                  label={primaryAction.label}
                  onPress={primaryAction.onPress}
                  loading={primaryAction.loading}
                  disabled={primaryAction.disabled}
                  fullWidth
                />
              ) : null}
              {secondaryAction ? (
                <Button
                  testID={secondaryAction.testID}
                  label={secondaryAction.label}
                  variant="secondary"
                  onPress={runSecondary}
                  loading={secondaryAction.loading}
                  disabled={secondaryAction.disabled}
                  fullWidth
                />
              ) : null}
            </View>
          ) : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.scrim },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    gap: space.lg,
  },
  // The grabber and the title, spaced as the sheet's own rows.
  handle: { gap: space.lg },
  grabber: {
    alignSelf: 'center',
    width: space.xxl + space.sm,
    height: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.muted,
    opacity: 0.4,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { flex: 1 },
  // Shrinks to what's left above the keyboard; a list in it scrolls.
  content: { gap: space.md, flexShrink: 1 },
  actions: { gap: space.sm },
}));
