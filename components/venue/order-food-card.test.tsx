import { fireEvent, render, screen } from '@testing-library/react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import { OrderFoodCard } from '@/components/venue/order-food-card';

// P3b: "Food and drinks for your game", only for a player with a booking at
// the venue today.

loadWithFile(OrderFoodCard);

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

describe('OrderFoodCard', () => {
  it('nothing for a player without a booking here today', async () => {
    await render(<OrderFoodCard games={[]} onMenu={jest.fn()} />);
    expect(screen.queryByTestId('order-food-card')).toBeNull();
  });

  it('the card and its Menu for the game', async () => {
    const onMenu = jest.fn();
    await render(<OrderFoodCard games={[{ bookingId: 'b1', start: '18:00' }]} onMenu={onMenu} />);
    expect(screen.getByText('Food and drinks for your game')).toBeTruthy();
    expect(screen.getByText('Order now for before or after your game')).toBeTruthy();
    await fireEvent.press(screen.getByText('Menu'));
    expect(onMenu).toHaveBeenCalledWith('b1');
  });

  it('two games here today: a Menu for each', async () => {
    const onMenu = jest.fn();
    await render(
      <OrderFoodCard
        games={[
          { bookingId: 'b1', start: '18:00' },
          { bookingId: 'b2', start: '20:00' },
        ]}
        onMenu={onMenu}
      />,
    );
    await fireEvent.press(screen.getByText('Menu · 20:00 game'));
    expect(onMenu).toHaveBeenCalledWith('b2');
    expect(screen.getByText('Menu · 18:00 game')).toBeTruthy();
  });
});
