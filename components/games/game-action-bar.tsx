// Futty Redesign 2 (12 and 13): Next clue or Next club beside Guess, pinned
// to the bottom of the screen.
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, type ButtonProps } from '@/components/ui/button';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

type Action = Pick<ButtonProps, 'label' | 'onPress' | 'disabled' | 'loading' | 'icon' | 'testID'>;

export function GameActionBar({ secondary, primary }: { secondary: Action; primary: Action }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View testID="game-action-bar" style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
      <View style={styles.action}>
        <Button variant="secondary" size="lg" fullWidth {...secondary} />
      </View>
      <View style={styles.action}>
        <Button size="lg" fullWidth {...primary} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  bar: {
    flexDirection: 'row',
    gap: space.md,
    paddingTop: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: colors.canvas,
  },
  action: { flex: 1 },
}));
