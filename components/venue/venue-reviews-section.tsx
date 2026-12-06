// N3b: the "Reviews" section on the venue page's Home tab (05-product.md
// section 17): the newest reviews (REVIEWS_ON_HOME), then "See all" for the
// full list when there are more. Hidden when the venue has none, like the
// tab's other sections. Its load is owned by the Home tab, so the tab knows
// whether everything is empty.
import { router } from 'expo-router';
import { View } from 'react-native';

import { Banner, Button, SkeletonBlock } from '@/components/ui';
import { ReviewItem, type ReviewReport } from '@/components/venue/review-item';
import { SectionCard } from '@/components/venue/venue-parts';
import { space } from '@/constants/futty-theme';
import type { LoadState } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { REVIEWS_ON_HOME, venueReviewsHref, type VenueReviewsPage } from '@/lib/venue-reviews';

export function VenueReviewsSection({
  venueId,
  state,
  onRetry,
  onReport,
}: {
  venueId: string;
  state: LoadState<VenueReviewsPage>;
  onRetry: () => void;
  /** Sends a report as the signed-in player; no Report when signed out. */
  onReport?: ReviewReport;
}) {
  const styles = useStyles();
  const { t } = useTranslation();

  if (state.status === 'loading') {
    return (
      <View testID="venue-reviews-loading" style={styles.section}>
        <SkeletonBlock width="100%" height={space.xxl * 3} />
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View testID="venue-reviews-error">
        <Banner tone="danger" message={state.message} action={{ label: t('venueReviews.tryAgain'), onPress: onRetry }} />
      </View>
    );
  }
  const reviews = state.data.reviews.slice(0, REVIEWS_ON_HOME);
  if (reviews.length === 0) return null;

  return (
    <SectionCard
      testID="venue-reviews"
      title={t('venueReviews.title')}
      action={
        state.data.has_more ? (
          <Button
            testID="venue-reviews-see-all"
            label={t('venueReviews.seeAll')}
            accessibilityLabel={t('venueReviews.seeAllLabel')}
            variant="secondary"
            size="sm"
            onPress={() => router.push(venueReviewsHref(venueId))}
          />
        ) : undefined
      }>
      <View style={styles.list}>
        {reviews.map((review) => (
          <ReviewItem
            key={review.id}
            testID={`venue-review-${review.id}`}
            review={review}
            onReport={onReport}
          />
        ))}
      </View>
    </SectionCard>
  );
}

const useStyles = makeStyles(() => ({
  section: { gap: space.md },
  list: { gap: space.xl },
}));
