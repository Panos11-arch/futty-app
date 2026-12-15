// Re-check 15 December, New 2: the labels under the round action buttons
// shrank word by word at 200% («Προσθήκη» small, «στο» full size,
// «ημερολόγιο» tiny), so one label mixed three sizes and neighbours differed.
// Now a label is one Text at one size, wrapping between words only; in a
// LabelRow every label takes the same size: the largest at which every word
// of every label fits its column.
import { fireEvent, render, screen } from '@testing-library/react-native';

import { FIT_MARGIN, fitScale, LabelRow, WholeWords } from '@/components/booking/whole-words';
import { flatStyle, layoutEvent, withTheme } from '@/components/ui/test-utils';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const hidden = { includeHiddenElements: true } as const;

/** The label as drawn (not the hidden measuring copy). */
const shown = (testID: string) => screen.getByTestId(`${testID}-text`, hidden);

/** The label's full size: its measuring copy is always drawn at it. */
const full = (testID: string) => {
  const style = flatStyle(screen.getByTestId(`${testID}-measure`, hidden));
  return { fontSize: Number(style.fontSize), lineHeight: Number(style.lineHeight) };
};

const line = (width: number) => ({ width, height: 18, x: 0, y: 0, ascender: 0, descender: 0, capHeight: 0, xHeight: 0, text: '' });

/** Lays a label out: its column's width, then its words' widths at full size. */
async function layOut(testID: string, column: number, wordWidths: number[]) {
  await fireEvent(screen.getByTestId(testID, hidden), 'layout', layoutEvent(column));
  await fireEvent(screen.getByTestId(`${testID}-measure`, hidden), 'textLayout', {
    nativeEvent: { lines: wordWidths.map((width) => ({ width, height: 18, x: 0, y: 0, ascender: 0, descender: 0, capHeight: 0, xHeight: 0, text: '' })) },
  });
}

describe('WholeWords: one label, one size, whole words', () => {
  it('the label is one Text, centred, that wraps (never cut, never shrunk on its own)', async () => {
    await render(withTheme(<WholeWords testID="w" label="Προσθήκη στο ημερολόγιο" />));
    const text = shown('w');
    expect(text).toHaveTextContent('Προσθήκη στο ημερολόγιο');
    expect(text.props.numberOfLines).toBeUndefined();
    expect(text.props.adjustsFontSizeToFit).toBeFalsy();
    expect(flatStyle(text).textAlign).toBe('center');
    // No word is a Text of its own: nothing to draw at a different size.
    expect(screen.queryByText('στο', hidden)).toBeNull();
  });

  it('every word fits its column: full size', async () => {
    await render(withTheme(<WholeWords testID="w" label="Προσθήκη στο ημερολόγιο" />));
    await layOut('w', 100, [70, 25, 90]);
    expect(flatStyle(shown('w')).fontSize).toBe(full('w').fontSize);
  });

  it('its widest word is too wide: the whole label shrinks until that word fits', async () => {
    await render(withTheme(<WholeWords testID="w" label="Προσθήκη στο ημερολόγιο" />));
    await layOut('w', 60, [70, 25, 120]);
    const style = flatStyle(shown('w'));
    expect(style.fontSize).toBeCloseTo(full('w').fontSize * fitScale(60, 120), 5);
    expect(style.lineHeight).toBeCloseTo(full('w').lineHeight * fitScale(60, 120), 5);
  });

  it('measures each word on a line of its own, at the label’s full size (twice it at 200%)', async () => {
    await render(withTheme(<WholeWords testID="w" label="Προσθήκη στο ημερολόγιο" />));
    const normal = full('w').fontSize;
    expect(screen.getByTestId('w-measure', hidden).props.children).toBe('Προσθήκη\nστο\nημερολόγιο');
    await render(withTheme(<WholeWords testID="w" label="Προσθήκη στο ημερολόγιο" />, { textScale: 2 }));
    expect(full('w').fontSize).toBe(normal * 2);
    await layOut('w', 60, [70, 25, 120]);
    expect(flatStyle(shown('w')).fontSize).toBeCloseTo(normal * 2 * fitScale(60, 120), 5);
  });

  // On the emulator at 200% Android drew a shrunk label wider than its
  // measuring copy said («Κοινοποίησ / η», «Directio / ns» at 0.69), so the
  // label as drawn is checked: a line that ends inside a word shrinks it
  // again, until every line holds whole words.
  const drawn = (texts: string[]) => ({ nativeEvent: { lines: texts.map((text) => ({ ...line(50), text })) } });
  const ratio = (testID: string) => Number(flatStyle(shown(testID)).fontSize) / full(testID).fontSize;

  it('drawn, a word still breaks: the label shrinks again, as one size', async () => {
    await render(withTheme(<WholeWords testID="w" label="Directions" />));
    await layOut('w', 89, [122.6]);
    const first = ratio('w');
    expect(first).toBeCloseTo(fitScale(89, 122.6), 5);
    await fireEvent(shown('w'), 'textLayout', drawn(['Directio', 'ns']));
    const second = ratio('w');
    expect(second).toBeLessThan(first);
    // Still broken at that size: smaller again. Whole words: it stays.
    await fireEvent(shown('w'), 'textLayout', drawn(['Direction', 's']));
    const third = ratio('w');
    expect(third).toBeLessThan(second);
    await fireEvent(shown('w'), 'textLayout', drawn(['Directions']));
    expect(ratio('w')).toBeCloseTo(third, 5);
  });

  it('drawn at full size and a word breaks: it shrinks too', async () => {
    await render(withTheme(<WholeWords testID="w" label="Directions" />));
    await layOut('w', 89, [80]);
    expect(ratio('w')).toBe(1);
    await fireEvent(shown('w'), 'textLayout', drawn(['Direction', 's']));
    expect(ratio('w')).toBeLessThan(1);
  });

  it('drawn with every line made of whole words: the size stands', async () => {
    await render(withTheme(<WholeWords testID="w" label="Add to calendar" />));
    await layOut('w', 80, [40, 20, 100]);
    const first = ratio('w');
    await fireEvent(shown('w'), 'textLayout', drawn(['Add to ', 'calendar']));
    expect(ratio('w')).toBeCloseTo(first, 5);
  });

  it('in a row, one label still breaking takes the whole row down with it', async () => {
    await render(
      withTheme(
        <LabelRow>
          <WholeWords key="menu" testID="menu" label="Menu" />
          <WholeWords key="dir" testID="dir" label="Directions" />
        </LabelRow>,
      ),
    );
    await layOut('menu', 89, [68]);
    await layOut('dir', 89, [122.6]);
    const first = ratio('dir');
    await fireEvent(shown('dir'), 'textLayout', drawn(['Directio', 'ns']));
    expect(ratio('dir')).toBeLessThan(first);
    expect(ratio('menu')).toBeCloseTo(ratio('dir'), 5);
  });

  it('is hidden from screen readers: the button carries the label', async () => {
    await render(withTheme(<WholeWords testID="w" label="Κοινοποίηση" />));
    expect(screen.queryByTestId('w')).toBeNull();
    expect(screen.getByTestId('w', hidden)).toBeTruthy();
  });
});

describe('fitScale', () => {
  it('a word that fits keeps full size', () => {
    expect(fitScale(100, 90)).toBe(1);
    expect(fitScale(100, 100 * FIT_MARGIN)).toBe(1);
  });

  it('a word that only just fits shrinks a little: Android draws it a hair wider', () => {
    // On the emulator at 200% «Directions», measured as just fitting its
    // column, broke as «Direction / s» on the venue page.
    expect(fitScale(100, 99)).toBeLessThan(1);
    expect(99 * fitScale(100, 99)).toBeLessThanOrEqual(100 * FIT_MARGIN);
  });

  it('a word too wide shrinks to fit with room to spare, never to an exact fit', () => {
    // On the emulator «Κοινοποίηση» (81 pt) at exactly 69/81 of its size in
    // a 69 pt column still broke as «Κοινοποίη / ση».
    expect(fitScale(69, 81)).toBeLessThan(69 / 81);
    expect(81 * fitScale(69, 81)).toBeLessThanOrEqual(69 * 0.95);
    expect(fitScale(60, 120)).toBeGreaterThan(0.45);
  });

  it('no measurement yet: full size', () => {
    expect(fitScale(0, 100)).toBe(1);
    expect(fitScale(100, 0)).toBe(1);
  });
});

describe('LabelRow: one size for every label in the row', () => {
  const row = (
    <LabelRow testID="row">
      <WholeWords key="share" testID="share" label="Κοινοποίηση" />
      <WholeWords key="calendar" testID="calendar" label="Προσθήκη στο ημερολόγιο" />
      <WholeWords key="call" testID="call" label="Κλήση" />
    </LabelRow>
  );

  it('the label needing the most shrinking sets the size for all of them', async () => {
    await render(withTheme(row));
    await layOut('share', 80, [100]); // needs 0.8
    await layOut('calendar', 80, [60, 20, 160]); // needs 0.5
    await layOut('call', 80, [40]); // fits
    for (const id of ['share', 'calendar', 'call']) {
      expect(flatStyle(shown(id)).fontSize).toBeCloseTo(full(id).fontSize * fitScale(80, 160), 5);
    }
  });

  it('everything fits: every label at full size', async () => {
    await render(withTheme(row));
    await layOut('share', 120, [100]);
    await layOut('calendar', 120, [60, 20, 110]);
    await layOut('call', 120, [40]);
    for (const id of ['share', 'calendar', 'call']) {
      expect(flatStyle(shown(id)).fontSize).toBe(full(id).fontSize);
    }
  });

  it('a label that leaves the row no longer holds the others down', async () => {
    const { rerender } = await render(withTheme(row));
    await layOut('share', 80, [100]);
    await layOut('calendar', 80, [60, 20, 160]);
    await layOut('call', 80, [40]);
    await rerender(
      withTheme(
        <LabelRow testID="row">
          <WholeWords key="share" testID="share" label="Κοινοποίηση" />
          <WholeWords key="call" testID="call" label="Κλήση" />
        </LabelRow>,
      ),
    );
    expect(flatStyle(shown('call')).fontSize).toBeCloseTo(full('call').fontSize * fitScale(80, 100), 5);
  });
});
