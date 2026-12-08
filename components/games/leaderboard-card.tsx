// G5: "Today's leaderboard" on the Futty Games hub (image 21): all of today's
// games added up, for the scope you pick (Friends first), the top three and
// you. See all opens the full leaderboard on the same scope.
import { router } from 'expo-router';
import { useCallback, useImperativeHandle, useState, type Ref } from 'react';
import { View } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { type LeaderboardScope, leaderboardHref, topWithMe } from '@/lib/games-leaderboard';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { useGamesLeaderboard, useLeaderboardScopes } from '@/lib/use-games-leaderboard';

import { LeaderboardRowView } from './leaderboard-row';
import { ScopePicker } from './scope-sheet';


export type LeaderboardCardHandle = { reload: () => void };

export function LeaderboardCard({ ref }: { ref?: Ref<LeaderboardCardHandle> }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const options = useLeaderboardScopes();
  const [scope, setScope] = useState<LeaderboardScope>({ kind: 'friends' });
  const board = useGamesLeaderboard(null, 'day', scope);
  // S22: a player opens the screen's profile sheet.
  const openPlayer = useOpenPlayer();
  const { reload } = board;

  // The hub reloads it on pull to refresh and when you come back from a game.
  useImperativeHandle(ref, () => ({ reload }), [reload]);

  const openAll = useCallback(() => router.push(leaderboardHref({ period: 'day', scope })), [scope]);
  const rows = board.status === 'ready' ? topWithMe(board.board.rows) : [];

  return (
    <Card testID="games-leaderboard-card">
      <View style={styles.body}>
        <View style={styles.head}>
          <Text variant="headline" accessibilityRole="header" style={styles.title}>
            {t('games.leaderboard.todays')}
          </Text>
          <ScopePicker
            options={options ?? [{ kind: 'friends' }, { kind: 'futty' }]}
            value={scope}
            onChange={setScope}
            scopeTestID="games-leaderboard-scope"
          />
        </View>
        {board.status === 'loading' ? (
          <View style={styles.rows} testID="games-leaderboard-skeleton">
            <SkeletonBlock width="100%" height={space.xl} />
            <SkeletonBlock width="100%" height={space.xl} />
            <SkeletonBlock width="100%" height={space.xl} />
          </View>
        ) : board.status === 'error' ? (
          <Banner tone="danger" message={board.message} action={{ label: t('games.tryAgain'), onPress: board.retry }} />
        ) : rows.length === 0 ? (
          <Text variant="callout" tone="inkMuted" testID="games-leaderboard-empty">
            {t('games.leaderboard.noScores')}
          </Text>
        ) : (
          <View style={styles.rows}>
            {rows.map((row) => (
              <LeaderboardRowView
                key={row.profileId}
                row={row}
                onOpen={openPlayer}
                onCard
                testID="games-leaderboard-row"
              />
            ))}
          </View>
        )}
        <View style={styles.all}>
          <Button label={t('games.leaderboard.seeAll')} variant="secondary" size="sm" onPress={openAll} testID="games-leaderboard-all" />
        </View>
      </View>
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  body: { gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  title: { flex: 1 },
  all: { alignItems: 'flex-end' },
  rows: { gap: space.xs },
}));
