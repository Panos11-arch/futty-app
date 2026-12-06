// N3b: under a review, for the venue's staff only (the server's can_reply):
// Reply, or Edit and Delete once they have replied (decision 6). Delete asks
// first. Small in-card pills, side by side, under each other at large text.
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { useTextScale } from '@/components/games/use-text-scale';
import { Button, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { deleteReviewReply, type VenueReview } from '@/lib/venue-reviews';

export function ReviewStaffActions({
  review,
  onReply,
  onChanged,
}: {
  review: VenueReview;
  /** Opens the reply sheet for this review. */
  onReply: (review: VenueReview) => void;
  /** After a delete, to load the list again. */
  onChanged: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { large } = useTextScale();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const who = review.name ?? null;

  function confirmDelete() {
    Alert.alert(t('venueReviews.dashboard.deleteConfirm'), undefined, [
      { text: t('venueReviews.dashboard.cancel'), style: 'cancel' },
      {
        text: t('venueReviews.dashboard.delete'),
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          const refused = await deleteReviewReply(review.id);
          setBusy(false);
          if (refused) {
            setError(refused);
            return;
          }
          setError(null);
          haptic.success();
          onChanged();
        },
      },
    ]);
  }

  return (
    <View style={styles.wrap}>
      <View style={[styles.row, large && styles.rowLarge]}>
        {review.reply ? (
          <>
            <Button
              testID={`review-edit-${review.id}`}
              label={t('venueReviews.dashboard.edit')}
              variant="secondary"
              size="sm"
              onPress={() => onReply(review)}
            />
            <Button
              testID={`review-delete-${review.id}`}
              label={t('venueReviews.dashboard.delete')}
              variant="destructive"
              size="sm"
              loading={busy}
              onPress={confirmDelete}
            />
          </>
        ) : (
          <Button
            testID={`review-reply-${review.id}`}
            label={t('venueReviews.dashboard.reply')}
            accessibilityLabel={
              who ? t('venueReviews.dashboard.replyLabel', { name: who }) : t('venueReviews.dashboard.replyLabelAnonymous')
            }
            variant="secondary"
            size="sm"
            onPress={() => onReply(review)}
          />
        )}
      </View>
      {error ? (
        <Text variant="caption" tone="danger" accessibilityLiveRegion="polite" testID={`review-staff-error-${review.id}`}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { gap: space.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  rowLarge: { flexDirection: 'column', alignItems: 'flex-start' },
}));
