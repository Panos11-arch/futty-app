// The venue dashboard's Bookings list (P6d): source and status filters and a date range.
import { BookingsListView } from '@/components/venue/bookings-list-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueBookingsScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('venueToday.dashboard.sections.bookings')}>{(venueId) => <BookingsListView venueId={venueId} />}</VenueScreen>;
}
