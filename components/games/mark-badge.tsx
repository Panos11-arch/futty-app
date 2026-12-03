// Futty Redesign 2 (14): X is a green circle, O the info blue one.
import { View } from 'react-native';

import { Text } from '@/components/ui/text';
import { radius } from '@/constants/futty-theme';
import { type Mark, markText } from '@/lib/games-duo';
import { makeStyles } from '@/lib/theme';

export function MarkBadge({ mark, size, testID }: { mark: Mark; size: number; testID?: string }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={[styles.badge, mark === 'x' ? styles.x : styles.o, { width: size, height: size }]}>
      <Text variant="caption" numberOfLines={1} adjustsFontSizeToFit style={[styles.text, mark === 'x' ? styles.onX : styles.onO]}>
        {markText(mark)}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors, fonts }) => ({
  badge: { borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  x: { backgroundColor: colors.green },
  o: { backgroundColor: colors.info },
  text: { fontFamily: fonts.body.bold },
  onX: { color: colors.greenInk },
  // White on the light theme's blue, dark on the dark theme's light blue.
  onO: { color: colors.surface },
}));
