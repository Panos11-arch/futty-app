/**
 * The single source of design tokens (docs/specs/15-design.md sections 0.2
 * and 0.3). Every colour has a light and a dark value. Screens never import
 * a palette or the type scale from here: they read the live theme through
 * useTheme() or makeStyles() (lib/theme), which applies the player's
 * Appearance and Accessibility settings. Spacing, radius, hairline and
 * tabular figures are the same in every theme and can be imported directly.
 */
import { StyleSheet } from 'react-native';

/** The tokens every palette has. Old names (brand, inkMuted…) are aliases. */
type BaseTokens = {
  /** Headings and body text */
  ink: string;
  /** Secondary text, captions */
  muted: string;
  /** Screen background behind cards */
  canvas: string;
  /** Cards, sheets */
  surface: string;
  /** A card on a card, menus */
  surfaceRaised: string;
  /** Inputs, steppers, stat tiles, quick-action circles */
  fill: string;
  /** Hairlines, card borders, dividers */
  border: string;
  /** Primary buttons, selected tabs, chips and toggles, active states. Never text on light. */
  green: string;
  /** Text and icons on green */
  greenInk: string;
  /** Selected backgrounds */
  greenSoft: string;
  /** Dark panels: player card top, league and Team of the Week headers */
  night: string;
  /** Text on night */
  onNight: string;
  /** Secondary text on night */
  onNightMuted: string;
  /** Translucent white pills (facts, chips) on the night hero panel (Futty Redesign 2) */
  onNightPill: string;
  /** The selected chip, segment or tab (Futty Redesign 2): night on light; a light pill on dark, where night and surface look the same */
  selectedFill: string;
  /** Text on selectedFill */
  onSelected: string;
  /** An icon on selectedFill: the logo green on night, a darker green on the light pill */
  selectedIcon: string;
  /** Green-ish text: paid, confirmed, links. #12804A on light, the logo green on dark. */
  positive: string;
  warning: string;
  warningLight: string;
  /** Errors, destructive text */
  danger: string;
  dangerLight: string;
  /** Destructive filled buttons */
  dangerFill: string;
  onDanger: string;
  info: string;
  infoLight: string;
  /** W / D / L result badges */
  formWin: string;
  onFormWin: string;
  formDraw: string;
  onFormDraw: string;
  formLoss: string;
  onFormLoss: string;
  /** The top rating (Player of the Week) badge */
  ratingTop: string;
  onRatingTop: string;
  /** The pitch drawings (Team of the Week, goals) */
  pitch: string;
  pitchLine: string;
  /** Behind sheets and modals */
  scrim: string;
  /** The floating tab bar pill (Futty Redesign 2) */
  tabBar: string;
  tabBarBorder: string;
  /** The selected tab's pill: selectedFill */
  tabSelectedBg: string;
  /** The selected tab's icon: selectedIcon. Its label is onSelected. */
  tabSelectedInk: string;
  /** The Card button (S2): Basic is a mint circle with a dark F */
  cardBasicBg: string;
  cardBasicLogo: string;
  /** Premium is a black circle with the neon F (the logo's own colour) */
  cardPremiumBg: string;
  /** The thin ring around the Premium circle: dark mode only */
  cardButtonRing: string;
  /**
   * Feature colours (Futty Night, Panos 11 December). Each feature keeps its
   * colour everywhere it appears, on small things only: tiles, icons, small
   * labels. Content cards stay neutral. <name> is the icon and label colour,
   * <name>Soft a tile or circle background, <name>Line a tile's thin border.
   */
  /** Pitches: Γήπεδα, Κλείσε γήπεδο */
  featurePitches: string;
  featurePitchesSoft: string;
  featurePitchesLine: string;
  /** Matches: Αγώνες, Βρες αγώνα */
  featureMatches: string;
  featureMatchesSoft: string;
  featureMatchesLine: string;
  /** Leagues: Πρωταθλήματα, tournaments */
  featureLeagues: string;
  featureLeaguesSoft: string;
  featureLeaguesLine: string;
  /** Events: Διοργανώσεις, La Rouleta */
  featureEvents: string;
  featureEventsSoft: string;
  featureEventsLine: string;
  /** Team of the Week: Ομάδα της εβδομάδας */
  featureTeamOfWeek: string;
  featureTeamOfWeekSoft: string;
  featureTeamOfWeekLine: string;
  /** Logo only (components/ui/futty-logo.tsx). Never UI. The F. */
  logoMint: string;
  /** Logo only. The Premium logo's background, and the dark-mode app icon,
   * launch screen and Kick-off background (pure black). */
  logoBlack: string;
  /** Logo only. The light-mode app icon, launch screen and Kick-off
   * background (pure white). */
  logoWhite: string;
};

export type Palette = BaseTokens & {
  /** Alias of muted */
  inkMuted: string;
  /** Alias of green: a fill, never text on light */
  brand: string;
  /** Alias of greenSoft */
  brandSoft: string;
  /** Alias of greenInk */
  onBrand: string;
  /** Alias of positive */
  success: string;
};

export type ColorName = keyof Palette;

/** Adds the old names, so screens written before S1 keep working. */
export function withAliases(base: BaseTokens): Palette {
  return {
    ...base,
    inkMuted: base.muted,
    brand: base.green,
    brandSoft: base.greenSoft,
    onBrand: base.greenInk,
    success: base.positive,
  };
}

const identity = { logoMint: '#00FF9C', logoBlack: '#000000', logoWhite: '#FFFFFF' } as const;

export const lightPalette: Palette = withAliases({
  ink: '#0B1215',
  muted: '#5B6470',
  canvas: '#F4F5F7',
  surface: '#FFFFFF',
  surfaceRaised: '#FFFFFF',
  fill: '#F1F3F5',
  border: '#E4E7EB',
  green: '#00FF9C',
  greenInk: '#03140C',
  greenSoft: 'rgba(0, 255, 156, 0.12)',
  night: '#05100B',
  onNight: '#FFFFFF',
  onNightMuted: '#8FA39A',
  onNightPill: 'rgba(255, 255, 255, 0.12)',
  selectedFill: '#05100B',
  onSelected: '#FFFFFF',
  selectedIcon: '#00FF9C',
  positive: '#12804A',
  warning: '#8A5C00',
  warningLight: '#FFF6DA',
  danger: '#B42318',
  dangerLight: '#FDE8E8',
  dangerFill: '#B42318',
  onDanger: '#FFFFFF',
  info: '#2456D6',
  infoLight: '#E6EEFE',
  formWin: '#00FF9C',
  onFormWin: '#03140C',
  formDraw: '#9CA3AF',
  onFormDraw: '#0B1215',
  formLoss: '#B42318',
  onFormLoss: '#FFFFFF',
  ratingTop: '#F5B800',
  onRatingTop: '#03140C',
  pitch: '#0F3D27',
  pitchLine: '#8FA79A',
  scrim: 'rgba(5, 16, 11, 0.55)',
  tabBar: '#FFFFFF',
  tabBarBorder: '#E4E7EB',
  tabSelectedBg: '#05100B',
  tabSelectedInk: '#00FF9C',
  cardBasicBg: '#00FF9C',
  cardBasicLogo: '#03140C',
  cardPremiumBg: '#000000',
  cardButtonRing: 'transparent',
  featurePitches: '#0B7A55',
  featurePitchesSoft: '#E7F2EE',
  featurePitchesLine: '#BBDACF',
  featureMatches: '#2763D1',
  featureMatchesSoft: '#E9EFFA',
  featureMatchesLine: '#C3D3F2',
  featureLeagues: '#8A5F00',
  featureLeaguesSoft: '#F3EFE6',
  featureLeaguesLine: '#DED2B8',
  featureEvents: '#B8185A',
  featureEventsSoft: '#F8E8EE',
  featureEventsLine: '#EBBED1',
  featureTeamOfWeek: '#6D4AE0',
  featureTeamOfWeekSoft: '#F0EDFC',
  featureTeamOfWeekLine: '#D6CCF6',
  ...identity,
});

/**
 * Futty Night, Panos 11 December: the Electric base plus the five feature
 * colours. The logo and Card button colours are the same as light mode's.
 */
export const darkPalette: Palette = withAliases({
  ink: '#E7EAF2',
  muted: '#9AA3B8',
  canvas: '#0C0F17',
  surface: '#151A26',
  surfaceRaised: '#1C2230',
  fill: '#1C2230',
  border: '#2A3142',
  green: '#14F0A0',
  greenInk: '#04140C',
  greenSoft: 'rgba(20, 240, 160, 0.15)',
  // Lighter than canvas and surface so night circles, pills and the hero
  // stay visible on dark cards (R2 review, 4 December). #163B40 rather than
  // the proposed #14363A, which was too close to surface (Panos, 11 December).
  night: '#163B40',
  onNight: '#E7EAF2',
  onNightMuted: '#A3C3C3',
  onNightPill: 'rgba(255, 255, 255, 0.12)',
  selectedFill: '#E7EAF2',
  onSelected: '#0C0F17',
  selectedIcon: '#0E7446',
  positive: '#4FF0B4',
  warning: '#FFC857',
  warningLight: '#2D2512',
  danger: '#FF7A8A',
  dangerLight: '#2E1520',
  dangerFill: '#CC3349',
  onDanger: '#FFFFFF',
  info: '#5CC8FF',
  infoLight: '#0E2438',
  formWin: '#14F0A0',
  onFormWin: '#04140C',
  formDraw: '#6C7488',
  onFormDraw: '#FFFFFF',
  formLoss: '#CC3349',
  onFormLoss: '#FFFFFF',
  ratingTop: '#FFC857',
  onRatingTop: '#04140C',
  pitch: '#0F3D27',
  pitchLine: '#8FA79A',
  scrim: 'rgba(0, 0, 0, 0.65)',
  tabBar: '#1C2230',
  tabBarBorder: '#2A3142',
  tabSelectedBg: '#E7EAF2',
  tabSelectedInk: '#0E7446',
  cardBasicBg: '#00FF9C',
  cardBasicLogo: '#03140C',
  cardPremiumBg: '#000000',
  cardButtonRing: '#00FF9C',
  featurePitches: '#6EE7B7',
  featurePitchesSoft: '#192B2C',
  featurePitchesLine: '#295047',
  featureMatches: '#82B4FF',
  featureMatchesSoft: '#1B2435',
  featureMatchesLine: '#2F405D',
  featureLeagues: '#FFD76E',
  featureLeaguesSoft: '#2C2922',
  featureLeaguesLine: '#554B31',
  featureEvents: '#FF8FB1',
  featureEventsSoft: '#2C202B',
  featureEventsLine: '#553545',
  featureTeamOfWeek: '#C4A8FF',
  featureTeamOfWeekSoft: '#242335',
  featureTeamOfWeekLine: '#433D5D',
  ...identity,
});

/** Accessibility → High contrast: stronger borders and secondary text. */
export const highContrast: Record<'light' | 'dark', Partial<BaseTokens>> = {
  light: { border: '#9AA3AD', tabBarBorder: '#9AA3AD', muted: '#3D4550' },
  dark: { border: '#46506A', tabBarBorder: '#46506A', muted: '#C3CAD8', onNightMuted: '#C9DEDE' },
};

/** The palette for a mode, with high contrast applied when asked. */
export function paletteFor(scheme: 'light' | 'dark', contrast = false): Palette {
  const base = scheme === 'dark' ? darkPalette : lightPalette;
  return contrast ? withAliases({ ...base, ...highContrast[scheme] }) : base;
}

/**
 * The light palette, for tests and lib code that need a fixed value. Screens
 * and components never import it: they use useTheme() (a guard checks).
 */
export const colors = lightPalette;

/**
 * A12: the 8 kit colours a player can pick for their avatar shirt
 * (components/ui/avatar.tsx). `label` is the shirt number's colour, tested
 * at 4.5:1 or more against `shirt` (constants/futty-theme.test.ts). The
 * names are what profiles.avatar_kit_colour stores; the database checks
 * them (supabase/migrations/*_pay_profile_avatar.sql). Avatars only, the
 * same in light and dark.
 */
export const kitColours = {
  kitRed: { shirt: '#C8102E', label: '#FFFFFF' },
  kitBlue: { shirt: '#1D428A', label: '#FFFFFF' },
  kitSky: { shirt: '#6CABDD', label: '#0B1215' },
  kitGreen: { shirt: '#00843D', label: '#FFFFFF' },
  kitYellow: { shirt: '#FFD100', label: '#0B1215' },
  kitOrange: { shirt: '#F57F20', label: '#0B1215' },
  kitBlack: { shirt: '#111111', label: '#FFFFFF' },
  kitWhite: { shirt: '#FFFFFF', label: '#0B1215' },
} as const;

export type KitColourName = keyof typeof kitColours;

/** Picker order. */
export const KIT_COLOUR_NAMES: readonly KitColourName[] = [
  'kitRed',
  'kitBlue',
  'kitSky',
  'kitGreen',
  'kitYellow',
  'kitOrange',
  'kitBlack',
  'kitWhite',
];

export type Weight = 'regular' | 'medium' | 'semiBold' | 'bold' | 'extraBold';
export type FontSet = Record<Weight, string>;

/**
 * Families as registered with useFonts() in app/_layout.tsx. Cairo, Inter
 * and Lexend are all under the SIL Open Font License 1.1.
 */
export const fontFamilies = {
  /** Everything except headings and numbers */
  inter: {
    regular: 'Inter_400Regular',
    medium: 'Inter_500Medium',
    semiBold: 'Inter_600SemiBold',
    bold: 'Inter_700Bold',
    extraBold: 'Inter_800ExtraBold',
  },
  /** Headings, numbers on cards and the wordmark */
  cairo: {
    regular: 'Cairo_400Regular',
    medium: 'Cairo_500Medium',
    semiBold: 'Cairo_600SemiBold',
    bold: 'Cairo_700Bold',
    extraBold: 'Cairo_800ExtraBold',
  },
  /** Accessibility → Dyslexia-friendly font, for both of the above */
  lexend: {
    regular: 'Lexend_400Regular',
    medium: 'Lexend_500Medium',
    semiBold: 'Lexend_600SemiBold',
    bold: 'Lexend_700Bold',
    extraBold: 'Lexend_800ExtraBold',
  },
} as const satisfies Record<string, FontSet>;

export type TypeStyle = { fontSize: number; lineHeight: number; fontFamily: string };

/** Which family and weight each step of the scale uses. */
export const typeSpec = {
  display: { size: 28, line: 38, family: 'heading', weight: 'bold' },
  title: { size: 22, line: 30, family: 'heading', weight: 'bold' },
  /** Big numbers on cards: scores, points, totals */
  number: { size: 22, line: 30, family: 'heading', weight: 'bold' },
  headline: { size: 17, line: 22, family: 'body', weight: 'semiBold' },
  body: { size: 16, line: 22, family: 'body', weight: 'regular' },
  callout: { size: 14, line: 20, family: 'body', weight: 'medium' },
  caption: { size: 13, line: 18, family: 'body', weight: 'medium' },
  /** The names under the tab bar icons: small enough that Community fits its
   *  fifth of the bar on a 360-point phone (Panos, 2 December). */
  tabLabel: { size: 11, line: 14, family: 'body', weight: 'medium' },
} as const satisfies Record<string, { size: number; line: number; family: 'heading' | 'body'; weight: Weight }>;

export type TypeVariant = keyof typeof typeSpec;
export type TypeScale = Record<TypeVariant, TypeStyle>;

/** Builds the type scale for a pair of families and a text scale. */
export function buildType(heading: FontSet, body: FontSet, scale = 1, bolder = false): TypeScale {
  const order: Weight[] = ['regular', 'medium', 'semiBold', 'bold', 'extraBold'];
  const step = (w: Weight) => (bolder ? order[Math.min(order.indexOf(w) + 1, order.length - 1)] : w);
  const out = {} as TypeScale;
  for (const [name, s] of Object.entries(typeSpec) as [TypeVariant, (typeof typeSpec)[TypeVariant]][]) {
    out[name] = {
      fontSize: Math.round(s.size * scale * 10) / 10,
      lineHeight: Math.round(s.line * scale * 10) / 10,
      fontFamily: (s.family === 'heading' ? heading : body)[step(s.weight)],
    };
  }
  return out;
}

/** The default type scale (Cairo + Inter, 100%), for tests and lib code. Screens use useTheme(). */
export const type: TypeScale = buildType(fontFamilies.cairo, fontFamilies.inter);

/** Spread onto any type style that shows prices, times or scores. */
export const tabular = { fontVariant: ['tabular-nums'] as 'tabular-nums'[] };

/** 4-point grid: 16 side gutter, 12 between cards, 24 between sections. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/**
 * Cards 24 and the one night hero panel 28 (Futty Redesign 2); square-ish
 * controls 12, small tiles 10, sheet tops 24. Buttons, chips, inputs and
 * rows are pills.
 */
export const radius = { card: 24, hero: 28, control: 12, chip: 10, sheet: 24, pill: 999 } as const;

/**
 * Heights of the pill and circle shapes (Futty Redesign 2, README style
 * rules). Buttons: lg is the one main action, md secondary, sm inside a card
 * (with hitSlop up to 44). Circles: md for icon-only actions, quick for the
 * quick-action row, fab for the floating +.
 */
export const controlSize = {
  pill: { lg: 52, md: 44, sm: 34 },
  chip: 38,
  input: 48,
  circle: { md: 44, quick: 62, fab: 56 },
} as const;

/** The one shadow: y 2, blur 8, 6% black. Floating things only (FAB, sheets); cards use a border. */
export const shadow = { boxShadow: '0px 2px 8px rgba(0, 0, 0, 0.06)' } as const;

/** A softer, wider shadow for things that float over the canvas: the tab bar pill and the floating + (Futty Redesign 2). */
export const floatShadow = { boxShadow: '0px 8px 24px rgba(5, 16, 11, 0.12)' } as const;

export const hairline = StyleSheet.hairlineWidth;

/** The pitch player's circle (components/ui/player-disc.tsx) by players per
 *  side: smaller as the line-up grows, SofaScore style, so 11 fit across an
 *  iPhone SE. The badges in its corners are a share of it. */
export const pitchDisc = {
  size: { 5: 64, 6: 60, 7: 56, 8: 52, 9: 48, 10: 46, 11: 44 },
  /** The club or team badge, bottom right. */
  badgeShare: 0.42,
  /** The name under the circle may be this much wider than the circle. */
  nameShare: 1.7,
} as const;

/** Players per side a pitch line-up is drawn for. */
export type PitchPlayers = keyof typeof pitchDisc.size;

/** IBM Plex Mono, loaded in app/_layout.tsx, for codes only (the check-in
 *  code). Everything else uses the families in `type`. */
export const mono = {
  medium: 'IBMPlexMono_500Medium',
  semiBold: 'IBMPlexMono_600SemiBold',
} as const;
