// The venue dashboard's Money screen (P6d): revenue by source and the CSV export.
import { MoneyView } from '@/components/venue/money-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueMoneyScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueToday.dashboard.sections.money')}>{(venueId) => <MoneyView venueId={venueId} />}</VenueScreen>;
}
