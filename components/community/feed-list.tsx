// S7: one feed (For you, Your posts or Following) as a virtualised list:
// skeletons while loading, pull to refresh, one-line error with "Try again",
// and the next page when the end comes into view. S7b: players' posts (only
// while posts are on), My city, and after a block or a delete the item goes
// at once and the feed reloads. G4: never an ad next to a post for an
// under-18 viewer (my_ad_settings' under_age).
import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { MatchResultCard } from '@/components/community/match-result-card';
import { PostCard } from '@/components/community/post-card';
import { SquadPostCard } from '@/components/community/squad-post-card';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { space } from '@/constants/futty-theme';
import type { FeedItem, FeedScope } from '@/lib/community';
import { useTranslation } from '@/lib/i18n';
import { feedKey } from '@/lib/community-feed';
import { useHiddenContent, useUnderAgeViewer } from '@/lib/posts/use-posts';
import { useCommunityFeed } from '@/lib/use-community-feed';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';
import { makeStyles, useTheme } from '@/lib/theme';

/** G4a: one banner ad every 8 posts. */
export const POSTS_PER_AD = 8;

export function FeedSkeleton({ testID }: { testID: string }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.list}>
      {[0, 1, 2].map((i) => (
        <Card key={i} style={styles.skeletonCard}>
          <View style={styles.skeletonRow}>
            <SkeletonBlock width={MIN_TOUCH} height={MIN_TOUCH} rounded="pill" />
            <View style={styles.flex}>
              <SkeletonText lines={2} />
            </View>
          </View>
          <SkeletonBlock width="100%" height={MIN_TOUCH} rounded="control" />
        </Card>
      ))}
    </View>
  );
}

export function FeedList({
  scope,
  testID,
  header,
  empty,
}: {
  scope: FeedScope;
  testID: string;
  /** Above the cards, e.g. the All | Your posts chips. */
  header?: ReactElement | null;
  empty: { message: string; action: { label: string; onPress: () => void } };
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const feed = useCommunityFeed(scope);
  // The connection is back: an error loads again; a list in view refreshes in place.
  useReloadOnReconnect(feed.status === 'error' ? feed.reload : feed.refresh, { failed: feed.status === 'error' });
  const hidden = useHiddenContent();
  const underAge = useUnderAgeViewer();

  // A block or a delete elsewhere: reload, so the server's view wins.
  const seenVersion = useRef(hidden.version);
  const { refresh } = feed;
  useEffect(() => {
    if (hidden.version === seenVersion.current) return;
    seenVersion.current = hidden.version;
    refresh();
  }, [hidden.version, refresh]);

  const items = useMemo(
    () =>
      feed.items.filter(
        (i) =>
          !(i.actor_kind === 'player' && i.actor_id && hidden.blockedIds.has(i.actor_id)) &&
          !(i.kind === 'post' && hidden.goneIds.has(i.item_id)),
      ),
    [feed.items, hidden],
  );

  function renderCard(item: FeedItem) {
    if (item.kind === 'squad_post') return <SquadPostCard item={item} />;
    if (item.kind === 'post') return <PostCard item={item} />;
    return <MatchResultCard item={item} />;
  }

  function renderItem({ item, index }: { item: FeedItem; index: number }) {
    const card = renderCard(item);
    const count = index + 1;
    if (count % POSTS_PER_AD !== 0) return card;
    // Never between under-18s' posts: an under-18 sees only under-18s' posts.
    if (underAge && (item.kind === 'post' || items[index + 1]?.kind === 'post')) return card;
    // G4a (image 18): a banner ad after every 8 posts (none on Premium Plus).
    return (
      <View style={styles.withAd}>
        {card}
        <AdBanner testID={`community-feed-ad-${count}`} />
      </View>
    );
  }

  let emptyView: ReactElement | null = null;
  if (feed.status === 'loading') emptyView = <FeedSkeleton testID={`${testID}-skeleton`} />;
  else if (feed.status === 'error')
    emptyView = (
      <Banner
        tone="danger"
        message={t('community.feed.loadFailed')}
        action={{ label: t('ui.tryAgain'), onPress: feed.reload }}
      />
    );
  else emptyView = <EmptyState icon="person.2.fill" message={empty.message} action={empty.action} />;

  return (
    <FlatList
      testID={testID}
      data={items}
      keyExtractor={feedKey}
      renderItem={renderItem}
      ListHeaderComponent={header ?? null}
      ListEmptyComponent={emptyView}
      ListFooterComponent={
        feed.loadingMore ? <ActivityIndicator color={colors.inkMuted} accessibilityLabel={t('community.loadingMore')} /> : null
      }
      contentContainerStyle={styles.content}
      onEndReached={feed.loadMore}
      onEndReachedThreshold={0.5}
      refreshControl={
        <RefreshControl refreshing={feed.refreshing} onRefresh={feed.refresh} tintColor={colors.inkMuted} />
      }
    />
  );
}

const useStyles = makeStyles(() => ({
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl * 3 },
  list: { gap: space.md },
  withAd: { gap: space.md },
  flex: { flex: 1 },
  skeletonCard: { gap: space.md },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
}));
