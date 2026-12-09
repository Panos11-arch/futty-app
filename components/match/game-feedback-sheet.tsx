// "How was the game?" at the end of the after-game steps (N3, spec 05
// section 17, place 1): it opens as soon as a player finishes their part
// (the captain logs the score, a player votes for man of the match), if the
// server says they're asked (get_game_feedback_status, no time limit).
// Closing it without answering asks again later (Home's card); only an
// answer or "Not now" ends it. Home's card opens it too, with the stars the
// player chose there, for the comment and Send: the sheet rises above the
// keyboard, Home's list doesn't.
import { GameFeedbackCard } from '@/components/match/game-feedback-card';
import { Sheet } from '@/components/ui/sheet';
import { useTranslation } from '@/lib/i18n';

export function GameFeedbackSheet({
  matchId,
  venueName,
  initialStars = null,
  visible,
  onClose,
  onDismissed,
}: {
  matchId: string;
  venueName: string;
  initialStars?: number | null;
  visible: boolean;
  onClose: () => void;
  /** Once the sheet has left the screen: the after-game screen moves on from here. */
  onDismissed: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} onDismissed={onDismissed} title={t('match.feedback.title')}>
      <GameFeedbackCard
        matchId={matchId}
        venueName={venueName}
        framed={false}
        initialStars={initialStars}
        onDone={onClose}
        testID="game-feedback-sheet"
      />
    </Sheet>
  );
}
