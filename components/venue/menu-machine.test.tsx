import { fireEvent, render, screen } from '@testing-library/react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import { MenuGrid, OrderMenuView, ReadOnlyMenuView, type QuoteState } from '@/components/venue/menu-machine';
import type { OrderMenu, OrderQuote } from '@/lib/venue-orders';

// P3b: the vending-machine menu (spec 13 "In-app orders from the venue's
// menu"; the canvas's row 3). Every amount, the service fee included, is the
// server's quote: €5.00 of items → €0.33 fee → €5.33 (spec 13's example).

loadWithFile(OrderMenuView);

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const items: OrderMenu['items'] = [
  { id: 'water', name: 'Water 500 ml', category: 'Drinks', description: null, price_cents: 100, photo_path: null, dietary_tags: null, is_alcohol: false, orderable: true },
  { id: 'frappe', name: 'Frappé', category: 'Drinks', description: null, price_cents: 300, photo_path: null, dietary_tags: null, is_alcohol: false, orderable: true },
  { id: 'keo', name: 'Keo beer', category: 'Drinks', description: null, price_cents: 400, photo_path: null, dietary_tags: null, is_alcohol: true, orderable: false },
  { id: 'wrap', name: 'Halloumi wrap', category: 'Food', description: null, price_cents: 550, photo_path: null, dietary_tags: null, is_alcohol: false, orderable: true },
];

function menu(patch: Partial<OrderMenu> = {}): OrderMenu {
  return {
    booking_id: 'b1',
    venue_id: 'v1',
    venue_name: 'Demo Arena',
    can_order_before_kickoff: true,
    can_order_after_match: true,
    reason: null,
    items,
    ...patch,
  };
}

const quote: OrderQuote = {
  booking_id: 'b1',
  venue_id: 'v1',
  timing: 'after_match',
  lines: [],
  items_cents: 500,
  service_fee_cents: 33,
  total_cents: 533,
  cancellation_moments: { free_until: null, fee_until: '2026-12-12T10:00:00Z', fee_cents: 50, card_back_cents: 483, credit_back_cents: 0 },
};

async function show(props: Partial<Parameters<typeof OrderMenuView>[0]> = {}) {
  const handlers = { onAdd: jest.fn(), onTake: jest.fn(), onTiming: jest.fn(), onPay: jest.fn(), onRetry: jest.fn() };
  await render(
    <OrderMenuView
      state={{ status: 'ready', menu: menu() }}
      subtitle="Demo Arena · Pitch 2, Sat 12 Dec 18:00"
      basket={{}}
      timing="after_match"
      quote={{ status: 'idle' }}
      paying={false}
      payError={null}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

describe('MenuGrid', () => {
  it('codes the tiles A1, A2, A3, B1 with the name and the server’s price', async () => {
    await render(<MenuGrid items={items} onAdd={jest.fn()} />);
    expect(screen.getByText('FUTTY BAR')).toBeTruthy();
    expect(screen.getByText('Tap to add')).toBeTruthy();
    expect(screen.getByTestId('tile-A1')).toHaveTextContent(/A1.*Water 500 ml.*€1\.00/);
    expect(screen.getByTestId('tile-A2')).toHaveTextContent(/Frappé.*€3\.00/);
    expect(screen.getByTestId('tile-B1')).toHaveTextContent(/Halloumi wrap.*€5\.50/);
  });

  it('alcohol shows "Order at the bar" and can’t be added', async () => {
    const onAdd = jest.fn();
    await render(<MenuGrid items={items} onAdd={onAdd} />);
    expect(screen.getByTestId('tile-A3')).toHaveTextContent(/Keo beer.*Order at the bar/);
    expect(screen.getByTestId('tile-A3')).not.toHaveTextContent(/€4\.00/);
    await fireEvent.press(screen.getByTestId('tile-A3'));
    expect(onAdd).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('tile-A1'));
    expect(onAdd).toHaveBeenCalledWith('water');
  });

  it('a picked tile shows ×N and can take one off', async () => {
    const onTake = jest.fn();
    await render(<MenuGrid items={items} basket={{ water: 2 }} onAdd={jest.fn()} onTake={onTake} />);
    expect(screen.getByTestId('tile-A1-count')).toHaveTextContent('×2');
    await fireEvent.press(screen.getByTestId('tile-A1-take'));
    expect(onTake).toHaveBeenCalledWith('water');
  });
});

describe('OrderMenuView', () => {
  it('nothing picked: the game, Bring it, and "Tap something to add it"', async () => {
    await show();
    expect(screen.getByTestId('menu-subtitle')).toHaveTextContent('Demo Arena · Pitch 2, Sat 12 Dec 18:00');
    expect(screen.getByText('Bring it')).toBeTruthy();
    expect(screen.getByTestId('timing-before_kickoff')).toBeTruthy();
    expect(screen.getByTestId('timing-after_match')).toBeTruthy();
    expect(screen.getByTestId('menu-nothing')).toHaveTextContent('Tap something to add it');
    expect(screen.queryByTestId('menu-pay')).toBeNull();
  });

  it('with a quote: "2 items €5.00 + service fee €0.33", €5.33, "Pay €5.33 · after the match"', async () => {
    const { onPay } = await show({ basket: { water: 2 }, quote: { status: 'ready', quote } });
    expect(screen.getByTestId('menu-basket-line')).toHaveTextContent('2 items €5.00 + service fee €0.33');
    expect(screen.getByTestId('menu-total')).toHaveTextContent('€5.33');
    await fireEvent.press(screen.getByText('Pay €5.33 · after the match'));
    expect(onPay).toHaveBeenCalled();
  });

  it('before kickoff says so on Pay', async () => {
    await show({ basket: { water: 2 }, timing: 'before_kickoff', quote: { status: 'ready', quote } });
    expect(screen.getByText('Pay €5.33 · before kickoff')).toBeTruthy();
  });

  it('no Pay while the server prices the basket; its refusal in words', async () => {
    await show({ basket: { water: 1 }, quote: { status: 'loading' } });
    expect(screen.queryByTestId('menu-pay')).toBeNull();
    const refused: QuoteState = { status: 'error', code: 'order_too_small' };
    await screen.rerender(
      <OrderMenuView
        state={{ status: 'ready', menu: menu() }}
        subtitle={null}
        basket={{ water: 1 }}
        timing="after_match"
        quote={refused}
        paying={false}
        payError={null}
        onAdd={jest.fn()}
        onTake={jest.fn()}
        onTiming={jest.fn()}
        onPay={jest.fn()}
        onRetry={jest.fn()}
      />,
    );
    expect(screen.getByTestId('menu-quote-error')).toHaveTextContent('Add a little more to order.');
  });

  it('only the timings the server says are open', async () => {
    await show({ state: { status: 'ready', menu: menu({ can_order_before_kickoff: false }) } });
    expect(screen.queryByTestId('timing-before_kickoff')).toBeNull();
    expect(screen.getByTestId('timing-after_match')).toBeTruthy();
  });

  it('ordering closed: the server’s reason, the menu to look at, nothing to add', async () => {
    const { onAdd } = await show({
      state: { status: 'ready', menu: menu({ can_order_before_kickoff: false, can_order_after_match: false, reason: 'ordering_closed' }) },
    });
    expect(screen.getByText('Ordering has closed for this game.')).toBeTruthy();
    expect(screen.queryByText('Bring it')).toBeNull();
    expect(screen.queryByTestId('menu-bar')).toBeNull();
    await fireEvent.press(screen.getByTestId('tile-A1'));
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('an empty menu', async () => {
    await show({ state: { status: 'ready', menu: menu({ items: [] }) } });
    expect(screen.getByText('This venue has no menu yet.')).toBeTruthy();
    expect(screen.queryByTestId('menu-bar')).toBeNull();
  });

  it('a payment that failed says why', async () => {
    await show({ basket: { water: 2 }, quote: { status: 'ready', quote }, payError: 'Your card was declined.' });
    expect(screen.getByTestId('menu-pay-error')).toHaveTextContent('Your card was declined.');
  });

  it('a menu that didn’t load offers Try again', async () => {
    const { onRetry } = await show({ state: { status: 'error' } });
    await fireEvent.press(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('ReadOnlyMenuView', () => {
  it('the grid with no basket, and how to order', async () => {
    await render(<ReadOnlyMenuView items={items.map((i) => ({ ...i, orderable: false }))} />);
    expect(screen.getByText('You can order here with a booking that day.')).toBeTruthy();
    expect(screen.getByTestId('tile-A1')).toHaveTextContent(/Water 500 ml.*€1\.00/);
    expect(screen.queryByText('Tap to add')).toBeNull();
  });

  it('a venue with no menu', async () => {
    await render(<ReadOnlyMenuView items={[]} />);
    expect(screen.getByText('This venue has no menu yet.')).toBeTruthy();
  });
});
