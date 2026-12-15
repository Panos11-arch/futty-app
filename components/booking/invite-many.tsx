// S20A (b): two quick ways to fill a side (spec 13 "Player invites"): invite
// every friend at once, or every other member of one of my teams. The server
// skips anyone who can't come (blocked, adult-minor, already in or invited)
// and says how many it invited.
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { QuickAction } from '@/components/booking/booking-pills';
import { LabelRow } from '@/components/booking/whole-words';
import { Button, Chip, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { makeStyles } from '@/lib/theme';

export type InviteResult = { count: number; error: string | null };

/** Written out, so .maestro's guard finds them in the source. */
const TEST_IDS = {
  'after-pay': { all: { testID: 'after-pay-invite-all-friends' }, team: { testID: 'after-pay-invite-team' } },
  'booking-detail': {
    all: { testID: 'booking-detail-invite-all-friends' },
    team: { testID: 'booking-detail-invite-team' },
  },
} as const;

export type InviteManyProps = {
  /** Which screen: testIDs <prefix>-invite-all-friends, <prefix>-invite-team(-<team id>). */
  testIDPrefix: keyof typeof TEST_IDS;
  /** My teams (not deleted). */
  teams: { id: string; name: string }[];
  onInviteAllFriends: () => Promise<InviteResult>;
  onInviteTeam: (teamId: string) => Promise<InviteResult>;
  /** R1 (03 Booked): the two invites as quick-action circles, with the
   *  screen's own circles (Share) after them. */
  circles?: boolean;
  extra?: ReactNode;
};

export function sentLine(count: number, team: string | null): string {
  if (count === 0) return t('booking.invite.nobody');
  if (team) return tCount('booking.invite.fromTeam', count, { team });
  return tCount('booking.invite.friends', count);
}

export function InviteMany({ testIDPrefix, teams, onInviteAllFriends, onInviteTeam, circles = false, extra }: InviteManyProps) {
  const styles = useStyles();
  const [busy, setBusy] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [line, setLine] = useState<{ text: string; error: boolean } | null>(null);

  async function run(key: string, call: () => Promise<InviteResult>, team: string | null) {
    if (busy) return;
    setBusy(key);
    setLine(null);
    const { count, error } = await call();
    setBusy(null);
    if (error) {
      haptic.error();
      setLine({ text: error, error: true });
      return;
    }
    haptic.success();
    setPicking(false);
    setLine({ text: sentLine(count, team), error: false });
  }

  return (
    <View style={styles.wrap}>
      {circles ? (
        // Re-check 15 December, New 2: the circles' labels share one size.
        <LabelRow style={styles.circles}>
          <QuickAction
            {...TEST_IDS[testIDPrefix].all}
            icon="person.crop.circle.badge.plus"
            label={t('booking.invite.inviteFriends')}
            variant="night"
            onPress={() => void run('friends', onInviteAllFriends, null)}
          />
          {teams.length > 0 ? (
            <QuickAction
              {...TEST_IDS[testIDPrefix].team}
              icon="shield.fill"
              label={t('booking.invite.inviteTeam')}
              onPress={() => setPicking((p) => !p)}
            />
          ) : null}
          {extra}
        </LabelRow>
      ) : (
        <View style={styles.row}>
          <Button
            {...TEST_IDS[testIDPrefix].all}
            label={t('booking.invite.inviteAll')}
            icon="person.crop.circle.badge.plus"
            variant="dark"
            onPress={() => void run('friends', onInviteAllFriends, null)}
            loading={busy === 'friends'}
          />
          {teams.length > 0 ? (
            <Button
              {...TEST_IDS[testIDPrefix].team}
              label={t('booking.invite.inviteTeam')}
              icon="shield.fill"
              variant="secondary"
              onPress={() => setPicking((p) => !p)}
            />
          ) : null}
        </View>
      )}
      {picking ? (
        <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t('booking.invite.yourTeams')}>
          {teams.map((team) => (
            <Chip
              key={team.id}
              testID={`${testIDPrefix}-invite-team-${team.id}`}
              label={team.name}
              selected={busy === team.id}
              onPress={() => void run(team.id, () => onInviteTeam(team.id), team.name)}
            />
          ))}
        </View>
      ) : null}
      {line ? (
        <Text variant="callout" tone={line.error ? 'danger' : 'inkMuted'} accessibilityLiveRegion="polite">
          {line.text}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { gap: space.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  circles: { flexDirection: 'row', justifyContent: 'space-around', gap: space.sm },
}));
