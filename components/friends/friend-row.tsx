// One friend or friend request as a pill (Futty Redesign 2, 10): the avatar
// and name open the player; a friend has a round Message, a request Accept
// and Decline.
import { Pressable, View } from 'react-native';

import { Avatar, Button, IconButton, SkeletonBlock, SkeletonText, StatusPill, Text } from '@/components/ui';
import { radius, space } from '@/constants/futty-theme';
import { friendSubtitle, messageLabel, type FriendRow as Row } from '@/lib/friends';
import { useTranslation } from '@/lib/i18n';
import { kitOf } from '@/lib/messages';
import { makeStyles } from '@/lib/theme';

const AVATAR = 48;

export type FriendRowProps = {
  row: Row;
  /** What's on its way to the server for this row. */
  busy?: 'accept' | 'decline' | 'message' | null;
  /** One line, when the server refused. */
  problem?: string | null;
  onOpen: () => void;
  onAccept: () => void;
  onDecline: () => void;
  onMessage: () => void;
};

export function FriendRow({ row, busy = null, problem, onOpen, onAccept, onDecline, onMessage }: FriendRowProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const level = friendSubtitle(row);
  const request = row.kind === 'request';
  return (
    <View testID={`friends-row-${row.profile_id}`} style={styles.row}>
      <View style={styles.line}>
        <Pressable
          testID={`friends-open-${row.profile_id}`}
          accessibilityRole="button"
          accessibilityLabel={level ? t('friends.rowLabel', { name: row.name, level }) : row.name}
          onPress={onOpen}
          style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
          <Avatar name={row.name} kit={kitOf(row)} size={AVATAR} />
          <View style={styles.text}>
            <Text variant="headline">
              {row.name}
            </Text>
            {level ? <StatusPill label={level} tone="positive" size="sm" /> : null}
          </View>
        </Pressable>
        {request ? null : (
          <IconButton
            testID={`friends-message-${row.profile_id}`}
            icon="bubble.left.fill"
            variant="night"
            accessibilityLabel={messageLabel(row.first_name)}
            disabled={busy === 'message'}
            onPress={onMessage}
          />
        )}
      </View>
      {request ? (
        <View style={styles.under}>
          <Button
            testID={`friends-accept-${row.profile_id}`}
            label={t('friends.accept')}
            size="sm"
            onPress={onAccept}
            loading={busy === 'accept'}
          />
          <Button
            testID={`friends-decline-${row.profile_id}`}
            label={t('friends.decline')}
            size="sm"
            variant="secondary"
            onPress={onDecline}
            loading={busy === 'decline'}
          />
        </View>
      ) : null}
      {problem ? (
        <View style={styles.under}>
          <Text
            testID={`friends-problem-${row.profile_id}`}
            variant="callout"
            tone="danger"
            accessibilityRole="alert"
            style={styles.problem}>
            {problem}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Pills in the shape of the list while it loads. */
export function FriendsSkeleton() {
  const styles = useStyles();
  return (
    <View testID="friends-skeleton" style={styles.skeleton}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={[styles.row, styles.line]}>
          <SkeletonBlock width={AVATAR} height={AVATAR} rounded="pill" />
          <View style={styles.text}>
            <SkeletonText lines={2} />
          </View>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // Half of a one-line row's height, so it's a pill; taller rows keep the same corners.
  row: {
    padding: space.sm,
    paddingRight: space.md,
    borderRadius: radius.card + space.sm,
    backgroundColor: colors.surface,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: AVATAR },
  text: { flex: 1, gap: space.xs / 2 },
  under: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    paddingLeft: AVATAR + space.md,
    paddingTop: space.sm,
    paddingBottom: space.xs,
  },
  problem: { flex: 1 },
  pressed: { opacity: 0.8 },
  skeleton: { gap: space.sm },
}));
