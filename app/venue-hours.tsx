// The venue dashboard's setup screen for opening hours, one row a day (P6e).
import { HoursView } from '@/components/venue/hours-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueHoursScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueToday.dashboard.setup.hours')}>{(venueId) => <HoursView venueId={venueId} />}</VenueScreen>;
}
