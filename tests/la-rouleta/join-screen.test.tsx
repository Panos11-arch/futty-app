// Joining a public La Rouleta (moved from Dimitris to Anghelo, 10 December),
// from a La Rouleta card in "Join an event": the facts, the teams already in,
// the server's amounts with the captain's line, and one action for a captain
// (Join with my team; his team picked first when he captains several), a
// member of a team that's in (Join my team's spot) or someone already in
// (View booking). A Basic player gets Go Premium; every refusal shows with
// laRouletaErrorLine. Then the card is saved the way P4a does (payShare) and
// the booking opens. English, and Greek light and dark at 100% and 200%.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import LaRouletaJoinScreen from '@/app/la-rouleta-join';
import { i18n } from '@/lib/i18n';
import { laRouletaErrorLine, type LaRouletaQuote } from '@/lib/la-rouleta';
import type { JoinDetail, JoinPage } from '@/lib/la-rouleta-join';
import { primeRules, SPEC_RULES } from '@/lib/rules.fixtures';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { words } from '../n4b5a/words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ bookingId: 'b1' }),
}));
const mockInit = jest.fn();
const mockPresent = jest.fn();
jest.mock('@stripe/stripe-react-native', () => ({
  usePaymentSheet: () => ({ initPaymentSheet: mockInit, presentPaymentSheet: mockPresent }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
let mockTeams: { status: string; teams?: unknown[]; message?: string } = { status: 'ready', teams: [] };
const mockReloadTeams = jest.fn();
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => ({ ...mockTeams, reload: mockReloadTeams }) }));
// The rules are primed below (lib/rules.fixtures); the hook only loads them.
jest.mock('@/lib/use-rules', () => ({ useRules: () => ({ state: { status: 'loading' }, reload: jest.fn() }) }));
const mockPayShare = jest.fn();
jest.mock('@/lib/booking-checkout', () => ({ payShare: (...args: unknown[]) => mockPayShare(...args) }));
const mockFetch = jest.fn();
const mockJoinTeam = jest.fn();
const mockJoinPlayer = jest.fn();
jest.mock('@/lib/la-rouleta-join', () => ({
  ...jest.requireActual('@/lib/la-rouleta-join'),
  fetchJoinPage: (...args: unknown[]) => mockFetch(...args),
  joinLaRouletaTeam: (...args: unknown[]) => mockJoinTeam(...args),
  joinLaRouletaPlayer: (...args: unknown[]) => mockJoinPlayer(...args),
}));

const NBSP = String.fromCharCode(160);

// A €60-an-hour 5-a-side on Saturday 19 December: €60.00 a team, €12.00 each (spec 13).
const detail = (over: Partial<JoinDetail> = {}): JoinDetail => ({
  booking_id: 'b1',
  venue_id: 'v1',
  venue_name: 'Olympia Pitches',
  day: '2026-12-19',
  start_time: '18:00:00',
  end_time: '20:00:00',
  format: '5-a-side',
  signups_close_at: '2026-12-18T16:00:00Z',
  status: 'open',
  confirmed: false,
  is_public: true,
  team_cents: 6000,
  format_players: 5,
  teams: [
    { slot: 1, team_id: 'ta', name: 'Kato Lions', captain_id: 'cap-a', counted: true, players: [] },
    { slot: 2, team_id: 'tb', name: 'Pafos Wolves', captain_id: 'cap-b', counted: true, players: [] },
  ],
  ...over,
});
const quote = (over: Partial<LaRouletaQuote> = {}) =>
  ({ available: false, error: 'slot_full', team_cents: 6000, format_players: 5, player_cents: 1200, ...over }) as LaRouletaQuote;
const page = (over: Partial<JoinPage> = {}): JoinPage => ({ detail: detail(), quote: quote(), ...over });
const team = (id: string, name: string, role: string) => ({ team: { id, name }, role });

const joined = { booking_id: 'b1', share_id: 's9', slot: 3 };

beforeEach(() => {
  jest.mocked(router.push).mockClear();
  jest.mocked(router.replace).mockClear();
  mockFetch.mockReset().mockResolvedValue(page());
  mockJoinTeam.mockReset().mockResolvedValue({ joined });
  mockJoinPlayer.mockReset().mockResolvedValue({ joined });
  mockPayShare.mockReset().mockResolvedValue({ status: 'paid' });
  mockTeams = { status: 'ready', teams: [team('t1', 'Strovolos United', 'captain')] };
  mockReloadTeams.mockReset();
  primeRules(SPEC_RULES);
});

afterAll(() => {
  primeRules(null);
});

async function open() {
  await render(<LaRouletaJoinScreen />);
  await screen.findByTestId('la-rouleta-join-screen');
}

describe('the La Rouleta join page', () => {
  it('skeletons while loading', async () => {
    mockFetch.mockReturnValue(new Promise(() => undefined));
    await render(<LaRouletaJoinScreen />);
    expect(screen.getByTestId('la-rouleta-join-loading')).toBeTruthy();
  });

  it('the facts, one per pill; the teams already in; the server’s amounts and the captain’s line', async () => {
    await open();
    expect(mockFetch).toHaveBeenCalledWith('b1');
    expect(screen.getAllByTestId('la-rouleta-join-fact').map((p) => p.props.accessibilityLabel)).toEqual([
      'Sat 19 Dec',
      '18:00–20:00',
      '5-a-side',
      'Olympia Pitches',
      '2/4 teams',
      'Sign-ups close Fri 18 Dec, 18:00',
    ]);
    expect(screen.getByTestId('la-rouleta-join-team-ta')).toHaveTextContent(/Kato Lions/);
    expect(screen.getByTestId('la-rouleta-join-team-tb')).toHaveTextContent(/Pafos Wolves/);
    expect(screen.getAllByText('Open')).toHaveLength(2);
    expect(screen.getByTestId('la-rouleta-join-per-player')).toHaveTextContent('€12.00 per player');
    expect(screen.getByText('With 5 players. Your team pays €60.00.')).toBeTruthy();
    expect(
      screen.getByText(
        'Your team pays €60.00 for the La Rouleta, split between its players. With fewer than 5, each pays more after the match.',
      ),
    ).toBeTruthy();
    // LR-FIX: from app_rules.rouleta_hold_lead_days (7 by default).
    expect(screen.getByText('Your card is saved now, held 7 days before kickoff.')).toBeTruthy();
  });

  it('the hold line with no rules loaded has no number', async () => {
    primeRules(null);
    await open();
    expect(screen.getByText('Your card is saved now, held before kickoff.')).toBeTruthy();
  });

  // LR-FIX: a failed teams read is an error with Try again, never "no team".
  it('the teams read failed: the line and Try again, which reads the teams again; no join', async () => {
    mockTeams = { status: 'error', message: 'network down' };
    await render(<LaRouletaJoinScreen />);
    expect(await screen.findByText('Could not load your teams.')).toBeTruthy();
    expect(screen.queryByText('Captain a Futty team to book a La Rouleta.')).toBeNull();
    expect(screen.queryByTestId('la-rouleta-join-team')).toBeNull();
    expect(screen.queryByTestId('la-rouleta-join-player')).toBeNull();
    const fetches = mockFetch.mock.calls.length;
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    });
    expect(mockReloadTeams).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls.length).toBe(fetches);
  });

  it('no per-player amount when the quote gave none or it disagrees with the booking’s', async () => {
    mockFetch.mockResolvedValue(page({ quote: null }));
    await open();
    expect(screen.queryByTestId('la-rouleta-join-per-player')).toBeNull();
    await screen.unmount();
    mockFetch.mockResolvedValue(page({ quote: quote({ team_cents: 6500, player_cents: 1300 }) }));
    await open();
    expect(screen.queryByTestId('la-rouleta-join-per-player')).toBeNull();
  });

  it('a captain: Join with my team, then the card is saved and the booking opens', async () => {
    await open();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('la-rouleta-join-team'));
    });
    expect(mockJoinTeam).toHaveBeenCalledWith('b1', 't1');
    expect(mockPayShare).toHaveBeenCalledWith(
      's9',
      { method: 'card', acceptNonRefundable: false, useCredit: false },
      expect.objectContaining({ init: expect.any(Function), present: expect.any(Function) }),
    );
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
  });

  it('a captain of two teams picks one first; the picked chip is filled and says so', async () => {
    mockTeams = { status: 'ready', teams: [team('t1', 'Strovolos United', 'captain'), team('t2', 'Aglantzia FC', 'captain')] };
    await open();
    expect(screen.getByText('Choose your team')).toBeTruthy();
    const button = screen.getByTestId('la-rouleta-join-team');
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    await fireEvent.press(screen.getByTestId('la-rouleta-join-pick-t2'));
    expect(screen.getByTestId('la-rouleta-join-pick-t2').props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
    await act(async () => {
      await fireEvent.press(screen.getByTestId('la-rouleta-join-team'));
    });
    expect(mockJoinTeam).toHaveBeenCalledWith('b1', 't2');
  });

  it('a member of a team that’s in: Join my team’s spot, and his card is saved too', async () => {
    mockTeams = { status: 'ready', teams: [team('tb', 'Pafos Wolves', 'player')] };
    await open();
    expect(screen.queryByTestId('la-rouleta-join-team')).toBeNull();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('la-rouleta-join-player'));
    });
    expect(mockJoinPlayer).toHaveBeenCalledWith('b1', 'tb');
    expect(mockPayShare).toHaveBeenCalledWith('s9', expect.anything(), expect.anything());
  });

  it('already in: the line and View booking; no join', async () => {
    mockFetch.mockResolvedValue(
      page({
        detail: detail({
          teams: [{ slot: 1, team_id: 'ta', name: 'Kato Lions', captain_id: 'cap-a', counted: true, players: [{ profile_id: 'me', name: 'Me', status: 'pending' }] }],
        }),
      }),
    );
    await open();
    expect(screen.getByText('You’re already in this La Rouleta.')).toBeTruthy();
    expect(screen.queryByTestId('la-rouleta-join-team')).toBeNull();
    await fireEvent.press(screen.getByTestId('la-rouleta-join-view-booking'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
  });

  it('no team to join with: the existing line, no action', async () => {
    mockTeams = { status: 'ready', teams: [] };
    await open();
    expect(screen.getByText('Captain a Futty team to book a La Rouleta.')).toBeTruthy();
    expect(screen.queryByTestId('la-rouleta-join-team')).toBeNull();
    expect(screen.queryByTestId('la-rouleta-join-player')).toBeNull();
  });

  it('a Basic player: the server’s premium_required, Go Premium, and no join', async () => {
    mockFetch.mockResolvedValue(page({ quote: quote({ error: 'premium_required' }) }));
    await open();
    const premium = screen.getByTestId('la-rouleta-join-premium');
    expect(within(premium).getByText('Every La Rouleta player needs Premium.')).toBeTruthy();
    expect(screen.getByTestId('la-rouleta-join-team').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    await fireEvent.press(within(premium).getByText('Go Premium'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/premium-plan', params: { plan: 'personal' } });
  });

  it('premium_required from the join itself: Go Premium too', async () => {
    mockJoinTeam.mockResolvedValue({ error: 'Every La Rouleta player needs Premium.', code: 'premium_required' });
    await open();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('la-rouleta-join-team'));
    });
    expect(screen.getByTestId('la-rouleta-join-premium')).toBeTruthy();
    expect(mockPayShare).not.toHaveBeenCalled();
  });

  it.each([
    ['la_rouleta_full', 'This La Rouleta already has 4 teams.'],
    ['signups_closed', 'Sign-ups have closed for this La Rouleta.'],
    ['not_invited', 'This La Rouleta is private. Ask for an invite.'],
    ['already_in_la_rouleta', 'You’re already in this La Rouleta.'],
    ['not_team_captain', 'Only the team’s captain can do this.'],
  ])('refused with %s: its line, and no card saved', async (code, line) => {
    mockJoinTeam.mockResolvedValue({ error: line, code });
    await open();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('la-rouleta-join-team'));
    });
    expect(within(screen.getByTestId('la-rouleta-join-refusal')).getByText(line)).toBeTruthy();
    expect(mockPayShare).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('the sheet closed: a retry saves the card for the same share, without joining again', async () => {
    mockPayShare.mockResolvedValueOnce({ status: 'cancelled' }).mockResolvedValueOnce({ status: 'paid' });
    await open();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('la-rouleta-join-team'));
    });
    expect(router.replace).not.toHaveBeenCalled();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('la-rouleta-join-team'));
    });
    expect(mockJoinTeam).toHaveBeenCalledTimes(1);
    expect(mockPayShare).toHaveBeenCalledTimes(2);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
  });

  it('a card declined: the line from the payment', async () => {
    mockPayShare.mockResolvedValue({ status: 'error', message: 'Your card was declined.', code: 'card_declined' });
    await open();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('la-rouleta-join-team'));
    });
    expect(screen.getByText('Your card was declined.')).toBeTruthy();
  });

  // Phone test, 11 December: Stripe already had the card, the webhook hadn't
  // landed. Not an error: on to the booking, which shows it being confirmed.
  it('already_paid: no red line, the booking opens', async () => {
    mockPayShare.mockResolvedValue({ status: 'error', message: 'Your payment has already gone through.', code: 'already_paid' });
    await open();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('la-rouleta-join-team'));
    });
    expect(screen.queryByText('Your payment has already gone through.')).toBeNull();
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
  });

  it('an error: the line and Try again', async () => {
    mockFetch.mockRejectedValueOnce(new Error('Something went wrong. Try again.'));
    await render(<LaRouletaJoinScreen />);
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    });
    expect(await screen.findByTestId('la-rouleta-join-screen')).toBeTruthy();
  });
});

describe('in Greek', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('el');
  });
  afterAll(async () => {
    await i18n.changeLanguage('en');
  });

  describe.each(CASES)('%s, %s', (scheme, _label, slider, phoneScale) => {
    it('the facts, the amounts, the captain’s line and Join', async () => {
      await show(<LaRouletaJoinScreen />, scheme, slider, phoneScale);
      await screen.findByTestId('la-rouleta-join-screen');
      const all = words();
      for (const w of [
        '5x5',
        '2/4 ομάδες',
        'Ομάδες',
        'Ελεύθερη',
        'Τιμή ανά άτομο',
        `12,00${NBSP}€ ανά άτομο`,
        'Αν είναι λιγότερα από 5 άτομα, κάθε άτομο πληρώνει περισσότερα μετά τον αγώνα.',
        'Η κάρτα σου αποθηκεύεται τώρα, δεσμεύεται 7 μέρες πριν από την έναρξη.',
        'μοιρασμένα στα μέλη της',
        'Με 5 άτομα. Η ομάδα σου πληρώνει',
        'Μπες με την ομάδα μου',
      ]) {
        expect({ w, found: all.some((x) => x.includes(w)) }).toEqual({ w, found: true });
      }
      expect(all.some((x) => x.startsWith('Οι εγγραφές κλείνουν'))).toBe(true);
      expect(all.some((x) => /ανά παίκτη|ο καθένας|παίκτες/.test(x))).toBe(false);
      expectNotCut('Olympia Pitches');
      expectNotCut('Μπες με την ομάδα μου');
    });
  });

  it('the teams read failed: the line in Greek and Try again', async () => {
    mockTeams = { status: 'error', message: 'network down' };
    await show(<LaRouletaJoinScreen />, 'dark', 2, 1);
    expect(await screen.findByText('Δεν ήταν δυνατή η φόρτωση των ομάδων σου.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Δοκίμασε ξανά' })).toBeTruthy();
  });

  it('a member, a Basic player and a refusal', async () => {
    mockTeams = { status: 'ready', teams: [team('tb', 'Pafos Wolves', 'player')] };
    mockFetch.mockResolvedValue(page({ quote: quote({ error: 'premium_required' }) }));
    await show(<LaRouletaJoinScreen />, 'dark', 2, 1);
    await screen.findByTestId('la-rouleta-join-screen');
    expect(words()).toEqual(expect.arrayContaining(['Πάρε θέση στην ομάδα μου', 'Όλα τα άτομα στο La Rouleta χρειάζονται Premium.']));
    await screen.unmount();
    mockFetch.mockResolvedValue(page());
    mockJoinPlayer.mockResolvedValue({ error: laRouletaErrorLine('not_team_captain'), code: 'not_team_captain' });
    await show(<LaRouletaJoinScreen />, 'light', 1, 1);
    await act(async () => {
      await fireEvent.press(await screen.findByTestId('la-rouleta-join-player'));
    });
    expect(screen.getByText('Μόνο ο/η αρχηγός της ομάδας μπορεί να το κάνει.')).toBeTruthy();
  });
});
