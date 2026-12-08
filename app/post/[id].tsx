// S7b: one post and its comments (one level, 1-500 characters). Opened from
// the feed, a notification or a link. A post that's been deleted, hidden or
// that the viewer may not see shows one line and Back, not an error. The
// author can Invite friends (Panos, 1 December): Invite sends at once.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ContentMenu } from '@/components/community/content-menu';
import { InviteFriendsSheet } from '@/components/community/invite-friends-sheet';
import { PostCard, postAsFeedItem } from '@/components/community/post-card';
import { ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import { PlayerNameLink } from '@/components/match/name-links';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { timeAgo } from '@/lib/community-feed';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { requestGuidelines } from '@/lib/posts/guidelines-gate';
import { COMMENT_MAX, commentProblem, postUnavailable, type PostComment } from '@/lib/posts/posts';
import { usePost } from '@/lib/posts/use-post';
import { usePostDefaults } from '@/lib/posts/use-posts';
import { makeStyles, useTheme } from '@/lib/theme';

function CommentRow({
  comment,
  onDelete,
  onBlocked,
}: {
  comment: PostComment;
  onDelete: () => Promise<string | null>;
  onBlocked: (profileId: string) => void;
}) {
  const styles = useStyles();
  const openPlayer = useOpenPlayer();
  // The comment row carries the same avatar_* fields as a profile.
  const look = avatarLook(comment as never);
  return (
    <View style={styles.comment} testID={`post-comment-row-${comment.id}`}>
      <Pressable
        testID={`post-comment-author-${comment.id}`}
        accessibilityRole="button"
        accessibilityLabel={comment.author_name}
        onPress={() => openPlayer(comment.author_id)}
        style={styles.commentAvatar}>
        <Avatar name={comment.author_name} kit={look} size={MIN_TOUCH - space.xs} />
      </Pressable>
      <View style={styles.flex}>
        {/* S22: the name opens the profile too, not only the avatar. */}
        <PlayerNameLink
          profileId={comment.author_id}
          name={comment.author_name}
          variant="headline"
          testID={`post-comment-name-${comment.id}`}
        />
        <Text variant="body">{comment.body}</Text>
        <Text variant="caption" tone="inkMuted">
          {timeAgo(comment.created_at)}
        </Text>
      </View>
      <ContentMenu
        testID={`comment-menu-${comment.id}`}
        target={{
          kind: 'comment',
          id: comment.id,
          authorId: comment.author_id,
          authorName: comment.author_name,
          mine: comment.mine,
        }}
        onDelete={onDelete}
        onBlocked={onBlocked}
      />
    </View>
  );
}

function CommentBox({ postId, send }: { postId: string; send: (body: string) => Promise<string | null> }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const defaults = usePostDefaults(true);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = commentProblem(body);

  async function submit() {
    if (busy || problem) return;
    setError(null);
    if (defaults.state.status === 'ready' && !defaults.state.defaults.agreed) {
      const agreed = await requestGuidelines();
      if (!agreed) return;
      defaults.markAgreed();
    }
    setBusy(true);
    const refused = await send(body);
    setBusy(false);
    if (refused) {
      setError(refused);
      haptic.error();
      return;
    }
    haptic.success();
    setBody('');
  }

  return (
    <View style={styles.box}>
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="post-comment-error">
          {error}
        </Text>
      ) : null}
      <View style={styles.boxRow}>
        <View style={styles.flex}>
          <TextField
            testID="post-comment-input"
            label={t('community.detail.comment')}
            value={body}
            onChangeText={setBody}
            multiline
            maxLength={COMMENT_MAX}
            accessibilityHint={t('community.composer.upTo', { max: COMMENT_MAX })}
          />
        </View>
        <Button
          testID="post-comment-send"
          label={t('community.detail.send')}
          onPress={submit}
          loading={busy}
          disabled={!!problem || defaults.state.status !== 'ready'}
          accessibilityHint={t('community.detail.commentsOn', { id: postId })}
        />
      </View>
    </View>
  );
}

export default function PostScreen() {
  return (
    <ProfileSheetHost>
      <PostScreenBody />
    </ProfileSheetHost>
  );
}

function PostScreenBody() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const post = usePost(id ?? '');
  const { state } = post;
  const [inviting, setInviting] = useState(false);

  let content;
  if (!id || state.status === 'unavailable') {
    content = (
      <View style={styles.content} testID="post-unavailable">
        <EmptyState
          icon="info.circle.fill"
          message={postUnavailable()}
          action={{ label: t('community.detail.back'), onPress: () => router.back() }}
        />
      </View>
    );
  } else if (state.status === 'loading') {
    content = (
      <View style={styles.content} testID="post-skeleton">
        <Card>
          <SkeletonText lines={4} />
        </Card>
        <SkeletonText lines={3} />
      </View>
    );
  } else if (state.status === 'error') {
    content = (
      <View style={styles.content}>
        <Banner
          tone="danger"
          message={t('community.detail.loadFailed')}
          action={{ label: t('community.tryAgain'), onPress: post.reload }}
        />
      </View>
    );
  } else {
    const item = postAsFeedItem(state.post);
    content = (
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          testID="post-comments"
          data={state.comments}
          keyExtractor={(c) => c.id}
          contentContainerStyle={styles.content}
          ListHeaderComponent={
            <View style={styles.header}>
              {state.post.hidden && state.post.mine ? (
                <Banner tone="warning" message={t('community.detail.hidden')} />
              ) : null}
              <PostCard item={item} linked={false} onOpen={() => {}} onDeleted={() => router.back()} />
              {/* Only the author invites (the server refuses anyone else). */}
              {state.post.mine ? (
                <Button
                  testID="post-invite-friends"
                  label={t('community.detail.inviteFriends')}
                  variant="secondary"
                  fullWidth
                  onPress={() => setInviting(true)}
                />
              ) : null}
              {state.commentsError ? (
                <Banner
                  tone="danger"
                  message={t('community.detail.commentsFailed')}
                  action={{ label: t('community.tryAgain'), onPress: post.reload }}
                />
              ) : null}
            </View>
          }
          renderItem={({ item: c }) => (
            <CommentRow comment={c} onDelete={() => post.removeComment(c.id)} onBlocked={post.hideAuthor} />
          )}
          ListEmptyComponent={
            state.commentsError ? null : (
              <Text variant="callout" tone="inkMuted" testID="post-comments-empty">
                {t('community.detail.noComments')}
              </Text>
            )
          }
          ListFooterComponent={
            state.loadingMore ? <ActivityIndicator color={colors.inkMuted} accessibilityLabel={t('community.loadingMore')} /> : null
          }
          onEndReached={post.loadMore}
          onEndReachedThreshold={0.5}
        />
        <CommentBox postId={state.post.id} send={post.comment} />
      </KeyboardAvoidingView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']} testID="post-screen">
      <Stack.Screen options={{ title: t('community.detail.title') }} />
      {content}
      {id && state.status === 'ready' && state.post.mine ? (
        <InviteFriendsSheet visible={inviting} onClose={() => setInviting(false)} target={{ kind: 'post', postId: id }} />
      ) : null}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { gap: space.md, padding: space.lg },
  header: { gap: space.md },
  comment: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  commentAvatar: { minWidth: MIN_TOUCH, minHeight: MIN_TOUCH },
  box: {
    gap: space.xs,
    padding: space.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  boxRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
}));
