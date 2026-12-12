// Leaderboards (A7, docs/specs/match-record.md decision 1g.1): per venue and
// per city, this calendar year in Cyprus time, for top scorers, most men of
// the match and best win rate. Only players with the minimum appearances
// (from the server) are listed; ranks come from the server.
// R4c (Futty Redesign 2): the scope chips are pills that report selected;
// the rows are pill rows and the viewer's own row is highlighted.
import { Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProfileSheetHost } from '@/components/friends/profile-sheet';
import { LeaderboardList } from '@/components/match/leaderboard-list';
import { Banner } from '@/components/ui/banner';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { cyprusYear, defaultScope, type LeaderboardBoard, type LeaderboardScope } from '@/lib/match/stats-api';
import { useAuth } from '@/lib/auth';
import { useLeaderboard, useLeaderboardScopes } from '@/lib/match/use-stats';
import { useProfile } from '@/lib/use-profile';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';

/** The boards, built when the screen renders, in the language shown then. The
 *  segment is a tab, not a narrow column, so Man of the match reads in full
 *  («Αστέρι του αγώνα»), as long as the English (my call). */
const boards = (t: (key: string) => string): { value: LeaderboardBoard; label: string }[] => [
  { value: 'goals', label: t('stats.rankings.leaderboards.boards.goals') },
  { value: 'motm', label: t('stats.rankings.leaderboards.boards.motm') },
  { value: 'win_rate', label: t('stats.rankings.leaderboards.boards.winRate') },
];

const scopeId = (option: LeaderboardScope) => `${option.scope}|${option.scope_key}`;

export default function LeaderboardsScreen() {
  return (
    <ProfileSheetHost>
      <LeaderboardsScreenContent />
    </ProfileSheetHost>
  );
}

/** S22: the screen inside its profile sheet host. */
function LeaderboardsScreenContent() {
  const styles = useStyles();
  const { t } = useTranslation();
  const year = cyprusYear();
  const profile = useProfile();
  const viewerId = useAuth().user?.id ?? null;
  const scopes = useLeaderboardScopes(year);
  const [picked, setPicked] = useState<string | null>(null);
  const [board, setBoard] = useState<LeaderboardBoard>('goals');

  const list = scopes.status === 'ready' ? scopes.scopes : [];
  const city = profile.status === 'ready' ? profile.profile.city : null;
  const scope = list.find((option) => scopeId(option) === picked) ?? defaultScope(list, city);
  const rows = useLeaderboard(scope, year, board);
  useReloadOnReconnect(
    () => {
      void scopes.reload();
      void rows.reload();
    },
    { failed: scopes.status === 'error' || rows.status === 'error' },
  );
  const min = scopes.status === 'ready' ? scopes.min : null;

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ title: t('stats.rankings.leaderboards.title') }} />
      <ScrollView contentContainerStyle={styles.content}>
        {scopes.status === 'loading' ? (
          <View testID="leaderboards-skeleton">
            <SkeletonText lines={3} />
          </View>
        ) : null}
        {scopes.status === 'error' ? (
          <Banner
            tone="danger"
            message={t('stats.rankings.leaderboards.loadFailed')}
            action={{ label: t('ui.tryAgain'), onPress: scopes.reload }}
          />
        ) : null}
        {scopes.status === 'ready' && list.length === 0 ? (
          <EmptyState
            icon="trophy.fill"
            message={min ? tCount('stats.rankings.leaderboards.startsAt', min) : t('stats.rankings.leaderboards.none')}
          />
        ) : null}
        {scope ? (
          <>
            <View style={styles.chips}>
              {list.map((option) => (
                <Chip
                  key={scopeId(option)}
                  label={option.scope_name ?? (option.scope === 'city' ? t('stats.rankings.leaderboards.city') : t('stats.rankings.leaderboards.venue'))}
                  selected={scopeId(option) === scopeId(scope)}
                  onPress={() => setPicked(scopeId(option))}
                  testID={`leaderboard-scope-${scopeId(option)}`}
                />
              ))}
            </View>
            <SegmentedControl
              options={boards(t)}
              value={board}
              onChange={setBoard}
              accessibilityLabel={t('stats.rankings.leaderboards.boardsLabel')}
            />
            <Text variant="caption" tone="inkMuted">
              {min && min > 1
                ? t('stats.rankings.leaderboards.captionMin', { year, min })
                : t('stats.rankings.leaderboards.captionAll', { year })}
            </Text>
            <LeaderboardList
              state={rows.status === 'ready' ? { status: 'ready', rows: rows.rows } : rows}
              board={board}
              minAppearances={min}
              onRetry={rows.reload}
              viewerId={viewerId}
            />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  // The last row clears the home indicator and any floating bar.
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
