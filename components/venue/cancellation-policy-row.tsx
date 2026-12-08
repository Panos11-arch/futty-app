// P1b: the dashboard's "Cancellation policy" row (spec 13 "Venue cancellation
// policy"): the venue's own cutoff from the server, read again each time the
// dashboard comes back into view (after a save on the policy screen), one
// tap to change it.
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { ListRow } from '@/components/ui';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { fetchVenueCancellationTerms } from '@/lib/venue-cancellation';

export function CancellationPolicyRow({ venueId, onOpen }: { venueId: string; onOpen: () => void }) {
  const { t } = useTranslation();
  const [hours, setHours] = useState<number | null>(null);
  const call = useRef(0);
  useFocusEffect(
    useCallback(() => {
      const id = ++call.current;
      void fetchVenueCancellationTerms(venueId).then((loaded) => {
        if (id === call.current) setHours('data' in loaded ? loaded.data.refund_cutoff_hours : null);
      });
    }, [venueId]),
  );
  return (
    <ListRow
      variant="pill"
      testID="cancellation-policy-row"
      title={t('cancel.venue.row')}
      subtitle={hours !== null ? t('cancel.venue.rowSubtitle', { hours: tCount('cancel.hours', hours) }) : undefined}
      leading={{ icon: 'clock.fill' }}
      chevron
      onPress={onOpen}
    />
  );
}
