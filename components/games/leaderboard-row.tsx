// G5: one row of a Futty Games leaderboard (image 21): place, avatar, name
// (yours with "(you)"), your streak beside it, and the points on the right.
// Opens the player's profile, except your own row and a minor's row seen by
// an adult (the server's canOpen, A5).
import { Pressable, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { type LeaderboardRow, pointsText, rowAccessibilityLabel, rowName } from '@/lib/games-leaderboard';
import { makeStyles, useTheme } from '@/lib/theme';

const AVATAR = space.xl + space.sm;

export function LeaderboardRowView({
  row,
  onOpen,
  avatar = true,
  testID,
}: {
  row: LeaderboardRow;
  onOpen: (profileId: string) => void;
  avatar?: boolean;
  testID?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = avatarLook({
    avatar_style: row.avatarStyle,
    avatar_kit_colour: row.avatarKitColour,
    avatar_number: row.avatarNumber,
    avatar_illustration: row.avatarIllustration,
  });
  return (
    <Pressable
      testID={testID}
      onPress={row.canOpen ? () => onOpen(row.profileId) : undefined}
      disabled={!row.canOpen}
      accessibilityRole={row.canOpen ? 'button' : undefined}
      accessibilityLabel={rowAccessibilityLabel(row)}
      style={styles.row}
    >
      <Text variant="headline" tabular style={styles.rank}>
        {row.rank}
      </Text>
      {avatar ? <Avatar name={row.name} kit={look} size={AVATAR} /> : null}
      <View style={styles.middle}>
        <Text variant="body" numberOfLines={1} style={styles.name}>
          {rowName(row)}
        </Text>
        {row.streak > 0 ? (
          <View style={styles.streak} testID={testID ? `${testID}-streak` : undefined}>
            <IconSymbol name="flame.fill" size={space.md} color={colors.muted} />
            <Text variant="caption" tone="inkMuted" tabular>
              {row.streak}
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="headline" tabular>
        {pointsText(row.points)}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH },
  rank: { minWidth: space.lg },
  middle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flexShrink: 1 },
  streak: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
}));
