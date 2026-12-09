// The venue dashboard's setup screen for the food and drink menu (P6e).
import { MenuView } from '@/components/venue/menu-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueMenuScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueToday.dashboard.setup.food')}>{(venueId) => <MenuView venueId={venueId} />}</VenueScreen>;
}
