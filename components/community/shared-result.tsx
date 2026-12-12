// S7b: a post that shares a match result shows the score as S7's result card
// does, opens the match, and Share makes S7's story card (Instagram Stories).
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { ResultShare } from '@/components/community/result-share';
import { ScorePanel } from '@/components/community/score-panel';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { space } from '@/constants/futty-theme';
import { winnerSide } from '@/lib/community-feed';
import type { MatchPage } from '@/lib/match/page';
import { getMatchPage } from '@/lib/match/page-api';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { sideName } from '@/lib/match/side-name';

export function SharedResult({ matchId, testID }: { matchId: string; testID: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [page, setPage] = useState<MatchPage | null | 'loading'>('loading');

  useEffect(() => {
    let live = true;
    getMatchPage(matchId)
      .then(({ page: loaded }) => live && setPage(loaded))
      .catch(() => live && setPage(null));
    return () => {
      live = false;
    };
  }, [matchId]);

  if (page === 'loading') return <SkeletonBlock width="100%" height={MIN_TOUCH * 2} rounded="control" />;
  // The match can't be shown (gone, or not visible): the post's own text stays.
  if (!page) return null;
  const [storedA, storedB] = page.sides;
  if (!storedA || !storedB) return null;
  // Bug hunt 12 Dec (bug 18): a pickup's stored "Bibs" / "Non-bibs" in the app's language.
  const a = { ...storedA, label: sideName(storedA.label) };
  const b = { ...storedB, label: sideName(storedB.label) };
  const score = page.forfeit ? t('community.feed.forfeit') : `${a.score ?? 0} : ${b.score ?? 0}`;
  const label = page.forfeit
    ? t('community.feed.wonByForfeit', { name: page.forfeit.side === 'a' ? b.label : a.label })
    : `${a.label} ${a.score ?? 0}, ${b.label} ${b.score ?? 0}`;

  const winner = winnerSide({
    side_a_score: a.score ?? 0,
    side_b_score: b.score ?? 0,
    forfeit_side: page.forfeit?.side ?? null,
  });

  return (
    <View style={styles.wrap}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => router.push({ pathname: '/match/[id]', params: { id: matchId } })}
        style={({ pressed }) => pressed && styles.pressed}>
        <ScorePanel
          a={{ label: a.label, winner: winner === 'a' }}
          b={{ label: b.label, winner: winner === 'b' }}
          score={score}
        />
      </Pressable>
      {page.forfeit ? null : <ResultShare matchId={matchId} />}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { gap: space.sm },
  pressed: { opacity: 0.8 },
}));
