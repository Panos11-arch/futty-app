import { cardExpiry, cardTitle, fetchSavedCards, type SavedCard } from '@/lib/saved-cards';

const mockInvoke = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => mockInvoke(...args) } },
}));

const visa: SavedCard = { id: 'pm_1', brand: 'visa', last4: '4242', expMonth: 8, expYear: 2028 };

beforeEach(() => mockInvoke.mockReset());

describe('fetchSavedCards', () => {
  it("asks list-payment-methods with no body (the server reads the player's customer) and returns its cards", async () => {
    mockInvoke.mockResolvedValue({ data: { paymentMethods: [visa] }, error: null });
    await expect(fetchSavedCards()).resolves.toEqual({ cards: [visa] });
    expect(mockInvoke).toHaveBeenCalledWith('list-payment-methods');
  });

  it('no customer yet: an empty list', async () => {
    mockInvoke.mockResolvedValue({ data: { paymentMethods: [] }, error: null });
    await expect(fetchSavedCards()).resolves.toEqual({ cards: [] });
  });

  it('an error, or an answer without a list, is an error', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('boom') });
    await expect(fetchSavedCards()).resolves.toEqual({ error: "Couldn't load your cards. Try again." });
    mockInvoke.mockResolvedValue({ data: {}, error: null });
    await expect(fetchSavedCards()).resolves.toEqual({ error: "Couldn't load your cards. Try again." });
    mockInvoke.mockRejectedValue(new Error('offline'));
    await expect(fetchSavedCards()).resolves.toEqual({ error: "Couldn't load your cards. Try again." });
  });
});

describe('the words', () => {
  it('"Visa •••• 4242" and "Expires 08/28"', () => {
    expect(cardTitle(visa)).toBe('Visa •••• 4242');
    expect(cardExpiry(visa)).toBe('Expires 08/28');
  });

  it("each brand Stripe names, and one it doesn't know", () => {
    expect(cardTitle({ ...visa, brand: 'mastercard' })).toBe('Mastercard •••• 4242');
    expect(cardTitle({ ...visa, brand: 'amex' })).toBe('American Express •••• 4242');
    expect(cardTitle({ ...visa, brand: 'diners' })).toBe('Diners Club •••• 4242');
    expect(cardTitle({ ...visa, brand: 'discover' })).toBe('Discover •••• 4242');
    expect(cardTitle({ ...visa, brand: 'jcb' })).toBe('JCB •••• 4242');
    expect(cardTitle({ ...visa, brand: 'unionpay' })).toBe('UnionPay •••• 4242');
    expect(cardTitle({ ...visa, brand: 'card' })).toBe('Card •••• 4242');
  });

  it('a one-digit month gets its zero; an unknown expiry is left out', () => {
    expect(cardExpiry({ ...visa, expMonth: 12, expYear: 2031 })).toBe('Expires 12/31');
    expect(cardExpiry({ ...visa, expMonth: 0, expYear: 0 })).toBeNull();
  });
});
