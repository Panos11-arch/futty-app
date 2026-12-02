// Shared sizes and motion for components/ui (docs/specs/15-design.md section 3).
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Easing } from 'react-native';

import { useTheme } from '@/lib/theme/theme-provider';

/** Smallest touch target, in points. */
export const MIN_TOUCH = 44;

/** Icons are 20 or 24 points; 28 inside the big quick-action and floating + circles. */
export const ICON = { small: 20, regular: 24, large: 28 } as const;

/**
 * hitSlop that makes a shape `height` tall reach MIN_TOUCH, for pills and
 * circles drawn smaller than 44 (sm buttons, chips, day circles). Undefined
 * when the shape is already big enough.
 */
export function slopTo44(height: number) {
  const extra = Math.ceil((MIN_TOUCH - height) / 2);
  return extra > 0 ? { top: extra, bottom: extra, left: extra, right: extra } : undefined;
}

/** Animations explain change only, 200-250 ms with standard easing. */
export const MOTION = { duration: 250, easing: Easing.bezier(0.2, 0, 0, 1) } as const;

/** Opacity of a control that can't be used right now. */
export const DISABLED_OPACITY = 0.4;

/**
 * True while the phone's "Reduce motion" or the app's (Settings →
 * Accessibility) is on. Animations jump to their end state.
 */
export function useReduceMotion(): boolean {
  const inApp = useTheme().reduceMotion;
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => mounted && setReduce(value))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      mounted = false;
      sub?.remove();
    };
  }, []);
  return reduce || inApp;
}

/** The tab bar's row, above the home indicator: the same with or without the Card button (S2). */
export const TAB_BAR_HEIGHT = 64;

/** The Card button's circle (S2): bigger than a tab icon, level with the tabs, never taller than the bar. */
export const CARD_BUTTON = 56;

/** The Futty F inside the Card button. */
export const CARD_LOGO = 32;
