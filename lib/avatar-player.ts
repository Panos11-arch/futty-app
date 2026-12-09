// S18b: the footballer avatar ('player' style). Only these choices are
// stored, never an image, and the server accepts exactly these lists (S18b
// PR 2 checks them; lib/avatar-player.test.ts keeps the bundled parts in
// assets/avatars/player-parts.ts in sync with them). The face is Avataaars
// (see assets/avatars/LICENSE.md); the kit is drawn by components/ui/avatar.tsx
// in generic colours and patterns only: no names, crests or sponsors.
import { KIT_COLOUR_NAMES, type KitColourName } from '@/constants/futty-theme';
import { t } from '@/lib/i18n';
import { avatarLook, isAvatarPlayer, isKitColour, isShirtNumber, type AvatarFields, type AvatarRow } from '@/lib/avatar';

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

/** S18b PR 2: what avatar_player holds. The shirt colour and number live in avatar_kit_colour and avatar_number. */
export type PlayerAvatarStored = Pick<PlayerAvatar, 'skin' | 'hair' | 'hairColour' | 'facialHair' | 'secondary' | 'pattern'>;

// ---- The builder (app/edit-avatar.tsx) --------------------------------------

// N4b-3b: each choice's name is read when it's shown, in the player's
// language (profile.avatar.<group>.<value>); the stored value never changes.

/** Skin tones are named by number only, lightest to darkest. */
export function skinLabel(tone: PlayerSkinTone): string {
  return t(`profile.avatar.skin.${tone}`);
}

export function hairLabel(style: PlayerHairStyle): string {
  return t(`profile.avatar.hair.${style}`);
}

export function hairColourLabel(colour: PlayerHairColour): string {
  return t(`profile.avatar.hairColour.${colour}`);
}

export function facialHairLabel(value: PlayerFacialHair): string {
  return t(`profile.avatar.facialHair.${value}`);
}

export function patternLabel(pattern: KitPattern): string {
  return t(`profile.avatar.pattern.${pattern}`);
}

/** A new footballer's shirt number when the player has none saved (as a new kit, A12). */
export const DEFAULT_PLAYER_NUMBER = 10;

/**
 * Where the builder starts: a saved footballer as it is; otherwise a new one
 * in the player's saved kit colour and number (decided by Dimitris, 29 Nov).
 */
export function defaultPlayerAvatar(row: AvatarRow): PlayerAvatar {
  const look = avatarLook(row);
  if (isAvatarPlayer(look)) return look.player;
  const primary = isKitColour(row?.avatar_kit_colour) ? row.avatar_kit_colour : KIT_COLOUR_NAMES[0];
  return {
    skin: 'tone3',
    hair: 'shortFlat',
    hairColour: 'brownDark',
    facialHair: 'none',
    primary,
    secondary: primary === 'kitWhite' ? 'kitBlack' : 'kitWhite',
    pattern: 'plain',
    number: isShirtNumber(row?.avatar_number) ? row.avatar_number : DEFAULT_PLAYER_NUMBER,
  };
}

/** The columns a footballer saves: exactly the six choices in avatar_player, as the server allows. */
export function playerAvatarFields(p: PlayerAvatar): AvatarFields {
  return {
    avatar_style: 'player',
    avatar_kit_colour: p.primary,
    avatar_number: p.number,
    avatar_illustration: null,
    avatar_player: {
      skin: p.skin,
      hair: p.hair,
      hairColour: p.hairColour,
      facialHair: p.facialHair,
      secondary: p.secondary,
      pattern: p.pattern,
    },
  };
}

/** "Use my initials": every look column cleared. */
export const INITIALS_FIELDS: AvatarFields = {
  avatar_style: 'initials',
  avatar_kit_colour: null,
  avatar_number: null,
  avatar_illustration: null,
  avatar_player: null,
};
