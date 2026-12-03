// A result inside a feed card (Futty Redesign 2, 05 Community): both sides'
// badge and name, the winner's name bold, and the score as a night pill.
// Three columns: the sides share the room, the pill never shrinks.
import { Pressable, View } from 'react-native';

import { InitialsBadge } from '@/components/community/initials-badge';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import { makeStyles, useTheme } from '@/lib/theme';

export type ScoreSide = { label: string; winner: boolean; onPress?: () => void; testID?: string };

function Side({ side, tone, nameTestID }: { side: ScoreSide; tone: 'night' | 'info'; nameTestID?: string }) {
  const styles = useStyles();
  const { fonts } = useTheme();
  const content = (
    <>
      <InitialsBadge name={side.label} tone={tone} />
      <Text
        testID={nameTestID}
        variant="callout"
        numberOfLines={2}
        style={[styles.name, side.winner && { fontFamily: fonts.body.bold }]}>
        {keepLastWords(side.label)}
      </Text>
    </>
  );
  if (!side.onPress) return <View style={styles.side}>{content}</View>;
  return (
    <Pressable
      testID={side.testID}
      accessibilityRole="button"
      accessibilityLabel={side.label}
      onPress={side.onPress}
      style={({ pressed }) => [styles.side, pressed && styles.pressed]}>
      {content}
    </Pressable>
  );
}

export function ScorePanel({
  a,
  b,
  score,
  scoreLabel,
  testIDs,
}: {
  a: ScoreSide;
  b: ScoreSide;
  score: string;
  /** What VoiceOver reads for the score. */
  scoreLabel?: string;
  testIDs?: { panel: string; score: string; nameA: string; nameB: string };
}) {
  const styles = useStyles();
  return (
    <View testID={testIDs?.panel} style={styles.panel}>
      <Side side={a} tone="night" nameTestID={testIDs?.nameA} />
      <View testID={testIDs?.score} style={styles.score}>
        <Text variant="number" tone="onNight" tabular accessibilityLabel={scoreLabel}>
          {score}
        </Text>
      </View>
      <Side side={b} tone="info" nameTestID={testIDs?.nameB} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  panel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.card,
    backgroundColor: colors.fill,
  },
  side: { flex: 1, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', gap: space.sm },
  name: { textAlign: 'center' },
  score: {
    flexShrink: 0,
    minWidth: MIN_TOUCH * 2,
    alignItems: 'center',
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
  },
  pressed: { opacity: 0.8 },
}));
