// The venue dashboard's setup screen for days closed to new bookings (P6e).
import { ClosuresView } from '@/components/venue/closures-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueClosuresScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueToday.dashboard.setup.closures')}>{(venueId) => <ClosuresView venueId={venueId} />}</VenueScreen>;
}
