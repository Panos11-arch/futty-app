import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MenuRow, MenuSection } from '@/components/menu-row';
import { RecentResultRows } from '@/components/home/recent-results';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { useRecentResults } from '@/lib/use-recent-results';

export default function ActivityScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const recentResults = useRecentResults();

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.section}>
          <SectionHeader title={t('home.recent.title')} />
          {recentResults.status === 'loading' ? (
            <Card testID="results-skeleton">
              <SkeletonText lines={3} />
            </Card>
          ) : null}
          {recentResults.status === 'error' ? (
            <Banner
              tone="danger"
              message={t('account.activity.resultsFailed')}
              action={{ label: t('account.activity.tryAgain'), onPress: recentResults.reload }}
            />
          ) : null}
          {recentResults.status === 'ready' && recentResults.results.length === 0 ? (
            <EmptyState icon="sportscourt.fill" message={t('account.activity.noResults')} />
          ) : null}
          {recentResults.status === 'ready' && recentResults.results.length > 0 ? (
            <RecentResultRows results={recentResults.results} testIDPrefix="activity-result" />
          ) : null}
        </View>

        <MenuSection>
          <MenuRow
            testID="activity-matches"
            tone="night"
            icon="calendar"
            label={t('account.activity.matches')}
            onPress={() => router.push('/account/activity/matches')}
          />
          <MenuRow
            testID="activity-teams"
            tone="night"
            icon="shield.fill"
            label={t('account.activity.teams')}
            onPress={() => router.push('/account/activity/teams')}
          />
        </MenuSection>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.xl, padding: space.lg, paddingBottom: space.xxl },
  section: { gap: space.sm },
}));
