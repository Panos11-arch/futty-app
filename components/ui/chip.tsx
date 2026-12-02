import { Pressable, View } from 'react-native';

import { DISABLED_OPACITY, ICON, slopTo44 } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Text, type TextTone } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

export type ChipProps = {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
  /** md 38 (the default) or sm 34; both can be hit over 44. */
  size?: 'md' | 'sm';
  /** An optional icon before the label. */
  icon?: IconSymbolName;
  /** Tabular figures, for times. */
  tabular?: boolean;
  /** On the night hero panel: a translucent pill in light text; the selected chip is solid. */
  onDark?: boolean;
  /** The check circle gets `${testID}-check`. */
  testID?: string;
};

/**
 * A choice pill (Futty Redesign 2). Selected is filled (night in light mode)
 * with a small green check circle; unselected is surface with a thin border.
 */
export function Chip({
  label,
  selected = false,
  disabled = false,
  onPress,
  size = 'md',
  icon,
  tabular,
  onDark = false,
  testID,
}: ChipProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const tone: TextTone = onDark ? (selected ? 'greenInk' : 'onNight') : 'ink';
  const height = size === 'sm' ? controlSize.pill.sm : controlSize.chip;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      hitSlop={slopTo44(height)}
      onPress={() => {
        if (!disabled) onPress();
      }}
      style={[
        styles.chip,
        { minHeight: height },
        selected && styles.withCheck,
        onDark && styles.dark,
        selected && (onDark ? styles.darkSelected : styles.selected),
        disabled && styles.disabled,
      ]}>
      {selected ? (
        <View testID={`${testID ?? 'chip'}-check`} style={styles.check}>
          <IconSymbol name="checkmark" size={CHECK_ICON} color={colors.greenInk} />
        </View>
      ) : null}
      {icon ? <IconSymbol name={icon} size={ICON.small} color={onDark ? colors.onNight : colors.ink} /> : null}
      <Text
        variant="callout"
        tone={tone}
        tabular={tabular}
        style={selected && !onDark ? styles.selectedText : undefined}>
        {label}
      </Text>
    </Pressable>
  );
}

const CHECK = 22;
const CHECK_ICON = 14;

const useStyles = makeStyles(({ colors, hairline }) => ({
  chip: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  withCheck: { paddingLeft: space.sm },
  check: {
    width: CHECK,
    height: CHECK,
    borderRadius: CHECK / 2,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selected: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  selectedText: { color: colors.onSelected },
  dark: { backgroundColor: colors.onNightPill, borderColor: 'transparent' },
  darkSelected: { backgroundColor: colors.onNight, borderColor: colors.onNight },
  disabled: { opacity: DISABLED_OPACITY },
}));
