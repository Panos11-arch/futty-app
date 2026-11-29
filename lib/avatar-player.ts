// S18b: the footballer avatar ('player' style). Only these choices are
// stored, never an image, and the server accepts exactly these lists (S18b
// PR 2 checks them; lib/avatar-player.test.ts keeps the bundled parts in
// assets/avatars/player-parts.ts in sync with them). The face is Avataaars
// (see assets/avatars/LICENSE.md); the kit is drawn by components/ui/avatar.tsx
// in generic colours and patterns only: no names, crests or sponsors.
import type { KitColourName } from '@/constants/futty-theme';
import { isKitColour, isShirtNumber } from '@/lib/avatar';

/** Lightest to darkest. */
export const PLAYER_SKIN_TONES = ['tone1', 'tone2', 'tone3', 'tone4', 'tone5'] as const;

/** Avataaars hair styles; 'none' is no hair. Hats, hijab and turban are not hair styles, so they are left out. */
export const PLAYER_HAIR_STYLES = [
  'none',
  'shortFlat',
  'shortRound',
  'shortWaved',
  'shortCurly',
  'theCaesar',
  'theCaesarAndSidePart',
  'sides',
  'shavedSides',
  'frizzle',
  'fro',
  'froBand',
  'dreads',
  'dreads01',
  'dreads02',
  'shaggy',
  'shaggyMullet',
  'curly',
  'curvy',
  'bob',
  'bun',
  'bigHair',
  'frida',
  'longButNotTooLong',
  'miaWallace',
  'straight01',
  'straight02',
  'straightAndStrand',
] as const;

export const PLAYER_HAIR_COLOURS = [
  'black',
  'brownDark',
  'brown',
  'auburn',
  'blonde',
  'blondeGolden',
  'red',
  'platinum',
  'silverGray',
  'pastelPink',
] as const;

/** Under-18s never get a choice here (S18b): the builder hides it and the server keeps 'none'. */
export const PLAYER_FACIAL_HAIR = [
  'none',
  'beardLight',
  'beardMedium',
  'beardMajestic',
  'moustacheFancy',
  'moustacheMagnum',
] as const;

export const KIT_PATTERNS = ['plain', 'stripes', 'hoops', 'halves', 'sash'] as const;

export type PlayerSkinTone = (typeof PLAYER_SKIN_TONES)[number];
export type PlayerHairStyle = (typeof PLAYER_HAIR_STYLES)[number];
export type PlayerHairColour = (typeof PLAYER_HAIR_COLOURS)[number];
export type PlayerFacialHair = (typeof PLAYER_FACIAL_HAIR)[number];
export type KitPattern = (typeof KIT_PATTERNS)[number];

/** Everything a player picks in the builder. */
export type PlayerAvatar = {
  skin: PlayerSkinTone;
  hair: PlayerHairStyle;
  hairColour: PlayerHairColour;
  facialHair: PlayerFacialHair;
  /** Shirt colour; the same list as avatar_kit_colour. */
  primary: KitColourName;
  /** Pattern and collar colour. */
  secondary: KitColourName;
  pattern: KitPattern;
  /** 1 to 99, as avatar_number. */
  number: number;
};

/** What components/ui/avatar.tsx draws for the 'player' style. */
export type AvatarPlayer = { player: PlayerAvatar };

function oneOf<T extends string>(list: readonly T[]) {
  const set: ReadonlySet<string> = new Set(list);
  return (value: unknown): value is T => typeof value === 'string' && set.has(value);
}

export const isPlayerSkinTone = oneOf(PLAYER_SKIN_TONES);
export const isPlayerHairStyle = oneOf(PLAYER_HAIR_STYLES);
export const isPlayerHairColour = oneOf(PLAYER_HAIR_COLOURS);
export const isPlayerFacialHair = oneOf(PLAYER_FACIAL_HAIR);
export const isKitPattern = oneOf(KIT_PATTERNS);

/** The choices when every one is on its list, else null (the avatar then shows initials). */
export function parsePlayerAvatar(value: unknown): PlayerAvatar | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (
    !isPlayerSkinTone(v.skin) ||
    !isPlayerHairStyle(v.hair) ||
    !isPlayerHairColour(v.hairColour) ||
    !isPlayerFacialHair(v.facialHair) ||
    !isKitColour(v.primary) ||
    !isKitColour(v.secondary) ||
    !isKitPattern(v.pattern) ||
    !isShirtNumber(v.number)
  ) {
    return null;
  }
  return {
    skin: v.skin,
    hair: v.hair,
    hairColour: v.hairColour,
    facialHair: v.facialHair,
    primary: v.primary,
    secondary: v.secondary,
    pattern: v.pattern,
    number: v.number,
  };
}
