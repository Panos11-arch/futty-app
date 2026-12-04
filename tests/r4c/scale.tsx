// R4c: the checks every restyled screen gets (part B), as R4b's
// tests/rankings/shared-parts.test.tsx does: light and dark, at 100%, 200%
// from the app's text-size slider and 200% from the phone's own text size.
// A test file mocks useWindowDimensions with windowDimensionsMock() so the
// phone's font scale follows show().
import { render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';

import { paletteFor, space } from '@/constants/futty-theme';

/** The phone's font scale that the mocked useWindowDimensions reports. */
export const phone = { fontScale: 1 };

export function windowDimensionsMock() {
  return {
    __esModule: true,
    default: () => ({ width: 375, height: 667, scale: 2, fontScale: phone.fontScale }),
  };
}

const SCALES = [
  ['100%', 1, 1],
  ['200% from the slider', 2, 1],
  ['200% from the phone', 1, 2],
] as const;
const SCHEMES = ['light', 'dark'] as const;

/** [scheme, label, slider, phone] for it.each. */
export const CASES = SCHEMES.flatMap((scheme) => SCALES.map(([label, slider, p]) => [scheme, label, slider, p] as const));

export type Scheme = (typeof SCHEMES)[number];

export async function show(ui: ReactElement, scheme: Scheme, slider: number, phoneScale: number) {
  phone.fontScale = phoneScale;
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(
    <TestThemeProvider settings={{ textScale: slider, appearance: scheme }} system={{ fontScale: phoneScale }}>
      {ui}
    </TestThemeProvider>,
  );
}

export const palette = (scheme: Scheme) => paletteFor(scheme);

/** A name, score or rating that matters is never cut: no line limit and no "…". */
export function expectNotCut(text: string) {
  for (const node of screen.getAllByText(text)) {
    expect(node.props.numberOfLines ?? 0).toBe(0);
    expect(node.props.ellipsizeMode).toBeUndefined();
  }
}

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };

/** Every rendered scroll view, outermost first. */
function scrollViews(): Node[] {
  const found: Node[] = [];
  const walk = (n: Node | Node[] | string | null) => {
    if (!n || typeof n === 'string') return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (n.type === 'RCTScrollView') found.push(n);
    (n.children ?? []).forEach(walk);
  };
  walk(screen.toJSON() as Node | Node[] | null);
  return found;
}

/** Part B: the screen's scroller leaves room under its last card, so it is
 *  never hidden under the floating tab bar or the home indicator. */
export function expectLastCardClear(min: number = space.xxl) {
  const [outer] = scrollViews();
  expect(outer).toBeTruthy();
  const style = (StyleSheet.flatten(outer.props.contentContainerStyle as object) ?? {}) as { paddingBottom?: number };
  expect(Number(style.paddingBottom ?? 0)).toBeGreaterThanOrEqual(min);
}

/** No sideways scroll: the screen's scroller is vertical. */
export function expectNoSidewaysScroll() {
  const [outer] = scrollViews();
  expect(outer.props.horizontal).toBeFalsy();
}
