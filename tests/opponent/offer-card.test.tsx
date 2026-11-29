// S20C: the "You've been matched" card (image 06) on its own screen, opened
// by a push. Every amount is the server's (opponent_offer_detail), and side B
// only sees the ways to pay the server priced.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import OpponentOfferScreen from '@/app/opponent-offer';
import type { OpponentOffer } from '@/lib/match/opponent';

const mockParams: { current: Record<string, string> } = { current: {} };
const mockFetch = jest.fn();
const mockAnswer = jest.fn();
const mockPayShare = jest.fn();
const mockAfterBooking = jest.fn();
const mockHaptic = { success: jest.fn(), error: jest.fn(), tap: jest.fn() };

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams.current,
}));
jest.mock('@stripe/stripe-react-native', () => ({
  usePaymentSheet: () => ({ initPaymentSheet: jest.fn(), presentPaymentSheet: jest.fn() }),
}));
jest.mock('@/lib/haptics', () => ({
  get haptic() {
    return mockHaptic;
  },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/use-rules', () => ({ useRules: () => undefined }));
jest.mock('@/lib/match/opponent', () => ({
  ...jest.requireActual('@/lib/match/opponent'),
  fetchOpponentOffer: (...a: unknown[]) => mockFetch(...a),
  answerOpponentOffer: (...a: unknown[]) => mockAnswer(...a),
}));
jest.mock('@/lib/booking-checkout', () => ({ payShare: (...a: unknown[]) => mockPayShare(...a) }));
jest.mock('@/lib/booking-navigation', () => ({ afterBooking: (...a: unknown[]) => mockAfterBooking(...a) }));

const inOneHour = () => new Date(Date.now() + 59 * 60_000 + 30_000).toISOString();

function offer(extra: Partial<OpponentOffer> = {}): OpponentOffer {
  return {
    id: 'o1',
    status: 'open',
    expires_at: inOneHour(),
    my_side: 'b',
    booking_id: 'b1',
    kickoff_at: '2026-12-03T18:00:00Z',
    format: '5-a-side',
    losers_pay: false,
    venue_name: 'Arena',
    pitch_names: ['Pitch 2'],
    team_a: { id: 'ta', name: 'Lions', kit_colour: null, city: 'Limassol', level: 6.2, provisional: false, rank: 14 },
    team_b: { id: 'tb', name: 'United', kit_colour: null, city: null, level: 6.8, provisional: true, rank: 9 },
    other_form: ['W', 'W', 'D', 'L', 'W'],
    other_members: [],
    your_share: { kind: 'per_player', amount_cents: 480 },
    your_share_all: null,
    a_accepted: false,
    b_accepted: false,
    can_answer: true,
    ...extra,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams.current = { offerId: 'o1' };
  mockFetch.mockResolvedValue(offer());
});

async function shown() {
  await render(<OpponentOfferScreen />);
  await screen.findByTestId('opponent-offer-card');
}

describe('states', () => {
  it('loading shows a skeleton card', async () => {
    mockFetch.mockReturnValue(new Promise(() => {}));
    await render(<OpponentOfferScreen />);
    expect(screen.getByTestId('opponent-offer-loading')).toBeTruthy();
  });

  it('an error shows its line, Try again reloads', async () => {
    mockFetch.mockRejectedValueOnce(new Error('This offer has closed.'));
    await render(<OpponentOfferScreen />);
    expect(await screen.findByText('This offer has closed.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('opponent-offer-retry'));
    expect(await screen.findByTestId('opponent-offer-card')).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('no offer id: the closed line, nothing loaded', async () => {
    mockParams.current = {};
    await render(<OpponentOfferScreen />);
    expect(await screen.findByText('This offer has closed.')).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('shows image 06: header, both teams, every row from the server', async () => {
    await shown();
    expect(mockFetch).toHaveBeenCalledWith('o1');
    expect(screen.getByText("YOU'VE BEEN MATCHED")).toBeTruthy();
    expect(screen.getByTestId('opponent-offer-within').props.children).toMatch(/^Answer within (59|60) min$/);
    expect(screen.getByText('Lions')).toBeTruthy();
    expect(screen.getByText('United')).toBeTruthy();
    expect(screen.getByText('6.2 v 6.8 provisional')).toBeTruthy();
    expect(screen.getByText('Power ranking (5-a-side)')).toBeTruthy();
    expect(screen.getByText('#14 v #9')).toBeTruthy();
    expect(screen.getByText('Lions form')).toBeTruthy();
    expect(screen.getAllByTestId('form-chip')).toHaveLength(5);
    expect(screen.getByText('Arena · Pitch 2 · 5-a-side')).toBeTruthy();
    expect(screen.getByText('€4.80 per player')).toBeTruthy();
    expect(screen.getByText('Both captains must accept')).toBeTruthy();
  });

  it('hides empty rows: no ranks, no form', async () => {
    mockFetch.mockResolvedValue(
      offer({ team_a: { ...offer().team_a, rank: null }, team_b: { ...offer().team_b, rank: null }, other_form: [] }),
    );
    await shown();
    expect(screen.queryByTestId('opponent-offer-rank')).toBeNull();
    expect(screen.queryByTestId('opponent-offer-form')).toBeNull();
  });

  it('a closed offer says so, with no answer buttons', async () => {
    mockFetch.mockResolvedValue(offer({ status: 'expired', can_answer: false }));
    await shown();
    expect(screen.getByTestId('opponent-offer-closed')).toBeTruthy();
    expect(screen.queryByTestId('opponent-offer-accept')).toBeNull();
    await fireEvent.press(screen.getByTestId('opponent-offer-close'));
    expect(router.back).toHaveBeenCalled();
  });

  it('tapping a team opens its page', async () => {
    await shown();
    await fireEvent.press(screen.getByTestId('opponent-offer-team-a'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'ta' } });
  });
});

describe("side B's ways to pay", () => {
  it('no pay-for-everyone amount from the server: Pay for myself only, chosen', async () => {
    await shown();
    expect(screen.getByTestId('opponent-offer-way-each-pays')).toBeTruthy();
    expect(screen.queryByTestId('opponent-offer-way-pay-all')).toBeNull();
    expect(screen.getByText('You pay your share. You cover unpaid spots.')).toBeTruthy();
    expect(screen.getByTestId('opponent-offer-accept')).toBeEnabled();
  });

  it('with the server amount: both ways, Your share follows the choice', async () => {
    mockFetch.mockResolvedValue(offer({ your_share_all: { kind: 'captain_total', amount_cents: 2275 } }));
    await shown();
    expect(screen.getByTestId('opponent-offer-way-pay-all')).toBeTruthy();
    expect(screen.getByTestId('opponent-offer-accept')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('opponent-offer-way-pay-all'));
    expect(screen.getByText('€22.75')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('opponent-offer-way-each-pays'));
    expect(screen.getByText('€4.80 per player')).toBeTruthy();
  });

  it('Losers pay, no pay-all amount: the hold and Accept Losers pay', async () => {
    mockFetch.mockResolvedValue(offer({ losers_pay: true, your_share: { kind: 'losers_pay_hold', amount_cents: 960 } }));
    mockAnswer.mockResolvedValue({ answer: { status: 'waiting', offer_id: 'o1' } });
    await shown();
    expect(screen.getByText('€9.60 hold')).toBeTruthy();
    expect(screen.queryByTestId('opponent-offer-way-pay-all')).toBeNull();
    expect(screen.getByRole('button', { name: 'Accept Losers pay' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('opponent-offer-accept'));
    expect(mockAnswer).toHaveBeenCalledWith('o1', { accept: true, mode: 'each_pays_responsible', losersPay: true });
  });

  it('Losers pay with both holds from the server: each with its amount', async () => {
    mockFetch.mockResolvedValue(
      offer({
        losers_pay: true,
        your_share: { kind: 'losers_pay_hold', amount_cents: 960 },
        your_share_all: { kind: 'losers_pay_hold', amount_cents: 4550 },
      }),
    );
    await shown();
    await fireEvent.press(screen.getByTestId('opponent-offer-way-pay-all'));
    expect(screen.getByText('€45.50 hold')).toBeTruthy();
    expect(screen.getByText('The whole pitch is held until the result.')).toBeTruthy();
  });
});

describe("Pay for everyone from the server's your_share_all (#290)", () => {
  // The four amounts #290's SQL test checks on a €40 5-a-side (spec 13 examples 4, 7a, 7c/11).
  it.each([
    ['side B captain', false, { kind: 'captain_total', amount_cents: 2275 }, '€22.75'],
    ['Premium side B captain', false, { kind: 'captain_total', amount_cents: 2220 }, '€22.20'],
    ['Losers pay', true, { kind: 'losers_pay_hold', amount_cents: 4550 }, '€45.50 hold'],
    ['Losers pay, Premium', true, { kind: 'losers_pay_hold', amount_cents: 4495 }, '€44.95 hold'],
  ] as const)('%s: Pay for everyone next to Pay for myself; picking it shows the server amount', async (_name, losersPay, all, text) => {
    mockFetch.mockResolvedValue(
      offer({
        losers_pay: losersPay,
        your_share: losersPay ? { kind: 'losers_pay_hold', amount_cents: 960 } : { kind: 'per_player', amount_cents: 480 },
        your_share_all: all,
      }),
    );
    await shown();
    expect(screen.getByTestId('opponent-offer-way-pay-all')).toBeTruthy();
    expect(screen.getByTestId('opponent-offer-way-each-pays')).toBeTruthy();
    expect(screen.queryByText(text)).toBeNull();
    await fireEvent.press(screen.getByTestId('opponent-offer-way-pay-all'));
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('side A never sees the ways', async () => {
    mockFetch.mockResolvedValue(offer({ my_side: 'a', your_share_all: null }));
    await shown();
    expect(screen.queryByTestId('opponent-offer-way-pay-all')).toBeNull();
  });
});

describe('answering', () => {
  it('decline: answers no, haptic, closes', async () => {
    mockAnswer.mockResolvedValue({ answer: { status: 'declined', offer_id: 'o1' } });
    await shown();
    await fireEvent.press(screen.getByTestId('opponent-offer-decline'));
    expect(mockAnswer).toHaveBeenCalledWith('o1', { accept: false, mode: undefined, losersPay: false });
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(mockHaptic.success).toHaveBeenCalled();
  });

  it('side A accepts with no way to pay, then waits', async () => {
    mockFetch.mockResolvedValue(offer({ my_side: 'a', your_share: { kind: 'captain_total', amount_cents: 2275 } }));
    mockAnswer.mockResolvedValue({ answer: { status: 'waiting', offer_id: 'o1' } });
    await shown();
    expect(screen.queryByTestId('opponent-offer-ways')).toBeNull();
    expect(screen.getByText('€22.75')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('opponent-offer-accept'));
    expect(mockAnswer).toHaveBeenCalledWith('o1', { accept: true, mode: undefined, losersPay: false });
    expect(await screen.findByTestId('opponent-offer-waiting')).toBeTruthy();
    expect(screen.queryByTestId('opponent-offer-accept')).toBeNull();
    expect(mockHaptic.success).toHaveBeenCalled();
  });

  it('side B accepts last: pays the share at once, then after-pay', async () => {
    mockAnswer.mockResolvedValue({
      answer: { status: 'agreed', offer_id: 'o1', booking_id: 'b1', share_id: 's1', amount_cents: 480, pay_by: 'x' },
    });
    mockPayShare.mockResolvedValue({ status: 'paid' });
    await shown();
    await fireEvent.press(screen.getByTestId('opponent-offer-accept'));
    await waitFor(() => expect(mockPayShare).toHaveBeenCalledWith('s1', expect.objectContaining({ method: 'card' }), expect.anything()));
    expect(mockAfterBooking).toHaveBeenCalledWith('b1', router);
  });

  it('a payment error shows its line; Pay now retries the same share', async () => {
    mockAnswer.mockResolvedValue({ answer: { status: 'agreed', offer_id: 'o1', booking_id: 'b1', share_id: 's1' } });
    mockPayShare.mockResolvedValueOnce({ status: 'error', message: 'Your card was declined.' });
    await shown();
    await fireEvent.press(screen.getByTestId('opponent-offer-accept'));
    expect(await screen.findByText('Your card was declined.')).toBeTruthy();
    expect(mockHaptic.error).toHaveBeenCalled();
    expect(mockAnswer).toHaveBeenCalledTimes(1);
  });

  it('a refusal shows its line and keeps the card', async () => {
    mockAnswer.mockResolvedValue({ error: 'Opposition found. Another captain accepted first.', code: 'opposition_found' });
    await shown();
    await fireEvent.press(screen.getByTestId('opponent-offer-accept'));
    expect(await screen.findByText('Opposition found. Another captain accepted first.')).toBeTruthy();
    expect(mockHaptic.error).toHaveBeenCalled();
  });

  it('reopened agreed offer: side B goes to Pay my share', async () => {
    mockFetch.mockResolvedValue(offer({ status: 'agreed', a_accepted: true, b_accepted: true, can_answer: false }));
    await shown();
    await fireEvent.press(screen.getByTestId('opponent-offer-pay'));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/booking-payment', params: { bookingId: 'b1' } });
  });
});

describe('Words rules', () => {
  it('buttons are 1-3 words starting with a verb', async () => {
    mockFetch.mockResolvedValue(offer({ your_share_all: { kind: 'captain_total', amount_cents: 2275 } }));
    await shown();
    for (const id of ['opponent-offer-decline', 'opponent-offer-accept']) {
      const label = screen.getByTestId(id).props.accessibilityLabel as string;
      expect(label.split(' ').length).toBeLessThanOrEqual(3);
      expect(['Decline', 'Accept']).toContain(label.split(' ')[0]);
    }
  });
});

afterAll(async () => {
  await act(async () => {});
});
