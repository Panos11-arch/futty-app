import type { ReactNode } from 'react';
import { Text as RNText, StyleSheet, type StyleProp, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { tabular as tabularStyle, type ColorName, type TypeVariant } from '@/constants/futty-theme';
import { greekFamily, hasGreek, useTheme } from '@/lib/theme';

export type TextVariant = TypeVariant;
export type TextTone =
  | 'ink'
  | 'inkMuted'
  | 'muted'
  | 'brand'
  | 'positive'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'onBrand'
  | 'greenInk'
  | 'onNight'
  | 'onNightMuted';

/**
 * Which colour each tone draws in. Brand text is the darker `positive` green:
 * the logo green is never text on light backgrounds (spec 15 section 0.2).
 */
const toneColour: Record<TextTone, ColorName> = {
  ink: 'ink',
  inkMuted: 'muted',
  muted: 'muted',
  brand: 'positive',
  positive: 'positive',
  success: 'positive',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  onBrand: 'greenInk',
  greenInk: 'greenInk',
  onNight: 'onNight',
  onNightMuted: 'onNightMuted',
};

/** The colour a tone draws in, for icons that sit beside text. */
export function useToneColour(tone: TextTone): string {
  return useTheme().colors[toneColour[tone]];
}

export type TextProps = RNTextProps & {
  variant?: TextVariant;
  tone?: TextTone;
  /** Tabular figures, for prices, times and scores. */
  tabular?: boolean;
};

/** The text a Text draws itself; nested elements are Texts that pick their own font. */
function ownText(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  return Array.isArray(children) ? children.map(ownText).join('') : '';
}

/**
 * Text on the type scale. Font scaling stays on so Dynamic Type works, capped
 * so the phone's text size times ours never goes above 200%.
 *
 * Greek in Inter (decision D): Cairo and Lexend have no Greek letters, so text
 * with Greek letters in it is drawn in Inter at the same weight. Text without
 * them keeps exactly the style it had.
 */
export function Text({ variant = 'body', tone = 'ink', tabular = false, style, ...rest }: TextProps) {
  const { type, colors, maxFontSizeMultiplier } = useTheme();
  const styles: StyleProp<TextStyle>[] = [type[variant], { color: colors[toneColour[tone]] }, tabular && tabularStyle, style];
  if (hasGreek(ownText(rest.children))) {
    const family = StyleSheet.flatten(styles).fontFamily;
    if (family && greekFamily(family) !== family) styles.push({ fontFamily: greekFamily(family) });
  }
  return <RNText maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles} {...rest} />;
}
