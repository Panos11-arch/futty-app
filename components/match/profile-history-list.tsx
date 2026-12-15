// Bug hunt 15 Dec, bug 10: Profile "Recent games" > "All games". Every past
// game of the player, newest first, in the profile's own rows (GameRow:
// result, score, venue and day, goals and assists, rating), one page at a
// time from my_profile_history. Shown by /previous-games with view=all.
import { Stack } from 'expo-router';
import { ActivityIndicator, FlatList } from 'react-native';

import { GameRow } from '@/components/match/profile-recent-games';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonText } from '@/components/ui/skeleton';
import { space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';
import { useMyProfileHistory } from '@/lib/match/use-profile-summary';
import { makeStyles, useTheme } from '@/lib/theme';

export function ProfileHistoryList() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { user } = useAuth();
  const history = useMyProfileHistory(user?.id ?? null);

  return (
    <>
      <Stack.Screen options={{ title: t('stats.profile.recent.allGames') }} />
      <FlatList
        testID="profile-history-list"
        data={history.status === 'ready' ? history.games : []}
        keyExtractor={(g) => g.match_id}
        renderItem={({ item }) => <GameRow game={item} />}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          history.status === 'loading' ? (
            <Card testID="profile-history-skeleton">
              <SkeletonText lines={4} />
            </Card>
          ) : history.status === 'error' ? (
            <Banner
              tone="danger"
              message={t('account.activity.matchesFailed')}
              action={{ label: t('ui.tryAgain'), onPress: history.reload }}
            />
          ) : null
        }
        ListEmptyComponent={
          history.status === 'ready' ? (
            <EmptyState icon="sportscourt.fill" message={t('account.activity.noMatches')} />
          ) : null
        }
        ListFooterComponent={
          history.loadingMore ? (
            <ActivityIndicator color={colors.inkMuted} accessibilityLabel={t('community.loadingMore')} />
          ) : null
        }
        onEndReached={history.loadMore}
        onEndReachedThreshold={0.5}
      />
    </>
  );
}

const useStyles = makeStyles(() => ({
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl * 3 },
}));
