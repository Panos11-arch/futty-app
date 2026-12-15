import { ActivityIndicator, Pressable, View } from 'react-native';

import { ICON, slopTo44 } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Text, useToneColour, type TextTone } from '@/components/ui/text';
import { controlSize, radius, space, type ColorName } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { makeStyles } from '@/lib/theme';

/**
 * Every button is a pill (Futty Redesign 2). primary: green with dark text,
 * the one main action. dark: night fill. secondary: surface with a border.
 * destructive: a danger outline with red text. plain: text only.
 * Disabled (bug hunt 15 December, venue 10): the theme's fill with muted
 * text (plain: muted text only), readable in light and dark; dimming the
 * whole pill left dark green on dark green in dark mode. Loading keeps its
 * look: it is busy, not disabled.
 */
export type ButtonVariant = 'primary' | 'dark' | 'secondary' | 'destructive' | 'plain';

export type ButtonProps = {
  /** Says what happens: "Pay €6.80", "Cancel my spot". Not "Submit" or "OK". */
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  /**
   * lg (52): the one main action at the bottom of a screen or sheet. md (44,
   * the default): secondary. sm (34, hit area 44): inside a card or row.
   * regular and compact are the old names for md and sm.
   */
  size?: ButtonSize;
  /** An optional icon before the label, drawn in the label's colour. */
  icon?: IconSymbolName;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  /** Fuller words for screen readers when the label is short ("Invite" → "Invite Stavros"). */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
};

export type ButtonSize = 'lg' | 'md' | 'sm' | 'regular' | 'compact';

const SIZE: Record<ButtonSize, 'lg' | 'md' | 'sm'> = { lg: 'lg', md: 'md', sm: 'sm', regular: 'md', compact: 'sm' };

const looks: Record<ButtonVariant, { tone: TextTone; fill?: ColorName }> = {
  primary: { tone: 'greenInk', fill: 'green' },
  dark: { tone: 'onNight', fill: 'night' },
  secondary: { tone: 'ink', fill: 'surface' },
  destructive: { tone: 'danger', fill: 'surface' },
  plain: { tone: 'positive' },
};

const borders: Partial<Record<ButtonVariant, ColorName>> = { secondary: 'border', destructive: 'danger' };

/** Light haptic tap; respects the Haptics setting and never blocks the action. */
export function tapHaptic() {
  haptic.tap();
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  loading = false,
  disabled = false,
  fullWidth = false,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: ButtonProps) {
  const styles = useStyles();
  const inactive = loading || disabled;
  const look = looks[variant];
  const greyed = disabled && !loading;
  const tone: TextTone = greyed ? 'inkMuted' : look.tone;
  const ink = useToneColour(tone);
  const shape = SIZE[size];

  const handlePress = () => {
    if (inactive) return;
    if (variant === 'primary') tapHaptic();
    onPress();
  };

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={handlePress}
      hitSlop={slopTo44(controlSize.pill[shape])}
      style={({ pressed }) => [
        styles.base,
        styles[variant],
        styles[shape],
        fullWidth && styles.fullWidth,
        greyed && (variant === 'plain' ? undefined : styles.disabled),
        pressed && styles.pressed,
      ]}>
      {loading ? (
        <View style={styles.spinnerRow}>
          <ActivityIndicator testID="button-spinner" color={ink} />
        </View>
      ) : (
        <View style={styles.content}>
          {icon ? <IconSymbol name={icon} size={ICON.small} color={ink} /> : null}
          <Text variant={shape === 'sm' ? 'callout' : 'headline'} tone={tone} style={styles.label}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => {
  const fill = (v: ButtonVariant) => {
    const look = looks[v];
    return {
      backgroundColor: look.fill ? colors[look.fill] : 'transparent',
      ...(borders[v] ? { borderWidth: hairline * 2, borderColor: colors[borders[v]] } : {}),
    };
  };
  return {
    base: {
      paddingHorizontal: space.lg,
      paddingVertical: space.xs,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'flex-start',
    },
    primary: fill('primary'),
    dark: fill('dark'),
    secondary: fill('secondary'),
    destructive: fill('destructive'),
    plain: { ...fill('plain'), paddingHorizontal: space.sm },
    lg: { minHeight: controlSize.pill.lg, paddingHorizontal: space.xl },
    md: { minHeight: controlSize.pill.md },
    sm: { minHeight: controlSize.pill.sm, paddingHorizontal: space.md },
    fullWidth: { alignSelf: 'stretch' },
    disabled: { backgroundColor: colors.fill, borderColor: colors.border },
    pressed: { opacity: 0.8 },
    spinnerRow: { flexDirection: 'row', alignItems: 'center' },
    content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
    label: { textAlign: 'center' },
  };
});
