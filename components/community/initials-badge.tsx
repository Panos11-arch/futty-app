// A team's or side's circle on a feed card (Futty Redesign 2, 05 Community):
// its initials. Feed rows carry no kit colour. night: side A and the card's
// team; info: side B. The name always sits next to it, so it isn't read out.
import { View } from 'react-native';

import { initials } from '@/components/ui/avatar';
import { Text } from '@/components/ui/text';
import { controlSize, radius } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

export function InitialsBadge({ name, tone }: { name: string; tone: 'night' | 'info' }) {
  const styles = useStyles();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.circle, tone === 'night' ? styles.night : styles.info]}>
      <Text variant="callout" numberOfLines={1} style={tone === 'night' ? styles.onNight : styles.onInfo}>
        {initials(name)}
      </Text>
    </View>
  );
}

const SIZE = controlSize.circle.md;

const useStyles = makeStyles(({ colors }) => ({
  circle: { width: SIZE, height: SIZE, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  night: { backgroundColor: colors.night },
  info: { backgroundColor: colors.infoLight },
  // Green text only on night (spec 15 section 0.2).
  onNight: { color: colors.green },
  onInfo: { color: colors.info },
}));
