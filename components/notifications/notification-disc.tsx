// The round disc that starts every notifications row (SofaScore's inbox): the
// player who did it, the team it's about, or the Futty logo on green. Always
// MIN_TOUCH across, so nothing moves when the players and teams arrive.
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { TeamBadge } from '@/components/match/team-badge';
import { Avatar } from '@/components/ui/avatar';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { FuttyLogo } from '@/components/ui/futty-logo';
import { radius, space } from '@/constants/futty-theme';
import { teamHref } from '@/lib/messages';
import type { Disc, DiscPlayer, DiscTeam } from '@/lib/notification-inbox';
import { makeStyles } from '@/lib/theme';

export const DISC_SIZE = MIN_TOUCH;
/** The logo inside the green disc, with a green ring around it. */
const LOGO_SIZE = DISC_SIZE - space.md;

export type NotificationDiscProps = {
  /** The row's id, for the testIDs. */
  id: string;
  disc: Disc;
  players: Record<string, DiscPlayer>;
  teams: Record<string, DiscTeam>;
  /** Still looking the players and teams up. */
  loading: boolean;
};

export function NotificationDisc({ id, disc, players, teams, loading }: NotificationDiscProps) {
  const styles = useStyles();
  const openPlayer = useOpenPlayer();

  if (disc.kind === 'player' && players[disc.profileId]) {
    const player = players[disc.profileId];
    return (
      <Pressable
        testID={`notifications-disc-player-${id}`}
        accessibilityRole="button"
        accessibilityLabel={`Open ${player.name}`}
        onPress={() => openPlayer(disc.profileId)}
        style={styles.disc}>
        <Avatar name={player.name} kit={player.kit} size={DISC_SIZE} />
      </Pressable>
    );
  }

  if (disc.kind === 'team' && teams[disc.teamId]) {
    const team = teams[disc.teamId];
    return (
      <Pressable
        testID={`notifications-disc-team-${id}`}
        accessibilityRole="button"
        accessibilityLabel={`Open ${team.name}`}
        onPress={() => router.push(teamHref(disc.teamId))}
        style={styles.disc}>
        <TeamBadge name={team.name} kitColour={team.kitColour} size={DISC_SIZE} />
      </Pressable>
    );
  }

  if (disc.kind !== 'futty' && loading) {
    return <View testID={`notifications-disc-loading-${id}`} style={[styles.disc, styles.placeholder]} />;
  }

  return (
    <View testID={`notifications-disc-futty-${id}`} style={[styles.disc, styles.futty]}>
      <FuttyLogo size={LOGO_SIZE} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  disc: {
    width: DISC_SIZE,
    height: DISC_SIZE,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  placeholder: { backgroundColor: colors.fill },
  futty: { backgroundColor: colors.green },
}));
