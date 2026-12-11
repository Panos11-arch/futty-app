// Futty Redesign 2 (14 and 15): a Grid row's or column's circle. A club: its
// badge. A nation: its real flag, round with a white ring, never a code. A
// position: a night circle with its short label (GK, DEF, MID, FWD).
import { View } from 'react-native';

import { ClubBadge } from '@/components/ui/club-badge';
import { Flag } from '@/components/ui/flag';
import { Text } from '@/components/ui/text';
import { radius, shadow, space } from '@/constants/futty-theme';
import { badgeColours, categoryShortText, categoryText, type GridCategory } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

import { clubBadgeCode } from './club-badge-code';

const RING = space.xs - 1;

export function CategoryCircle({ category, size, testID }: { category: GridCategory; size: number; testID: string }) {
  const styles = useStyles();
  const label = categoryText(category);
  if (category.kind === 'club') {
    return (
      <ClubBadge
        clubId={category.id}
        code={clubBadgeCode(label, category.name)}
        name={label}
        colours={badgeColours(category.colours)}
        size={size}
        testID={`${testID}-badge`}
      />
    );
  }
  const round = { width: size, height: size };
  if (category.kind === 'nation') {
    return (
      <View style={[styles.circle, styles.ring, round]} testID={`${testID}-ring`}>
        <Flag code={category.code} size={size - RING * 2} accessibilityLabel={label} testID={`${testID}-flag`} />
      </View>
    );
  }
  return (
    <View style={[styles.circle, styles.position, round]} testID={`${testID}-position`}>
      <Text variant="callout" numberOfLines={1} adjustsFontSizeToFit style={styles.positionText}>
        {categoryShortText(category)}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  circle: { borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  ring: { backgroundColor: colors.onNight, ...shadow },
  position: { backgroundColor: colors.night, paddingHorizontal: space.xs },
  // Green text only on night (spec 15).
  positionText: { color: colors.green },
}));
