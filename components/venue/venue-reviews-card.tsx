// N3b: the dashboard's Reviews card, for the venue's staff (05-product.md
// section 17, decision 6): the newest reviews with Reply, or Edit and Delete
// for a reply already written, and "See all" for the full list, where the
// same actions show. The staff see every review of the venue, blocks or not
// (Panos, 7 December): one between this staff member and a player who blocked
// each other shows as "A player" (the server sends no name and no avatar).
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, SkeletonText, Text } from '@/components/ui';
import { ReviewItem } from '@/components/venue/review-item';
import { ReviewReplySheet } from '@/components/venue/review-reply-sheet';
import { ReviewStaffActions } from '@/components/venue/review-staff-actions';
import { SectionCard } from '@/components/venue/venue-parts';
import { space } from '@/constants/futty-theme';
import { useLoad } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { fetchVenueDashboardReviews, REVIEWS_ON_HOME, venueReviewsHref, type VenueReview } from '@/lib/venue-reviews';

export function VenueReviewsCard({ venueId }: { venueId: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { state, reload } = useLoad('venue-reviews-card|' + venueId, () => fetchVenueDashboardReviews(venueId, null, REVIEWS_ON_HOME), {
    keepOnReload: true,
  });
  const [replying, setReplying] = useState<VenueReview | null>(null);
  const page = state.status === 'ready' ? state.data : null;

  return (
    <SectionCard
      testID="venue-reviews-card"
      title={t('venueReviews.dashboard.title')}
      action={
        page?.has_more ? (
          <Button
            testID="venue-reviews-card-see-all"
            label={t('venueReviews.seeAll')}
            accessibilityLabel={t('venueReviews.seeAllLabel')}
            variant="secondary"
            size="sm"
            onPress={() => router.push(venueReviewsHref(venueId, 'dashboard'))}
          />
        ) : undefined
      }>
      {state.status === 'loading' ? (
        <View testID="venue-reviews-card-loading">
          <SkeletonText lines={3} />
        </View>
      ) : state.status === 'error' ? (
        <View testID="venue-reviews-card-error">
          <Banner tone="danger" message={state.message} action={{ label: t('venueReviews.tryAgain'), onPress: reload }} />
        </View>
      ) : page && page.reviews.length === 0 ? (
        <Text variant="body" tone="inkMuted" testID="venue-reviews-card-empty">
          {t('venueReviews.empty')}
        </Text>
      ) : (
        <View style={styles.list}>
          {page?.reviews.map((review) => (
            <ReviewItem
              key={review.id}
              testID={`venue-reviews-card-${review.id}`}
              review={review}
              footer={
                page.can_reply ? <ReviewStaffActions review={review} onReply={setReplying} onChanged={reload} /> : null
              }
            />
          ))}
        </View>
      )}
      <ReviewReplySheet
        review={replying}
        onClose={() => setReplying(null)}
        onSaved={() => {
          setReplying(null);
          void reload();
        }}
      />
    </SectionCard>
  );
}

const useStyles = makeStyles(() => ({
  list: { gap: space.xl },
}));
