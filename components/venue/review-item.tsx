// N3b: one public review (05-product.md section 17): the player's circle and
// first name, or "A player" with a plain circle for an under-18 (the server
// sends no name and no avatar for them, decision 1), their stars and the date
// as two small pills, the comment, and the venue's reply under it with the
// venue's name. Report (a 44pt circle) opens Community's report sheet; it
// shows only where the server says the viewer may report. At large text the
// Report circle moves under the name.
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { PostReportSheet } from '@/components/community/post-report-sheet';
import { useTextScale } from '@/components/games/use-text-scale';
import { Avatar, Text } from '@/components/ui';
import { IconButton } from '@/components/ui/icon-button';
import { FactPill, FactRow } from '@/components/venue/venue-parts';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { useTranslation } from '@/lib/i18n';
import { formatMatchDate } from '@/lib/match/format';
import { makeStyles } from '@/lib/theme';
import type { VenueReview } from '@/lib/venue-reviews';

export type ReviewReport = (kind: 'venue_review' | 'venue_review_reply', id: string, reason: string) => Promise<string | null>;

export function ReviewItem({
  review,
  onReport,
  footer,
  testID,
}: {
  review: VenueReview;
  /** Sends a report; resolves with a line to show, or null once sent. No Report without it. */
  onReport?: ReviewReport;
  /** Under the review: the dashboard's Reply, Edit and Delete. */
  footer?: ReactNode;
  testID: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { large } = useTextScale();
  const [reporting, setReporting] = useState<{ kind: 'venue_review' | 'venue_review_reply'; id: string } | null>(null);
  const name = review.name ?? t('venueReviews.aPlayer');
  const reply = review.reply;

  const reportButton = (kind: 'venue_review' | 'venue_review_reply', id: string, label: string) =>
    onReport ? (
      <IconButton
        testID={kind === 'venue_review' ? `venue-review-report-${id}` : `venue-review-reply-report-${id}`}
        icon="flag.fill"
        tone="inkMuted"
        variant="surface"
        accessibilityLabel={label}
        onPress={() => setReporting({ kind, id })}
      />
    ) : null;

  return (
    <View testID={testID} style={styles.item}>
      <View testID={`${testID}-head`} style={[styles.head, large && styles.headLarge]}>
        <View style={styles.who}>
          {review.name !== null && review.avatar ? (
            <Avatar name={name} kit={avatarLook(review.avatar)} size={controlSize.circle.md} />
          ) : (
            <View
              testID={`${testID}-plain-circle`}
              accessible
              accessibilityRole="image"
              accessibilityLabel={name}
              style={styles.plainCircle}
            />
          )}
          <Text variant="headline" style={styles.flex} testID={`${testID}-name`}>
            {name}
          </Text>
        </View>
        {review.can_report
          ? reportButton('venue_review', review.id, t('venueReviews.reportReview'))
          : null}
      </View>
      <FactRow>
        <FactPill
          testID={`${testID}-stars`}
          label={t('venueReviews.stars', { count: review.stars })}
          accessibilityLabel={t('venueReviews.starsLabel', { stars: review.stars })}
        />
        <FactPill testID={`${testID}-date`} label={formatMatchDate(review.created_at)} />
      </FactRow>
      <Text variant="body" testID={`${testID}-comment`}>
        {review.comment}
      </Text>
      {reply ? (
        <View
          testID={`${testID}-reply`}
          style={styles.reply}
          accessibilityLabel={t('venueReviews.replyFrom', { venue: reply.venue_name })}>
          <View style={[styles.head, large && styles.headLarge]}>
            <View style={styles.who}>
              <Avatar name={reply.venue_name} size={controlSize.circle.md} />
              <Text variant="headline" style={styles.flex}>
                {reply.venue_name}
              </Text>
            </View>
            {reply.can_report
              ? reportButton('venue_review_reply', reply.id, t('venueReviews.reportReply'))
              : null}
          </View>
          <Text variant="body" testID={`${testID}-reply-body`}>
            {reply.body}
          </Text>
        </View>
      ) : null}
      {footer}
      {onReport && reporting ? (
        <PostReportSheet
          visible
          onClose={() => setReporting(null)}
          onSend={(reason) => onReport(reporting.kind, reporting.id, reason)}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  item: { gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headLarge: { flexDirection: 'column', alignItems: 'flex-start' },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.md, flexShrink: 1, flexGrow: 1 },
  plainCircle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.canvas,
  },
  reply: {
    marginLeft: space.xl,
    padding: space.md,
    gap: space.sm,
    borderRadius: radius.card,
    backgroundColor: colors.fill,
  },
  flex: { flex: 1 },
}));
