// P1b: the venue's cancellation policy, opened from the dashboard's
// "Cancellation policy" row (spec 13 "Venue cancellation policy", decided by
// Panos, 7 December). Wires cancellation_terms and set_venue_refund_cutoff to
// VenueCancellationView; the server checks staff on both.
import { useCallback, useEffect, useState } from 'react';

import { VenueCancellationView, type VenueCancellationViewProps } from '@/components/venue/venue-cancellation-view';
import { VenueScreen } from '@/components/venue/venue-screen';
import { useTranslation } from '@/lib/i18n';
import { fetchVenueCancellationTerms, saveVenueCutoff } from '@/lib/venue-cancellation';

export default function VenueCancellationScreen() {
  const { t } = useTranslation();
  return <VenueScreen title={t('cancel.venue.row')}>{(venueId) => <VenueCancellation venueId={venueId} />}</VenueScreen>;
}

function VenueCancellation({ venueId }: { venueId: string }) {
  const [state, setState] = useState<VenueCancellationViewProps['state']>({ status: 'loading' });
  const load = useCallback(() => {
    setState({ status: 'loading' });
    void fetchVenueCancellationTerms(venueId).then(setState);
  }, [venueId]);
  useEffect(load, [load]);
  return <VenueCancellationView state={state} onRetry={load} onSave={(hours) => saveVenueCutoff(venueId, hours)} />;
}
