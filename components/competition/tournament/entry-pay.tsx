// S10B (spec 13 "Tournament entry (S10B)"): on the registration card, what
// my entry needs: "Pay €12.00" with the deadline in Cyprus time while I
// haven't paid (the amount is the server's), my team's place while it
// waits, and the captain's Withdraw team (confirmed first; the server
// refunds every paid player). Stripe's payment sheet takes the card, Apple
// Pay or Google Pay; the payment counts once the verified webhook records it.
import { usePaymentSheet } from '@stripe/stripe-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import type { MyEntry, MyTournamentTeam } from '@/lib/match/tournament-api';
import { payDeadlineLine, payLabel, startEntryPayment, withdrawTeam } from '@/lib/tournament-entry';
import { walletPayOptions } from '@/lib/wallet-pay';
import { makeStyles } from '@/lib/theme';
import { currentLanguage, t, useTranslation } from '@/lib/i18n';
import { useEfekTimes } from '@/lib/calendar/event-time-context';

const ORDINAL = (n: number) => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
};

/** "Waiting · 2nd": my team's place in line; in Greek «Σε αναμονή · θέση 2»
 *  (the place as a number, my call: Greek ordinals change with gender). */
export function waitingLine(position: number): string {
  return t('leagues.entry.waiting', { place: currentLanguage() === 'el' ? String(position) : ORDINAL(position) });
}

export function EntryPay({
  tournamentId,
  team,
  entry,
  onChanged,
}: {
  tournamentId: string;
  team: MyTournamentTeam | null;
  entry: MyEntry | null | undefined;
  /** Paid or withdrawn: reload the page. */
  onChanged: () => void | Promise<void>;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  // Bug hunt 12 Dec (bug 11): an EFEK tournament's deadline in UK time (words only).
  const efek = useEfekTimes();
  const { initPaymentSheet, presentPaymentSheet } = usePaymentSheet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function pay() {
    if (!entry || busy) return;
    setBusy(true);
    setError(null);
    const started = await startEntryPayment(tournamentId);
    if (!started.ok) {
      setBusy(false);
      haptic.error();
      setError(started.message);
      return;
    }
    const { error: initError } = await initPaymentSheet({
      merchantDisplayName: 'Futty',
      ...walletPayOptions,
      paymentIntentClientSecret: started.clientSecret,
      customerId: started.customerId,
    });
    if (initError) {
      setBusy(false);
      setError(t('leagues.entry.startFailed'));
      return;
    }
    const { error: payError } = await presentPaymentSheet();
    setBusy(false);
    if (payError) {
      if (payError.code !== 'Canceled') setError(t('leagues.entry.payFailed'));
      return;
    }
    haptic.success();
    await onChanged();
  }

  async function withdraw() {
    if (!team || busy) return;
    setBusy(true);
    const done = await withdrawTeam(tournamentId, team.teamId);
    setBusy(false);
    setConfirming(false);
    if (!done.ok) {
      setError(done.message);
      return;
    }
    haptic.success();
    await onChanged();
  }

  return (
    <View style={styles.block}>
      {team?.place === 'waiting' && team.waitingPosition ? (
        <Text variant="headline" testID="tournament-waiting">
          {waitingLine(team.waitingPosition)}
        </Text>
      ) : null}
      {entry?.canPay ? (
        <View style={styles.block}>
          <Button
            testID="tournament-pay"
            label={payLabel(entry.amountCents)}
            onPress={() => void pay()}
            loading={busy}
            size="md"
          />
          {entry.deadline ? (
            <Text variant="caption" tone="inkMuted" testID="tournament-pay-deadline">
              {payDeadlineLine(entry.deadline, efek)}
            </Text>
          ) : null}
        </View>
      ) : null}
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="tournament-pay-error">
          {error}
        </Text>
      ) : null}
      {team?.canWithdraw ? (
        <Button testID="tournament-withdraw" label={t('leagues.entry.withdraw')} variant="secondary" size="md" onPress={() => setConfirming(true)} />
      ) : null}
      <Sheet
        visible={confirming}
        onClose={() => setConfirming(false)}
        title={t('leagues.entry.withdrawTitle')}
        primaryAction={{ label: t('leagues.entry.withdraw'), onPress: () => void withdraw(), loading: busy, testID: 'tournament-withdraw-confirm' }}
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  // Futty Redesign 2 (R4b): in-card buttons fit their label, left-aligned.
  block: { gap: space.sm, alignItems: 'flex-start' },
}));
