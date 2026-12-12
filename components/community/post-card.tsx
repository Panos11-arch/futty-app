// S7b (image 18): a player's post. Who posted (opens their profile), who can
// see it and when, the text, photos and a shared result, then Like and
// Comment, and the "..." for Report, Block or Delete. Shown only while posts
// are on (the feed has no post rows otherwise).
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { ActorRow } from '@/components/community/actor-row';
import { ContentMenu } from '@/components/community/content-menu';
import { LikersSheet } from '@/components/community/likers-sheet';
import { PostPhotos, postPhotoPaths } from '@/components/community/post-photos';
import { SharedResult } from '@/components/community/shared-result';
import { Card } from '@/components/ui/card';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import type { PostFeedItem } from '@/lib/community';
import { timeAgo } from '@/lib/community-feed';
import { haptic } from '@/lib/haptics';
import { t as word, useTranslation } from '@/lib/i18n';
import { postHref } from '@/lib/posts/links';
import { AUDIENCE_LABEL, type Post } from '@/lib/posts/posts';
import { useLike } from '@/lib/posts/use-post';
import { markPostGone } from '@/lib/posts/use-posts';
import { deletePost } from '@/lib/posts/posts';
import { makeStyles } from '@/lib/theme';

/** The post screen's post (get_post) as a feed row, so both use one card. */
export function postAsFeedItem(post: Post): PostFeedItem {
  return {
    kind: 'post',
    item_id: post.id,
    sort_at: post.createdAt,
    actor_kind: 'player',
    actor_id: post.authorId,
    actor_name: post.authorName,
    avatar_style: post.avatarStyle ?? undefined,
    avatar_kit_colour: post.avatarKitColour ?? undefined,
    avatar_number: post.avatarNumber ?? undefined,
    avatar_illustration: post.avatarIllustration ?? undefined,
    mine: post.mine,
    post_body: post.body,
    post_audience: post.audience,
    photo_count: post.photoPaths.length,
    shared_match_id: post.matchId,
    like_count: post.likeCount,
    comment_count: post.commentCount,
    liked: post.liked,
  } as PostFeedItem;
}

export function postSubtitle(item: Pick<PostFeedItem, 'post_audience' | 'sort_at'>, now?: Date): string {
  return word('community.post.subtitle', {
    audience: AUDIENCE_LABEL[item.post_audience] ?? word('community.post.fallback'),
    time: timeAgo(item.sort_at, now),
  });
}

function Action({
  label,
  onPress,
  testID,
  accessibilityLabel,
  selected,
}: {
  label: string;
  onPress: () => void;
  testID: string;
  accessibilityLabel: string;
  selected?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      hitSlop={space.xs}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
      <View style={[styles.pill, selected && styles.pillOn]}>
        <Text variant="callout" style={selected ? styles.pillOnText : undefined}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

export function PostCard({
  item,
  now,
  onOpen,
  onDeleted,
  /** On the post screen the card isn't a link to itself. */
  linked = true,
}: {
  item: PostFeedItem;
  now?: Date;
  onOpen?: () => void;
  onDeleted?: () => void;
  linked?: boolean;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const like = useLike(item.item_id, { liked: item.liked, count: item.like_count });
  const [likers, setLikers] = useState(false);
  // Mounted from the first tap on, and kept so it can slide away before a profile opens.
  const [likersMounted, setLikersMounted] = useState(false);
  const open = onOpen ?? (() => router.push(postHref(item.item_id)));

  async function remove(): Promise<string | null> {
    const { error } = await deletePost(item.item_id);
    if (error) return error;
    markPostGone(item.item_id);
    onDeleted?.();
    return null;
  }

  const body = item.post_body ? (
    <Text variant="body" testID={`post-body-${item.item_id}`}>
      {item.post_body}
    </Text>
  ) : null;

  const photos =
    item.photo_count > 0 ? <PostPhotos paths={postPhotoPaths(item.item_id, item.photo_count)} testID={`post-photos-${item.item_id}`} /> : null;

  return (
    <Card testID={`feed-user-post-${item.item_id}`} style={styles.card}>
      <ActorRow
        item={item}
        subtitle={postSubtitle(item, now)}
        pill={
          <ContentMenu
            testID={`post-menu-${item.item_id}`}
            target={{
              kind: 'post',
              id: item.item_id,
              authorId: item.actor_id,
              authorName: item.actor_name,
              mine: item.mine,
            }}
            onDelete={remove}
          />
        }
      />
      {/* Bug hunt 12 Dec (bug 20): the text and the photos are one target that
          opens the post; only the name line opens the poster's profile. */}
      {(body || photos) && linked ? (
        <Pressable
          testID={`post-open-${item.item_id}`}
          accessibilityRole="button"
          accessibilityLabel={item.post_body ? t('community.post.open', { body: item.post_body }) : t('community.squad.openPost')}
          onPress={open}
          style={styles.openArea}>
          {body}
          {photos}
        </Pressable>
      ) : (
        <>
          {body}
          {photos}
        </>
      )}
      {item.shared_match_id ? (
        <SharedResult matchId={item.shared_match_id} testID={`post-result-${item.item_id}`} />
      ) : null}
      <View style={styles.actions}>
        {/* S22: "Like" toggles; the count is its own button and opens who liked it. */}
        <View style={styles.like}>
          <Action
            testID={`post-like-${item.item_id}`}
            label={like.liked ? t('community.post.liked') : t('community.post.like')}
            accessibilityLabel={
              like.liked
                ? t('community.post.unlikeA11y', { count: like.count })
                : t('community.post.likeA11y', { count: like.count })
            }
            selected={like.liked}
            onPress={() => {
              haptic.tap();
              like.toggle();
            }}
          />
          {like.count > 0 ? (
            <Pressable
              testID={`post-like-count-${item.item_id}`}
              accessibilityRole="button"
              accessibilityLabel={t('community.post.showLikers', { count: like.count })}
              onPress={() => {
                setLikersMounted(true);
                setLikers(true);
              }}
              style={({ pressed }) => [styles.count, pressed && styles.pressed]}>
              <Text variant="callout" tone={like.liked ? 'ink' : 'inkMuted'} tabular>
                {String(like.count)}
              </Text>
            </Pressable>
          ) : null}
        </View>
        <Action
          testID={`post-comment-${item.item_id}`}
          label={t('community.post.comment', { n: item.comment_count })}
          accessibilityLabel={t('community.squad.openPost')}
          onPress={open}
        />
      </View>
      {likersMounted ? <LikersSheet postId={item.item_id} visible={likers} onClose={() => setLikers(false)} /> : null}
      {like.error ? (
        <Text variant="caption" tone="danger" accessibilityLiveRegion="polite" testID={`post-like-error-${item.item_id}`}>
          {like.error}
        </Text>
      ) : null}
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  card: { gap: space.md },
  /** The text and photos: one target that opens the post (bug hunt 12 Dec, bug 20). */
  openArea: { gap: space.md },
  actions: {
    flexDirection: 'row',
    gap: space.md,
  },
  action: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  // Drawn 34 high inside a 44-point touch target; liked is filled.
  pill: {
    minHeight: controlSize.pill.sm,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
  },
  pillOn: { backgroundColor: colors.selectedFill },
  pillOnText: { color: colors.onSelected },
  like: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  count: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, justifyContent: 'center', alignItems: 'center' },
  pressed: { opacity: 0.7 },
}));
