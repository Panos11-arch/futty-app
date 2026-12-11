// Futty Redesign 2 (12 and 13): Next clue or Next club beside Guess, pinned
// to the bottom of the screen. At large text a short label ("Next") and no
// icon keep both on one line; screen readers still hear the full words. The
// widths are fixed shares, so Guess's spinner never moves them.
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, type ButtonProps } from '@/components/ui/button';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { useTextScale } from '@/lib/use-text-scale';

type Action = Pick<ButtonProps, 'label' | 'onPress' | 'disabled' | 'loading' | 'icon' | 'testID'> & {
  /** At large text, when the label doesn't fit beside the other pill. */
  shortLabel?: string;
};

/** Of the bar's width, [secondary, primary]. */
const SHARES = { normal: [1, 1], larger: [1.5, 1], large: [1, 1.2] } as const;

export function GameActionBar({ secondary: { shortLabel, ...secondary }, primary: { shortLabel: primaryShort, ...primary } }: { secondary: Action; primary: Action }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { scale, large } = useTextScale();
  const [left, right] = SHARES[large ? 'large' : scale > 1 ? 'larger' : 'normal'];
  const short = (action: { label: string }, label?: string) =>
    large && label ? { label, icon: undefined, accessibilityLabel: action.label } : {};
  return (
    <View testID="game-action-bar" style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
      <View style={{ flex: left }}>
        <Button variant="secondary" size="lg" fullWidth {...secondary} {...short(secondary, shortLabel)} />
      </View>
      <View style={{ flex: right }}>
        <Button size="lg" fullWidth {...primary} {...short(primary, primaryShort)} />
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
}));
