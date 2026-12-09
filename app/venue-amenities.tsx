// The venue dashboard's setup screen for the venue's amenities (P6e).
import { AmenitiesView } from '@/components/venue/amenities-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueAmenitiesScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueToday.dashboard.setup.amenities')}>{(venueId) => <AmenitiesView venueId={venueId} />}</VenueScreen>;
}
