// The venue dashboard's setup screen for pitches, open or closed, and which combine (P6e).
import { PitchesView } from '@/components/venue/pitches-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenuePitchesScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueToday.dashboard.setup.pitches')}>{(venueId) => <PitchesView venueId={venueId} />}</VenueScreen>;
}
