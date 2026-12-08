import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { InitialsBadge } from '@/components/community/initials-badge';
import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { Avatar } from '@/components/ui/avatar';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import type { FeedItem } from '@/lib/community';
import { keepLastWords } from '@/lib/community-feed';
import { teamHref } from '@/lib/messages';
import { makeStyles } from '@/lib/theme';

/** Who a card is about: avatar, name and a line under it. Opens their
 *  profile or team page; a pill can sit on the right. */
export function ActorRow({ item, subtitle, pill }: { item: FeedItem; subtitle: string; pill?: ReactNode }) {
  const styles = useStyles();
  const openPlayer = useOpenPlayer();
  const actorId = item.actor_id;
  // S22: a team opens its page; a player opens the profile sheet.
  const open = actorId
    ? item.actor_kind === 'team'
      ? () => router.push(teamHref(actorId))
      : () => openPlayer(actorId)
    : null;
  const look = item.actor_kind === 'player' ? avatarLook(item) : null;

  const main = (
    <>
      {item.actor_kind === 'team' ? (
        <InitialsBadge name={item.actor_name} tone="night" />
      ) : (
        <Avatar name={item.actor_name} kit={look} size={MIN_TOUCH} />
      )}
      <View style={styles.text}>
        {/* The name and the line wrap between words, never cut (N4b-3a:
            Greek is longer); the last two words of the name stay together. */}
        <Text variant="headline">{keepLastWords(item.actor_name)}</Text>
        <Text variant="callout" tone="inkMuted">
          {subtitle}
        </Text>
      </View>
    </>
  );

  return (
    <View style={styles.row}>
      {open ? (
        <Pressable
          testID={`feed-actor-${item.item_id}`}
          accessibilityRole="button"
          accessibilityLabel={`${item.actor_name}, ${subtitle}`}
          onPress={open}
          style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
          {main}
        </Pressable>
      ) : (
        <View style={styles.main}>{main}</View>
      )}
      {pill}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH },
  text: { flex: 1 },
  pressed: { opacity: 0.8 },
}));
