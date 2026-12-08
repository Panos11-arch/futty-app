import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RecentResultRows } from '@/components/home/recent-results';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonText } from '@/components/ui/skeleton';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { formatMatchDate } from '@/lib/match/format';
import { useRecentResults } from '@/lib/use-recent-results';
import { formatDate } from '@/lib/i18n/format';

// Everything Home/Activity's cards cap at 5 — this is the "full history"
// page they link out to, so it asks for a much higher ceiling instead.
const FULL_HISTORY_LIMIT = 200;

/** "Fri 20 Nov 2026", the Cyprus date. */
function formatResultDate(iso: string) {
  if (!iso) return '';
  const year = formatDate(new Date(iso), { year: 'numeric', timeZone: CYPRUS_TIME_ZONE });
  return `${formatMatchDate(iso)} ${year}`;
}

export default function MatchesScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const results = useRecentResults(FULL_HISTORY_LIMIT);

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {results.status === 'loading' ? (
          <Card testID="matches-skeleton">
            <SkeletonText lines={4} />
          </Card>
        ) : null}
        {results.status === 'error' ? (
          <Banner
            tone="danger"
            message={t('account.activity.matchesFailed')}
            action={{ label: t('account.activity.tryAgain'), onPress: results.reload }}
          />
        ) : null}
        {results.status === 'ready' && results.results.length === 0 ? (
          <EmptyState icon="sportscourt.fill" message={t('account.activity.noMatches')} />
        ) : null}
        {results.status === 'ready' && results.results.length > 0 ? (
          <RecentResultRows results={results.results} testIDPrefix="activity-result" formatDay={formatResultDate} />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl },
}));
