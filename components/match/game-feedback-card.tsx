// "How was the game?" (N3, spec 05 section 17): 1 to 5 stars and an
// optional comment, once per player per game, or "Not now". The server
// decides who is asked and returns the venue's Google review link, which
// every player who answers sees, whatever the stars (Google's rules; Anghelo's
// call, 5 December). On Home it is a card asking "How was the game at
// <venue>?"; in the after-game sheet and the notification's screen, whose
// title already asks "How was the game?", it sits bare under the venue's name
// (`framed` false).
// R5c: once the answer is saved, whatever the stars, the app asks the phone
// for the store's own rating pop-up (lib/match/store-review.ts decides: 3
// played games, once a day, if the phone can). Never before the answer and
// never on Not now.
// N3b: a comment is a public review, so an answer with a comment goes
// through the same text check as Community posts (review-text); stars only
// still go straight to submit_game_feedback. Flagged text is refused with
// Community's line and nothing is saved. Like a first post, a player who
// hasn't agreed to the Community guidelines sees them first, then the answer
// is sent. The line under the comment field comes from the server: an
// under-18's review shows without their name (Panos, 6 December), and until
// the server answers the card says "with your first name", which never
// promises more privacy than the review gets.
import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';

import { useTextScale } from '@/components/games/use-text-scale';
import { TintCircle } from '@/components/home/tint-circle';
import { StarCircles } from '@/components/match/star-circles';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { dismissGameFeedback, submitGameFeedback } from '@/lib/match/game-feedback-api';
import { describeGameFeedbackError, STALE_GAME_FEEDBACK_ERRORS } from '@/lib/match/game-feedback-errors';
import { maybeAskForStoreReview } from '@/lib/match/store-review';
import { requestGuidelines } from '@/lib/posts/guidelines-gate';
import { makeStyles } from '@/lib/theme';
import { fetchMyReviewShowsName, sendFeedbackComment } from '@/lib/venue-reviews';

export type GameFeedbackOutcome = 'answered' | 'dismissed' | 'gone';

export type GameFeedbackCardProps = {
  matchId: string;
  venueName: string;
  /** Answered (after the thank-you's Close), Not now, or no question left (the server said so). */
  onDone: (outcome: GameFeedbackOutcome) => void;
  /** A card on Home; bare inside a sheet or screen that has its own title. */
  framed?: boolean;
  /** Stars already chosen on Home's card, which opened this sheet. */
  initialStars?: number | null;
  testID: string;
};

type Phase =
  | { kind: 'ask' }
  | { kind: 'sending'; what: 'send' | 'dismiss' }
  | { kind: 'error'; message: string; retry: 'send' | 'dismiss' | null }
  | { kind: 'thanks'; googleReviewUrl: string | null };

export function GameFeedbackCard({
  matchId,
  venueName,
  onDone,
  framed = true,
  initialStars = null,
  testID,
}: GameFeedbackCardProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { large } = useTextScale();
  const [showsName, setShowsName] = useState<boolean | null>(null);
  const [stars, setStars] = useState<number | null>(initialStars);
  const [comment, setComment] = useState('');
  const [phase, setPhase] = useState<Phase>({ kind: 'ask' });
  const busy = phase.kind === 'sending';

  useEffect(() => {
    let live = true;
    void fetchMyReviewShowsName().then((shows) => {
      if (live) setShowsName(shows);
    });
    return () => {
      live = false;
    };
  }, []);

  function failed(error: { message: string }, what: 'send' | 'dismiss') {
    const stale = STALE_GAME_FEEDBACK_ERRORS.has(error.message);
    setPhase({ kind: 'error', message: describeGameFeedbackError(error), retry: stale ? null : what });
  }

  async function send(agreedJustNow = false) {
    if ((busy && !agreedJustNow) || stars === null) return;
    setPhase({ kind: 'sending', what: 'send' });
    if (!comment.trim()) {
      const { googleReviewUrl, error } = await submitGameFeedback(matchId, stars, null);
      if (error) return failed(error, 'send');
      return answered(googleReviewUrl);
    }
    const { googleReviewUrl, error } = await sendFeedbackComment(matchId, stars, comment);
    if (!error) return answered(googleReviewUrl);
    if (error.code === 'guidelines_required' && !agreedJustNow) {
      // As before a first post: the guidelines, then the answer is sent.
      if (await requestGuidelines()) return send(true);
      return setPhase({ kind: 'ask' });
    }
    const stale = STALE_GAME_FEEDBACK_ERRORS.has(error.code);
    setPhase({ kind: 'error', message: error.message, retry: stale ? null : 'send' });
  }

  function answered(googleReviewUrl: string | null) {
    setPhase({ kind: 'thanks', googleReviewUrl });
    void maybeAskForStoreReview();
  }

  async function notNow() {
    if (busy) return;
    setPhase({ kind: 'sending', what: 'dismiss' });
    const { error } = await dismissGameFeedback(matchId);
    if (error) return failed(error, 'dismiss');
    onDone('dismissed');
  }

  const body =
    phase.kind === 'thanks' ? (
      <View style={styles.stack} testID={`${testID}-thanks`}>
        <Text variant="headline" accessibilityRole="header">
          {t('match.feedback.thanks')}
        </Text>
        <View style={[styles.actions, large && styles.actionsLarge]}>
          {phase.googleReviewUrl ? (
            <Button
              testID={`${testID}-google`}
              label={t('match.feedback.reviewOnGoogle')}
              variant="secondary"
              size="sm"
              onPress={() => void Linking.openURL(phase.googleReviewUrl as string).catch(() => {})}
            />
          ) : null}
          <Button testID={`${testID}-close`} label={t('ui.close')} variant="plain" size="sm" onPress={() => onDone('answered')} />
        </View>
      </View>
    ) : (
      <View style={styles.stack}>
        <View style={styles.titleRow}>
          {framed ? <TintCircle icon="star.fill" tone="night" /> : null}
          <Text variant="headline" accessibilityRole="header" style={styles.grow}>
            {framed ? t('match.feedback.question', { venue: venueName }) : venueName}
          </Text>
        </View>
        <StarCircles testID={`${testID}-stars`} value={stars} onChange={setStars} disabled={busy} />
        <TextField
          testID={`${testID}-comment`}
          label={t('match.feedback.comment')}
          variant="multiline"
          multiline
          value={comment}
          onChangeText={setComment}
          editable={!busy}
          helper={showsName === false ? t('venueReviews.feedback.withoutName') : t('venueReviews.feedback.withName')}
        />
        {phase.kind === 'error' ? (
          <Banner
            tone="danger"
            message={phase.message}
            action={
              phase.retry === 'send'
                ? { label: t('match.tryAgain'), onPress: () => void send() }
                : phase.retry === 'dismiss'
                  ? { label: t('match.tryAgain'), onPress: () => void notNow() }
                  : { label: t('ui.close'), onPress: () => onDone('gone') }
            }
          />
        ) : null}
        <View testID={`${testID}-actions`} style={[styles.actions, large && styles.actionsLarge]}>
          <Button
            testID={`${testID}-send`}
            label={t('match.feedback.send')}
            size="sm"
            onPress={() => void send()}
            disabled={stars === null || (phase.kind === 'sending' && phase.what === 'dismiss')}
            loading={phase.kind === 'sending' && phase.what === 'send'}
          />
          <Button
            testID={`${testID}-not-now`}
            label={t('match.feedback.notNow')}
            variant="plain"
            size="sm"
            onPress={() => void notNow()}
            disabled={phase.kind === 'sending' && phase.what === 'send'}
            loading={phase.kind === 'sending' && phase.what === 'dismiss'}
          />
        </View>
      </View>
    );

  return framed ? <Card testID={testID}>{body}</Card> : <View testID={testID}>{body}</View>;
}

const useStyles = makeStyles(() => ({
  stack: { gap: space.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  actionsLarge: { flexDirection: 'column', alignItems: 'flex-start' },
}));
