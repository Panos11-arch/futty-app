// The round disc that starts every notifications row (SofaScore's inbox): the
// player who did it, the team it's about, or the type's icon in a tinted
// circle (R3). Always MIN_TOUCH across, so nothing moves when the players and
// teams arrive. A group's disc carries its count.
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { TeamBadge } from '@/components/match/team-badge';
import { Avatar } from '@/components/ui/avatar';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { radius, space, type ColorName } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { teamHref } from '@/lib/messages';
import type { Disc, DiscPlayer, DiscTeam, NotificationIcon, NotificationTone } from '@/lib/notification-inbox';
import { makeStyles, useTheme } from '@/lib/theme';

export const DISC_SIZE = MIN_TOUCH;

const INK: Record<NotificationTone, ColorName> = {
  positive: 'positive',
  warning: 'warning',
  info: 'info',
  danger: 'danger',
  neutral: 'muted',
};

export type NotificationDiscProps = {
  /** The row's id, for the testIDs. */
  id: string;
  disc: Disc;
  /** Shown when there is no player or team to show. */
  icon: NotificationIcon;
  /** A group's number of items, on the disc's corner. */
  count?: number;
  players: Record<string, DiscPlayer>;
  teams: Record<string, DiscTeam>;
  /** Still looking the players and teams up. */
  loading: boolean;
};

export function NotificationDisc({ count, ...disc }: NotificationDiscProps) {
  const styles = useStyles();
  const face: ReactNode = <DiscFace {...disc} />;
  if (count === undefined) return <>{face}</>;
  return (
    <View style={styles.holder}>
      {face}
      <View
        testID={`notifications-disc-count-${disc.id}`}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.count}>
        <Text variant="caption" tabular style={styles.countText}>
          {String(count)}
        </Text>
      </View>
    </View>
  );
}

function DiscFace({ id, disc, icon, players, teams, loading }: Omit<NotificationDiscProps, 'count'>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const openPlayer = useOpenPlayer();

  if (disc.kind === 'player' && players[disc.profileId]) {
    const player = players[disc.profileId];
    return (
      <Pressable
        testID={`notifications-disc-player-${id}`}
        accessibilityRole="button"
        accessibilityLabel={t('inbox.openDisc', { name: player.name })}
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
        accessibilityLabel={t('inbox.openDisc', { name: team.name })}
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
    <View testID={`notifications-disc-futty-${id}`} style={[styles.disc, styles[icon.tone]]}>
      <IconSymbol name={icon.icon} size={ICON.small} color={colors[INK[icon.tone]]} />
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
  positive: { backgroundColor: colors.greenSoft },
  warning: { backgroundColor: colors.warningLight },
  info: { backgroundColor: colors.infoLight },
  danger: { backgroundColor: colors.dangerLight },
  neutral: { backgroundColor: colors.fill },
  holder: { width: DISC_SIZE, height: DISC_SIZE },
  count: {
    position: 'absolute',
    right: -space.xs,
    bottom: -space.xs,
    minWidth: space.xl - space.xs,
    paddingHorizontal: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.selectedFill,
    alignItems: 'center',
  },
  countText: { color: colors.selectedIcon },
}));
