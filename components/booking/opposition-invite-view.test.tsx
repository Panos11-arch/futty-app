import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { losersPayHoldLine, OppositionInviteView, type OppositionInviteViewProps } from '@/components/booking/opposition-invite-view';
import type { OppositionInvite } from '@/lib/booking-opposition';
import { setCachedRules } from '@/lib/rules';
import { primeRules } from '@/lib/rules.fixtures';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

beforeEach(() => primeRules());

// Spec 13's €40 5-a-side: side B's half is €20.00; paying for everyone
// €22.75 (example 4), paying for myself €4.80 and €20.00 held (example 5).
function invite(overrides: Partial<OppositionInvite> = {}): OppositionInvite {
  return {
    invite_id: 'i1',
    booking_id: 'b1',
    team_id: null,
    venue_name: 'Kamares Sports Centre',
    booking_day: '2026-11-26',
    start_time: '20:00:00',
    end_time: '21:00:00',
    format: '5-a-side',
    pitch_label: 'Pitch 2',
    side_pitch_cents: 2000,
    side_players: 5,
    pay_all_cents: 2275,
    each_pays_cents: 480,
    guarantee_cents: 2000,
    found: false,
    ...overrides,
  };
}

function props(data: OppositionInvite = invite(), overrides: Partial<OppositionInviteViewProps> = {}): OppositionInviteViewProps {
  return { state: { status: 'ready', data }, onRetry: jest.fn(), onPay: jest.fn(), paying: false, error: null, accepted: false, ...overrides };
}

const payButton = () => within(screen.getByTestId('sticky-action-bar')).getByRole('button');

describe('OppositionInviteView (B3: side B accepts)', () => {
  it('what, when, where and side B’s half, from the server', async () => {
    await render(<OppositionInviteView {...props()} />);
    expect(screen.getByText('Kamares Sports Centre')).toBeTruthy();
    expect(screen.getByText('Thu 26 Nov · 20:00–21:00')).toBeTruthy();
    // R5a: one fact per grey pill.
    const facts = within(screen.getByTestId('opposition-invite-facts'));
    // Re-check N7: the format once; «5 v 5» only when it differs from it.
    for (const fact of ['Pitch 2', '5-a-side']) expect(facts.getByText(fact)).toBeTruthy();
    expect(facts.queryByText('5 v 5')).toBeNull();
    // Bug hunt 15 December, bug 7: the same price, said the same way, as the
    // post's card on Posts (the fee in, and the price per person).
    expect(screen.getByTestId('opposition-price')).toHaveTextContent('€22.75 for your side, or €4.80 each');
    expect(screen.queryByText("Your team's half: €20.00")).toBeNull();
    expect(screen.queryByTestId('opposition-side-a-team')).toBeNull();
  });

  it('bug hunt 15 December, bug 7: Losers pay says its holds the same way', async () => {
    await render(
      <OppositionInviteView {...props(invite({ losers_pay: true, losers_pay_all_cents: 4550, losers_each_pays_cents: 960, losers_spot_cents: 960 }))} />,
    );
    expect(screen.getByTestId('opposition-price')).toHaveTextContent('€45.50 for your side, or €9.60 each');
  });

  it('S20A: side A\u2019s team as the server has it now', async () => {
    await render(<OppositionInviteView {...props(invite({ side_a_team_id: 'a1', side_a_team_name: 'Kamares FC' }))} />);
    expect(screen.getByTestId('opposition-side-a-team')).toHaveTextContent('Against Kamares FC');
  });

  it('S22 (b): side A’s team opens its page; with no id it is text', async () => {
    const view = await render(<OppositionInviteView {...props(invite({ side_a_team_id: 'a1', side_a_team_name: 'Kamares FC' }))} />);
    await fireEvent.press(screen.getByTestId('opposition-side-a-team'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'a1' } });
    await view.unmount();

    mockPush.mockClear();
    await render(<OppositionInviteView {...props(invite({ side_a_team_id: null, side_a_team_name: 'Kamares FC' }))} />);
    expect(screen.getByTestId('opposition-side-a-team')).toHaveTextContent('Against Kamares FC');
    expect(screen.queryByRole('button', { name: /open team/ })).toBeNull();
  });

  it('"Accept as captain", then the way to pay with the server’s prices (examples 4 and 5)', async () => {
    const p = props();
    await render(<OppositionInviteView {...p} />);
    expect(screen.queryByTestId('opposition-way-pay-all')).toBeNull();
    await fireEvent.press(screen.getByTestId('opposition-accept'));
    expect(within(screen.getByTestId('opposition-way-pay-all')).getByText('€22.75')).toBeTruthy();
    expect(within(screen.getByTestId('opposition-way-pay-all')).getByText("You pay your team's half now.")).toBeTruthy();
    expect(within(screen.getByTestId('opposition-way-each-pays')).getByText('€4.80')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('opposition-way-each-pays'));
    expect(screen.getByText('We hold €20.00 on your card for unpaid spots, taken 2 hours after the game.')).toBeTruthy();
    expect(payButton()).toHaveProp('accessibilityLabel', 'Pay €4.80');
    await fireEvent.press(payButton());
    expect(p.onPay).toHaveBeenCalledWith('each_pays_responsible');
  });

  it('paying for everyone', async () => {
    const p = props();
    await render(<OppositionInviteView {...p} />);
    await fireEvent.press(screen.getByTestId('opposition-accept'));
    await fireEvent.press(screen.getByTestId('opposition-way-pay-all'));
    await fireEvent.press(payButton());
    expect(p.onPay).toHaveBeenCalledWith('pay_all');
  });

  it('Pay is off until a way to pay is chosen', async () => {
    const p = props();
    await render(<OppositionInviteView {...p} />);
    await fireEvent.press(screen.getByTestId('opposition-accept'));
    expect(payButton().props.accessibilityState?.disabled).toBe(true);
  });

  it('another captain was first: "Opposition found", and no accepting', async () => {
    await render(<OppositionInviteView {...props(invite({ found: true }))} />);
    expect(screen.getByText('Opposition found. Another captain accepted first.')).toBeTruthy();
    expect(screen.queryByTestId('opposition-accept')).toBeNull();
  });

  it('once accepted the way to pay is fixed; the error shows', async () => {
    const p = props(invite());
    await render(<OppositionInviteView {...p} />);
    await fireEvent.press(screen.getByTestId('opposition-accept'));
    await fireEvent.press(screen.getByTestId('opposition-way-pay-all'));
    await screen.rerender(<OppositionInviteView {...p} accepted error="Your card was declined." />);
    await fireEvent.press(screen.getByTestId('opposition-way-each-pays'));
    expect(screen.getByTestId('opposition-way-pay-all').props.accessibilityState?.selected).toBe(true);
    expect(within(screen.getByTestId('opposition-error')).getByText('Your card was declined.')).toBeTruthy();
  });
});

// B1d (spec 13 "Losers pay"): side B sees Losers pay and its hold before
// accepting; the button reads "Accept Losers pay" and there's no other.
// Re-check (12 December, N7, c02): the Greek offer screen showed
// «5×5 · 5×5» (the format and the side size read the same) and React warned
// of two children keyed «5x5». The facts are the pitch, then the format pill
// the booking detail uses, each keyed by what it is.
describe('OppositionInviteView: the facts (re-check N7)', () => {
  const { withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
  let error: jest.SpyInstance;
  beforeEach(() => {
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(async () => {
    error.mockRestore();
    await i18n.changeLanguage('en');
  });
  const pills = () => screen.getAllByTestId(/^opposition-fact-/);
  const duplicateKey = () => error.mock.calls.some((call: unknown[]) => call.some((part) => String(part).includes('same key')));

  it.each([
    ['light', 1],
    ['dark', 1],
    ['light', 2],
    ['dark', 2],
  ] as const)('%s, %sx text: Greek, one «5x5» pill after the pitch; no duplicate key', async (appearance, textScale) => {
    await i18n.changeLanguage('el');
    await render(withTheme(<OppositionInviteView {...props()} />, { appearance, textScale }));
    expect(pills().map((p) => p.props.accessibilityLabel)).toEqual(['Pitch 2', '5x5']);
    const facts = within(screen.getByTestId('opposition-invite-facts'));
    expect(facts.getAllByText('5x5')).toHaveLength(1);
    expect(screen.queryByText(/…/)).toBeNull();
    expect(duplicateKey()).toBe(false);
  });

  it('English: the pitch and «5-a-side» only', async () => {
    await render(<OppositionInviteView {...props()} />);
    expect(pills().map((p) => p.props.accessibilityLabel)).toEqual(['Pitch 2', '5-a-side']);
    expect(duplicateKey()).toBe(false);
  });

  it('6 a side on a 5-a-side pitch: «5x5 · 6x6» in Greek, «5-a-side · 6 v 6» in English', async () => {
    await render(<OppositionInviteView {...props(invite({ side_players: 6 }))} />);
    expect(pills().map((p) => p.props.accessibilityLabel)).toEqual(['Pitch 2', '5-a-side · 6 v 6']);
    await i18n.changeLanguage('el');
    await render(<OppositionInviteView {...props(invite({ side_players: 6 }))} />);
    expect(pills().map((p) => p.props.accessibilityLabel)).toEqual(['Pitch 2', '5x5 · 6x6']);
  });

  it('no pitch label: the format pill alone', async () => {
    await render(<OppositionInviteView {...props(invite({ pitch_label: null }))} />);
    expect(pills().map((p) => p.props.accessibilityLabel)).toEqual(['5-a-side']);
  });
});

describe('OppositionInviteView: Losers pay', () => {
  const losers = () =>
    invite({ losers_pay: true, losers_pay_all_cents: 4550, losers_each_pays_cents: 960, losers_spot_cents: 960 });

  it('says Losers pay before accepting, and the only button is "Accept Losers pay"', async () => {
    await render(<OppositionInviteView {...props(losers())} />);
    expect(screen.getByTestId('opposition-losers-pay')).toBeTruthy();
    expect(screen.getByText('Losing side’s holds taken. A draw or dispute takes half.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept Losers pay' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept as captain' })).toBeNull();
  });

  it('the holds, from the server: €45.50 paying for everyone (7a), €9.60 paying for myself (8a)', async () => {
    const onPay = jest.fn();
    await render(<OppositionInviteView {...props(losers(), { onPay })} />);
    await fireEvent.press(screen.getByTestId('opposition-accept'));
    expect(screen.getAllByText('€45.50').length).toBeGreaterThan(0);
    expect(screen.getAllByText('€9.60').length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByTestId('opposition-way-pay-all'));
    expect(screen.getByText('We hold €45.50 on your card until the result.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('opposition-way-each-pays'));
    expect(screen.getByText('24 hours before kickoff, we hold €9.60 per unheld spot.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('opposition-pay'));
    expect(onPay).toHaveBeenCalledWith('each_pays_responsible');
  });

  // Before the result nothing is taken (spec 13 "Losers pay"): the line says hold, never a charge.
  it('the per-player hold line says hold, with the rules and with no rules loaded', () => {
    expect(losersPayHoldLine(losers(), 'each_pays_responsible')).toBe('24 hours before kickoff, we hold €9.60 per unheld spot.');
    setCachedRules(null);
    expect(losersPayHoldLine(losers(), 'each_pays_responsible')).toBe('Before kickoff, we hold €9.60 per unheld spot.');
  });

  it('not Losers pay: as before', async () => {
    await render(<OppositionInviteView {...props()} />);
    expect(screen.queryByTestId('opposition-losers-pay')).toBeNull();
    expect(screen.getByRole('button', { name: 'Accept as captain' })).toBeTruthy();
  });
});
