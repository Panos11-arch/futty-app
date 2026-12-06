// N3b: the venue's staff write or edit their reply to a review (05-product.md
// section 17, decision 6). Save sends it through the same text check as
// Community posts (review-text); a refused reply keeps the sheet open with
// one line saying why, and nothing is saved. The Sheet rises above the
// keyboard, so the field stays in sight while typing.
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Banner, Text } from '@/components/ui';
import { Sheet } from '@/components/ui/sheet';
import { TextField } from '@/components/ui/text-field';
import { space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { saveReviewReply, type VenueReview } from '@/lib/venue-reviews';

export function ReviewReplySheet({
  review,
  onClose,
  onSaved,
}: {
  /** The review being answered; null keeps the sheet closed. */
  review: VenueReview | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = !!review?.reply;

  useEffect(() => {
    if (review) {
      setBody(review.reply?.body ?? '');
      setError(null);
      setBusy(false);
    }
  }, [review]);

  async function save() {
    if (!review || busy) return;
    if (!body.trim()) {
      setError(t('venueReviews.errors.replyEmpty'));
      return;
    }
    setBusy(true);
    setError(null);
    const { error: refused } = await saveReviewReply(review.id, body);
    setBusy(false);
    if (refused) {
      setError(refused.message);
      return;
    }
    haptic.success();
    onSaved();
  }

  return (
    <Sheet
      visible={!!review}
      onClose={onClose}
      closeOnSwipe="handle"
      title={editing ? t('venueReviews.dashboard.editTitle') : t('venueReviews.dashboard.replyTitle')}
      primaryAction={{
        label: t('venueReviews.dashboard.save'),
        onPress: () => void save(),
        loading: busy,
        testID: 'review-reply-save',
      }}
      secondaryAction={{ label: t('venueReviews.dashboard.cancel'), testID: 'review-reply-cancel' }}>
      <View style={styles.body}>
        {review ? (
          <Text variant="body" tone="inkMuted" testID="review-reply-quote">
            {review.comment}
          </Text>
        ) : null}
        <TextField
          testID="review-reply-field"
          label={t('venueReviews.dashboard.field')}
          variant="multiline"
          multiline
          value={body}
          onChangeText={setBody}
          editable={!busy}
          helper={t('venueReviews.dashboard.helper')}
        />
        {error ? (
          <View testID="review-reply-error">
            <Banner tone="danger" message={error} />
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  body: { gap: space.md },
}));
