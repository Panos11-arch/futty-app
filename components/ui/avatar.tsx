import { Image } from 'expo-image';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path, SvgXml } from 'react-native-svg';

import { Text, type TextVariant } from '@/components/ui/text';
import { kitColours, radius } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { ILLUSTRATION_SVGS } from '@/assets/avatars/illustrations';
import {
  PLAYER_BODY_SVG,
  PLAYER_FACE_SVG,
  PLAYER_FACIAL_HAIR_SVGS,
  PLAYER_HAIR_HEX,
  PLAYER_HAIR_SVGS,
  PLAYER_SKIN_HEX,
} from '@/assets/avatars/player-parts';
import {
  isAvatarIllustration,
  isAvatarPlayer,
  type AvatarIllustration,
  type AvatarKit,
  type AvatarLook,
} from '@/lib/avatar';
import { parsePlayerAvatar, type KitPattern, type PlayerAvatar } from '@/lib/avatar-player';

/** "Andreas Georgiou" -> "AG"; first letters of the first two words. */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');
}

export type AvatarProps = {
  name: string;
  photoUrl?: string | null;
  /** A12 and S18: the player's Futty kit or illustration (lib/avatar.ts avatarLook). Null or missing shows initials. */
  kit?: AvatarLook | null;
  size?: number;
  /** Ring in surface colour, used where avatars overlap. */
  ringed?: boolean;
};

/** A football shirt with sleeves and a V collar, in a 100 x 100 box. */
const SHIRT_PATH = 'M34 10 L44 7 Q50 17 56 7 L66 10 L92 27 L82 45 L72 39 L72 92 L28 92 L28 39 L18 45 L8 27 Z';

/** The shirt number's type style: the largest on the scale that fits the avatar. */
function numberVariant(size: number): TextVariant {
  if (size >= 88) return 'display';
  if (size >= 56) return 'title';
  if (size >= 40) return 'callout';
  return 'caption';
}

function KitShirt({ kit, size }: { kit: AvatarKit; size: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { shirt, label } = kitColours[kit.colour];
  // A white shirt needs an outline to show on the canvas background.
  const outlined = kit.colour === 'kitWhite';
  return (
    <View testID="avatar-kit" style={StyleSheet.absoluteFill}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Path
          testID="avatar-kit-shirt"
          d={SHIRT_PATH}
          fill={shirt}
          stroke={outlined ? colors.border : undefined}
          strokeWidth={outlined ? 3 : undefined}
          strokeLinejoin="round"
        />
      </Svg>
      <View style={styles.number}>
        <Text variant={numberVariant(size)} tabular allowFontScaling={false} style={{ color: label }}>
          {String(kit.number)}
        </Text>
      </View>
    </View>
  );
}

/** S18: one of the bundled illustrations, drawn from its SVG; no network. */
function IllustrationArt({ look, size }: { look: AvatarIllustration; size: number }) {
  return <SvgXml testID="avatar-illustration" xml={ILLUSTRATION_SVGS[look.illustration]} width={size} height={size} />;
}

/*
 * S18b: the footballer's shirt, drawn by us in Avataaars' 280 x 280 box
 * (inside its translate(8)), over the shoulders of PLAYER_BODY_SVG. Generic
 * colours and patterns only: no names, crests, sponsors or badges.
 */
const PLAYER_SHIRT = 'M32 280V271A72 72 0 0 1 104 199H108Q132 224 156 199H160A72 72 0 0 1 232 271V280Z';
const PLAYER_COLLAR = 'M108 199Q132 224 156 199';
const KIT_PATTERN_PATHS: Record<Exclude<KitPattern, 'plain'>, string> = {
  stripes: [28, 60, 92, 124, 156, 188, 220].map((x) => `M${x} 190h16v100h-16Z`).join(''),
  hoops: [213, 241, 269].map((y) => `M20 ${y}h230v14H20Z`).join(''),
  halves: 'M132 190h110v100H132Z',
  sash: 'M44 206L74 196L236 296L200 296Z',
};

/** A plain panel on the chest, behind the number, as printed on striped and hooped shirts. */
const NUMBER_PANEL = '<rect id="avatar-kit-number-panel" fill="__SHIRT__" x="102" y="224" width="60" height="40" rx="8"/>';

/**
 * The whole footballer as one SVG: head and neck, shirt, then face, hair and
 * facial hair. withNumber leaves room for the number on a patterned shirt.
 */
function playerXml(p: PlayerAvatar, outline: string | null, withNumber: boolean): string {
  const hair = (svg: string) => svg.split('__HAIR__').join(PLAYER_HAIR_HEX[p.hairColour]);
  const shirt = kitColours[p.primary].shirt;
  const trim = kitColours[p.secondary].shirt;
  const pattern =
    p.pattern === 'plain'
      ? '<g id="avatar-kit-plain"/>'
      : `<g id="avatar-kit-${p.pattern}" clip-path="url(#avatar-kit-shape)"><path d="${KIT_PATTERN_PATHS[p.pattern]}" fill="${trim}"/></g>`;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 280" fill="none"><g transform="translate(8)">',
    PLAYER_BODY_SVG.split('__SKIN__').join(PLAYER_SKIN_HEX[p.skin]),
    `<defs><clipPath id="avatar-kit-shape"><path d="${PLAYER_SHIRT}"/></clipPath></defs>`,
    `<path d="${PLAYER_SHIRT}" fill="${shirt}"/>`,
    pattern,
    withNumber && p.pattern !== 'plain' ? NUMBER_PANEL.replace('__SHIRT__', shirt) : '',
    `<path d="${PLAYER_COLLAR}" stroke="${trim}" stroke-width="6" stroke-linecap="round" fill="none"/>`,
    outline ? `<path d="${PLAYER_SHIRT}" stroke="${outline}" stroke-width="3" stroke-linejoin="round" fill="none"/>` : '',
    PLAYER_FACE_SVG,
    hair(PLAYER_HAIR_SVGS[p.hair]),
    hair(PLAYER_FACIAL_HAIR_SVGS[p.facialHair]),
    '</g></svg>',
  ].join('');
}

/** The number on the chest, or none where it would not fit. */
function playerNumberVariant(size: number): TextVariant | null {
  if (size >= 132) return 'title';
  if (size >= 88) return 'callout';
  if (size >= 72) return 'caption';
  return null;
}

function PlayerArt({ player, size }: { player: PlayerAvatar; size: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  // A white shirt needs an outline to show on the canvas background.
  const outline = player.primary === 'kitWhite' ? colors.border : null;
  const variant = playerNumberVariant(size);
  const xml = useMemo(() => playerXml(player, outline, !!variant), [player, outline, variant]);
  return (
    <>
      <SvgXml testID="avatar-player" xml={xml} width={size} height={size} />
      {variant ? (
        <View style={styles.playerNumber}>
          <Text variant={variant} tabular allowFontScaling={false} style={{ color: kitColours[player.primary].label }}>
            {String(player.number)}
          </Text>
        </View>
      ) : null}
    </>
  );
}

export function Avatar({ name, photoUrl, kit, size = 40, ringed = false }: AvatarProps) {
  const styles = useStyles();
  const box = [styles.circle, { width: size, height: size }, ringed && styles.ring];
  // S18b: a footballer with a choice that is missing or off the lists shows initials.
  const player = isAvatarPlayer(kit) ? parsePlayerAvatar(kit.player) : null;
  const shirt = kit && !isAvatarIllustration(kit) && !isAvatarPlayer(kit) ? kit : null;
  const number = player?.number ?? shirt?.number;
  const label = number ? `${name}, shirt ${number}` : name;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={box}>
      {photoUrl ? (
        <Image testID="avatar-photo" source={{ uri: photoUrl }} contentFit="cover" style={StyleSheet.absoluteFill} />
      ) : player ? (
        <PlayerArt player={player} size={size} />
      ) : isAvatarIllustration(kit) ? (
        <IllustrationArt look={kit} size={size} />
      ) : shirt ? (
        <KitShirt kit={shirt} size={size} />
      ) : (
        <Text variant="caption" tone="inkMuted" allowFontScaling={false}>
          {initials(name)}
        </Text>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  circle: {
    borderRadius: radius.pill,
    backgroundColor: colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  ring: { borderWidth: 2, borderColor: colors.surface },
  // The number sits on the shirt's chest, a little below the centre.
  number: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', paddingTop: '18%' },
  // S18b: the footballer's chest is the bottom quarter of the circle.
  playerNumber: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', paddingTop: '74%' },
}));
