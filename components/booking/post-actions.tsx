// A Booking v2 post's price and action in "Find a game" (B4; spec 13
// "Publish game"): Join, Accept as opponent, Unpublish (my own post) or View
// booking (a game I joined). Every amount is booking_post_quotes'.
import { StyleSheet, View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { cyprusDayTime } from '@/lib/booking-opposition';
import { useTranslation } from '@/lib/i18n';
import { joinPriceText, postAction, sideBPriceText, type BookingPostQuote } from '@/lib/booking-posts';

export type PostActionsProps = {
  kind: 'players' | 'opposition';
  quote: BookingPostQuote;
  joinedByMe: boolean;
  busy: boolean;
  error: string | null;
  onUnpublish: () => void;
  onJoin: () => void;
  onAccept: () => void;
  onView: () => void;
};

export function PostActions({ kind, quote, joinedByMe, busy, error, onUnpublish, onJoin, onAccept, onView }: PostActionsProps) {
  const { t } = useTranslation();
  const action = postAction(kind, quote, joinedByMe);
  const price = kind === 'players' ? joinPriceText(quote) : sideBPriceText(quote);

  return (
    <View style={styles.group}>
      {price ? (
        <Text variant="callout" tabular>
          {price}
        </Text>
      ) : null}
      {kind === 'opposition' && action === 'accept' ? (
        <Text variant="caption" tone="inkMuted" tabular>
          {t('booking.posts.acceptBy', { when: cyprusDayTime(quote.closes_at) })}
        </Text>
      ) : null}
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {action === 'join' ? <Button label={t('bookSearch.join.join')} onPress={onJoin} loading={busy} testID="post-join" /> : null}
      {action === 'accept' ? (
        <Button label={t('booking.posts.acceptOpponent')} onPress={onAccept} loading={busy} testID="post-accept-opponent" />
      ) : null}
      {action === 'unpublish' ? (
        <Button label={t('booking.posts.unpublish')} variant="secondary" onPress={onUnpublish} loading={busy} testID="post-unpublish" />
      ) : null}
      {action === 'view' ? (
        <Button label={t('booking.posts.viewBooking')} variant="secondary" onPress={onView} testID="post-view-booking" />
      ) : null}
      {action === 'closed' ? (
        <Text variant="callout" tone="inkMuted">
          {t('booking.posts.closed')}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
});
