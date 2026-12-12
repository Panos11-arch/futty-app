// Home's "How was the game at <venue>?" (N3, spec 05 section 17, place 3):
// a card for each game the player is asked about that ended less than the
// rule's hours ago (get_my_game_feedback_due), until they answer or tap
// "Not now". Choosing stars opens the sheet with those stars chosen, for the
// optional comment and Send: the sheet rises above the keyboard, Home's list
// doesn't. Hidden while loading and when there's nothing to ask.
import { useState } from 'react';
import { View } from 'react-native';

import { InlineError } from '@/components/home/inline-error';
import { useReloadOn, useReloadOnRefocus } from '@/components/home/refresh';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';
import { TintCircle } from '@/components/home/tint-circle';
import { GameFeedbackSheet } from '@/components/match/game-feedback-sheet';
import { StarCircles } from '@/components/match/star-circles';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { dismissGameFeedback, type GameFeedbackDue } from '@/lib/match/game-feedback-api';
import { describeGameFeedbackError, STALE_GAME_FEEDBACK_ERRORS } from '@/lib/match/game-feedback-errors';
import { useMyGameFeedbackDue } from '@/lib/match/use-match-log';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

type Open = { matchId: string; venueName: string; stars: number; visible: boolean };

export function GameFeedbackSection({ refreshSignal }: { refreshSignal: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const due = useMyGameFeedbackDue();
  const [open, setOpen] = useState<Open | null>(null);
  useReloadOn(refreshSignal, due.reload);
  useReloadOnRefocus(due.reload);
  useReloadOnReconnect(due.reload, { failed: due.status === 'error' });

  if (due.status === 'loading') return null;
  if (due.status === 'error') {
    return (
      <View testID="home-game-feedback-section" style={styles.section}>
        <InlineError message={t('home.feedback.loadError')} onRetry={due.reload} />
      </View>
    );
  }
  if (due.due.length === 0 && !open) return null;

  return (
    <View testID="home-game-feedback-section" style={styles.section}>
      {due.due.map((game) => (
        <GameFeedbackPrompt
          key={game.match_id}
          game={game}
          onStars={(stars) => setOpen({ matchId: game.match_id, venueName: game.venue_name, stars, visible: true })}
          onGone={due.reload}
        />
      ))}
      {open ? (
        <GameFeedbackSheet
          matchId={open.matchId}
          venueName={open.venueName}
          initialStars={open.stars}
          visible={open.visible}
          onClose={() => setOpen((o) => (o ? { ...o, visible: false } : o))}
          onDismissed={() => {
            setOpen(null);
            void due.reload();
          }}
        />
      ) : null}
    </View>
  );
}

function GameFeedbackPrompt({
  game,
  onStars,
  onGone,
}: {
  game: GameFeedbackDue;
  onStars: (stars: number) => void;
  onGone: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const testID = `home-game-feedback-${game.match_id}`;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; retry: boolean } | null>(null);

  async function notNow() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error: failed } = await dismissGameFeedback(game.match_id);
    setBusy(false);
    if (!failed) return onGone();
    setError({ message: describeGameFeedbackError(failed), retry: !STALE_GAME_FEEDBACK_ERRORS.has(failed.message) });
  }

  return (
    <Card testID={testID}>
      <View style={styles.stack}>
        <View style={styles.titleRow}>
          <TintCircle icon="star.fill" tone="night" />
          <Text variant="headline" accessibilityRole="header" style={styles.grow}>
            {t('home.feedback.question', { venue: game.venue_name })}
          </Text>
        </View>
        <StarCircles testID={`${testID}-stars`} value={null} onChange={onStars} disabled={busy} />
        {error ? (
          <Banner
            tone="danger"
            message={error.message}
            action={error.retry ? { label: t('ui.tryAgain'), onPress: () => void notNow() } : { label: t('ui.close'), onPress: onGone }}
          />
        ) : null}
        <View>
          <Button testID={`${testID}-not-now`} label={t('home.feedback.notNow')} variant="plain" size="sm" loading={busy} onPress={() => void notNow()} />
        </View>
      </View>
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  section: { gap: space.md },
  stack: { gap: space.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
}));
