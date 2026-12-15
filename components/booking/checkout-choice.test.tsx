// R5a (Futty Redesign 2): the checkout's choices. Each way to pay is a card
// row with a circle in front and its one line underneath; the selected one
// is filled. The pitch rows look the same. Prices are passed in as the
// server's words.
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { ChoiceCard, PitchRow, WayRow } from '@/components/booking/checkout-choice';
import { estimatedWidth, flatStyle, PHONE_CONTENT, textOf, widestWord, withTheme } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const flat = (style: unknown) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

describe('WayRow', () => {
  const base = { title: 'Pay for everyone', line: 'You pay the whole pitch now.', price: '€45.50', testID: 'way' };

  it('a circle in front, the title and price, and its one line underneath', async () => {
    await render(<WayRow {...base} selected={false} onPress={jest.fn()} />);
    expect(screen.getByTestId('way-circle', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('Pay for everyone')).toBeTruthy();
    expect(screen.getByText('€45.50')).toBeTruthy();
    expect(screen.getByText('You pay the whole pitch now.')).toBeTruthy();
    expect(screen.queryByTestId('way-check', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId('way').props.accessibilityState).toMatchObject({ selected: false });
    expect(flat(screen.getByTestId('way').props.style).borderRadius).toBe(24);
  });

  it('selected: the row and its circle are filled, with a check', async () => {
    await render(<WayRow {...base} selected onPress={jest.fn()} />);
    expect(screen.getByTestId('way').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('way-check', { includeHiddenElements: true })).toBeTruthy();
    const filled = flat(screen.getByTestId('way').props.style).backgroundColor;
    await render(<WayRow {...base} selected={false} onPress={jest.fn()} />);
    expect(flat(screen.getByTestId('way').props.style).backgroundColor).not.toBe(filled);
  });

  it('one tap chooses it; locked, it takes no taps', async () => {
    const onPress = jest.fn();
    await render(<WayRow {...base} selected={false} onPress={onPress} />);
    await fireEvent.press(screen.getByTestId('way'));
    expect(onPress).toHaveBeenCalledTimes(1);
    const locked = jest.fn();
    await render(<WayRow {...base} selected={false} locked onPress={locked} />);
    await fireEvent.press(screen.getByTestId('way'));
    expect(locked).not.toHaveBeenCalled();
  });

  it('no price (the demo venue): no price shown', async () => {
    await render(<WayRow {...base} price={undefined} selected onPress={jest.fn()} />);
    expect(screen.queryByText('€45.50')).toBeNull();
  });
});

describe('PitchRow and ChoiceCard', () => {
  it('a pitch: a circle in front, filled with a check when picked', async () => {
    await render(<PitchRow label="Pitch 2" details="Indoor" price="€45.00" selected onPress={jest.fn()} testID="p" />);
    expect(screen.getByTestId('p-check', { includeHiddenElements: true })).toBeTruthy();
    await render(<PitchRow label="Pitch 2" details="Indoor" price="€45.00" selected={false} onPress={jest.fn()} testID="p" />);
    expect(screen.queryByTestId('p-check', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId('p-circle', { includeHiddenElements: true })).toBeTruthy();
  });

  it('whole or half: the picked card is filled', async () => {
    await render(<ChoiceCard title="Whole pitch" line="You bring both teams." selected onPress={jest.fn()} testID="c" />);
    const filled = flat(screen.getByTestId('c').props.style).backgroundColor;
    expect(screen.getByTestId('c-check', { includeHiddenElements: true })).toBeTruthy();
    await render(<ChoiceCard title="Whole pitch" line="You bring both teams." selected={false} onPress={jest.fn()} testID="c" />);
    expect(flat(screen.getByTestId('c').props.style).backgroundColor).not.toBe(filled);
  });
});

// Re-check 15 December, New 1: since the booker's own price was added
// («7,59 € ανά άτομο · εσύ 7,63 €»), the price kept its width beside the
// title and squeezed «Πληρωμή μόνο για μένα» into «Πληρ / ωμή / μόνο / για /
// μένα». The title always gets the row's full width; the price goes under it,
// in parts that wrap between them; no word is ever split.
describe('WayRow: the title gets the full width, the price goes under it', () => {
  type Host = Parameters<typeof textOf>[0] & { parent?: Host | null; children?: unknown[]; props: Record<string, unknown> };
  const hidden = { includeHiddenElements: true } as const;

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  /** The width a Text gets in a row of the given width: all of it, less the
   *  siblings when it shares a horizontal line with them. */
  function widthFor(text: Host, rowWidth: number): number {
    const line = text.parent;
    const style = line ? flatStyle(line) : {};
    if (!line || style.flexDirection !== 'row') return rowWidth;
    const siblings = ((line.children ?? []) as Host[]).filter((c) => typeof c === 'object' && c !== text);
    const gap = Number(style.gap ?? style.columnGap ?? 0);
    return rowWidth - siblings.reduce((sum, c) => sum + estimatedWidth(c) + gap, 0);
  }

  /** The text column's width on a phone: the screen's content less the
   *  row's padding, its circle and the gap after it. */
  function textColumn(testID: string): number {
    const row = flatStyle(screen.getByTestId(testID));
    const circle = flatStyle(screen.getByTestId(`${testID}-circle`, hidden));
    return PHONE_CONTENT - 2 * Number(row.paddingHorizontal) - Number(circle.width) - Number(row.gap);
  }

  const cases = [
    ['el', 'Πληρωμή μόνο για μένα', ['7,59\u00a0€ ανά άτομο', '· εσύ 7,63\u00a0€']],
    ['el', 'Πληρωμή για όλους', ['106,30\u00a0€']],
    ['en', 'Pay for myself', ['€7.59 each', '· you €7.63']],
    ['en', 'Pay for everyone', ['€106.30']],
  ] as const;

  it.each(cases.flatMap(([lang, title, price]) => [1, 2].map((scale) => [lang, title, price, scale] as const)))(
    '%s «%s» (%j) at %sx: every word of the title fits its line',
    async (lang, title, price, textScale) => {
      await i18n.changeLanguage(lang);
      await render(withTheme(<WayRow testID="way" title={title} price={[...price]} line="…" selected onPress={jest.fn()} />, { textScale }));
      const column = textColumn('way');
      const titleText = screen.getByText(title) as unknown as Host;
      expect(widthFor(titleText, column)).toBe(column);
      expect(widestWord(titleText)).toBeLessThanOrEqual(column);
      expect(titleText.props.numberOfLines).toBeUndefined();
      expect(titleText.props.adjustsFontSizeToFit).toBeFalsy();
      for (const part of price) {
        const partText = screen.getByText(part) as unknown as Host;
        expect(widestWord(partText)).toBeLessThanOrEqual(column);
        expect(partText.props.numberOfLines).toBeUndefined();
      }
    },
  );

  it('the price parts sit in a line that wraps between them, under the title', async () => {
    await render(<WayRow testID="way" title="Pay for myself" price={['€7.59 each', '· you €7.63']} line="…" selected onPress={jest.fn()} />);
    const priceLine = screen.getByTestId('way-price');
    expect(flatStyle(priceLine)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    expect(within(priceLine).getByText('€7.59 each')).toBeTruthy();
    expect(within(priceLine).getByText('· you €7.63')).toBeTruthy();
    expect(within(priceLine).queryByText('Pay for myself')).toBeNull();
  });

  it('a screen reader hears the title and the whole price', async () => {
    await render(<WayRow testID="way" title="Pay for myself" price={['€7.59 each', '· you €7.63']} line="…" selected onPress={jest.fn()} />);
    expect(screen.getByLabelText('Pay for myself, €7.59 each · you €7.63')).toBeTruthy();
  });
});
