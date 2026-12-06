// R5c part 2: every restyled screen is also checked under the Accessibility
// settings (Settings > Accessibility): the dyslexia-friendly font, bold text
// and reduce motion, each in light and dark at 200% from the slider. Words
// follow the chosen font and weight and are never cut.
import { render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { flatStyle } from '@/components/ui/test-utils';
import type { DisplaySettings } from '@/lib/theme/build-theme';

import { phone } from '../r4c/scale';

type Setting = 'dyslexiaFont' | 'boldText' | 'reduceMotion';

const SETTINGS: readonly [string, Setting][] = [
  ['dyslexia font', 'dyslexiaFont'],
  ['bold text', 'boldText'],
  ['reduce motion', 'reduceMotion'],
];

/** [scheme, setting name, setting] for it.each. */
export const A11Y_CASES = (['light', 'dark'] as const).flatMap((scheme) =>
  SETTINGS.map(([name, key]) => [scheme, name, key] as const),
);

export async function showWith(ui: ReactElement, scheme: 'light' | 'dark', key: Setting) {
  phone.fontScale = 1;
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  const settings: Partial<DisplaySettings> = { appearance: scheme, textScale: 2, [key]: true };
  return render(<TestThemeProvider settings={settings}>{ui}</TestThemeProvider>);
}

/** The words are drawn in the font the setting asks for, and never cut. */
export function expectFollows(text: string, key: Setting) {
  for (const node of screen.getAllByText(text)) {
    expect(node.props.numberOfLines ?? 0).toBe(0);
    expect(node.props.ellipsizeMode).toBeUndefined();
    const family = String(flatStyle(node).fontFamily ?? '');
    if (key === 'dyslexiaFont') expect(family).toMatch(/^Lexend_/);
    if (key === 'boldText') expect(family).not.toMatch(/_400Regular$/);
  }
}
