// N4b-2 look change (needs Panos's OK): Home's quick actions choose four
// across, two by two or one row each from the widest single word, measured in
// a hidden copy before they show, so a label wraps between words only and
// nothing moves after. Widths are the app's own font's (tests/font-metrics),
// on a 375-point phone (343 points between Home's 16-point gutters), in
// English and Greek at 100% and 200%. Order and testIDs never change.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { QUICK_ACTIONS, QuickActions, quickLayout, type QuickLayout } from '@/components/home/quick-actions';
import { flatStyle } from '@/components/ui/test-utils';
import { type as typeScale } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import { textWidth } from '@/tests/font-metrics';
import { CASES, show } from '@/tests/r4c/scale';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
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
    ['en', 1, 'four'],
    ['en', 2, 'two'], // "Leagues" is 106 points: wider than a quarter
    ['el', 1, 'two'], // "Πρωταθλήματα" is 99 points: wider than a quarter
    ['el', 2, 'rows'], // and 199 points: wider than half
  ] as const)('%s at %sx: %s', async (lang, scale, expected) => {
    await act(() => i18n.changeLanguage(lang));
    expect(quickLayout(ROW, widestWord(scale))).toBe(expected);
  });

  it('four across stays whenever every word fits a quarter', () => {
    expect(quickLayout(ROW, (ROW - 24) / 4)).toBe('four');
    expect(quickLayout(ROW, (ROW - 24) / 4 + 1)).toBe('two');
    expect(quickLayout(ROW, (ROW - 8) / 2)).toBe('two');
    expect(quickLayout(ROW, (ROW - 8) / 2 + 1)).toBe('rows');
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
  const id = ['four', 'two', 'rows'].find((l) => screen.queryByTestId(`quick-actions-${l}`));
  return id as QuickLayout;
};

describe.each(CASES)('%s, %s', (scheme, _label, slider, phoneScale) => {
  const scale = Math.min(slider * phoneScale, 2);

  it.each(['en', 'el'] as const)('%s: hidden until measured, then the chosen layout, same order and testIDs', async (lang) => {
    await act(() => i18n.changeLanguage(lang));
    const view = await show(<QuickActions />, scheme, slider, phoneScale);
    // Not shown before the words are measured: nothing jumps into place.
    expect(flatStyle(screen.getByTestId('quick-actions-four')).opacity).toBe(0);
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
    if (expected === 'rows') {
      // A pill row each, its circle in front; no 62-point circles.
      expect(screen.queryAllByTestId('quick-action-circle', { includeHiddenElements: true })).toHaveLength(0);
      expect(screen.getAllByTestId('list-row-chevron', { includeHiddenElements: true })).toHaveLength(4);
    } else {
      const columns = expected === 'two' ? 2 : 4;
      const width = (ROW - (columns - 1) * 8) / columns;
      for (const id of IDS) expect(flatStyle(screen.getByTestId(id)).width).toBeCloseTo(width);
      // Every word fits its column.
      expect(widestWord(scale)).toBeLessThanOrEqual(width);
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
  expect(shownLayout()).toBe('four');
  await act(() => i18n.changeLanguage('el'));
  // The new words aren't measured yet: hidden, never a half-chosen layout.
  expect(flatStyle(screen.getByTestId('quick-actions-four')).opacity).toBe(0);
  await layOut(1);
  expect(shownLayout()).toBe('two');
  await view.unmount();
});
