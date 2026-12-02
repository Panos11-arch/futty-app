// Futty Redesign 2: a date and time as a grey pill that wraps onto a second
// line with large text, so the time is never cut off.
import { View } from 'react-native';

import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

export function WhenPill({ label }: { label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.pill}>
      <Text variant="callout" tabular>
        {label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  pill: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radius.card,
    backgroundColor: colors.fill,
  },
}));
