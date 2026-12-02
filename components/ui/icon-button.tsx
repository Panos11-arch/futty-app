import { Pressable, View } from 'react-native';

import { DISABLED_OPACITY, ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { controlSize, radius, space, type ColorName } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

/**
 * plain: the icon alone (the old look). surface: a white circle with a thin
 * border. night: a dark circle with a green icon. green: a green circle with
 * a dark icon (the floating +). Futty Redesign 2.
 */
export type IconButtonVariant = 'plain' | 'surface' | 'night' | 'green';

/** md 44 (icon-only actions), quick 62 (the quick-action row), fab 56 (the floating +). */
export type IconButtonCircle = keyof typeof controlSize.circle;

export type IconButtonProps = {
  icon: IconSymbolName;
  /** Required: an icon-only button has no visible text for screen readers. */
  accessibilityLabel: string;
  onPress: () => void;
  /** The icon's size inside a plain or md circle; quick and fab circles use a larger icon. */
  size?: keyof typeof ICON;
  /** The icon colour on plain and surface circles. */
  tone?: 'ink' | 'inkMuted' | 'danger';
  disabled?: boolean;
  /** The old name for variant="surface". */
  outlined?: boolean;
  variant?: IconButtonVariant;
  /** A fixed circle; defaults to md when a variant other than plain is set. */
  circle?: IconButtonCircle;
  /** A small positive dot in the corner: unread (the bell). Say so in the accessibilityLabel too. */
  badge?: boolean;
  /** For an on/off button (following, notifications): read out as selected. */
  selected?: boolean;
  testID?: string;
};

const iconInk: Record<Exclude<IconButtonVariant, 'plain' | 'surface'>, ColorName> = { night: 'green', green: 'greenInk' };

export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  size = 'regular',
  tone = 'ink',
  disabled = false,
  outlined = false,
  variant: asked,
  circle,
  badge = false,
  selected,
  testID,
}: IconButtonProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (!accessibilityLabel?.trim()) {
    throw new Error('IconButton needs an accessibilityLabel');
  }
  const variant: IconButtonVariant = asked ?? (outlined ? 'surface' : 'plain');
  const shape: IconButtonCircle | undefined = circle ?? (variant === 'plain' ? undefined : 'md');
  const iconSize = shape === 'quick' || shape === 'fab' ? ICON.large : ICON[size];
  const ink = variant === 'night' || variant === 'green' ? colors[iconInk[variant]] : colors[tone];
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
      style={({ pressed }) => [
        shape ? styles[shape] : styles.base,
        styles[variant],
        disabled && styles.disabled,
        pressed && (variant === 'plain' || variant === 'surface' ? styles.pressed : styles.pressedFilled),
      ]}>
      <IconSymbol name={icon} size={iconSize} color={ink} />
      {badge ? <View testID={`${testID ?? 'icon-button'}-badge`} style={styles.badge} /> : null}
    </Pressable>
  );
}

const DOT = space.sm + 2;

const useStyles = makeStyles(({ colors, hairline }) => {
  const round = (size: number) => ({
    width: size,
    height: size,
    borderRadius: size / 2,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  });
  return {
    base: {
      minWidth: MIN_TOUCH,
      minHeight: MIN_TOUCH,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    md: round(controlSize.circle.md),
    quick: round(controlSize.circle.quick),
    fab: round(controlSize.circle.fab),
    plain: {},
    surface: { backgroundColor: colors.surface, borderWidth: hairline * 2, borderColor: colors.border },
    night: { backgroundColor: colors.night },
    green: { backgroundColor: colors.green },
    badge: {
      position: 'absolute',
      top: space.sm,
      right: space.sm,
      width: DOT,
      height: DOT,
      borderRadius: DOT / 2,
      backgroundColor: colors.positive,
      borderWidth: hairline * 2,
      borderColor: colors.surface,
    },
    disabled: { opacity: DISABLED_OPACITY },
    pressed: { backgroundColor: colors.canvas },
    pressedFilled: { opacity: 0.8 },
  };
});
