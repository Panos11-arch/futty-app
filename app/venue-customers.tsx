// The venue dashboard's Customers list (P6d): app players and walk-in or phone contacts.
import { router } from 'expo-router';

import { CustomersView } from '@/components/venue/customers-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueCustomersScreen() {
  const { t } = useTranslation();
  return (
    <VenueScreen title={t('venueToday.dashboard.sections.customers')}>
      {(venueId) => (
        <CustomersView
          venueId={venueId}
          onOpen={(kind, id) => router.push({ pathname: '/venue-customer', params: { venueId, kind, id } })}
        />
      )}
    </VenueScreen>
  );
}
