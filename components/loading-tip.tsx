// P1c: a rotating tip under the wordmark on the in-app loading view
// (ProfileCheckScreen in app/_layout.tsx). The native splash can't show text.
// Spec 13, "Venue cancellation policy": a rotating tip explains the policy.
// No tip names an amount or an hour: the app only shows amounts and times the
// server returns, and the booking shows them for each player.
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Text } from '@/components/ui/text';
import { useReduceMotion } from '@/components/ui/foundation';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

/** The tips in the order they show; the cancel tip is always first. */
export const LOADING_TIPS = [
  'loadingTip.tips.cancel',
  'loadingTip.tips.noCredit',
  'loadingTip.tips.venueCancels',
  'loadingTip.tips.venueCutoff',
] as const;

/** How long each tip stays up. */
export const TIP_MS = 5000;

/** A "Tip" label and one tip at a time. With Reduce motion on, only the first tip. */
export function LoadingTip() {
  const { t } = useTranslation();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (reduceMotion) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % LOADING_TIPS.length), TIP_MS);
    return () => clearInterval(timer);
  }, [reduceMotion]);

  const shown = reduceMotion ? 0 : index;

  return (
    <View style={styles.tip} testID="loading-tip">
      <Text variant="caption" tone="muted" style={styles.centre}>
        {t('loadingTip.label')}
      </Text>
      <Text variant="callout" tone="inkMuted" style={styles.centre} testID="loading-tip-text">
        {t(LOADING_TIPS[shown])}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  tip: { gap: space.xs, paddingHorizontal: space.md },
  centre: { textAlign: 'center' },
}));
