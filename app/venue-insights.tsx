// N1: the venue's Insights, opened from the dashboard's Insights card.
import { InsightsView } from '@/components/venue/insights-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueInsightsScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueMoney.insights.title')}>{(venueId) => <InsightsView venueId={venueId} />}</VenueScreen>;
}
