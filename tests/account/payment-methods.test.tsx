// R7b Part A: "No saved card yet" only when the player has no saved card.
// The cards come from list-payment-methods (lib/saved-cards), not from
// CustomerSheet's selected option, so cards saved at checkout show too. The
// list reloads after the sheet closes and on return to the screen.
import './mocks';

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import PaymentMethodsScreen from '@/app/account/payments/methods';
import { flatStyle } from '@/components/ui/test-utils';
import type { SavedCard, SavedCardsResult } from '@/lib/saved-cards';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const mockPresent = jest.fn();
jest.mock('@stripe/stripe-react-native', () => ({
  CustomerSheet: {
    initialize: jest.fn(async () => ({})),
    present: (...args: unknown[]) => mockPresent(...args),
    retrievePaymentOptionSelection: jest.fn(async () => ({})),
  },
}));

jest.mock('@/lib/payments', () => ({
  createSetupIntent: jest.fn(async () => ({
    data: { customerId: 'cus_1', ephemeralKey: 'ek_1', setupIntentClientSecret: 'seti_1' },
    error: null,
  })),
}));

const mockFetch = jest.fn<Promise<SavedCardsResult>, []>();
jest.mock('@/lib/saved-cards', () => ({
  ...jest.requireActual('@/lib/saved-cards'),
  fetchSavedCards: () => mockFetch(),
}));

// The screen's "back on screen" reload, called by the test.
let mockOnReturn: (() => void) | null = null;
jest.mock('@/lib/use-owed', () => ({
  useReloadOnReturn: (reload: () => void) => {
    mockOnReturn = reload;
  },
}));

const visa: SavedCard = { id: 'pm_1', brand: 'visa', last4: '4242', expMonth: 8, expYear: 2028 };
const master: SavedCard = { id: 'pm_2', brand: 'mastercard', last4: '5555', expMonth: 12, expYear: 2030 };

async function show(ui: ReactElement, settings: Record<string, unknown> = {}) {
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(<TestThemeProvider settings={settings}>{ui}</TestThemeProvider>);
}

beforeEach(() => {
  mockFetch.mockReset();
  mockPresent.mockReset();
  mockPresent.mockResolvedValue({});
  mockOnReturn = null;
});

describe('Payment methods: the saved cards', () => {
  it('shows each saved card from the server, even with no CustomerSheet selection', async () => {
    mockFetch.mockResolvedValue({ cards: [visa, master] });
    await show(<PaymentMethodsScreen />);
    expect(await screen.findByText('Visa •••• 4242')).toBeTruthy();
    expect(screen.getByText('Expires 08/28')).toBeTruthy();
    expect(screen.getByText('Mastercard •••• 5555')).toBeTruthy();
    expect(screen.getByText('Expires 12/30')).toBeTruthy();
    expect(screen.queryByText('No saved card yet')).toBeNull();
    expect(screen.getByRole('button', { name: 'Manage payment methods' })).toBeTruthy();
  });

  it('"No saved card yet" only when the list is empty', async () => {
    mockFetch.mockResolvedValue({ cards: [] });
    await show(<PaymentMethodsScreen />);
    expect(await screen.findByText('No saved card yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Manage payment methods' })).toBeTruthy();
  });

  it('a skeleton while loading', async () => {
    mockFetch.mockReturnValue(new Promise(() => {}));
    await show(<PaymentMethodsScreen />);
    expect(screen.getByTestId('methods-skeleton')).toBeTruthy();
    expect(screen.queryByText('No saved card yet')).toBeNull();
  });

  it('an error with Try again, which loads the list again', async () => {
    mockFetch.mockResolvedValueOnce({ error: "Couldn't load your cards. Try again." });
    mockFetch.mockResolvedValueOnce({ cards: [visa] });
    await show(<PaymentMethodsScreen />);
    expect(await screen.findByText("Couldn't load your cards. Try again.")).toBeTruthy();
    expect(screen.queryByText('No saved card yet')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Visa •••• 4242')).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('reloads the list after the sheet closes: a card added there shows', async () => {
    mockFetch.mockResolvedValueOnce({ cards: [] });
    mockFetch.mockResolvedValueOnce({ cards: [visa] });
    await show(<PaymentMethodsScreen />);
    expect(await screen.findByText('No saved card yet')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Manage payment methods' }));
    expect(mockPresent).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Visa •••• 4242')).toBeTruthy();
  });

  it('reloads when the sheet was closed with an error too (a card may have been removed)', async () => {
    mockFetch.mockResolvedValueOnce({ cards: [visa] });
    mockFetch.mockResolvedValueOnce({ cards: [] });
    mockPresent.mockResolvedValue({ error: { localizedMessage: 'Canceled' } });
    await show(<PaymentMethodsScreen />);
    await screen.findByText('Visa •••• 4242');
    await fireEvent.press(screen.getByRole('button', { name: 'Manage payment methods' }));
    expect(await screen.findByText('No saved card yet')).toBeTruthy();
  });

  it('reloads when the screen comes back into focus', async () => {
    mockFetch.mockResolvedValueOnce({ cards: [] });
    mockFetch.mockResolvedValueOnce({ cards: [master] });
    await show(<PaymentMethodsScreen />);
    await screen.findByText('No saved card yet');
    await act(async () => mockOnReturn?.());
    expect(await screen.findByText('Mastercard •••• 5555')).toBeTruthy();
  });
});

describe('Payment methods: 200% text and dark', () => {
  it('200%: the card text grows and is never cut', async () => {
    mockFetch.mockResolvedValue({ cards: [visa] });
    await show(<PaymentMethodsScreen />, { textScale: 2 });
    const big = await screen.findByText('Visa •••• 4242');
    expect(big.props.numberOfLines).toBeUndefined();
    const bigSize = Number(flatStyle(big).fontSize);
    await show(<PaymentMethodsScreen />, { textScale: 1 });
    const small = (await screen.findAllByText('Visa •••• 4242')).at(-1)!;
    expect(bigSize).toBeGreaterThan(Number(flatStyle(small).fontSize));
  });

  it('dark: the card sits on the dark surface', async () => {
    const { darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    mockFetch.mockResolvedValue({ cards: [visa] });
    await show(<PaymentMethodsScreen />, { appearance: 'dark' });
    await screen.findByText('Visa •••• 4242');
    expect(flatStyle(screen.getByTestId('methods-card-pm_1')).backgroundColor).toBe(darkPalette.surface);
  });
});
