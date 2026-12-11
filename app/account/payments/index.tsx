// R6: Payments (Futty Redesign 2, 16 Payments; spec 13 "Seeing your money
// (Payments)"): the total credit and the credit at each venue, the owed
// banner, and one activity list of every money movement. The server gives
// every amount (my_payments_overview, my_payment_activity, my_owed). R7b:
// Add credit shows only while the server has it on (credit_purchase_options).
import { router, Stack } from 'expo-router';
import { useState } from 'react';

import { PaymentsView } from '@/components/booking/payments-view';
import { useCreditOptions } from '@/lib/credit-purchase';
import { useTranslation } from '@/lib/i18n';
import { useActivity, usePaymentsOverview, type ActivityFilter } from '@/lib/payments-activity';
import { useTheme } from '@/lib/theme';
import { useSharesInFlight } from '@/lib/payment-in-flight';
import { splitInFlight, useOwed, useReloadOnReturn } from '@/lib/use-owed';

export default function PaymentsScreen() {
  const { colors, type } = useTheme();
  const { t } = useTranslation();
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const overview = usePaymentsOverview();
  const owed = useOwed();
  // A share Stripe already has (its webhook on its way) is never offered as
  // owed here; "Pay what I owe" shows it being confirmed (lib/payment-in-flight).
  const sharesInFlight = useSharesInFlight();
  const activity = useActivity(filter);
  const creditOptions = useCreditOptions(null);
  const [refreshing, setRefreshing] = useState(false);

  // Back from "Pay what I owe" or a booking: what's owed and the list again.
  useReloadOnReturn(() => {
    void owed.reload();
    void overview.reload();
    void activity.reload({ keep: true });
    void creditOptions.reload();
  });

  async function refresh() {
    setRefreshing(true);
    await Promise.all([overview.reload(), owed.reload(), activity.reload({ keep: true })]);
    setRefreshing(false);
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: t('account.menu.payments'),
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: type.headline.fontFamily, color: colors.ink },
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <PaymentsView
        overview={overview.state}
        owed={owed.state.status === 'ready' ? splitInFlight(owed.state.data, sharesInFlight).owed : null}
        activity={activity.state}
        filter={filter}
        onFilter={setFilter}
        onLoadMore={() => void activity.loadMore()}
        onRetryOverview={() => void overview.reload()}
        onRetryActivity={() => void activity.reload()}
        onRefresh={() => void refresh()}
        refreshing={refreshing}
        onOpenBooking={(id) => router.push({ pathname: '/account/payments/booking/[id]', params: { id } })}
        onCards={() => router.push('/account/payments/methods')}
        onPayOwed={() => router.push('/account/payments/owed')}
        onBook={() => router.push('/book')}
        addCredit={creditOptions.state.status === 'ready' && creditOptions.state.data.enabled}
        onAddCredit={(venueId) =>
          router.push({ pathname: '/account/payments/add-credit', params: venueId ? { venueId } : {} })
        }
      />
    </>
  );
}
