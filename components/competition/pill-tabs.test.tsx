// Android bug hunt 12 Dec (bug 15): the tournament page's tab bar was cut off
// with no hint that it scrolls. While tabs are hidden past the right edge, a
// 44 pt circle chevron sits at the end; it scrolls on and hides at the end.
// Choosing a tab scrolls it fully into view. Nothing else moves.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ScrollView } from 'react-native';

import { PillTabs, type PillTab } from '@/components/competition/pill-tabs';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { controlSize, space } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

type Tab = 'a' | 'b' | 'c' | 'd';
const TABS: PillTab<Tab>[] = (['a', 'b', 'c', 'd'] as const).map((v) => ({ value: v, label: `Tab ${v}`, testID: `tab-${v}` }));

const scrollTo = jest.fn();
beforeEach(() => {
  scrollTo.mockClear();
  jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo').mockImplementation(scrollTo);
});
afterEach(async () => {
  jest.restoreAllMocks();
  await i18n.changeLanguage('en');
});

async function show(value: Tab = 'a') {
  const onChange = jest.fn();
  const view = await render(withTheme(<PillTabs tabs={TABS} value={value} onChange={onChange} accessibilityLabel="Tabs" testID="tabs" />));
  return { onChange, view };
}

/** Retest 14 December (item 15): the arrow's own slot at the row's right end,
 *  so it never lies over a tab: its 44 pt circle with space.sm either side. */
const SLOT = controlSize.circle.md + space.sm * 2;

/** The whole row is 300 + SLOT wide, the scrolling part 300 and its tabs
 *  600: half are hidden. */
async function overflow() {
  await fireEvent(screen.getByTestId('tabs-row'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300 + SLOT, height: 44 } } });
  const row = screen.getByTestId('tabs');
  await fireEvent(row, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 44 } } });
  await fireEvent(row, 'contentSizeChange', 600, 44);
  for (const [i, t] of TABS.entries()) {
    await fireEvent(screen.getByTestId(`tab-${t.value}`), 'layout', { nativeEvent: { layout: { x: i * 150, y: 0, width: 140, height: 36 } } });
  }
  return row;
}

describe('PillTabs: showing that the row scrolls', () => {
  it('no hint and no slot while every tab fits', async () => {
    await show();
    await fireEvent(screen.getByTestId('tabs-row'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 600, height: 44 } } });
    const row = screen.getByTestId('tabs');
    await fireEvent(row, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 600, height: 44 } } });
    await fireEvent(row, 'contentSizeChange', 500, 44);
    expect(screen.queryByTestId('tabs-more')).toBeNull();
    expect(flatStyle(row).marginRight ?? 0).toBe(0);
  });

  // Retest 14 December (item 15): at the start of the bar the arrow lay over
  // the 4th tab's label. It now has its own slot: the scrolling part ends
  // before it, so no tab is ever under it.
  it('the arrow sits in its own slot, never over a tab', async () => {
    await show();
    const row = await overflow();
    const look = flatStyle(screen.getByTestId('tabs-more'));
    expect(flatStyle(row).marginRight).toBe(SLOT);
    // The arrow's left edge is right of where the tabs end.
    expect(Number(look.right) + Number(look.width)).toBeLessThan(SLOT);
  });

  it('at the end the arrow hides and its slot stays, so nothing moves', async () => {
    await show();
    const row = await overflow();
    await fireEvent(row, 'momentumScrollEnd', {
      nativeEvent: { contentOffset: { x: 300, y: 0 }, contentSize: { width: 600, height: 44 }, layoutMeasurement: { width: 300, height: 44 } },
    });
    expect(screen.queryByTestId('tabs-more')).toBeNull();
    expect(flatStyle(row).marginRight).toBe(SLOT);
  });

  it('a 44 pt circle chevron while tabs are hidden on the right, labelled for screen readers', async () => {
    await show();
    await overflow();
    const more = screen.getByTestId('tabs-more');
    expect(more.props.accessibilityRole).toBe('button');
    expect(more.props.accessibilityLabel).toBe('More tabs');
    const look = flatStyle(more);
    expect(look.width).toBe(controlSize.circle.md);
    expect(look.height).toBe(controlSize.circle.md);
    expect(look.borderRadius).toBeGreaterThanOrEqual(controlSize.circle.md / 2);
    // It is placed in its slot: nothing else moves when it shows or hides.
    expect(look.position).toBe('absolute');
  });

  it('tapping it scrolls on; at the end it hides', async () => {
    await show();
    const row = await overflow();
    await fireEvent.press(screen.getByTestId('tabs-more'));
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ x: expect.any(Number), animated: true }));
    expect(scrollTo.mock.calls.at(-1)[0].x).toBeGreaterThan(0);
    await fireEvent.scroll(row, { nativeEvent: { contentOffset: { x: 300, y: 0 }, contentSize: { width: 600, height: 44 }, layoutMeasurement: { width: 300, height: 44 } } });
    expect(screen.queryByTestId('tabs-more')).toBeNull();
  });

  // Android re-check (12 December): after a fling (or the animated scroll)
  // the arrow stayed at the end and covered the last tab. The offset where
  // the scroll stops counts, and the end is reached within a few points
  // (Android rounds the offset).
  const at = (x: number) => ({
    nativeEvent: { contentOffset: { x, y: 0 }, contentSize: { width: 600, height: 44 }, layoutMeasurement: { width: 300, height: 44 } },
  });

  it('a fling that stops at the end hides it', async () => {
    await show();
    const row = await overflow();
    await fireEvent(row, 'momentumScrollEnd', at(300));
    expect(screen.queryByTestId('tabs-more')).toBeNull();
    // Back from the end: it shows again.
    await fireEvent(row, 'momentumScrollEnd', at(120));
    expect(screen.getByTestId('tabs-more')).toBeTruthy();
  });

  it('a drag that stops at the end hides it', async () => {
    await show();
    const row = await overflow();
    await fireEvent(row, 'scrollEndDrag', at(300));
    expect(screen.queryByTestId('tabs-more')).toBeNull();
  });

  it('a few points short of the end (rounding) counts as the end', async () => {
    await show();
    const row = await overflow();
    await fireEvent.scroll(row, at(300 - space.xs + 0.5));
    expect(screen.queryByTestId('tabs-more')).toBeNull();
    await fireEvent.scroll(row, at(300 - space.lg));
    expect(screen.getByTestId('tabs-more')).toBeTruthy();
  });

  it('choosing a tab that is partly hidden scrolls it fully into view', async () => {
    const { view } = await show('a');
    await overflow();
    scrollTo.mockClear();
    await view.rerender(withTheme(<PillTabs tabs={TABS} value="d" onChange={jest.fn()} accessibilityLabel="Tabs" testID="tabs" />));
    // Tab d is the last: the row scrolls to its very end (600 − 300).
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ x: 300, animated: true }));
  });

  // Bug hunt 15 Dec, bug 8: on a league (a small overflow), "Go to Power
  // Ranking" chose the last tab and the row scrolled to the tab's edge, a few
  // points short of the end (the track's own padding and border). The arrow
  // stayed, and a tap moved those few points: it seemed to do nothing.
  describe('a small overflow (a league)', () => {
    /** The track's end past the last tab: its padding and border. */
    const TRACK_END = space.xs + 1;
    /** Tabs at 0–590 in a 300-wide row, the row's padding either side. */
    const CONTENT = space.lg + 590 + TRACK_END + space.lg;
    const END = CONTENT - 300;

    async function smallOverflow() {
      await fireEvent(screen.getByTestId('tabs-row'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300 + SLOT, height: 44 } } });
      const row = screen.getByTestId('tabs');
      await fireEvent(row, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 44 } } });
      await fireEvent(row, 'contentSizeChange', CONTENT, 44);
      for (const [i, t] of TABS.entries()) {
        await fireEvent(screen.getByTestId(`tab-${t.value}`), 'layout', { nativeEvent: { layout: { x: i * 150, y: 0, width: 140, height: 36 } } });
      }
      return row;
    }

    it('choosing the last tab scrolls to the very end, and the arrow hides there', async () => {
      const { view } = await show('a');
      await smallOverflow();
      expect(screen.getByTestId('tabs-more')).toBeTruthy();
      scrollTo.mockClear();
      await view.rerender(withTheme(<PillTabs tabs={TABS} value="d" onChange={jest.fn()} accessibilityLabel="Tabs" testID="tabs" />));
      expect(scrollTo).toHaveBeenLastCalledWith({ x: END, animated: true });
      // Hidden at once: Android may report no scroll event for a scroll the app makes.
      expect(screen.queryByTestId('tabs-more')).toBeNull();
    });

    it('after a tab scrolls into view, the arrow scrolls on from there', async () => {
      const { view } = await show('a');
      await smallOverflow();
      await view.rerender(withTheme(<PillTabs tabs={TABS} value="c" onChange={jest.fn()} accessibilityLabel="Tabs" testID="tabs" />));
      // Tab c (300–440) ends at the right edge.
      expect(scrollTo).toHaveBeenLastCalledWith({ x: space.lg + 440 + space.lg - 300, animated: true });
      await fireEvent.press(screen.getByTestId('tabs-more'));
      expect(scrollTo).toHaveBeenLastCalledWith({ x: END, animated: true });
      expect(screen.queryByTestId('tabs-more')).toBeNull();
    });

    it('the row reports where it is every frame, so the arrow follows a slow drag', async () => {
      await show('a');
      const row = await smallOverflow();
      expect(row.props.scrollEventThrottle).toBeLessThanOrEqual(16);
    });
  });

  it('the hint reads in Greek', async () => {
    await i18n.changeLanguage('el');
    await show();
    await overflow();
    expect(screen.getByTestId('tabs-more').props.accessibilityLabel).toBe('Περισσότερες καρτέλες');
  });

  it('selecting still reports selected and fills the tab', async () => {
    const { onChange } = await show('a');
    expect(screen.getByTestId('tab-a').props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(screen.getByTestId('tab-b'));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});
