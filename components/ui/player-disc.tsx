// A player on the pitch, laid out as SofaScore does: a circle (the player's
// Futty avatar, or his country's flag with a plain player silhouette), an
// optional rating box bottom left (coloured by its band, from the theme's
// tokens: lib/match/rating.ts), an optional club or team badge bottom
// right, and the short name underneath. The circle's size follows the
// players per side (pitchDisc in constants/futty-theme.ts), so 5- to
// 11-a-side line-ups fit. The name is bold; a long one shrinks to fit, never cut with "…".
// An empty spot is an outlined circle with its short line.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Avatar } from '@/components/ui/avatar';
import { ClubBadge, type ClubBadgeProps } from '@/components/ui/club-badge';
import { Flag } from '@/components/ui/flag';
import { Text } from '@/components/ui/text';
import { hairline, pitchDisc, radius, space, type PitchPlayers } from '@/constants/futty-theme';
import type { AvatarLook } from '@/lib/avatar';
import { formatMatchRating, RATING_BAND_COLOURS, ratingBand } from '@/lib/match/rating';
import { normalizeFlagCode } from '@/lib/flags';
import { useTheme } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

/** A head and shoulders, in a 100 x 100 box. */
const SILHOUETTE = 'M50 22a15 15 0 1 1 0 30a15 15 0 1 1 0-30zM22 92c0-18 12.5-30 28-30s28 12 28 30z';
/** How strongly the silhouette shows over the flag. */
const SILHOUETTE_OPACITY = 0.55;
/** A long name may shrink to this share of its size before it is clipped. */
const NAME_MIN_SCALE = 0.6;
/** The empty spot's ring: thin, like the pitch lines. */
const EMPTY_RING = hairline * 2;

export type PlayerDiscProps = {
  /** The short name under the circle ("P. Alepis"); an empty spot's short line. */
  name: string;
  /** Players per side: the circle's size. */
  players: PitchPlayers;
  /** The player's Futty avatar (lib/avatar.ts avatarLook). */
  avatar?: AvatarLook | null;
  photoUrl?: string | null;
  /** Without an avatar: his country's flag with a silhouette. */
  flag?: string | null;
  /** A footballer: always the flag and silhouette, a plain circle without a
   *  country (never initials, never a wrong flag). */
  silhouette?: boolean;
  /** Off by default. The round flag alone, with no silhouette; without a
   *  known country the circle's space is kept and nothing is drawn. */
  hideSilhouette?: boolean;
  /** The match rating (one decimal); the box shows only when given. */
  rating?: number | null;
  /** A club's badge, bottom right. */
  club?: Omit<ClubBadgeProps, 'size' | 'testID'> | null;
  /** Or a team badge of its own, bottom right. */
  teamBadge?: ReactNode;
  /** An empty spot: an outlined circle and the name as its short line. */
  empty?: boolean;
  /** The most lines the name may take (it carries its own line breaks).
   *  One by default. */
  nameLines?: number;
  /** How wide the name may be. By default the circle × pitchDisc.nameShare. */
  nameWidth?: number;
  /** On a night pitch: the name in the on-night colour. */
  onNight?: boolean;
  /** What a screen reader says, when it should say more than the name. */
  accessibilityLabel?: string;
  /** Opens the player's profile. */
  onPress?: () => void;
  testID?: string;
};

export function playerDiscSize(players: PitchPlayers): number {
  return pitchDisc.size[players];
}

function FlagSilhouette({ code, size, plain }: { code: string | null; size: number; plain: boolean }) {
  const { colors } = useTheme();
  if (plain) return normalizeFlagCode(code) ? <Flag code={code} size={size} /> : null;
  return (
    <View style={{ width: size, height: size }}>
      <Flag code={code} size={size} />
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
  silhouette = false,
  hideSilhouette = false,
  rating,
  club,
  teamBadge,
  empty = false,
  nameLines = 1,
  nameWidth,
  onNight = false,
  accessibilityLabel,
  onPress,
  testID,
}: PlayerDiscProps) {
  const { colors, fonts } = useTheme();
  const { t } = useTranslation();
  const size = playerDiscSize(players);
  const badgeSize = Math.round(size * pitchDisc.badgeShare);
  const hasRating = !empty && rating !== null && rating !== undefined && Number.isFinite(rating);
  const shown = hasRating ? formatMatchRating(rating) : null;
  const band = hasRating ? RATING_BAND_COLOURS[ratingBand(rating)] : null;
  const useFlag = silhouette || (!avatar && !photoUrl && !!flag);
  const hasBadge = !empty && (!!club || !!teamBadge);
  const id = (part: string) => (testID ? `${testID}-${part}` : `player-disc-${part}`);

  const label =
    accessibilityLabel ?? [name, shown ? t('ui.rating', { rating: shown }) : null, empty ? null : (club?.name ?? null)].filter(Boolean).join(', ');
  const nameColour = empty ? (onNight ? colors.onNightMuted : colors.inkMuted) : onNight ? colors.onNight : colors.ink;

  const content = (
    <View style={styles.column}>
      {empty ? (
        <View
          testID={id('empty')}
          style={[styles.empty, { width: size, height: size, borderColor: colors.pitchLine }]}
        />
      ) : (
        <View testID={id('circle')} style={{ width: size, height: size }}>
          {useFlag ? (
            <FlagSilhouette code={flag ?? null} size={size} plain={hideSilhouette} />
          ) : (
            <Avatar name={name} kit={avatar} photoUrl={photoUrl} size={size} />
          )}
          {shown && band ? (
            <View
              testID={id('rating')}
              style={[styles.rating, { backgroundColor: colors[band.fill], borderColor: colors.surface }]}>
              <Text variant="caption" tabular style={{ color: colors[band.ink] }}>
                {shown}
              </Text>
            </View>
          ) : null}
          {hasBadge ? (
            <View testID={id('badge')} style={styles.badge}>
              {club ? <ClubBadge {...club} size={badgeSize} /> : teamBadge}
            </View>
          ) : null}
        </View>
      )}
      <Text
        variant="caption"
        numberOfLines={nameLines}
        adjustsFontSizeToFit
        minimumFontScale={NAME_MIN_SCALE}
        ellipsizeMode="clip"
        style={[styles.name, { maxWidth: nameWidth ?? size * pitchDisc.nameShare, color: nameColour }, !empty && { fontFamily: fonts.body.bold }]}>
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
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => pressed && styles.pressed}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  column: { alignItems: 'center', gap: space.xs },
  empty: { borderRadius: radius.pill, borderWidth: EMPTY_RING, backgroundColor: 'transparent' },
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
  pressed: { opacity: 0.7 },
});
