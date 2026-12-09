// The venue dashboard's Credits list (P6d): players' credit at the venue, with expiry.
// S22 (b): a player opens the venue's customer screen.
import { router } from 'expo-router';

import { CreditsView } from '@/components/venue/credits-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';

export default function VenueCreditsScreen() {
  const { t } = useTranslation();
  return (
    <VenueScreen title={t('venueToday.dashboard.sections.credits')}>
      {(venueId) => (
        <CreditsView
          venueId={venueId}
          onOpen={(kind, id) => router.push({ pathname: '/venue-customer', params: { venueId, kind, id } })}
        />
      )}
    </VenueScreen>
  );
}
