import { Pressable } from 'react-native';

import { DISABLED_OPACITY, ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { hairline, radius } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

export type IconButtonProps = {
  icon: IconSymbolName;
  /** Required: an icon-only button has no visible text for screen readers. */
  accessibilityLabel: string;
  onPress: () => void;
  size?: keyof typeof ICON;
  tone?: 'ink' | 'inkMuted' | 'danger';
  disabled?: boolean;
  /** A round outline around it, SofaScore style (components/ui/line-icon-button.tsx). */
  outlined?: boolean;
  /** For an on/off button (following, notifications): read out as selected. */
  selected?: boolean;
  testID?: string;
};

export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  size = 'regular',
  tone = 'ink',
  disabled = false,
  outlined = false,
  selected,
  testID,
}: IconButtonProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (!accessibilityLabel?.trim()) {
    throw new Error('IconButton needs an accessibilityLabel');
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={selected === undefined ? { disabled } : { disabled, selected }}
      disabled={disabled}
      onPress={() => {
        if (!disabled) onPress();
      }}
      style={({ pressed }) => [outlined ? styles.outlined : styles.base, disabled && styles.disabled, pressed && styles.pressed]}>
      <IconSymbol name={icon} size={ICON[size]} color={colors[tone]} />
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  base: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlined: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: hairline * 2,
    borderColor: colors.border,
  },
  disabled: { opacity: DISABLED_OPACITY },
  pressed: { backgroundColor: colors.canvas },
}));
