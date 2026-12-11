// N4b-2 look change (needs Panos's OK): Home's quick actions choose their
// layout from the widest single word, measured in a hidden copy before they
// show, so a label wraps between words only and nothing moves after. 9A
// Futty Night: two by two feature tiles while the word fits half the row
// (less the tile's padding), else one row each; four across is gone. Widths are the app's own font's (tests/font-metrics),
// on a 375-point phone (343 points between Home's 16-point gutters), in
// English and Greek at 100% and 200%. Order and testIDs never change.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { FEATURE_LOOK } from '@/components/ui/feature-colours';
import { QUICK_ACTIONS, QUICK_TILE_PADDING, QuickActions, quickLayout, type QuickLayout } from '@/components/home/quick-actions';
import { flatStyle } from '@/components/ui/test-utils';
import { paletteFor, type as typeScale } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import { textWidth } from '@/tests/font-metrics';
import { CASES, show } from '@/tests/r4c/scale';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
// The icon as a plain view that keeps its name and colour.
jest.mock('@/components/ui/icon-symbol', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    IconSymbol: ({ name, color }: { name: string; color: string }) => <View testID={`icon-${name}`} {...({ color } as object)} />,
  };
});
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);

/** Home's row on a 375-point phone: the screen less its two 16-point gutters. */
const ROW = 375 - 2 * 16;
const IDS = ['tab-book', 'home-action-find-match', 'home-action-leagues', 'home-action-event'];
/** The caption the labels use, in the app's font (Inter, which has Greek: decision D). */
const FAMILY = typeScale.caption.fontFamily;

const wordWidth = (word: string, scale: number) => textWidth(word, FAMILY, typeScale.caption.fontSize * scale);
const widestWord = (scale: number) =>
  Math.max(...QUICK_ACTIONS.flatMap((a) => a.label.split(/\s+/)).map((w) => wordWidth(w, scale)));

afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

describe('which layout, from the real widths', () => {
  it.each([
    ['en', 1, 'two'],
    ['en', 2, 'two'], // "Leagues" is 106 points: fits a tile
    ['el', 1, 'two'], // "Πρωταθλήματα" is 99 points
    ['el', 2, 'rows'], // and 199 points: wider than a tile
  ] as const)('%s at %sx: %s', async (lang, scale, expected) => {
    await act(() => i18n.changeLanguage(lang));
    expect(quickLayout(ROW, widestWord(scale))).toBe(expected);
  });

  it('two by two whenever every word fits inside a half-row tile', () => {
    const inside = (ROW - 8) / 2 - 2 * QUICK_TILE_PADDING;
    expect(quickLayout(ROW, 0)).toBe('two');
    expect(quickLayout(ROW, inside)).toBe('two');
    expect(quickLayout(ROW, inside + 1)).toBe('rows');
  });
});

/** What the phone would report: the row's width, then each hidden word's. */
async function layOut(scale: number) {
  await fireEvent(screen.getByTestId('quick-actions'), 'layout', { nativeEvent: { layout: { width: ROW, height: 100 } } });
  const measure = screen.getByTestId('quick-actions-measure', { includeHiddenElements: true });
  for (const word of new Set(QUICK_ACTIONS.flatMap((a) => a.label.split(/\s+/)))) {
    const node = screen.getAllByText(word, { includeHiddenElements: true }).find((n) => {
      for (let p = n.parent; p; p = p.parent) if (p === measure) return true;
      return false;
    });
    await fireEvent(node!, 'layout', { nativeEvent: { layout: { width: wordWidth(word, scale), height: 18 } } });
  }
}

const shownLayout = (): QuickLayout => {
  const id = ['two', 'rows'].find((l) => screen.queryByTestId(`quick-actions-${l}`));
  return id as QuickLayout;
};

describe.each(CASES)('%s, %s', (scheme, _label, slider, phoneScale) => {
  const scale = Math.min(slider * phoneScale, 2);

  it.each(['en', 'el'] as const)('%s: hidden until measured, then the chosen layout, same order and testIDs', async (lang) => {
    await act(() => i18n.changeLanguage(lang));
    const view = await show(<QuickActions />, scheme, slider, phoneScale);
    // Not shown before the words are measured: nothing jumps into place.
    expect(flatStyle(screen.getByTestId('quick-actions-two')).opacity).toBe(0);
    await layOut(scale);
    const expected = quickLayout(ROW, widestWord(scale));
    expect(shownLayout()).toBe(expected);
    const shown = screen.getByTestId(`quick-actions-${expected}`);
    expect(flatStyle(shown).opacity).toBeUndefined();
    expect(screen.getAllByRole('button').map((b) => b.props.testID)).toEqual(IDS);
    expect(screen.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(QUICK_ACTIONS.map((a) => a.label));
    // Labels wrap between words only: no line cap, no "…".
    for (const label of QUICK_ACTIONS.map((a) => a.label)) {
      const node = screen.getByText(label);
      expect(node.props.numberOfLines ?? 0).toBe(0);
      expect(node.props.ellipsizeMode).toBeUndefined();
    }
    const palette = paletteFor(scheme);
    if (expected === 'rows') {
      // A pill row each, its feature circle in front; no tiles.
      expect(screen.queryAllByTestId('quick-action-tile-icon', { includeHiddenElements: true })).toHaveLength(0);
      expect(screen.getAllByTestId('list-row-chevron', { includeHiddenElements: true })).toHaveLength(4);
      for (const quick of QUICK_ACTIONS) {
        const icon = screen.getByTestId(`icon-${quick.icon}`, { includeHiddenElements: true });
        expect(icon.props.color).toBe(palette[FEATURE_LOOK[quick.feature].ink]);
        expect(flatStyle(icon.parent!).backgroundColor).toBe(palette[FEATURE_LOOK[quick.feature].soft]);
      }
    } else {
      const width = (ROW - 8) / 2;
      for (const id of IDS) expect(flatStyle(screen.getByTestId(id)).width).toBeCloseTo(width);
      expect(screen.getAllByTestId('quick-action-tile-icon', { includeHiddenElements: true })).toHaveLength(4);
      // Every word fits inside its tile.
      expect(widestWord(scale)).toBeLessThanOrEqual(width - 2 * QUICK_TILE_PADDING);
    }
    // Nothing moves after: the same widths reported again keep it.
    await layOut(scale);
    expect(shownLayout()).toBe(expected);
    await fireEvent.press(screen.getByTestId('home-action-leagues'));
    expect(router.push).toHaveBeenLastCalledWith('/leagues');
    await view.unmount();
  });
});

it('a language switch measures again and picks again', async () => {
  const view = await show(<QuickActions />, 'light', 1, 1);
  await layOut(1);
  expect(shownLayout()).toBe('two');
  expect(flatStyle(screen.getByTestId('quick-actions-two')).opacity).toBeUndefined();
  await act(() => i18n.changeLanguage('el'));
  // The new words aren't measured yet: hidden, never a half-chosen layout.
  expect(flatStyle(screen.getByTestId('quick-actions-two')).opacity).toBe(0);
  await layOut(1);
  expect(shownLayout()).toBe('two');
  await view.unmount();
});
