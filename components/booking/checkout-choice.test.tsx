// R5a (Futty Redesign 2): the checkout's choices. Each way to pay is a card
// row with a circle in front and its one line underneath; the selected one
// is filled. The pitch rows look the same. Prices are passed in as the
// server's words.
import { fireEvent, render, screen } from '@testing-library/react-native';

import { ChoiceCard, PitchRow, WayRow } from '@/components/booking/checkout-choice';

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
