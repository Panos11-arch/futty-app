// P3b: the dashboard's "Orders" row (spec 13 "In-app orders from the venue's
// menu"): today's food and drink orders (the Cyprus day), with how many are
// new (paid and not yet marked done, venue_orders_for_day's new_count), read
// again each time the dashboard comes back into view.
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { ListRow, StatusPill } from '@/components/ui';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { fetchOrdersForDay } from '@/lib/venue-orders';
import { cyprusToday } from '@/lib/venue-today';

export function OrdersRow({ venueId, onOpen }: { venueId: string; onOpen: () => void }) {
  const { t } = useTranslation();
  const [newCount, setNewCount] = useState(0);
  const call = useRef(0);
  useFocusEffect(
    useCallback(() => {
      const id = ++call.current;
      void fetchOrdersForDay(venueId, cyprusToday()).then(({ data }) => {
        if (id === call.current) setNewCount(data?.new_count ?? 0);
      });
    }, [venueId]),
  );
  return (
    <ListRow
      variant="pill"
      testID="orders-row"
      title={t('venueOrders.staff.row')}
      subtitle={t('venueOrders.staff.rowSubtitle')}
      leading={{ icon: 'cup.and.saucer.fill' }}
      trailing={
        newCount > 0 ? (
          <StatusPill testID="orders-row-new" tone="positive" size="sm" label={tCount('venueOrders.staff.newCount', newCount)} />
        ) : undefined
      }
      chevron
      onPress={onOpen}
    />
  );
}
