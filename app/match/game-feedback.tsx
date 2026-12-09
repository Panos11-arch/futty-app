// "How was the game?" for one game (N3, spec 05 section 17, place 2): the
// game_feedback notification, sent for a game with nothing to log, opens
// it (lib/push-tap.tsx). The server says whether the player is still asked
// (get_game_feedback_status, with no time limit: only Home's card stops
// after the rule's hours). After an answer or Not now, the match opens.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GameFeedbackCard } from '@/components/match/game-feedback-card';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { space } from '@/constants/futty-theme';
import { useKeyboardHeight } from '@/lib/keyboard';
import { useGameFeedbackStatus } from '@/lib/match/use-match-log';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

export default function GameFeedbackScreen() {
  const { t } = useTranslation();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const matchId = Array.isArray(id) ? id[0] : id;
  const state = useGameFeedbackStatus(matchId);
  // The comment field stays above the keyboard (lib/keyboard.ts).
  const keyboard = useKeyboardHeight();

  const openMatch = useCallback(() => {
    if (matchId) router.replace({ pathname: '/match/[id]', params: { id: matchId } });
  }, [matchId]);

  let content: React.ReactNode;
  if (state.status === 'loading') {
    content = (
      <View testID="game-feedback-skeleton" style={styles.stack}>
        <SkeletonBlock width="100%" height={space.xxl * 3} />
        <SkeletonText lines={2} />
      </View>
    );
  } else if (state.status === 'error') {
    content = (
      <Banner tone="danger" message={t('match.feedback.loadError')} action={{ label: t('match.tryAgain'), onPress: state.reload }} />
    );
  } else if (!state.feedback) {
    content = (
      <Card>
        <EmptyState icon="sportscourt.fill" message={t('match.feedback.notFound')} />
      </Card>
    );
  } else if (!state.feedback.due || !state.feedback.venue_name || !matchId) {
    content = (
      <Card>
        <View style={styles.stack}>
          <EmptyState icon="sportscourt.fill" message={t('match.feedback.nothingToRate')} />
          <View style={styles.centred}>
            <Button label={t('match.openMatch')} onPress={openMatch} testID="game-feedback-open-match" />
          </View>
        </View>
      </Card>
    );
  } else {
    content = (
      <Card>
        <GameFeedbackCard
          matchId={matchId}
          venueName={state.feedback.venue_name}
          framed={false}
          onDone={openMatch}
          testID="game-feedback"
        />
      </Card>
    );
  }

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      <Stack.Screen options={{ title: t('match.feedback.title') }} />
      <ScrollView
        contentContainerStyle={[styles.scroll, keyboard > 0 && { paddingBottom: keyboard + space.xxl }]}
        keyboardShouldPersistTaps="handled">
        {content}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: { flex: 1, backgroundColor: colors.canvas },
  scroll: { padding: space.lg, gap: space.md, paddingBottom: space.xxl * 2 },
  stack: { gap: space.md },
  centred: { alignItems: 'center' },
}));
