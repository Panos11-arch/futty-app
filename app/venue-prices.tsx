// The venue dashboard's setup screen for each format's one price an hour, the same on every day and at every hour (P6e).
import { PricesView } from '@/components/venue/prices-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenuePricesScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueToday.dashboard.setup.prices')}>{(venueId) => <PricesView venueId={venueId} />}</VenueScreen>;
}
