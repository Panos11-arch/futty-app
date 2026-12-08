// Invite friends to a post (Panos, 1 December; rules from Dimitris, 2
// December): first the author's Futty friends who can see the post (avatar,
// name, level), each with Invite; then Share link, the share sheet for people
// outside Futty. On a post's page Invite sends at once and shows Invited; on
// a new post it picks the friend (the composer sends the invites once the
// post is posted), and a second tap unpicks. The server decides who is listed
// and checks every invite again.
import { useCallback, useEffect, useState } from 'react';
import { FlatList, useWindowDimensions, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { shareFuttyInvite } from '@/lib/invite-links';
import { formatLevel } from '@/lib/match/levels';
import { fetchInviteFriends, inviteToPost, postInviteErrorMessage, type InviteFriend } from '@/lib/posts/post-invites';
import type { Audience } from '@/lib/posts/posts';
import { makeStyles } from '@/lib/theme';

export type InviteSheetTarget =
  | { kind: 'post'; postId: string }
  | { kind: 'draft'; audience: Audience; picked: string[]; onToggle: (profileId: string) => void };

type ListState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; friends: InviteFriend[] };

export function InviteFriendsSheet({
  visible,
  onClose,
  target,
}: {
  visible: boolean;
  onClose: () => void;
  target: InviteSheetTarget;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const [list, setList] = useState<ListState>({ status: 'loading' });
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const postId = target.kind === 'post' ? target.postId : null;
  const audience = target.kind === 'draft' ? target.audience : null;

  const load = useCallback(async () => {
    setList({ status: 'loading' });
    const result = await fetchInviteFriends(postId ? { postId } : { audience: audience! });
    setList('error' in result ? { status: 'error' } : { status: 'ready', friends: result.friends });
  }, [postId, audience]);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    void load();
  }, [visible, load]);

  const isInvited = (f: InviteFriend) => (target.kind === 'draft' ? target.picked.includes(f.profile_id) : f.invited);

  async function invite(f: InviteFriend) {
    if (target.kind === 'draft') {
      haptic.tap();
      target.onToggle(f.profile_id);
      return;
    }
    if (sending) return;
    setSending(f.profile_id);
    setError(null);
    const { error: refused } = await inviteToPost(target.postId, f.profile_id);
    setSending(null);
    if (refused) {
      haptic.error();
      setError(postInviteErrorMessage(refused));
      return;
    }
    haptic.success();
    setList((l) =>
      l.status === 'ready'
        ? { status: 'ready', friends: l.friends.map((x) => (x.profile_id === f.profile_id ? { ...x, invited: true } : x)) }
        : l,
    );
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={t('community.invite.title')}>
      <View style={styles.body} testID="post-invite-sheet">
        {list.status === 'loading' ? (
          <View testID="post-invite-skeleton">
            <SkeletonText lines={3} />
          </View>
        ) : list.status === 'error' ? (
          <Banner
            tone="danger"
            message={t('community.invite.loadFailed')}
            action={{ label: t('community.tryAgain'), onPress: () => void load() }}
          />
        ) : list.friends.length === 0 ? (
          <Text variant="body" tone="inkMuted" testID="post-invite-empty">
            {t('community.invite.none')}
          </Text>
        ) : (
          <FlatList
            style={{ maxHeight: height / 2 }}
            data={list.friends}
            keyExtractor={(f) => f.profile_id}
            renderItem={({ item }) => {
              const invited = isInvited(item);
              return (
                <ListRow
                  testID={`post-invite-row-${item.profile_id}`}
                  title={item.name}
                  subtitle={item.level != null ? t('community.invite.level', { level: formatLevel(item.level) }) : undefined}
                  leading={{ avatar: { name: item.name, kit: avatarLook(item) } }}
                  trailing={
                    <Button
                      testID={`post-invite-${item.profile_id}`}
                      label={invited ? t('community.invite.invited') : t('community.invite.invite')}
                      variant={invited ? 'secondary' : 'primary'}
                      size="compact"
                      loading={sending === item.profile_id}
                      // Sent invites stay sent; a pick on a new post can be undone.
                      disabled={target.kind === 'post' && invited}
                      accessibilityHint={item.name}
                      onPress={() => void invite(item)}
                    />
                  }
                />
              );
            }}
          />
        )}
        {error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="post-invite-error">
            {error}
          </Text>
        ) : null}
        <Button
          testID="post-invite-share-link"
          label={t('community.invite.shareLink')}
          variant="secondary"
          fullWidth
          onPress={() => void shareFuttyInvite()}
        />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  body: { gap: space.md },
}));
