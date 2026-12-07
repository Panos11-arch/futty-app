// E1 decision 9 (image 20, phone 7): on a declined EFEK team invite the
// captain gets Resend (a new invite to the same player, if he still can be:
// the server checks) and Invite someone else (opens Invite players).
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { describeEfekError, efekInviteHref, inviteToEfekTeam } from '@/lib/match/efek-api';
import type { AppNotification } from '@/lib/notifications';
import { makeStyles } from '@/lib/theme';

/** The decline's team and player when it was an EFEK team's invite, else null. */
export function efekDeclineOf(notification: AppNotification): { teamId: string; profileId: string } | null {
  if (notification.type !== 'team_invite_declined') return null;
  const data = notification.data as Record<string, unknown>;
  const { tournamentId, teamId, profileId } = data;
  return typeof tournamentId === 'string' && typeof teamId === 'string' && typeof profileId === 'string'
    ? { teamId, profileId }
    : null;
}

export function EfekDeclinedActions({ notification }: { notification: AppNotification }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const decline = efekDeclineOf(notification);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [line, setLine] = useState<{ text: string; tone: 'danger' | 'inkMuted' } | null>(null);
  const [sent, setSent] = useState(false);
  if (!decline) return null;

  async function resend() {
    if (!decline || working.current) return;
    working.current = true;
    setBusy(true);
    setLine(null);
    const r = await inviteToEfekTeam(decline.teamId, decline.profileId);
    working.current = false;
    setBusy(false);
    if ('error' in r) {
      haptic.error();
      setLine({ text: describeEfekError(r.error), tone: 'danger' });
      return;
    }
    haptic.success();
    setSent(true);
    setLine({ text: t('efek.resent'), tone: 'inkMuted' });
  }

  return (
    <View style={styles.actions}>
      <View style={styles.buttons}>
        <Button
          testID={`notifications-efek-resend-${notification.id}`}
          label={t('efek.resend')}
          size="sm"
          variant="dark"
          loading={busy}
          disabled={busy || sent}
          onPress={() => void resend()}
        />
        <Button
          testID={`notifications-efek-invite-${notification.id}`}
          label={t('efek.inviteSomeoneElse')}
          size="sm"
          variant="secondary"
          onPress={() => router.push(efekInviteHref(decline.teamId))}
        />
      </View>
      {line ? (
        <Text variant="callout" tone={line.tone} accessibilityLiveRegion="polite">
          {line.text}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  actions: { gap: space.sm, paddingTop: space.sm },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
