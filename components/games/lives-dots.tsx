// G1: a game's lives today, as dots (image 21): one per life, filled while
// it's left. Premium Plus has unlimited lives, said in words.
import { View } from 'react-native';

import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { livesText } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

const DOT = space.md;

export function LivesDots({
  livesLeft,
  livesPerDay,
  onNight = false,
  testID,
}: {
  /** Null: unlimited (Premium Plus). */
  livesLeft: number | null;
  livesPerDay: number;
  /** On a games screen's night hero. */
  onNight?: boolean;
  testID?: string;
}) {
  const styles = useStyles();
  const words = livesText(livesLeft, livesPerDay);
  if (livesLeft === null) {
    return (
      <Text variant="caption" tone={onNight ? 'onNight' : 'inkMuted'} testID={testID}>
        {words}
      </Text>
    );
  }
  return (
    <View style={styles.row} accessible accessibilityLabel={words} testID={testID}>
      {Array.from({ length: livesPerDay }, (_, i) => (
        <View key={i} testID={i < livesLeft ? 'life-left' : 'life-used'} style={[styles.dot, i < livesLeft ? styles.left : onNight ? styles.usedOnNight : styles.used]} />
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: { flexDirection: 'row', gap: space.xs, alignItems: 'center' },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  left: { backgroundColor: colors.green },
  usedOnNight: { backgroundColor: colors.onNightPill, borderWidth: 1, borderColor: colors.onNightMuted },
  used: { backgroundColor: colors.fill, borderWidth: 1, borderColor: colors.border },
}));
