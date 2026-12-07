// N3b: "See all" from the venue page's Reviews (05-product.md section 17):
// every review the server shows this player, newest first, REVIEWS_PAGE at a
// time ("Show more" loads the next ones). Pull to refresh. Report on each
// review and reply, as on the venue page. From the dashboard's "See all"
// (view=dashboard) it is the staff's list instead (venue_dashboard_reviews):
// every review, blocks or not, with Reply, Edit and Delete (Panos, 7 December).
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { Banner, Button, EmptyState, SkeletonBlock } from '@/components/ui';
import { ReviewItem } from '@/components/venue/review-item';
import { ReviewReplySheet } from '@/components/venue/review-reply-sheet';
import { ReviewStaffActions } from '@/components/venue/review-staff-actions';
import { radius, space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import {
  fetchVenueDashboardReviews,
  fetchVenueReviews,
  reportReview,
  REVIEWS_PAGE,
  type VenueReview,
} from '@/lib/venue-reviews';

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; reviews: VenueReview[]; hasMore: boolean; canReply: boolean };

export default function VenueReviewsScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { user } = useAuth();
  const { id, view } = useLocalSearchParams<{ id: string; view?: string }>();
  const dashboard = view === 'dashboard';
  const fetchPage = dashboard ? fetchVenueDashboardReviews : fetchVenueReviews;
  const [state, setState] = useState<State>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const request = useRef(0);
  const [replying, setReplying] = useState<VenueReview | null>(null);

  const load = useCallback(async () => {
    const mine = ++request.current;
    try {
      const page = await fetchPage(id ?? '', null, REVIEWS_PAGE);
      if (mine === request.current) {
        setState({ status: 'ready', reviews: page.reviews, hasMore: page.has_more, canReply: page.can_reply });
      }
    } catch (e) {
      if (mine === request.current) setState({ status: 'error', message: e instanceof Error ? e.message : t('venueReviews.loadError') });
    }
  }, [id, t, fetchPage]);

  useEffect(() => {
    void load();
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    setMore({ busy: false, error: null });
    await load();
    setRefreshing(false);
  }

  async function showMore() {
    if (state.status !== 'ready' || more.busy || state.reviews.length === 0) return;
    setMore({ busy: true, error: null });
    const mine = request.current;
    try {
      const last = state.reviews[state.reviews.length - 1];
      const page = await fetchPage(id ?? '', last.created_at, REVIEWS_PAGE);
      if (mine !== request.current) return;
      setState({ ...state, reviews: [...state.reviews, ...page.reviews], hasMore: page.has_more });
      setMore({ busy: false, error: null });
    } catch (e) {
      setMore({ busy: false, error: e instanceof Error ? e.message : t('venueReviews.loadError') });
    }
  }

  let empty = null;
  if (state.status === 'loading') {
    empty = (
      <View testID="venue-reviews-screen-loading" style={styles.skeletons}>
        <SkeletonBlock width="100%" height={space.xxl * 3} />
        <SkeletonBlock width="100%" height={space.xxl * 3} />
      </View>
    );
  } else if (state.status === 'error') {
    empty = (
      <View testID="venue-reviews-screen-error">
        <Banner tone="danger" message={state.message} action={{ label: t('venueReviews.tryAgain'), onPress: () => void load() }} />
      </View>
    );
  } else {
    empty = <EmptyState icon="star.fill" message={t('venueReviews.empty')} />;
  }

  const footer =
    state.status === 'ready' && state.hasMore ? (
      <View style={styles.footer}>
        {more.error ? <Banner tone="danger" message={more.error} /> : null}
        <Button
          testID="venue-reviews-show-more"
          label={t('venueReviews.showMore')}
          variant="secondary"
          onPress={() => void showMore()}
          loading={more.busy}
        />
      </View>
    ) : null;

  return (
    <View testID="venue-reviews-screen" style={styles.screen}>
      <Stack.Screen options={{ title: t('venueReviews.title') }} />
      <FlatList
        testID="venue-reviews-list"
        data={state.status === 'ready' ? state.reviews : []}
        keyExtractor={(r) => r.id}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <ReviewItem
              testID={`venue-review-${item.id}`}
              review={item}
              onReport={user ? (kind, reportId, reason) => reportReview(user.id, kind, reportId, reason) : undefined}
              footer={
                dashboard && state.status === 'ready' && state.canReply ? (
                  <ReviewStaffActions review={item} onReply={setReplying} onChanged={() => void load()} />
                ) : null
              }
            />
          </View>
        )}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.inkMuted} />}
      />
      <ReviewReplySheet
        review={replying}
        onClose={() => setReplying(null)}
        onSaved={() => {
          setReplying(null);
          void load();
        }}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space.lg },
  skeletons: { gap: space.md },
  footer: { gap: space.sm, alignItems: 'center' },
}));
