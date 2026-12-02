import { Pressable, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { space, type ColorName } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

/** green: wins. warning: the gold of man of the match. info: Team of the Week. neutral: no data yet. */
export type StatRingTone = 'green' | 'warning' | 'info' | 'neutral';

const ring: Record<StatRingTone, ColorName> = { green: 'green', warning: 'ratingTop', info: 'info', neutral: 'border' };

export type StatRingProps = {
  /** Shown as given: the screen formats it ("1", "–"). */
  value: string | number;
  label: string;
  tone?: StatRingTone;
  /** The ring's outer size; 64 by default. */
  size?: number;
  onPress?: () => void;
  testID?: string;
};

/** A number inside a coloured ring, its label under it (Futty Redesign 2: stats are rings, not tiles). */
export function StatRing({ value, label, tone = 'neutral', size = DEFAULT_SIZE, onPress, testID }: StatRingProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const name = `${label}: ${value}`;
  const body = (
    <>
      <View
        testID="stat-ring-circle"
        style={[styles.circle, { width: size, height: size, borderRadius: size / 2, borderColor: colors[ring[tone]] }]}>
        <Text variant="number" tabular numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.number}>
          {String(value)}
        </Text>
      </View>
      <Text variant="caption" tone="inkMuted" numberOfLines={2} style={styles.label}>
        {label}
      </Text>
    </>
  );
  if (onPress) {
    return (
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={name} onPress={onPress} style={styles.wrap}>
        {body}
      </Pressable>
    );
  }
  return (
    <View testID={testID} accessible accessibilityLabel={name} style={styles.wrap}>
      {body}
    </View>
  );
}

const DEFAULT_SIZE = 64;
const STROKE = 3;

const useStyles = makeStyles(({ colors }) => ({
  wrap: { alignItems: 'center', gap: space.xs, minWidth: DEFAULT_SIZE },
  circle: {
    borderWidth: STROKE,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xs,
  },
  number: { textAlign: 'center' },
  label: { textAlign: 'center' },
}));
