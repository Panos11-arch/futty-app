// The venue dashboard's Orders screen (P3b; spec 13 "In-app orders from the
// venue's menu"): today's food and drink orders, opened from the dashboard
// with the venue's id.
import { OrdersView } from '@/components/venue/orders-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueOrdersScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueOrders.staff.row')}>{(venueId) => <OrdersView venueId={venueId} />}</VenueScreen>;
}
