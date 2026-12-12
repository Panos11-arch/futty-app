// After the game (S13B; docs/specs/match-record.md decision 1l, images
// 07–11; spec 15 section 0.6). Opened from Home's "Log the score", the match
// page, and the match_after_game, match_score_mismatch,
// match_result_confirmed and motm_vote_open pushes (lib/push-tap.tsx).
//
// A captain who can log the score gets Score → Goals → Assists → Review
// (with ?correct=1, a correction of the goals and assists for 24 hours after
// the result). Everyone else, and the captain once it is confirmed, gets the
// Man of the Match vote while it is open; with nothing left, one line and a
// button to the match. Logging opens at the end of the game (30 November):
// before then a captain reads "Log the score from 17:00" (the server's
// time). The server decides who may do what (get_match_log).
//
// N3 (spec 05 section 17, place 1): when a player finishes their part, the
// captain logging the score (any status) or a player voting, "How was the
// game?" opens as a sheet if the server says they're asked
// (get_game_feedback_status, with no time limit). The screen moves on (to
// the match, or reloads) once the sheet has closed.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GameFeedbackSheet } from '@/components/match/game-feedback-sheet';
import { LogScoreFlow } from '@/components/match/log-score/log-score-flow';
import { MatchMotm } from '@/components/match/match-motm';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { getGameFeedbackStatus } from '@/lib/match/game-feedback-api';
import { motmView } from '@/lib/match/page';
import { useMatchLog } from '@/lib/match/use-match-log';
import { useMatchPage, useMatchRoster } from '@/lib/match/use-match-page';
import { useAuth } from '@/lib/auth';
import { makeStyles } from '@/lib/theme';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';
import { useTranslation } from '@/lib/i18n';

export default function AfterGameScreen() {
  const { t } = useTranslation();
  const styles = useStyles();
  const { id, correct } = useLocalSearchParams<{ id: string; correct?: string }>();
  const matchId = Array.isArray(id) ? id[0] : id;
  const { user } = useAuth();
  const viewerId = user?.id ?? null;
  const log = useMatchLog(matchId);
  const logData = log.status === 'ready' ? log.log : null;
  const logging = logData !== null && (logData.canLog || (logData.canCorrect && correct === '1'));
  const page = useMatchPage(matchId);
  // Step A: asked for with the log, not after it; it is only shown once the
  // log says there is nothing to log (the vote below).
  const roster = useMatchRoster(matchId, true);

  const { reload } = log;
  const { reload: reloadPage } = page;
  const { reload: reloadRoster } = roster;
  const reloadAll = useCallback(() => {
    reload();
    reloadPage();
    reloadRoster();
  }, [reload, reloadPage, reloadRoster]);
  // Only after an error: a score being logged keeps its steps.
  useReloadOnReconnect(() => (log.status === 'error' ? reloadAll() : undefined), { failed: log.status === 'error' });

  const openMatch = useCallback(() => {
    if (matchId) router.replace({ pathname: '/match/[id]', params: { id: matchId } });
  }, [matchId]);

  // "How was the game?": asked once the player's part is done, then `then`.
  const [feedback, setFeedback] = useState<{ venueName: string; open: boolean; then: () => void } | null>(null);
  const askFeedbackThen = useCallback(
    async (then: () => void) => {
      if (!matchId) return then();
      const { status } = await getGameFeedbackStatus(matchId);
      if (status?.due && status.venue_name) setFeedback({ venueName: status.venue_name, open: true, then });
      else then();
    },
    [matchId]
  );
  const feedbackSheet =
    feedback && matchId ? (
      <GameFeedbackSheet
        matchId={matchId}
        venueName={feedback.venueName}
        visible={feedback.open}
        onClose={() => setFeedback((f) => (f ? { ...f, open: false } : f))}
        onDismissed={() => {
          const { then } = feedback;
          setFeedback(null);
          then();
        }}
      />
    ) : null;

  let content: React.ReactNode;
  if (log.status === 'loading') {
    content = (
      <View testID="after-game-skeleton" style={styles.padded}>
        <SkeletonBlock width="100%" height={space.xxl * 4} />
        <SkeletonText lines={2} />
      </View>
    );
  } else if (log.status === 'error') {
    content = (
      <View style={styles.padded}>
        <Banner tone="danger" message={t('match.page.loadError')} action={{ label: t('ui.tryAgain'), onPress: reloadAll }} />
      </View>
    );
  } else if (!logData) {
    content = (
      <View style={styles.padded}>
        <Card>
          <EmptyState icon="sportscourt.fill" message={t('match.page.notFound')} />
        </Card>
      </View>
    );
  } else if (logging) {
    return (
      <SafeAreaView style={styles.flex} edges={[]}>
        <Stack.Screen options={{ title: t('match.afterGame.title') }} />
        <LogScoreFlow
          key={`${logData.tries}|${logData.myEntry?.a}|${logData.myEntry?.b}|${logData.status}`}
          log={logData}
          onLogged={(status) =>
            void askFeedbackThen(status === 'confirmed' || status === 'corrected' ? openMatch : reload)
          }
          onExit={() => (router.canGoBack() ? router.back() : openMatch())}
          onOpenMatch={openMatch}
          onStale={reload}
        />
        {feedbackSheet}
      </SafeAreaView>
    );
  } else {
    const pageData = page.status === 'ready' ? page.page : null;
    const rosterReady = roster.status === 'ready' ? roster.roster : null;
    const vote = pageData && rosterReady ? motmView(pageData, rosterReady, viewerId, Date.now()) : null;
    if (page.status === 'loading' || roster.status === 'loading') {
      content = (
        <View testID="after-game-skeleton" style={styles.padded}>
          <SkeletonText lines={3} />
        </View>
      );
    } else if (pageData && vote?.kind === 'vote') {
      content = (
        <View style={styles.padded} testID="post-match-step-motm">
          <Text variant="display" accessibilityRole="header">
            {t('match.afterGame.motmHeading')}
          </Text>
          <Card>
            <MatchMotm
              page={pageData}
              roster={roster}
              onRetryRoster={reloadRoster}
              viewerId={viewerId}
              onVoted={() => void askFeedbackThen(openMatch)}
            />
          </Card>
        </View>
      );
    } else {
      content = (
        <View style={styles.padded}>
          <Card>
            <View style={styles.stack} testID="post-match-nothing">
              <EmptyState
                icon="sportscourt.fill"
                message={
                  logData.logOpensLocal
                    ? t('match.page.logFrom', { time: logData.logOpensLocal })
                    : t('match.afterGame.nothingToAdd')
                }
              />
              <View style={styles.centred}>
                <Button label={t('match.openMatch')} onPress={openMatch} testID="post-match-open-match" />
              </View>
            </View>
          </Card>
        </View>
      );
    }
  }

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      <Stack.Screen options={{ title: t('match.afterGame.title') }} />
      <ScrollView contentContainerStyle={styles.scroll}>{content}</ScrollView>
      {feedbackSheet}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: { flex: 1, backgroundColor: colors.canvas },
  padded: { padding: space.lg, gap: space.md },
  stack: { gap: space.md },
  centred: { alignItems: 'center' },
  // R4c: the last card clears the home indicator and any floating bar.
  scroll: { paddingBottom: space.xxl * 2 },
}));
