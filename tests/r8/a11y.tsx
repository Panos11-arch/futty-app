// R8: the Accessibility settings every restyled R8 screen is checked with
// (Fixture chat, the profile sheet, Scan), on top of tests/r4c/scale.tsx's
// light and dark at 100% and 200%: the dyslexia-friendly font, Bold text and
// Reduce motion, each as Settings → Accessibility sets it.
import { render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';

import type { DisplaySettings } from '@/lib/theme/build-theme';

export type A11yName = 'Dyslexia-friendly font' | 'Bold text' | 'Reduce motion';

/** [name, settings] for it.each. */
export const A11Y_CASES: readonly (readonly [A11yName, Partial<DisplaySettings>])[] = [
  ['Dyslexia-friendly font', { dyslexiaFont: true }],
  ['Bold text', { boldText: true }],
  ['Reduce motion', { reduceMotion: true }],
] as const;

/** Renders with these Accessibility settings (light, 100%). */
export async function showWith(ui: ReactElement, settings: Partial<DisplaySettings>) {
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(<TestThemeProvider settings={settings}>{ui}</TestThemeProvider>);
}

function fontOf(text: string): string {
  return String(StyleSheet.flatten(screen.getAllByText(text)[0].props.style)?.fontFamily ?? '');
}

/** The text follows the setting: Lexend for the dyslexia font, a heavier
 *  weight than regular for Bold text. Reduce motion changes no font. */
export function expectFontFollows(text: string, name: A11yName) {
  const family = fontOf(text);
  if (name === 'Dyslexia-friendly font') expect(family).toMatch(/^Lexend_/);
  else if (name === 'Bold text') expect(family).not.toMatch(/_400Regular$/);
  else expect(family).not.toMatch(/^Lexend_/);
}
