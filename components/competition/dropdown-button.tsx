// "Matchday 1 ▾": opens an OptionSheet. Futty Redesign 2 (R4b): bordered is
// a pill; the label is never cut.
import { Pressable } from 'react-native';

import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { radius, space, hairline } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

export function DropdownButton({
  label,
  accessibilityLabel,
  onPress,
  testID,
  bordered = false,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  testID: string;
  bordered?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.button, bordered && styles.bordered, pressed && styles.pressed]}>
      <Text variant="callout" tone={bordered ? 'ink' : 'inkMuted'} style={styles.label}>
        {label}
      </Text>
      <IconSymbol name="chevron.down" size={ICON.small} color={bordered ? colors.ink : colors.muted} />
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  button: { minHeight: MIN_TOUCH, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start' },
  bordered: {
    paddingHorizontal: space.lg,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  label: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
}));
