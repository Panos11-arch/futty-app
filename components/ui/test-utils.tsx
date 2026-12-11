// Shared Jest helpers for components/ui tests. Not used by the app.
import {
  StyleSheet,
  unstable_batchedUpdates,
  type ImageStyle,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

type AnyStyle = ViewStyle & TextStyle & ImageStyle;

/** The flattened style of a host element, for asserting on tokens. */
export function flatStyle(element: { props: { style?: unknown } }): AnyStyle {
  return (StyleSheet.flatten(element.props.style as StyleProp<AnyStyle>) ?? {}) as AnyStyle;
}

/**
 * Load heavy modules when the test file loads, not in the first test.
 *
 * babel-preset-expo's lazy imports load a module on first use, which in a
 * component test is the first render, inside the first test's 5 s timeout.
 * On a cold transform cache (every CI run) that first render can cost more
 * than the whole budget: React Native's Modal takes ~10 s to transform and
 * load, expo-image ~3 s, and the first Animated or native view pulls in
 * React Native's renderer (ReactNativeRenderer-dev, over 1 MB, ~5 s).
 * Call this at the top of a test file with the heavy imports; it also loads
 * the renderer. File loading has no timeout.
 */
export function loadWithFile(...modules: unknown[]) {
  modules.forEach((m, i) => {
    if (m == null) throw new Error(`loadWithFile: module ${i} did not load`);
  });
  // A no-op batch makes React Native require its renderer now.
  unstable_batchedUpdates(() => {});
}

/**
 * Stand-in for components/ui/icon-symbol, for jest.mock. The first render of
 * the real native SymbolView pulls in ~110 React Native files, about 5 s on a
 * cold cache, inside whichever test renders an icon first. Icons are
 * decorative (labels live on the buttons), so tests draw a plain View tagged
 * with the icon's name:
 *
 *   jest.mock('@/components/ui/icon-symbol', () =>
 *     jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
 *   );
 */
export function iconSymbolMock() {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { IconSymbol: ({ name }: { name: string }) => <View testID={`icon-${name}`} /> };
}

/**
 * Wraps a component in a theme built from these display settings, so a test
 * can render it in dark mode, high contrast, colour-blind mode and so on:
 *
 *   await render(withTheme(<Button label="Pay" onPress={f} />, { appearance: 'dark' }));
 */
export function withTheme(
  ui: import('react').ReactElement,
  settings: Partial<import('@/lib/theme/build-theme').DisplaySettings> = {},
) {
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>(
    '@/lib/theme/theme-provider',
  );
  return <TestThemeProvider settings={settings}>{ui}</TestThemeProvider>;
}

/**
 * Jest has no text layout, so wrap tests (UI-WRAP) estimate a word's width
 * from the font size the Text really renders at: 0.6 em a letter, about
 * Inter's average for Greek and Latin. At 200% the font size doubles, so the
 * estimate does too.
 */
export const GLYPH_EM = 0.6;

/** The words of a label (it may wrap between them, never inside one). */
export const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

type HostText = { props: { children?: unknown; style?: unknown } };

/** A host Text's own string. */
export function textOf(element: HostText): string {
  const { children } = element.props;
  return Array.isArray(children) ? children.join('') : String(children ?? '');
}

/** The estimated one-line width of a host Text (or a piece of it), at its rendered font size. */
export function estimatedWidth(element: HostText, text = textOf(element)): number {
  const fontSize = Number(flatStyle(element).fontSize ?? 14);
  return Math.ceil(text.length * fontSize * GLYPH_EM);
}

/** The widest word of a host Text, estimated. */
export function widestWord(element: HostText): number {
  return Math.max(...wordsOf(textOf(element)).map((word) => estimatedWidth(element, word)));
}

/** A layout event with this width, for fireEvent(element, 'layout', …). */
export const layoutEvent = (width: number, height = 40) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });

/** No ellipsis and no shrinking: what a name, title or amount must never get. */
export function neverCut(element: { props: Record<string, unknown> }) {
  return element.props.numberOfLines == null && element.props.ellipsizeMode == null && !element.props.adjustsFontSizeToFit;
}

/** An iPhone 13/14's content width: 390, less the screen's 16 each side. */
export const PHONE_CONTENT = 358;

/**
 * Lays a SegmentedControl out as a phone would (the track's width, then each
 * hidden word at its estimated width) and lists, for every tab, the words
 * that would be split mid-word or cut, from the rendered styles. Empty when
 * every label wraps between words only.
 */
export async function segmentProblems(trackLabel: string | RegExp, trackWidth = PHONE_CONTENT): Promise<string[]> {
  const { fireEvent, screen, within } = jest.requireActual<typeof import('@testing-library/react-native')>(
    '@testing-library/react-native',
  );
  await fireEvent(screen.getByLabelText(trackLabel), 'layout', layoutEvent(trackWidth));
  for (const word of screen.queryAllByTestId('segmented-word', { includeHiddenElements: true })) {
    await fireEvent(word, 'layout', layoutEvent(estimatedWidth(word)));
  }
  const track = screen.getByLabelText(trackLabel);
  const trackStyle = flatStyle(track);
  const inner = trackWidth - 2 * Number(trackStyle.borderWidth ?? 0) - 2 * Number(trackStyle.padding ?? 0);
  const gap = Number(trackStyle.gap ?? 0);
  const tabs = within(track).getAllByRole('tab');
  return tabs.flatMap((tab) => {
    const style = flatStyle(tab);
    const outer =
      typeof style.width === 'number'
        ? style.width
        : trackStyle.flexDirection === 'column'
          ? inner
          : (inner - gap * (tabs.length - 1)) / tabs.length;
    const slot = outer - 2 * Number(style.paddingHorizontal ?? 0);
    const text = within(tab).getByText(/./);
    const label = textOf(text);
    const widest = widestWord(text);
    return [
      ...(slot >= widest ? [] : [`"${label}" needs ${widest} pt, its segment gives ${Math.floor(slot)}: split mid-word`]),
      ...(neverCut(text) ? [] : [`"${label}" is cut`]),
    ];
  });
}

/**
 * The height a finger can hit: the element's height (or minHeight) plus its
 * hitSlop above and below. Pills smaller than 44 (sm buttons, chips) make up
 * the difference with hitSlop.
 */
export function touchHeight(element: { props: { style?: unknown; hitSlop?: unknown } }): number {
  const style = flatStyle(element);
  const own = Number(style.height ?? style.minHeight ?? 0);
  const slop = element.props.hitSlop as number | { top?: number; bottom?: number } | undefined;
  if (typeof slop === 'number') return own + 2 * slop;
  return own + (slop?.top ?? 0) + (slop?.bottom ?? 0);
}
