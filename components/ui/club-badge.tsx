// A club's badge: an ORIGINAL round badge, never the club's real crest. The
// club's first colour fills it, its second makes the ring, and a short code
// of up to 3 letters (RMA) sits in the middle in whichever ink reads on the
// fill. Without colours it takes one of Futty's kit colours, picked from the
// club id, so the same club always gets the same one.
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { Text, type TextVariant } from '@/components/ui/text';
import { hairline, KIT_COLOUR_NAMES, kitColours, type KitColourName } from '@/constants/futty-theme';
import { useTheme } from '@/lib/theme';

export type ClubBadgeProps = {
  /** Picks the fallback colour, so it's always the same for a club. */
  clubId: string;
  /** Its short code (up to 3 letters); from the name when not given. */
  code?: string | null;
  name?: string | null;
  /** The club's two colours (#RRGGBB), first the fill, then the ring. */
  colours?: readonly [string, string] | null;
  size: number;
  testID?: string;
};

/** Words that aren't part of a club's own name. */
const GENERIC = new Set(['FC', 'CF', 'AC', 'SC', 'AFC', 'FK', 'SK', 'CD', 'CA', 'SV', 'AS', 'SS', 'THE', 'DE', 'OF']);

/** "RMA" from a code; else the initials of the name ("Real Madrid" → "RM"), or its first 3 letters. */
export function clubCode(code: string | null | undefined, name: string | null | undefined): string {
  const letters = (s: string) => s.normalize('NFD').replace(/[^A-Za-z0-9 ]/g, '').toUpperCase();
  if (code && letters(code).replace(/ /g, '')) return letters(code).replace(/ /g, '').slice(0, 3);
  const words = letters(name ?? '').split(/\s+/).filter(Boolean);
  const own = words.filter((w) => !GENERIC.has(w));
  const pick = own.length > 0 ? own : words;
  if (pick.length >= 2) return pick.map((w) => w[0]).join('').slice(0, 3);
  return (pick[0] ?? '').slice(0, 3);
}

/** The kit colour a club without colours gets: the same every time. */
export function clubFallbackKit(clubId: string): KitColourName {
  let hash = 0;
  for (let i = 0; i < clubId.length; i += 1) hash = (hash * 31 + clubId.charCodeAt(i)) >>> 0;
  return KIT_COLOUR_NAMES[hash % KIT_COLOUR_NAMES.length];
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Relative luminance of #RRGGBB (WCAG). */
function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** The ink for a code on a fill: the dark kit label on light fills, the light one on dark. */
export function badgeInk(fill: string): string {
  return luminance(fill) > 0.4 ? kitColours.kitWhite.label : kitColours.kitBlack.label;
}

function codeVariant(size: number): TextVariant {
  if (size >= 56) return 'headline';
  if (size >= 36) return 'callout';
  return 'caption';
}

export function ClubBadge({ clubId, code, name, colours, size, testID }: ClubBadgeProps) {
  const { colors } = useTheme();
  const own = colours && HEX.test(colours[0]) && HEX.test(colours[1]) ? colours : null;
  const kit = kitColours[clubFallbackKit(clubId)];
  const fill = own ? own[0] : kit.shirt;
  const ring = own ? own[1] : kit.shirt;
  const ink = own ? badgeInk(fill) : kit.label;
  const shown = clubCode(code, name);

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={name ? `${name} badge` : `${shown} badge`}
      style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Circle cx={50} cy={50} r={50} fill={ring} stroke={colors.border} strokeWidth={hairline} />
        <Circle cx={50} cy={50} r={40} fill={fill} />
      </Svg>
      <View style={styles.centre} pointerEvents="none">
        <Text variant={codeVariant(size)} numberOfLines={1} adjustsFontSizeToFit style={{ color: ink }}>
          {shown}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
});
