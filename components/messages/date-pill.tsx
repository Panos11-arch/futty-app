import { View } from 'react-native';

import type { ChatLook } from '@/components/messages/chat-look';
import { Text } from '@/components/ui/text';
import { hairline, radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

/** "Today", "Yesterday", a weekday or a date, centred between days.
 *  R8 'pills': a grey filled pill with no border. */
export function DatePill({ label, look = 'classic' }: { label: string; look?: ChatLook }) {
  const styles = useStyles();
  return (
    <View style={styles.wrap} accessible accessibilityRole="header">
      <View testID="date-pill" style={[styles.pill, look === 'pills' && styles.grey]}>
        <Text variant="caption" tone="inkMuted">
          {label}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { alignItems: 'center', paddingVertical: space.sm },
  pill: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: hairline,
    borderColor: colors.border,
  },
  grey: { backgroundColor: colors.fill, borderWidth: 0 },
}));
