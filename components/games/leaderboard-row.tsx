// G5: one row of a Futty Games leaderboard (image 21): place, avatar, name
// (yours with "(you)"), your streak beside it, and the points on the right.
// Opens the player's profile, except your own row and a minor's row seen by
// an adult (the server's canOpen, A5).
import { Pressable, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { type LeaderboardRow, leaderboardRowLook, pointsText, rowAccessibilityLabel, rowName } from '@/lib/games-leaderboard';
import { makeStyles } from '@/lib/theme';

export function LeaderboardRowView({
  row,
  onOpen,
  onCard = false,
  testID,
}: {
  row: LeaderboardRow;
  onOpen: (profileId: string) => void;
  /** Inside a card: on the card's own edges. */
  onCard?: boolean;
  testID?: string;
}) {
  const styles = useStyles();
  const look = leaderboardRowLook(row);
  return (
    <Pressable
      testID={testID}
      onPress={row.canOpen ? () => onOpen(row.profileId) : undefined}
      disabled={!row.canOpen}
      accessibilityRole={row.canOpen ? 'button' : undefined}
      accessibilityLabel={rowAccessibilityLabel(row)}
      style={[styles.row, onCard && styles.onCard]}
    >
      <Text variant="headline" tabular style={styles.rank}>
        {row.rank}
      </Text>
      <Avatar name={row.name} kit={look} size={controlSize.circle.md} />
      <View style={styles.middle}>
        <Text variant="body" numberOfLines={1} style={styles.name}>
          {rowName(row)}
        </Text>
        {row.streak > 0 ? (
          <View>
            <StatusPill icon="flame.fill" size="sm" label={String(row.streak)} testID={testID ? `${testID}-streak` : undefined} />
          </View>
        ) : null}
      </View>
      {/* The pill aligns itself to the top: the View keeps it in the middle. */}
      <View>
        <StatusPill label={pointsText(row.points)} testID={testID ? `${testID}-points` : undefined} />
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xs,
    paddingLeft: space.md,
    paddingRight: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  onCard: { paddingHorizontal: 0 },
  rank: { minWidth: space.xl, textAlign: 'center' },
  middle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flexShrink: 1 },
}));
