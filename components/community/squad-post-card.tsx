// S7 (image 18): a squad post in the feed: who posted, its facts as chips
// (community polish, 30 November: spots, level, place, day and time), Join
// squad, and Message only when the server says a chat is allowed (friends,
// same age group, not blocked: S20).
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { ActorRow } from '@/components/community/actor-row';
import { PostChips } from '@/components/community/post-chips';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import type { SquadPostItem } from '@/lib/community';
import { ownPostHref, postChips, postSubtitle } from '@/lib/community-feed';
import { cardHref } from '@/lib/find-match';
import { haptic } from '@/lib/haptics';
import { chatHref, describeMessageError, openFriendConversation } from '@/lib/messages';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export function SquadPostCard({ item, now }: { item: SquadPostItem; now?: Date }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = item.post_status === 'open';
  const canMessage = item.can_message && !item.mine;
  // My own post opens its game; someone else's opens Join or Accept.
  const href = item.mine
    ? ownPostHref(item)
    : open
      ? cardHref({ post_id: item.item_id, kind: item.post_type, v2: item.v2, mine: false, booking_id: null })
      : null;

  function join() {
    if (!href) return;
    haptic.tap();
    router.push(href);
  }

  async function message() {
    if (!item.actor_id || opening) return;
    setOpening(true);
    setError(null);
    const { conversationId, error: openError } = await openFriendConversation(item.actor_id);
    setOpening(false);
    if (openError || !conversationId) {
      setError(describeMessageError(openError));
      return;
    }
    router.push(chatHref(conversationId));
  }

  return (
    <Card testID={`feed-post-${item.item_id}`} style={styles.card}>
      <ActorRow item={item} subtitle={postSubtitle(item, now)} />
      {/* Community polish: the facts as chips, not a sentence. Bug hunt 12 Dec
          (bug 20): they open the post, the same place its main button goes;
          only the name line opens the poster's profile. */}
      {href ? (
        <Pressable
          testID={`feed-post-open-${item.item_id}`}
          // The card's own button does the same for screen readers.
          accessible={false}
          importantForAccessibility="no"
          accessibilityLabel={t('community.squad.openPost')}
          onPress={join}
          style={({ pressed }) => pressed && styles.pressed}>
          <PostChips chips={postChips(item, now)} itemId={item.item_id} />
        </Pressable>
      ) : (
        <PostChips chips={postChips(item, now)} itemId={item.item_id} />
      )}
      {href ? (
        <View style={styles.actions}>
          <View style={canMessage ? styles.flex : undefined}>
            <Button
              testID={`feed-post-join-${item.item_id}`}
              label={
                item.mine
                  ? t('community.squad.openPost')
                  : item.post_type === 'opposition'
                    ? t('community.squad.accept')
                    : t('community.squad.join')
              }
              variant={item.mine ? 'secondary' : 'primary'}
              fullWidth={canMessage}
              onPress={join}
            />
          </View>
          {canMessage ? (
            <View style={styles.flex}>
              <Button
                testID={`feed-post-message-${item.item_id}`}
                label={t('community.squad.message')}
                variant="secondary"
                fullWidth
                loading={opening}
                onPress={message}
              />
            </View>
          ) : null}
        </View>
      ) : null}
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  card: { gap: space.md },
  actions: { flexDirection: 'row', gap: space.md },
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
}));
