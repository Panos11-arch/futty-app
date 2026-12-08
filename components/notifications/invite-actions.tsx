// Accept / Decline on a team or booking invite, on its row or inside an
// opened group (R3).
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { EfekDeclinedActions, efekDeclineOf } from '@/components/notifications/efek-declined-actions';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { answerInvite, type InviteStatus } from '@/lib/invites';
import { markNotificationRead, type AppNotification } from '@/lib/notifications';
import { makeStyles } from '@/lib/theme';

/** E1: a row with buttons of its own: an invite to answer, or an EFEK decline. */
export function hasInviteActions(notification: AppNotification) {
  return inviteIdOf(notification) !== null || efekDeclineOf(notification) !== null;
}

export function inviteIdOf(notification: AppNotification) {
  const id = (notification.data as Record<string, unknown>).inviteId;
  return (notification.type === 'team_invite' || notification.type === 'booking_invite') && typeof id === 'string'
    ? id
    : null;
}

/** What was decided: a key per status (S20A (b): expired, the side filled
 *  or the game started; lapsed, he didn't pay in time). */
const ANSWERED: Record<Exclude<InviteStatus, 'pending'>, string> = {
  accepted: 'inbox.answered.accepted',
  declined: 'inbox.answered.declined',
  cancelled: 'inbox.answered.cancelled',
  expired: 'inbox.answered.expired',
  lapsed: 'inbox.answered.lapsed',
};

/** Accept / Decline on a team or booking invite, or what was decided. */
export function InviteActions({
  notification,
  status,
  onAnswered,
}: {
  notification: AppNotification;
  status: InviteStatus | undefined;
  onAnswered: (status: InviteStatus) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const inviteId = inviteIdOf(notification);
  const efekDecline = efekDeclineOf(notification);
  // Which button is working ('card' and 'cash' are the two ways to accept).
  // The ref stops a second tap landing before the re-render disables them.
  const [busy, setBusy] = useState<'accept' | 'card' | 'cash' | 'decline' | null>(null);
  const working = useRef(false);
  const [error, setError] = useState<string | null>(null);

  // E1 decision 9: Resend and Invite someone else on an EFEK decline.
  if (efekDecline) return <EfekDeclinedActions notification={notification} />;
  if (!inviteId || !status) return null;
  if (status !== 'pending') {
    return (
      <Text variant="callout" tone="inkMuted">
        {t(ANSWERED[status])}
      </Text>
    );
  }
  // S20A (b), section 1 (Panos, 27 November): where cash is allowed, he says how he pays.
  const cashOk = notification.type === 'booking_invite' && (notification.data as Record<string, unknown>).cashOk === true;

  async function answer(choice: 'accept' | 'decline', method?: 'card' | 'cash') {
    if (!inviteId || working.current) return;
    working.current = true;
    setBusy(method ?? choice);
    setError(null);
    // I1: the same answer as the invite pop-up's (lib/invites.ts).
    const { error: answerError } = await answerInvite(inviteId, choice, method);
    working.current = false;
    setBusy(null);
    if (answerError) {
      setError(answerError);
      return;
    }
    onAnswered(choice === 'accept' ? 'accepted' : 'declined');
    if (notification.read_at === null) await markNotificationRead(notification.id);
    // A game invite means paying your share next.
    const bookingId = (notification.data as Record<string, unknown>).bookingId;
    if (choice === 'accept' && notification.type === 'booking_invite' && typeof bookingId === 'string') {
      router.push({ pathname: '/booking-payment', params: { bookingId } });
    }
  }

  return (
    <View style={styles.inviteActions}>
      <View style={styles.inviteButtons}>
        {cashOk ? (
          <>
            <Button testID={`notifications-invite-card-${notification.id}`} label={t('inbox.payCard')} size="sm" loading={busy === 'card'} disabled={!!busy} onPress={() => answer('accept', 'card')} />
            <Button testID={`notifications-invite-cash-${notification.id}`} label={t('inbox.payCash')} size="sm" variant="secondary" loading={busy === 'cash'} disabled={!!busy} onPress={() => answer('accept', 'cash')} />
          </>
        ) : (
          <Button testID={`notifications-invite-accept-${notification.id}`} label={t('inbox.accept')} size="sm" loading={busy === 'accept'} disabled={!!busy} onPress={() => answer('accept')} />
        )}
        <Button
          testID={`notifications-invite-decline-${notification.id}`}
          label={t('inbox.decline')}
          size="sm"
          variant="secondary"
          loading={busy === 'decline'}
          disabled={!!busy}
          onPress={() => answer('decline')}
        />
      </View>
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {/* Premium to play: a team in a league or tournament needs Premium to join. */}
      {error !== null && error === t('premiumToPlay.inviteNeedsPremium') ? (
        <Button
          testID={`notifications-invite-go-premium-${notification.id}`}
          label={t('premiumToPlay.goPremium')}
          size="sm"
          variant="secondary"
          onPress={() => router.push({ pathname: '/premium-plan', params: { plan: 'personal' } })}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  inviteActions: { gap: space.sm, paddingTop: space.sm },
  inviteButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
