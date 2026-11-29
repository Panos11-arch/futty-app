// S7b: a post that shares a match result shows the score as S7's result card
// does, opens the match, and Share makes S7's story card (Instagram Stories).
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { ResultShare } from '@/components/community/result-share';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import type { MatchPage } from '@/lib/match/page';
import { getMatchPage } from '@/lib/match/page-api';
import { makeStyles } from '@/lib/theme';

export function SharedResult({ matchId, testID }: { matchId: string; testID: string }) {
  const styles = useStyles();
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
  const [a, b] = page.sides;
  if (!a || !b) return null;
  const score = page.forfeit ? 'Forfeit' : `${a.score ?? 0} : ${b.score ?? 0}`;
  const label = page.forfeit
    ? `${page.forfeit.side === 'a' ? b.label : a.label} won by forfeit`
    : `${a.label} ${a.score ?? 0}, ${b.label} ${b.score ?? 0}`;

  return (
    <View style={styles.wrap}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => router.push({ pathname: '/match/[id]', params: { id: matchId } })}
        style={({ pressed }) => [styles.panel, pressed && styles.pressed]}>
        <Text variant="headline" tone="onNight" numberOfLines={2} style={styles.side}>
          {a.label}
        </Text>
        <Text variant="number" tone="onNight" tabular>
          {score}
        </Text>
        <Text variant="headline" tone="onNight" numberOfLines={2} style={[styles.side, styles.right]}>
          {b.label}
        </Text>
      </Pressable>
      {page.forfeit ? null : <ResultShare matchId={matchId} />}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { gap: space.sm },
  panel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    minHeight: MIN_TOUCH,
    borderRadius: radius.control,
    backgroundColor: colors.night,
  },
  side: { flex: 1 },
  right: { textAlign: 'right' },
  pressed: { opacity: 0.8 },
}));
