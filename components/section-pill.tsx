// A list section's heading as a small pill (Futty Redesign 2, 07 and 10):
// filled for the one that matters most, outlined for the rest.
import { View } from 'react-native';

import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

export function SectionPill({ title, filled = false, testID }: { title: string; filled?: boolean; testID?: string }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={[styles.pill, filled && styles.filled]}>
      <Text variant="callout" tone="muted" accessibilityRole="header" style={filled && styles.filledText}>
        {title}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  pill: {
    alignSelf: 'flex-start',
    minHeight: controlSize.pill.sm,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    marginLeft: space.xs,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  filled: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  filledText: { color: colors.onSelected },
}));
