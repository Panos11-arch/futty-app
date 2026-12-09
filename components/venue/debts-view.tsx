// The venue dashboard's Debts list (P6d; docs/specs/13-payments-bookings.md
// "Debt", "A debt settled at the venue"): what players owe this venue, open
// by default, settled too on a toggle. "Mark settled" first asks; only the
// confirm calls settle_debt, which records the whole debt as paid at the
// venue and Futty's part as owed by the venue (off its next payout). Every
// amount is the one venue_debt_list returned. R5b (like 16 Payments): a card
// per debt, the player's circle in front and the amount at the end in the
// danger colour while open; Mark settled a small pill.
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import {
  Banner,
  Button,
  EmptyState,
  ListRow,
  SegmentedControl,
  Sheet,
  SkeletonBlock,
  Text,
} from '@/components/ui';
import { radius, space } from '@/constants/futty-theme';
import { t } from '@/lib/i18n';
import { spokenEuros } from '@/lib/payments-activity';
import { makeStyles } from '@/lib/theme';
import { useLoad } from '@/lib/booking-search';
import { formatEuros } from '@/lib/money/format';
import {
  cyprusDateOf,
  debtReasonLabel,
  describeMoneyError,
  fetchDebts,
  formatDay,
  settleDebt,
  type DebtListItem,
} from '@/lib/venue-money';
import { hhmm } from '@/lib/venue-today';

type Show = 'open' | 'all';

/** "Cash not paid · game on Sun 1 Nov 2026 at 19:00", then "Settled …" on a line of its own. */
function about(d: DebtListItem): string {
  const game = d.booking_day
    ? d.start_time
      ? t('venueMoney.debts.gameAt', { day: formatDay(d.booking_day), time: hhmm(d.start_time) })
      : t('venueMoney.debts.game', { day: formatDay(d.booking_day) })
    : null;
  const settled = d.settled_at ? t('venueMoney.debts.settled', { day: formatDay(cyprusDateOf(d.settled_at)) }) : null;
  return [[debtReasonLabel(d.reason), game].filter(Boolean).join(' · '), settled].filter(Boolean).join('\n');
}

// S22 (b): onOpen opens a debtor in the venue's customer screen.
export function DebtsView({ venueId, onOpen }: { venueId: string; onOpen?: (kind: 'player', id: string) => void }) {
  const [show, setShow] = useState<Show>('open');
  const [asking, setAsking] = useState<DebtListItem | null>(null);
  const [settling, setSettling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const includeSettled = show === 'all';
  const load = useCallback(async () => {
    const { data, error } = await fetchDebts(venueId, includeSettled);
    if (error || !data) throw new Error(describeMoneyError(error?.message ?? ''));
    return data as DebtListItem[];
  }, [venueId, includeSettled]);
  const { state, reload } = useLoad(`${venueId}|${show}`, load);
  const themed = useStyles();

  // Set at once on the confirm tap, so a second tap before React re-renders
  // the disabled button sends nothing.
  const settlingRef = useRef(false);

  async function confirmSettled() {
    if (!asking || settlingRef.current) return;
    settlingRef.current = true;
    setSettling(true);
    const { error } = await settleDebt(asking.debt_id);
    settlingRef.current = false;
    setSettling(false);
    setAsking(null);
    if (error) {
      setNotice(describeMoneyError(error.message));
      // Settled or gone meanwhile: the list on screen is out of date.
      if (error.message === 'debt_settled' || error.message === 'debt_not_found') reload();
    } else {
      setNotice(null);
      reload();
    }
  }

  // The sheet can't be closed while settle_debt runs.
  function closeSheet() {
    if (!settlingRef.current) setAsking(null);
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <SegmentedControl
        accessibilityLabel={t('venueMoney.debts.which')}
        options={[
          { value: 'open', label: t('venueMoney.debts.open') },
          { value: 'all', label: t('venueMoney.debts.settledToo') },
        ]}
        value={show}
        onChange={(value) => {
          setShow(value);
          setNotice(null);
        }}
      />

      {notice ? <Banner tone="danger" message={notice} /> : null}
      {state.status === 'loading' ? <SkeletonBlock width="100%" height={space.xxl * 8} /> : null}
      {state.status === 'error' ? (
        <Banner tone="danger" message={state.message} action={{ label: t('venueToday.sheet.tryAgain'), onPress: reload }} />
      ) : null}
      {state.status === 'ready' && state.data.length === 0 ? (
        <EmptyState icon="checkmark.circle.fill" message={t('venueMoney.debts.empty')} />
      ) : null}
      {state.status === 'ready'
        ? state.data.map((d) => (
            <View key={d.debt_id} testID={`debt-${d.debt_id}`} style={themed.debt}>
              <ListRow
                variant="pill"
                testID={onOpen ? `debt-${d.debt_id}-open` : undefined}
                leading={{ avatar: { name: d.name } }}
                title={d.name}
                subtitle={about(d)}
                accessibilityLabel={onOpen ? `${d.name}, ${spokenEuros(d.amount_cents)}` : undefined}
                onPress={onOpen ? () => onOpen('player', d.profile_id) : undefined}
                trailing={
                  <Text variant="headline" tone={d.settled_at ? 'inkMuted' : 'danger'} tabular>
                    {formatEuros(d.amount_cents)}
                  </Text>
                }
              />
              {d.settled_at ? null : (
                <Button
                  label={t('venueMoney.debts.markAmount', { amount: formatEuros(d.amount_cents) })}
                  variant="secondary"
                  size="sm"
                  onPress={() => {
                    setNotice(null);
                    setAsking(d);
                  }}
                />
              )}
            </View>
          ))
        : null}

      <Sheet
        visible={asking !== null}
        onClose={closeSheet}
        title={t('venueMoney.debts.sheetTitle')}
        primaryAction={{ label: t('venueMoney.debts.confirm'), onPress: confirmSettled, loading: settling, disabled: settling }}
        secondaryAction={{ label: t('venueMoney.debts.goBack'), disabled: settling }}>
        {asking ? (
          <>
            <Text variant="body">
              {t('venueMoney.debts.confirmBody', { name: asking.name, amount: formatEuros(asking.amount_cents) })}
            </Text>
            {asking.futty_cents > 0 ? (
              <Text variant="callout" tone="inkMuted">
                {t('venueMoney.debts.futtyPart', { amount: formatEuros(asking.futty_cents) })}
              </Text>
            ) : null}
          </>
        ) : null}
      </Sheet>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl * 2 },
});

const useStyles = makeStyles(({ colors }) => ({
  debt: { gap: space.sm, backgroundColor: colors.surface, borderRadius: radius.card, padding: space.sm, alignItems: 'flex-start' },
}));
