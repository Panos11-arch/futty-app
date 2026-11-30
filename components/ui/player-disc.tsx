// A player on the pitch, laid out as SofaScore does: a circle (the player's
// Futty avatar, or his country's flag with a plain player silhouette), an
// optional rating box bottom left (coloured by its band, from the theme's
// tokens: lib/match/rating.ts), an optional club or team badge bottom
// right, and the short name underneath. The circle's size follows the
// players per side (pitchDisc in constants/futty-theme.ts), so 5- to
// 11-a-side line-ups fit.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Avatar } from '@/components/ui/avatar';
import { ClubBadge, type ClubBadgeProps } from '@/components/ui/club-badge';
import { Flag } from '@/components/ui/flag';
import { Text } from '@/components/ui/text';
import { pitchDisc, radius, space, type PitchPlayers } from '@/constants/futty-theme';
import type { AvatarLook } from '@/lib/avatar';
import { flagName } from '@/lib/flags';
import { formatMatchRating, RATING_BAND_COLOURS, ratingBand } from '@/lib/match/rating';
import { useTheme } from '@/lib/theme';

/** A head and shoulders, in a 100 x 100 box. */
const SILHOUETTE = 'M50 22a15 15 0 1 1 0 30a15 15 0 1 1 0-30zM22 92c0-18 12.5-30 28-30s28 12 28 30z';
/** How strongly the silhouette shows over the flag. */
const SILHOUETTE_OPACITY = 0.55;

export type PlayerDiscProps = {
  /** The short name under the circle ("Pierides"). */
  name: string;
  /** Players per side: the circle's size. */
  players: PitchPlayers;
  /** The player's Futty avatar (lib/avatar.ts avatarLook). */
  avatar?: AvatarLook | null;
  photoUrl?: string | null;
  /** Without an avatar: his country's flag with a silhouette. */
  flag?: string | null;
  /** The match rating (one decimal); the box shows only when given. */
  rating?: number | null;
  /** A club's badge, bottom right. */
  club?: Omit<ClubBadgeProps, 'size' | 'testID'> | null;
  /** Or a team badge of its own, bottom right. */
  teamBadge?: ReactNode;
  /** Opens the player's profile. */
  onPress?: () => void;
  testID?: string;
};

export function playerDiscSize(players: PitchPlayers): number {
  return pitchDisc.size[players];
}

function FlagSilhouette({ code, size }: { code: string; size: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: size, height: size }}>
      <Flag code={code} size={size} accessibilityLabel={`Flag of ${flagName(code)}`} />
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg width={size} height={size} viewBox="0 0 100 100">
          <Path d={SILHOUETTE} fill={colors.night} fillOpacity={SILHOUETTE_OPACITY} />
        </Svg>
      </View>
    </View>
  );
}

export function PlayerDisc({
  name,
  players,
  avatar,
  photoUrl,
  flag,
  rating,
  club,
  teamBadge,
  onPress,
  testID,
}: PlayerDiscProps) {
  const { colors } = useTheme();
  const size = playerDiscSize(players);
  const badgeSize = Math.round(size * pitchDisc.badgeShare);
  const hasRating = rating !== null && rating !== undefined && Number.isFinite(rating);
  const shown = hasRating ? formatMatchRating(rating) : null;
  const band = hasRating ? RATING_BAND_COLOURS[ratingBand(rating)] : null;
  const useFlag = !avatar && !photoUrl && !!flag;

  const label = [name, shown ? `rating ${shown}` : null, club?.name ?? null].filter(Boolean).join(', ');

  const content = (
    <View style={styles.column}>
      <View style={{ width: size, height: size }}>
        {useFlag ? (
          <FlagSilhouette code={flag!} size={size} />
        ) : (
          <Avatar name={name} kit={avatar} photoUrl={photoUrl} size={size} />
        )}
        {shown && band ? (
          <View
            testID={testID ? `${testID}-rating` : 'player-disc-rating'}
            style={[styles.rating, { backgroundColor: colors[band.fill], borderColor: colors.surface }]}>
            <Text variant="caption" tabular style={{ color: colors[band.ink] }}>
              {shown}
            </Text>
          </View>
        ) : null}
        {club || teamBadge ? (
          <View testID={testID ? `${testID}-badge` : 'player-disc-badge'} style={styles.badge}>
            {club ? <ClubBadge {...club} size={badgeSize} /> : teamBadge}
          </View>
        ) : null}
      </View>
      <Text
        variant="caption"
        numberOfLines={1}
        style={[styles.name, { maxWidth: size * pitchDisc.nameShare, color: colors.ink }]}>
        {name}
      </Text>
    </View>
  );

  if (!onPress) {
    return (
      <View testID={testID} accessible accessibilityLabel={label}>
        {content}
      </View>
    );
  }
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  column: { alignItems: 'center', gap: space.xs },
  rating: {
    position: 'absolute',
    left: -space.xs,
    bottom: -space.xs,
    paddingHorizontal: space.xs,
    borderRadius: radius.chip / 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  badge: { position: 'absolute', right: -space.xs, bottom: -space.xs },
  name: { textAlign: 'center' },
});
