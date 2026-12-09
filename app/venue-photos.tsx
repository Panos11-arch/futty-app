// The venue dashboard's setup screen for the venue's photos (P6e).
import { PhotosView } from '@/components/venue/photos-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenuePhotosScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueToday.dashboard.setup.photos')}>{(venueId) => <PhotosView venueId={venueId} />}</VenueScreen>;
}
