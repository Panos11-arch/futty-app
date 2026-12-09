// The venue dashboard's Debts list (P6d): what players owe the venue, and Mark settled.
// S22 (b): a debtor opens the venue's customer screen.
import { router } from 'expo-router';

import { DebtsView } from '@/components/venue/debts-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueDebtsScreen() {
  const { t } = useTranslation();
  return (
    <VenueScreen title={t('venueToday.dashboard.sections.debts')}>
      {(venueId) => (
        <DebtsView
          venueId={venueId}
          onOpen={(kind, id) => router.push({ pathname: '/venue-customer', params: { venueId, kind, id } })}
        />
      )}
    </VenueScreen>
  );
}
