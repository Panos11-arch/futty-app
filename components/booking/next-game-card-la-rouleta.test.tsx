// P4b-HOME: Home's next-game card for a confirmed La Rouleta shows a
// "Games and table" row that opens the La Rouleta page (the same page the
// booking page and the match page open). Every other booking, and while the
// check loads or when it fails, the card is as before. The real
// useBookingLaRouletaConfirmed runs against a mocked supabase.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { NextBookingCard, type NextBookingCardProps } from '@/components/booking/next-game-card';
import { i18n } from '@/lib/i18n';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../../tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() } }));

type RouletaRead = Promise<{ data: { confirmed_at: string | null } | null; error: { message: string } | null }>;
const mockRouleta = jest.fn<RouletaRead, [string]>();
const mockFrom = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: { roster: [] }, error: null }),
    from: (table: string) => {
      mockFrom(table);
      return {
        select: () => ({ eq: (_col: string, id: string) => ({ maybeSingle: () => mockRouleta(id) }) }),
      };
    },
  },
}));
let mockLanguage: 'en' | 'el' = 'en';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

const booking: NextBookingCardProps['booking'] = {
  id: 'b1',
  venue_id: 'v1',
  booking_day: '2026-11-14',
  start_time: '19:00:00',
  end_time: '20:00:00',
  format: '5-a-side',
};
const venue = { name: 'Nuevo Campo', city: 'Nicosia' };

const confirmed = () => mockRouleta.mockResolvedValue({ data: { confirmed_at: '2026-11-10T10:00:00Z' }, error: null });

beforeEach(() => {
  mockRouleta.mockReset();
  mockFrom.mockClear();
  mockRouleta.mockResolvedValue({ data: null, error: null });
  jest.mocked(router.push).mockClear();
});

async function settle() {
  await waitFor(() => expect(mockRouleta).toHaveBeenCalledWith('b1'));
  await act(async () => {});
}

describe('Next-game card: a confirmed La Rouleta (P4b-HOME)', () => {
  it('shows a "Games and table" row with the trophy and a chevron', async () => {
    confirmed();
    await render(<NextBookingCard booking={booking} venue={venue} showPhoto={false} />);
    const row = await screen.findByTestId('next-game-la-rouleta-row');
    expect(row).toHaveTextContent('Games and table');
    expect(row.props.accessibilityRole).toBe('button');
    expect(row.props.accessibilityLabel).toBe('Games and table');
    expect(within(row).getByTestId('list-row-leading-icon')).toBeTruthy();
    expect(within(row).getByTestId('list-row-chevron')).toBeTruthy();
    expect(mockFrom).toHaveBeenCalledWith('la_rouleta_bookings');
  });

  it('a tap on the row opens the La Rouleta page, not the booking', async () => {
    confirmed();
    await render(<NextBookingCard booking={booking} venue={venue} showPhoto={false} />);
    await fireEvent.press(await screen.findByTestId('next-game-la-rouleta-row'));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/la-rouleta-games', params: { bookingId: 'b1' } });
  });

  it('a tap anywhere else still opens the booking', async () => {
    confirmed();
    await render(<NextBookingCard booking={booking} venue={venue} showPhoto={false} testID="card" />);
    await screen.findByTestId('next-game-la-rouleta-row');
    const card = screen.getByRole('button', { name: /^Next game, Nuevo Campo, / });
    expect(card.props.testID).toBe('card');
    await fireEvent.press(card);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
  });

  it('a caller’s onPress still wins for the card, and the row still opens its page', async () => {
    confirmed();
    const onPress = jest.fn();
    await render(<NextBookingCard booking={booking} venue={venue} onPress={onPress} />);
    await screen.findByTestId('next-game-la-rouleta-row');
    await fireEvent.press(screen.getByRole('button', { name: /^Next game, Nuevo Campo, / }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('next-game-la-rouleta-row'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/la-rouleta-games', params: { bookingId: 'b1' } });
  });

  it('the row is not inside the card’s pressable (one tap target each, VoiceOver reaches both)', async () => {
    confirmed();
    await render(<NextBookingCard booking={booking} venue={venue} showPhoto={false} />);
    await screen.findByTestId('next-game-la-rouleta-row');
    const card = screen.getByRole('button', { name: /^Next game, Nuevo Campo, / });
    expect(within(card).queryByTestId('next-game-la-rouleta-row')).toBeNull();
  });
});

describe('Next-game card: no row', () => {
  it('an ordinary booking (no La Rouleta row)', async () => {
    await render(<NextBookingCard booking={booking} venue={venue} showPhoto={false} />);
    await settle();
    expect(screen.queryByTestId('next-game-la-rouleta-row')).toBeNull();
    expect(screen.queryByText('Games and table')).toBeNull();
  });

  it('a La Rouleta not confirmed yet', async () => {
    mockRouleta.mockResolvedValue({ data: { confirmed_at: null }, error: null });
    await render(<NextBookingCard booking={booking} venue={venue} showPhoto={false} />);
    await settle();
    expect(screen.queryByTestId('next-game-la-rouleta-row')).toBeNull();
  });

  it('while the check loads', async () => {
    mockRouleta.mockReturnValue(new Promise(() => undefined));
    await render(<NextBookingCard booking={booking} venue={venue} showPhoto={false} />);
    await settle();
    expect(screen.queryByTestId('next-game-la-rouleta-row')).toBeNull();
  });

  it('when the check fails', async () => {
    mockRouleta.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await render(<NextBookingCard booking={booking} venue={venue} showPhoto={false} />);
    await settle();
    expect(screen.queryByTestId('next-game-la-rouleta-row')).toBeNull();
  });

  it('when the check throws', async () => {
    mockRouleta.mockRejectedValue(new Error('offline'));
    await render(<NextBookingCard booking={booking} venue={venue} showPhoto={false} />);
    await settle();
    expect(screen.queryByTestId('next-game-la-rouleta-row')).toBeNull();
  });

  it('the card is one pressable, as before', async () => {
    await render(<NextBookingCard booking={booking} venue={venue} showPhoto={false} />);
    await settle();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: /^Next game, Nuevo Campo, / }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
  });
});

describe.each(CASES)('The La Rouleta row, %s, %s', (scheme, _label, slider, phoneScale) => {
  afterEach(async () => {
    mockLanguage = 'en';
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });

  it('English: never cut', async () => {
    confirmed();
    await show(<NextBookingCard booking={booking} venue={venue} showPhoto={false} />, scheme, slider, phoneScale);
    await screen.findByTestId('next-game-la-rouleta-row');
    expectNotCut('Games and table');
  });

  it('Greek: «Αγώνες και βαθμολογία», never cut', async () => {
    mockLanguage = 'el';
    await i18n.changeLanguage('el');
    confirmed();
    await show(<NextBookingCard booking={booking} venue={venue} showPhoto={false} />, scheme, slider, phoneScale);
    const row = await screen.findByTestId('next-game-la-rouleta-row');
    expect(row).toHaveTextContent('Αγώνες και βαθμολογία');
    expect(row.props.accessibilityLabel).toBe('Αγώνες και βαθμολογία');
    expectNotCut('Αγώνες και βαθμολογία');
  });
});
