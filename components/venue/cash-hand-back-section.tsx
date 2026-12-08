// P1b: "Cash to hand back" on the dashboard (spec 13 "Venue cancellation
// policy", ticked cash, decided by Panos, 7 December): each ticked cash player
// the server says is owed cash back (venue_cash_to_hand_back), with their
// name, "Hand back €X.XX in cash" and why, until staff tap "Handed back"
// (mark_cash_handed_back). Nothing shows while the list is empty. Read again
// each time the dashboard comes back into view.
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, ListRow, SectionHeader, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { cashHandBackWords, fetchCashToHandBack, markCashHandedBack, type CashHandBack } from '@/lib/venue-cancellation';

export type CashHandBackSectionProps = {
  venueId: string;
  /** For tests; the screen uses the clock. */
  now?: Date;
};

export function CashHandBackSection({ venueId, now }: CashHandBackSectionProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [rows, setRows] = useState<CashHandBack[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const call = useRef(0);

  const load = useCallback(async () => {
    const id = ++call.current;
    const loaded = await fetchCashToHandBack(venueId);
    if (id !== call.current) return;
    if ('data' in loaded) {
      setRows(loaded.data);
      setLoadError(null);
    } else {
      setLoadError(loaded.error);
    }
  }, [venueId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function handedBack(id: string) {
    if (busy) return;
    setBusy(id);
    setRowError(null);
    const refusal = await markCashHandedBack(id);
    setBusy(null);
    if (refusal) setRowError({ id, message: refusal });
    await load();
  }

  if (rows.length === 0 && !loadError) return null;
  const at = now ?? new Date();

  return (
    <View style={styles.section} testID="cash-hand-back">
      <SectionHeader title={t('cancel.cash.title')} />
      {loadError ? <Banner tone="danger" message={loadError} action={{ label: t('cancel.venue.tryAgain'), onPress: () => void load() }} /> : null}
      {rows.map((row) => {
        const words = cashHandBackWords(row, at);
        return (
          <View key={row.id} style={styles.item}>
            <ListRow
              variant="pill"
              testID={`cash-hand-back-${row.id}`}
              title={words.title}
              subtitle={`${words.amount} · ${words.why}`}
              trailing={
                <Button
                  testID={`cash-hand-back-${row.id}-done`}
                  label={t('cancel.cash.handedBack')}
                  size="sm"
                  variant="secondary"
                  loading={busy === row.id}
                  disabled={busy !== null && busy !== row.id}
                  onPress={() => void handedBack(row.id)}
                />
              }
            />
            {rowError?.id === row.id ? (
              <Text variant="callout" tone="danger" style={styles.error}>
                {rowError.message}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  section: { gap: space.sm, marginTop: space.xl },
  item: { gap: space.xs },
  error: { paddingHorizontal: space.lg },
}));
