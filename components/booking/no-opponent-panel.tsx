// The no-opponent choice (B3; spec 13 "No side B by 24 hours before
// kickoff"): "Pay the whole pitch and play" or "Cancel free", on Home and in
// the booking. The amount and the deadline are the server's. On Losers pay
// (decided 24 November) the holds pay for the whole pitch: the button reads
// "Play the whole pitch" and the card says what the holds give. On Home it
// is a compact card (Futty Redesign 2, 04 Home): the game and the deadline
// as pills, both buttons side by side. The booking uses Home's words too
// (R5a, decided by Panos): the deadline in its own grey pill.
import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { TintCircle } from '@/components/home/tint-circle';
import { Banner, Button, Card, StatusPill, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import {
  losersPayWholeLine,
  noOpponentCardLines,
  payWholeLabel,
  type LosersPayWhole,
  type NoOpponentInfo,
} from '@/lib/booking-opposition';
import { useTranslation } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

export type NoOpponentPanelProps = {
  info: Pick<NoOpponentInfo, 'amount_cents' | 'choose_by'> & LosersPayWhole;
  /** Home: which game ("Kamares · Pitch 2", "Thu 26 Nov · 20:00"), as the compact card. */
  home?: { place: string; when: string };
  /** Each resolves to an error message, or null once done. */
  onPayWhole: () => Promise<string | null>;
  onCancelFree: () => Promise<string | null>;
  testID: string;
};

export function NoOpponentPanel({ info, home, onPayWhole, onCancelFree, testID }: NoOpponentPanelProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<'pay' | 'cancel' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lines = noOpponentCardLines(info);
  const stacked = useStackedButtons();
  const losersLine = losersPayWholeLine(info);

  async function run(kind: 'pay' | 'cancel', work: () => Promise<string | null>) {
    if (busy) return;
    setBusy(kind);
    setError(null);
    const message = await work();
    setBusy(null);
    if (message) setError(message);
    else setConfirming(false);
  }

  return (
    <Card testID={testID} style={styles.card}>
      {home ? (
        <>
          <View style={styles.top}>
            <TintCircle icon="scope" tone="warning" />
            <View style={styles.grow}>
              <Text variant="headline">{lines.title}</Text>
              <Text variant="callout" tone="inkMuted" numberOfLines={1}>
                {home.place}
              </Text>
            </View>
          </View>
          <FactRow>
            <FactPill label={home.when} />
            <StatusPill testID={`${testID}-deadline`} label={lines.deadline} tone="warning" />
          </FactRow>
        </>
      ) : (
        <>
          <Text variant="headline">{lines.title}</Text>
          <FactRow>
            <FactPill testID={`${testID}-deadline`} label={lines.deadline} />
          </FactRow>
        </>
      )}
      <Text variant="callout" tone="inkMuted">
        {lines.body}
      </Text>
      {losersLine ? (
        <Text testID={`${testID}-losers-pay`} variant="callout" tone="inkMuted">
          {losersLine}
        </Text>
      ) : null}
      {confirming ? (
        <View style={styles.actions}>
          <Text variant="body">{t('booking.noOpponent.cancelledBody')}</Text>
          <Button
            testID={`${testID}-cancel-free-confirm`}
            label={t('booking.losersPay.confirmCancelFree')}
            variant="destructive"
            loading={busy === 'cancel'}
            disabled={busy !== null}
            onPress={() => run('cancel', onCancelFree)}
            fullWidth
          />
          <Button label={t('booking.noOpponent.keepIt')} variant="secondary" disabled={busy !== null} onPress={() => setConfirming(false)} fullWidth />
        </View>
      ) : (
        <View style={[styles.actions, home && !stacked && styles.sideBySide]}>
          <View style={home && !stacked && styles.paySlot}>
            <Button
              testID={`${testID}-pay-whole`}
              label={payWholeLabel(info.amount_cents, info.losers_pay === true)}
              size={home ? 'sm' : 'md'}
              loading={busy === 'pay'}
              disabled={busy !== null}
              onPress={() => run('pay', onPayWhole)}
              fullWidth
            />
          </View>
          <View style={home && !stacked && styles.cancelSlot}>
            <Button
              testID={`${testID}-cancel-free`}
              label={t('booking.cancelFree')}
              variant="secondary"
              size={home ? 'sm' : 'md'}
              disabled={busy !== null}
              onPress={() => setConfirming(true)}
              fullWidth
            />
          </View>
        </View>
      )}
      {error ? <Banner tone="danger" message={error} /> : null}
    </Card>
  );
}

/** Two buttons share a row where both labels fit on one line: not on a
 *  narrow phone or with large text. */
const SIDE_BY_SIDE_WIDTH = 360;
const SIDE_BY_SIDE_TEXT = 15.5;

function useStackedButtons(): boolean {
  const { width, fontScale } = useWindowDimensions();
  const { type } = useTheme();
  return width < SIDE_BY_SIDE_WIDTH || type.callout.fontSize * fontScale > SIDE_BY_SIDE_TEXT;
}

const styles = StyleSheet.create({
  card: { gap: space.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
  actions: { gap: space.sm, marginTop: space.xs },
  sideBySide: { flexDirection: 'row' },
  paySlot: { flex: 3 },
  cancelSlot: { flex: 2 },
});
