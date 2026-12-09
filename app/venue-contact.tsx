// The venue dashboard's setup screen for the venue's phone and website (S5).
import { ContactView } from '@/components/venue/contact-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueContactScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueToday.dashboard.setup.contact')}>{(venueId) => <ContactView venueId={venueId} />}</VenueScreen>;
}
