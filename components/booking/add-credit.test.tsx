// R7b: Add credit. The presets, the limits, the expiry and the venue's
// credit are the server's; the app sends only the venue and the amount;
// after the payment sheet it waits for the webhook's credit. Debt sends the
// player to "Pay what I owe". At 100% and 200% text, light and dark.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { AddCredit, type AddCreditProps, type CreditSheet } from '@/components/booking/add-credit';
import { flatStyle } from '@/components/ui/test-utils';
import type { CreditOptions, CreditVenue, StartResult, WaitResult } from '@/lib/credit-purchase';

// credit_purchase_options is asked through supabase.rpc (useCreditOptions).
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (fn: string, args: { p_venue_id: string | null }) => {
      if (fn !== 'credit_purchase_options') throw new Error(`unexpected rpc ${fn}`);
      try {
        return { data: await mockOptions(args.p_venue_id), error: null };
      } catch {
        return { data: null, error: { message: 'boom' } };
      }
    },
  },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const mockOptions = jest.fn<Promise<CreditOptions>, [string | null]>();
const mockVenues = jest.fn<Promise<CreditVenue[]>, [string]>();
const mockStart = jest.fn<Promise<StartResult>, [string, number]>();
jest.mock('@/lib/credit-purchase', () => ({
  ...jest.requireActual('@/lib/credit-purchase'),
  fetchCreditVenues: (query: string) => mockVenues(query),
  startCreditPurchase: (venueId: string, cents: number) => mockStart(venueId, cents),
}));

const VENUE = { venue_id: 'v1', venue_name: 'Nuevo Campo', is_demo: false, sells_credit: true, available_cents: 1860 };

function options(over: Partial<CreditOptions> = {}): CreditOptions {
  return {
    enabled: true,
    min_cents: 1000,
    max_cents: 20000,
    presets: [1000, 2000, 5000, 10000],
    expires_on: '2027-12-05',
    in_debt: false,
    owed_cents: 0,
    venue: VENUE,
    ...over,
  };
}

const STARTED: StartResult = {
  ok: true, purchaseId: 'cp1', clientSecret: 'pi_secret', customerId: 'cus_1', ephemeralKey: 'ek_1', amountCents: 5000,
  venueName: 'Nuevo Campo',
};

const PAID: WaitResult = {
  status: 'paid',
  purchase: {
    purchase_id: 'cp1', status: 'paid', amount_cents: 5000, venue_id: 'v1', venue_name: 'Nuevo Campo',
    credit_expires_at: '2027-12-05T10:00:00Z', available_cents: 6860,
  },
};

function sheet(present: Awaited<ReturnType<CreditSheet['present']>> = {}): CreditSheet & { init: jest.Mock; present: jest.Mock } {
  return { init: jest.fn(async () => ({})), present: jest.fn(async () => present) };
}

function props(over: Partial<AddCreditProps> = {}): AddCreditProps {
  return {
    venueId: 'v1',
    sheet: sheet(),
    onPayOwed: jest.fn(),
    onDone: jest.fn(),
    wait: jest.fn(async () => PAID),
    ...over,
  };
}

async function show(ui: ReactElement, settings: Record<string, unknown> = {}) {
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(<TestThemeProvider settings={settings}>{ui}</TestThemeProvider>);
}

beforeEach(() => {
  mockOptions.mockReset();
  mockVenues.mockReset();
  mockStart.mockReset();
  mockOptions.mockResolvedValue(options());
  mockStart.mockResolvedValue(STARTED);
});

describe('Add credit: choosing', () => {
  it('the venue and the player’s credit there, the four presets from the server and the limits', async () => {
    await show(<AddCredit {...props()} />);
    expect(await screen.findByText('Nuevo Campo')).toBeTruthy();
    expect(mockOptions).toHaveBeenCalledWith('v1');
    expect(screen.getByTestId('add-credit-venue-credit')).toHaveTextContent('Your credit here: €18.60');
    const presets = screen.getByTestId('add-credit-presets');
    for (const label of ['€10.00', '€20.00', '€50.00', '€100.00', 'Other amount']) expect(within(presets).getByText(label)).toBeTruthy();
    expect(screen.getByTestId('add-credit-limits')).toHaveTextContent('From €10.00 to €200.00');
    expect(screen.queryByTestId('add-credit-summary')).toBeNull();
    expect(screen.getByTestId('add-credit-pay')).toBeDisabled();
  });

  it('a preset: the summary (venue, only here, the server’s expiry, no fee now) and Pay with that amount', async () => {
    await show(<AddCredit {...props()} />);
    await fireEvent.press(await screen.findByTestId('add-credit-preset-5000'));
    expect(screen.getByTestId('add-credit-summary-title')).toHaveTextContent('€50.00 credit at Nuevo Campo');
    expect(screen.getByText('Spend it only at this venue')).toBeTruthy();
    expect(screen.getByTestId('add-credit-expiry')).toHaveTextContent('Expires 5 Dec 2027');
    expect(screen.getByText('No fee now. The fee is paid when you book.')).toBeTruthy();
    expect(within(screen.getByTestId('add-credit-pay')).getByText('Pay €50.00')).toBeTruthy();
  });

  it('presets the server sends are the ones shown', async () => {
    mockOptions.mockResolvedValue(options({ presets: [1500, 3000] }));
    await show(<AddCredit {...props()} />);
    expect(await screen.findByTestId('add-credit-preset-1500')).toBeTruthy();
    expect(screen.queryByTestId('add-credit-preset-5000')).toBeNull();
  });

  it('other amount: the limits shown, refused outside them, allowed at €10 and €200', async () => {
    await show(<AddCredit {...props()} />);
    await fireEvent.press(await screen.findByTestId('add-credit-other'));
    const input = screen.getByTestId('add-credit-other-input');
    expect(screen.getByText('From €10.00 to €200.00')).toBeTruthy();

    await fireEvent.changeText(input, '9.99');
    expect(screen.getByText('Choose an amount within the limits.')).toBeTruthy();
    expect(screen.getByTestId('add-credit-pay')).toBeDisabled();
    await fireEvent.changeText(input, '200.01');
    expect(screen.getByTestId('add-credit-pay')).toBeDisabled();

    await fireEvent.changeText(input, '10');
    expect(within(screen.getByTestId('add-credit-pay')).getByText('Pay €10.00')).toBeTruthy();
    await fireEvent.changeText(input, '200');
    expect(within(screen.getByTestId('add-credit-pay')).getByText('Pay €200.00')).toBeTruthy();
    await fireEvent.changeText(input, '25,50');
    expect(screen.getByTestId('add-credit-summary-title')).toHaveTextContent('€25.50 credit at Nuevo Campo');
  });

  it('off on the server: nothing to buy', async () => {
    mockOptions.mockResolvedValue(options({ enabled: false }));
    await show(<AddCredit {...props()} />);
    expect(await screen.findByText('Adding credit isn’t available yet.')).toBeTruthy();
    expect(screen.queryByTestId('add-credit-pay')).toBeNull();
  });

  it('a venue that doesn’t sell credit: said, nothing to buy', async () => {
    mockOptions.mockResolvedValue(options({ venue: { ...VENUE, sells_credit: false } }));
    await show(<AddCredit {...props()} />);
    expect(await screen.findByText('This venue doesn’t sell credit yet.')).toBeTruthy();
    expect(screen.queryByTestId('add-credit-pay')).toBeNull();
  });

  it('a debt: booking’s words with the amount owed, and Pay what I owe; nothing to buy', async () => {
    const p = props();
    mockOptions.mockResolvedValue(options({ in_debt: true, owed_cents: 645 }));
    await show(<AddCredit {...p} />);
    expect(await screen.findByText('You owe €6.45. Pay it before booking.')).toBeTruthy();
    expect(screen.queryByTestId('add-credit-pay')).toBeNull();
    await fireEvent.press(screen.getByText('Pay what I owe'));
    expect(p.onPayOwed).toHaveBeenCalled();
  });

  it('loading: a skeleton', async () => {
    mockOptions.mockReturnValue(new Promise(() => {}));
    await show(<AddCredit {...props()} />);
    expect(screen.getByTestId('add-credit-skeleton')).toBeTruthy();
  });

  it('an error: one line, and Try again asks again', async () => {
    mockOptions.mockRejectedValueOnce(new Error('x'));
    await show(<AddCredit {...props()} />);
    expect(await screen.findByText('Couldn’t load Add credit. Try again.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByText('Nuevo Campo')).toBeTruthy();
  });
});

describe('Add credit: the venue picker', () => {
  it('venues with credit first (as the server orders them), searched; one picked loads its rules', async () => {
    mockOptions.mockImplementation(async (venueId) => options({ venue: venueId ? { ...VENUE, venue_id: venueId, venue_name: 'Alpha Arena', available_cents: 0 } : null }));
    mockVenues.mockResolvedValue([
      { venue_id: 'v9', venue_name: 'Zeta Field', city: 'Nicosia', available_cents: 500 },
      { venue_id: 'v2', venue_name: 'Alpha Arena', city: null, available_cents: 0 },
    ]);
    await show(<AddCredit {...props({ venueId: null })} />);
    expect(await screen.findByText('Choose a venue')).toBeTruthy();
    expect(await screen.findByText('Zeta Field')).toBeTruthy();
    expect(within(screen.getByTestId('add-credit-venue-v9')).getByText('€5.00')).toBeTruthy();
    expect(mockOptions).toHaveBeenCalledWith(null);

    await fireEvent.changeText(screen.getByTestId('add-credit-search'), 'alp');
    expect(mockVenues).toHaveBeenLastCalledWith('alp');

    await fireEvent.press(screen.getByTestId('add-credit-venue-v2'));
    expect(await screen.findByTestId('add-credit-venue')).toBeTruthy();
    expect(mockOptions).toHaveBeenLastCalledWith('v2');
    expect(screen.getByTestId('add-credit-venue-credit')).toHaveTextContent('Your credit here: €0.00');
    await fireEvent.press(screen.getByTestId('add-credit-change-venue'));
    expect(await screen.findByText('Choose a venue')).toBeTruthy();
  });

  it('no venue found; venues failing to load: Try again', async () => {
    mockOptions.mockResolvedValue(options({ venue: null }));
    mockVenues.mockRejectedValueOnce(new Error('x')).mockResolvedValue([]);
    await show(<AddCredit {...props({ venueId: null })} />);
    expect(await screen.findByText('Couldn’t load venues.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('add-credit-no-venues')).toHaveTextContent('No venues found.');
  });
});

describe('Add credit: paying', () => {
  it('Pay sends only the venue and amount, opens the sheet, waits for the credit, then "€50.00 added" and Close', async () => {
    let finish: (r: WaitResult) => void = () => {};
    const wait = jest.fn(() => new Promise<WaitResult>((r) => (finish = r)));
    const p = props({ wait });
    await show(<AddCredit {...p} />);
    await fireEvent.press(await screen.findByTestId('add-credit-preset-5000'));
    await fireEvent.press(screen.getByTestId('add-credit-pay'));

    expect(mockStart).toHaveBeenCalledWith('v1', 5000);
    const s = p.sheet as ReturnType<typeof sheet>;
    expect(s.init).toHaveBeenCalledWith(expect.objectContaining({
      paymentIntentClientSecret: 'pi_secret', customerId: 'cus_1', customerEphemeralKeySecret: 'ek_1', merchantDisplayName: 'Futty',
    }));
    expect(s.present).toHaveBeenCalled();
    expect(wait).toHaveBeenCalledWith('cp1');
    expect(screen.getByText('Adding your credit…')).toBeTruthy();

    await act(async () => finish(PAID));
    const added = screen.getByTestId('add-credit-added');
    expect(within(added).getByText('€50.00 added')).toBeTruthy();
    expect(within(added).getByText('Your credit here: €68.60')).toBeTruthy();
    expect(within(added).getByText('Expires 5 Dec 2027')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('add-credit-done'));
    expect(within(screen.getByTestId('add-credit-done')).getByText('Close')).toBeTruthy();
    expect(p.onDone).toHaveBeenCalled();
  });

  it('the credit slow to show: the payment went through, it will show soon', async () => {
    await show(<AddCredit {...props({ wait: jest.fn(async () => ({ status: 'timeout' }) as WaitResult) })} />);
    await fireEvent.press(await screen.findByTestId('add-credit-preset-1000'));
    await fireEvent.press(screen.getByTestId('add-credit-pay'));
    expect(await screen.findByText('Your payment went through. Your credit will show soon.')).toBeTruthy();
    expect(screen.getByTestId('add-credit-done')).toBeTruthy();
  });

  it('the payment failing: the error and Pay again; cancelling the sheet: nothing said', async () => {
    const failing = props({ sheet: sheet({ error: { code: 'Failed', message: 'Card declined' } }) });
    await show(<AddCredit {...failing} />);
    await fireEvent.press(await screen.findByTestId('add-credit-preset-2000'));
    await fireEvent.press(screen.getByTestId('add-credit-pay'));
    expect(screen.getByTestId('add-credit-error')).toHaveTextContent('The payment didn’t go through. Try again.');
    expect(failing.wait).not.toHaveBeenCalled();
    expect(screen.getByTestId('add-credit-pay')).not.toBeDisabled();

    const cancelled = props({ sheet: sheet({ error: { code: 'Canceled', message: 'Canceled' } }) });
    await show(<AddCredit {...cancelled} />);
    await fireEvent.press((await screen.findAllByTestId('add-credit-preset-2000')).at(-1)!);
    await fireEvent.press(screen.getAllByTestId('add-credit-pay').at(-1)!);
    expect(screen.queryByTestId('add-credit-error')).toBeNull();
    expect(cancelled.wait).not.toHaveBeenCalled();
  });

  it('the sheet not starting: one line to try again', async () => {
    const p = props({ sheet: { init: jest.fn(async () => ({ error: { message: 'x' } })), present: jest.fn() } });
    await show(<AddCredit {...p} />);
    await fireEvent.press(await screen.findByTestId('add-credit-preset-2000'));
    await fireEvent.press(screen.getByTestId('add-credit-pay'));
    expect(screen.getByTestId('add-credit-error')).toHaveTextContent('Couldn’t start the payment. Try again.');
    expect(p.sheet.present).not.toHaveBeenCalled();
  });

  it('the server refusing: its words; a debt: the owed words and Pay what I owe', async () => {
    mockStart.mockResolvedValueOnce({ ok: false, code: 'venue_not_selling_credit', message: 'This venue doesn’t sell credit yet.' });
    const p = props();
    await show(<AddCredit {...p} />);
    await fireEvent.press(await screen.findByTestId('add-credit-preset-2000'));
    await fireEvent.press(screen.getByTestId('add-credit-pay'));
    expect(screen.getByTestId('add-credit-error')).toHaveTextContent('This venue doesn’t sell credit yet.');
    expect((p.sheet as ReturnType<typeof sheet>).init).not.toHaveBeenCalled();

    mockStart.mockResolvedValueOnce({ ok: false, code: 'player_in_debt', message: 'x' });
    await fireEvent.press(screen.getByTestId('add-credit-pay'));
    expect(await screen.findByText('You owe money. Pay it before booking.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Pay what I owe'));
    expect(p.onPayOwed).toHaveBeenCalled();
  });
});

describe('Add credit: 200% text and dark', () => {
  it('200%: words grow and are never cut; a long venue name wraps', async () => {
    const long = 'The Very Long Named Municipal Football Ground of Strovolos';
    mockOptions.mockResolvedValue(options({ venue: { ...VENUE, venue_name: long } }));
    await show(<AddCredit {...props()} />, { textScale: 2 });
    await fireEvent.press(await screen.findByTestId('add-credit-preset-5000'));
    const title = screen.getByTestId('add-credit-summary-title');
    expect(title.props.numberOfLines).toBeUndefined();
    expect(screen.getByText(long).props.numberOfLines).toBeUndefined();
    const big = Number(flatStyle(title).fontSize);
    await show(<AddCredit {...props()} />, { textScale: 1 });
    await fireEvent.press((await screen.findAllByTestId('add-credit-preset-5000')).at(-1)!);
    expect(big).toBeGreaterThan(Number(flatStyle(screen.getAllByTestId('add-credit-summary-title').at(-1)!).fontSize));
  });

  it('dark: the summary and the venue sit on the dark surface; the added hero is night', async () => {
    const { darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    await show(<AddCredit {...props()} />, { appearance: 'dark' });
    await fireEvent.press(await screen.findByTestId('add-credit-preset-5000'));
    expect(flatStyle(screen.getByTestId('add-credit-summary')).backgroundColor).toBe(darkPalette.surface);
    expect(flatStyle(screen.getByTestId('add-credit-venue')).backgroundColor).toBe(darkPalette.surface);
    await fireEvent.press(screen.getByTestId('add-credit-pay'));
    expect(flatStyle(await screen.findByTestId('add-credit-added')).backgroundColor).toBe(darkPalette.night);
  });
});
