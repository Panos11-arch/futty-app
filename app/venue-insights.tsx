// N1: the venue's Insights, opened from the dashboard's Insights card.
import { InsightsView } from '@/components/venue/insights-view';
import { VenueScreen } from '@/components/venue/venue-screen';

export default function VenueInsightsScreen() {
  return <VenueScreen title="Insights">{(venueId) => <InsightsView venueId={venueId} />}</VenueScreen>;
}
