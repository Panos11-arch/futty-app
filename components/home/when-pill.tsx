// Futty Redesign 2: a date and time as a grey pill that wraps onto a second
// line with large text, so the time is never cut off. Tabular figures only
// without letters, as FactPill (Home polish, Panos, 11 December).
import { View } from 'react-native';

import { hasLetters } from '@/components/booking/booking-pills';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

export function WhenPill({ label }: { label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.pill}>
      <Text variant="callout" tabular={!hasLetters(label)}>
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
