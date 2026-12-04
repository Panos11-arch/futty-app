// The score, or the kick-off time, between two teams (Futty Redesign 2, R4b).
// It mirrors Community's ScorePanel pill (components/community/score-panel.tsx)
// token for token, so a result looks the same in the feed and on a league
// page: a night pill that never shrinks, tabular figures in onNight.
import { View } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

export type ScorePillProps = {
  /** "2 – 1", or a kick-off time ("19:30"). */
  text: string;
  /** What VoiceOver reads for it. */
  accessibilityLabel?: string;
  testID?: string;
};

export function ScorePill({ text, accessibilityLabel, testID }: ScorePillProps) {
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.pill}>
      <Text variant="number" tone="onNight" tabular accessibilityLabel={accessibilityLabel}>
        {text}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  pill: {
    flexShrink: 0,
    minWidth: MIN_TOUCH * 2,
    alignItems: 'center',
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
  },
}));
