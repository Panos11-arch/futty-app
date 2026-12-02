import { Pressable } from 'react-native';

import { DISABLED_OPACITY, slopTo44 } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { makeStyles } from '@/lib/theme';

export type CircleToggleProps = {
  /** Short, inside the circle: "Tu". */
  label: string;
  /** Read in full: "Tuesday". */
  accessibilityLabel: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
};

/**
 * A small selectable circle, one of several that can be on at once: the day
 * picker in Edit profile (Futty Redesign 2, 11). Selected is green with dark
 * text; unselected is surface with a thin border.
 */
export function CircleToggle({ label, accessibilityLabel, selected, onPress, disabled = false, testID }: CircleToggleProps) {
  const styles = useStyles();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected, checked: selected, disabled }}
      disabled={disabled}
      hitSlop={slopTo44(SIZE)}
      onPress={() => {
        if (!disabled) onPress();
      }}
      style={[styles.circle, selected ? styles.on : styles.off, disabled && styles.disabled]}>
      <Text
        variant="callout"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        style={selected ? styles.onText : styles.offText}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Seven fit across an iPhone SE with the side gutters. */
const SIZE = 40;

const useStyles = makeStyles(({ colors, hairline }) => ({
  circle: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  on: { backgroundColor: colors.green },
  off: { backgroundColor: colors.surface, borderWidth: hairline * 2, borderColor: colors.border },
  onText: { color: colors.greenInk },
  offText: { color: colors.ink },
  disabled: { opacity: DISABLED_OPACITY },
}));
