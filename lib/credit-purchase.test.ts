// R7b: Add credit's lib. Every amount, limit and date is the server's; the
// app sends only the venue and the amount chosen.
import {
  addedTitle,
  amountAllowed,
  expiresAtLine,
  expiresLine,
  fetchCreditOptions,
  fetchCreditVenues,
  fetchMyCreditPurchase,
  limitsLine,
  loadError,
  owedMessage,
  parseEuros,
  payLabel,
  startError,
  startCreditPurchase,
  startErrorMessage,
  summaryTitle,
  venueCreditRow,
  waitForCredit,
  type CreditOptions,
} from '@/lib/credit-purchase';
import { debtBlockMessage, type Owed } from '@/lib/use-owed';

const mockInvoke = jest.fn();
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    rpc: (...a: unknown[]) => mockRpc(...a),
  },
}));

beforeEach(() => {
  mockInvoke.mockReset();
  mockRpc.mockReset();
});

const limits = { min_cents: 1000, max_cents: 20000 };

describe('amounts', () => {
  it('reads what the player typed as cents, never floating point', () => {
    expect(parseEuros('25')).toBe(2500);
    expect(parseEuros('25.5')).toBe(2550);
    expect(parseEuros('25,50')).toBe(2550);
    expect(parseEuros(' 199.99 ')).toBe(19999);
    expect(parseEuros('0.1')).toBe(10);
    for (const bad of ['', 'abc', '25.555', '-5', '1e3', '25.', '.5', '12345']) expect(parseEuros(bad)).toBeNull();
  });

  it("checks the server's limits: €10 and €200 allowed, €9.99 and €200.01 not", () => {
    expect(amountAllowed(limits, 1000)).toBe(true);
    expect(amountAllowed(limits, 20000)).toBe(true);
    expect(amountAllowed(limits, 999)).toBe(false);
    expect(amountAllowed(limits, 20001)).toBe(false);
    expect(amountAllowed(limits, null)).toBe(false);
  });

  it('words, from the server amounts', () => {
    expect(limitsLine(limits)).toBe('From €10.00 to €200.00');
    expect(payLabel(5000)).toBe('Pay €50.00');
    expect(summaryTitle(5000, 'Nuevo Campo')).toBe('€50.00 credit at Nuevo Campo');
    expect(addedTitle(5000)).toBe('€50.00 added');
  });

  it("the expiry: the server's Cyprus date as it is, and an instant as its Cyprus day", () => {
    expect(expiresLine('2027-12-05')).toBe('Expires 5 Dec 2027');
    // 23:30 UTC on 4 December is 01:30 on 5 December in Cyprus.
    expect(expiresAtLine('2027-12-04T23:30:00Z')).toBe('Expires 5 Dec 2027');
  });

  it("a debt: booking's own words, with the server's amount", () => {
    expect(owedMessage(645)).toBe('You owe €6.45. Pay it before booking.');
    expect(owedMessage(645)).toBe(debtBlockMessage({ blocked: true, debt_cents: 645 } as Owed));
    expect(owedMessage(0)).toBe(debtBlockMessage({ blocked: true, debt_cents: 0 } as Owed));
  });

  it("the server's refusals, in words", () => {
    expect(startErrorMessage('credit_purchase_disabled')).toBe('Adding credit isn’t available yet.');
    expect(startErrorMessage('venue_not_selling_credit')).toBe('This venue doesn’t sell credit yet.');
    expect(startErrorMessage('credit_amount_invalid')).toBe('Choose an amount within the limits.');
    expect(startErrorMessage('venue_not_found')).toBe('This venue isn’t available.');
    expect(startErrorMessage('something_else')).toBe(startError());
  });
});

describe('the venue page row', () => {
  const options: CreditOptions = {
    enabled: true, min_cents: 1000, max_cents: 20000, presets: [1000], expires_on: '2027-12-05', in_debt: false,
    owed_cents: 0, venue: { venue_id: 'v1', venue_name: 'X', is_demo: false, sells_credit: true, available_cents: 0 },
  };

  it('the credit (or €0.00) and Add credit where the venue sells it', () => {
    expect(venueCreditRow(options)).toEqual({ availableCents: 0, canAdd: true });
    expect(venueCreditRow({ ...options, venue: { ...options.venue!, sells_credit: false, available_cents: 480 } }))
      .toEqual({ availableCents: 480, canAdd: false });
  });

  it('no row while off, at the demo venue, without a venue, or before the server answers', () => {
    expect(venueCreditRow({ ...options, enabled: false })).toBeNull();
    expect(venueCreditRow({ ...options, venue: { ...options.venue!, is_demo: true } })).toBeNull();
    expect(venueCreditRow({ ...options, venue: null })).toBeNull();
    expect(venueCreditRow(null)).toBeNull();
  });
});

describe('the server', () => {
  it('options: for one venue or none', async () => {
    const options = { enabled: true, min_cents: 1000 };
    mockRpc.mockResolvedValue({ data: options, error: null });
    await expect(fetchCreditOptions('v1')).resolves.toEqual(options);
    expect(mockRpc).toHaveBeenCalledWith('credit_purchase_options', { p_venue_id: 'v1' });
    await fetchCreditOptions(null);
    expect(mockRpc).toHaveBeenLastCalledWith('credit_purchase_options', { p_venue_id: null });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    await expect(fetchCreditOptions('v1')).rejects.toThrow(loadError());
  });

  it('venues: searched by name; an empty search is all of them', async () => {
    mockRpc.mockResolvedValue({ data: [{ venue_id: 'v1' }], error: null });
    await expect(fetchCreditVenues(' camp ')).resolves.toEqual([{ venue_id: 'v1' }]);
    expect(mockRpc).toHaveBeenCalledWith('credit_purchase_venues', { p_query: 'camp' });
    await fetchCreditVenues('  ');
    expect(mockRpc).toHaveBeenLastCalledWith('credit_purchase_venues', { p_query: null });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    await expect(fetchCreditVenues('')).rejects.toThrow(loadError());
  });

  it('starting: sends only the venue and the amount chosen', async () => {
    const data = { purchaseId: 'cp1', clientSecret: 'pi_secret', customerId: 'cus_1', ephemeralKey: 'ek', amountCents: 5000, venueName: 'X' };
    mockInvoke.mockResolvedValue({ data, error: null });
    await expect(startCreditPurchase('v1', 5000)).resolves.toEqual({ ok: true, ...data });
    expect(mockInvoke).toHaveBeenCalledWith('create-credit-purchase', { body: { venueId: 'v1', amountCents: 5000 } });
  });

  it('starting: a refusal keeps its code (debt) and its words', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ error: 'player_in_debt' }) } } });
    await expect(startCreditPurchase('v1', 5000)).resolves.toEqual({ ok: false, code: 'player_in_debt', message: startError() });
    mockInvoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ error: 'venue_not_selling_credit' }) } } });
    await expect(startCreditPurchase('v1', 5000)).resolves.toMatchObject({ ok: false, message: 'This venue doesn’t sell credit yet.' });
    mockInvoke.mockResolvedValue({ data: null, error: {} });
    await expect(startCreditPurchase('v1', 5000)).resolves.toEqual({ ok: false, code: '', message: startError() });
    mockInvoke.mockResolvedValue({ data: {}, error: null });
    await expect(startCreditPurchase('v1', 5000)).resolves.toEqual({ ok: false, code: '', message: startError() });
    mockInvoke.mockRejectedValue(new Error('offline'));
    await expect(startCreditPurchase('v1', 5000)).resolves.toEqual({ ok: false, code: '', message: startError() });
  });

  it('a purchase: the caller’s own, or null', async () => {
    mockRpc.mockResolvedValue({ data: { status: 'paid' }, error: null });
    await expect(fetchMyCreditPurchase('cp1')).resolves.toEqual({ status: 'paid' });
    expect(mockRpc).toHaveBeenCalledWith('my_credit_purchase', { p_purchase_id: 'cp1' });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'purchase_not_found' } });
    await expect(fetchMyCreditPurchase('cp1')).resolves.toBeNull();
  });
});

describe('waitForCredit', () => {
  const sleep = jest.fn(async () => {});
  beforeEach(() => sleep.mockClear());

  it('asks until the webhook has issued the credit', async () => {
    const paid = { purchase_id: 'cp1', status: 'paid', amount_cents: 5000 };
    mockRpc
      .mockResolvedValueOnce({ data: { status: 'started' }, error: null })
      .mockResolvedValueOnce({ data: { status: 'failed' }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'x' } })
      .mockResolvedValueOnce({ data: paid, error: null });
    await expect(waitForCredit('cp1', { sleep, delayMs: 5 })).resolves.toEqual({ status: 'paid', purchase: paid });
    expect(mockRpc).toHaveBeenCalledTimes(4);
    expect(sleep).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledWith(5);
  });

  it('gives up after the attempts, without a last wait', async () => {
    mockRpc.mockResolvedValue({ data: { status: 'expired' }, error: null });
    await expect(waitForCredit('cp1', { sleep, attempts: 3 })).resolves.toEqual({ status: 'timeout' });
    expect(mockRpc).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('waits for real by default', async () => {
    jest.useFakeTimers();
    mockRpc.mockResolvedValueOnce({ data: { status: 'started' }, error: null }).mockResolvedValue({ data: { status: 'paid' }, error: null });
    const waiting = waitForCredit('cp1', { attempts: 2, delayMs: 10 });
    await jest.advanceTimersByTimeAsync(10);
    await expect(waiting).resolves.toMatchObject({ status: 'paid' });
    jest.useRealTimers();
  });
});
