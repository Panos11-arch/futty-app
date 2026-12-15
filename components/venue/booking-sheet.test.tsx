import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, Linking, Modal } from 'react-native';

import { BookingSheet, type BookingSheetActions } from '@/components/venue/booking-sheet';
import { loadWithFile } from '@/components/ui/test-utils';
import { formatWait } from '@/lib/venue-move.fixtures';
import {
  appBooking,
  appRoster,
  counterRoster,
  rosterPlayer,
  venuePlayer,
  venueQuote,
  walkIn,
} from '@/lib/venue-today.fixtures';
import type { GoodwillOption, Roster } from '@/lib/venue-today';

// A booking's sheet on the venue dashboard (spec 13 "Cash at the venue",
// "Venue dashboard"; spec 05 section 12 items 1, 5, 6, 7 and 11a): the
// roster with each player's payment choice and state, the cash tick (second
// tap), run collection, the check-in code, a walk-in's payment and cancel,
// and the venue's cancel (quote first, second tap).

loadWithFile(Modal, BookingSheet);

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
// P1d: the goodwill section reads its own options; [] unless a test says so.
const mockRpc = jest.fn(async (..._args: unknown[]) => ({ data: [] as unknown, error: null as unknown }));
// The moves (booking_moves): none unless a test says so.
const mockMoves = { data: [] as unknown[], error: null as unknown };
jest.mock('@/lib/supabase', () => {
  const chain: Record<string, unknown> = {};
  for (const step of ['select', 'eq', 'order']) chain[step] = () => chain;
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(mockMoves).then(resolve);
  return { supabase: { rpc: (...args: unknown[]) => mockRpc(...args), from: () => chain } };
});
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

function actions(overrides: Partial<BookingSheetActions> = {}): BookingSheetActions {
  return {
    tickCash: jest.fn(async () => null),
    runCollection: jest.fn(async () => null),
    markCounterPaid: jest.fn(async () => null),
    cancelCounter: jest.fn(async () => null),
    venueQuote: jest.fn(async () => ({ quote: venueQuote() })),
    venueCancel: jest.fn(async () => ({ status: 'cancelled' as const })),
    offerPlayer: jest.fn(async () => null),
    withdrawPlayer: jest.fn(async () => null),
    markArrived: jest.fn(async () => null),
    unmarkArrived: jest.fn(async () => null),
    ...overrides,
  };
}

async function open(roster: Roster, a = actions(), booking = appBooking()) {
  await render(
    <BookingSheet
      venueId="v1"
      visible
      onClose={jest.fn()}
      booking={booking}
      state={{ status: 'ready', roster }}
      onRetry={jest.fn()}
      actions={a}
    />,
  );
  return a;
}

describe('BookingSheet: app booking roster', () => {
  it("lists every player's payment choice and state", async () => {
    await open(appRoster());
    // Retest 14 December: the booker in their own card, their payment in the next.
    expect(screen.getByTestId('booker-card')).toHaveTextContent(/Nikos Georgiou.*Made the booking/);
    expect(screen.getByTestId('player-s1')).toHaveTextContent(/Payment.*Paid in app.*Attendance.*Arrived/);
    expect(screen.getByTestId('player-s2')).toHaveTextContent(/Eleni.*Cash, not yet paid/);
    expect(screen.getByTestId('player-s3')).toHaveTextContent(/Marios.*Cash, paid/);
    expect(screen.getByTestId('player-s4')).toHaveTextContent(/Petros.*Unpaid/);
  });

  it('ticks cash as paid only on the second tap, with the share id only', async () => {
    const a = await open(appRoster());
    await act(() => fireEvent.press(screen.getByText('Mark €6.00 paid')));
    expect(a.tickCash).not.toHaveBeenCalled();
    await act(() => fireEvent.press(screen.getByText('Confirm €6.00 received')));
    expect(a.tickCash).toHaveBeenCalledWith('s2');
  });

  it('can step back from the cash tick', async () => {
    const a = await open(appRoster());
    await act(() => fireEvent.press(screen.getByText('Mark €6.00 paid')));
    await act(() => fireEvent.press(screen.getByText('Go back')));
    expect(screen.getByText('Mark €6.00 paid')).toBeTruthy();
    expect(a.tickCash).not.toHaveBeenCalled();
  });

  it('shows a refusal inline', async () => {
    const a = await open(appRoster(), actions({ tickCash: jest.fn(async () => 'Collection has already run for this game.') }));
    await act(() => fireEvent.press(screen.getByText('Mark €6.00 paid')));
    await act(() => fireEvent.press(screen.getByText('Confirm €6.00 received')));
    expect(a.tickCash).toHaveBeenCalled();
    expect(screen.getByText('Collection has already run for this game.')).toBeTruthy();
  });

  it('offers no early collection when the server says it cannot run', async () => {
    await open(appRoster());
    expect(screen.queryByText('Run collection now')).toBeNull();
  });

  it('runs collection early when the server says it can', async () => {
    const a = await open(appRoster({ can_run_collection: true }));
    await act(() => fireEvent.press(screen.getByText('Run collection now')));
    expect(a.runCollection).toHaveBeenCalledWith('b-app');
  });

  // No QR check-in anywhere (decided by Panos, 30 November): venues have no
  // QR codes; "Mark arrived" stays (its tests below).
  it('no check-in QR or code on an app game', async () => {
    await open(appRoster());
    expect(screen.queryByText('Check-in QR')).toBeNull();
    expect(screen.queryByTestId('check-in-qr')).toBeNull();
    expect(screen.queryByTestId('check-in-code')).toBeNull();
    expect(screen.queryByText(/QR|check-in code/i)).toBeNull();
  });

  it('venue cancel shows the quote first and cancels on the second tap', async () => {
    const a = await open(appRoster());
    await act(() => fireEvent.press(screen.getByText('Cancel booking')));
    expect(a.venueQuote).toHaveBeenCalledWith('b-app');
    expect(a.venueCancel).not.toHaveBeenCalled();
    expect(
      screen.getByText('Marios: €0.80 back, by card refund or as credit at your venue, their choice. Hand back €6.00 cash.'),
    ).toBeTruthy();
    await act(() => fireEvent.press(screen.getByText('Cancel and refund')));
    expect(a.venueCancel).toHaveBeenCalledWith('b-app', 'q-1');
    expect(screen.getByText('Booking cancelled. Every player has been told.')).toBeTruthy();
  });

  it('shows the new quote when it changed, to confirm again', async () => {
    const fresh = venueQuote({ quote: 'q-2', lines: [venueQuote().lines[0]] });
    const a = await open(
      appRoster(),
      actions({
        venueCancel: jest
          .fn()
          .mockResolvedValueOnce({ status: 'changed', quote: fresh })
          .mockResolvedValue({ status: 'cancelled' }),
      }),
    );
    await act(() => fireEvent.press(screen.getByText('Cancel booking')));
    await act(() => fireEvent.press(screen.getByText('Cancel and refund')));
    expect(screen.getByText('What happens has changed. Check it again before cancelling.')).toBeTruthy();
    expect(screen.queryByText(/^Marios:/)).toBeNull();
    await act(() => fireEvent.press(screen.getByText('Cancel and refund')));
    expect(a.venueCancel).toHaveBeenLastCalledWith('b-app', 'q-2');
  });

  it('shows the Stripe fee the server quoted, unchanged, before staff confirm', async () => {
    await open(appRoster());
    await act(() => fireEvent.press(screen.getByText('Cancel booking')));
    expect(screen.getByText("Stripe's fees on these payments: €1.37. This comes off your next payout.")).toBeTruthy();
  });

  it("shows nothing about Stripe's fees when the server says 0", async () => {
    const noFee = venueQuote({ venue_stripe_fee_cents: 0 });
    await open(appRoster(), actions({ venueQuote: jest.fn(async () => ({ quote: noFee })) }));
    await act(() => fireEvent.press(screen.getByText('Cancel booking')));
    expect(screen.getByText('Cancel and refund')).toBeTruthy();
    expect(screen.queryByText(/Stripe/)).toBeNull();
  });

  it('says only "Cancel booking" when nobody has paid, so nobody is refunded', async () => {
    const unpaidOnly = venueQuote({ lines: [venueQuote().lines[3]], venue_stripe_fee_cents: 0 });
    const a = await open(appRoster(), actions({ venueQuote: jest.fn(async () => ({ quote: unpaidOnly })) }));
    await act(() => fireEvent.press(screen.getByText('Cancel booking')));
    expect(screen.queryByText('Cancel and refund')).toBeNull();
    expect(screen.queryByText(/Stripe/)).toBeNull();
    await act(() => fireEvent.press(screen.getByText('Cancel booking')));
    expect(a.venueCancel).toHaveBeenCalledWith('b-app', 'q-1');
  });

  it('can keep the booking after reading the quote', async () => {
    const a = await open(appRoster());
    await act(() => fireEvent.press(screen.getByText('Cancel booking')));
    await act(() => fireEvent.press(screen.getByText('Keep booking')));
    expect(a.venueCancel).not.toHaveBeenCalled();
    expect(screen.getByText('Cancel booking')).toBeTruthy();
  });
});

describe('BookingSheet: walk-in or phone booking', () => {
  it('is labelled walk-in, with the venue price and what was charged as the server sent them', async () => {
    await open(counterRoster(), actions(), walkIn());
    expect(screen.getByText('Walk-in')).toBeTruthy();
    expect(screen.getByText('Andreas')).toBeTruthy();
    expect(screen.getByText('Charged €45.50 · your price €50.00')).toBeTruthy();
    expect(screen.getByText('Not paid')).toBeTruthy();
  });

  it('is labelled phone', async () => {
    await open(counterRoster({ source: 'phone', charged_cents: 5000, paid_method: 'card', paid_at: 'x' }), actions(), walkIn());
    expect(screen.getByText('Phone')).toBeTruthy();
    expect(screen.getByTestId('counter-payment')).toHaveTextContent(/Charged.*€50\.00/);
    expect(screen.getByText('Paid card')).toBeTruthy();
    expect(screen.queryByText('Paid cash')).toBeNull();
  });

  it('labels what was charged when the venue has no price for that slot', async () => {
    await open(counterRoster({ venue_price_cents: null }), actions(), walkIn());
    expect(screen.getByTestId('counter-payment')).toHaveTextContent(/Charged.*€45\.50/);
    expect(screen.queryByText(/your price/i)).toBeNull();
  });

  it('marks it paid by cash or card on the second tap, with its id only', async () => {
    const a = await open(counterRoster(), actions(), walkIn());
    await act(() => fireEvent.press(screen.getByText('Mark card paid')));
    expect(a.markCounterPaid).not.toHaveBeenCalled();
    await act(() => fireEvent.press(screen.getByText('Confirm €45.50 card')));
    expect(a.markCounterPaid).toHaveBeenCalledWith('b-walk', 'card');
  });

  it('can step back from marking it paid', async () => {
    const a = await open(counterRoster(), actions(), walkIn());
    await act(() => fireEvent.press(screen.getByText('Mark cash paid')));
    expect(screen.getByText('Confirm €45.50 cash')).toBeTruthy();
    await act(() => fireEvent.press(screen.getByText('Go back')));
    expect(screen.getByText('Mark cash paid')).toBeTruthy();
    expect(screen.getByText('Mark card paid')).toBeTruthy();
    expect(a.markCounterPaid).not.toHaveBeenCalled();
  });

  it('cancels an unpaid one on the second tap, saying the pitch is released', async () => {
    const a = await open(counterRoster(), actions(), walkIn());
    await act(() => fireEvent.press(screen.getByText('Cancel walk-in')));
    expect(a.cancelCounter).not.toHaveBeenCalled();
    expect(screen.getByText('The pitch is released for new bookings.')).toBeTruthy();
    expect(screen.queryByText(/off your revenue/)).toBeNull();
    await act(() => fireEvent.press(screen.getByText('Cancel it')));
    expect(a.cancelCounter).toHaveBeenCalledWith('b-walk');
  });

  it('keeps it on "Keep it"', async () => {
    const a = await open(counterRoster({ source: 'phone' }), actions(), walkIn());
    await act(() => fireEvent.press(screen.getByText('Cancel phone booking')));
    await act(() => fireEvent.press(screen.getByText('Keep it')));
    expect(a.cancelCounter).not.toHaveBeenCalled();
    expect(screen.queryByText('Cancel it')).toBeNull();
    expect(screen.getByText('Cancel phone booking')).toBeTruthy();
  });

  // Bug hunt 15 December (venue 11): after «Ακύρωσέ την» the sheet stayed
  // open still saying «Πληρώθηκε με μετρητά». The roster comes back
  // cancelled: the sheet says so, and screen readers hear it.
  it('once cancelled it says so: «Cancelled», not paid, and no Move or Cancel', async () => {
    await open(counterRoster({ status: 'cancelled', paid_method: 'cash', paid_at: 'x', cancelled_at: '2026-11-15T10:00:00Z' }), actions(), walkIn());
    expect(screen.getByTestId('counter-cancelled')).toHaveTextContent(/^Booking cancelled\./);
    expect(screen.getByTestId('counter-state')).toHaveTextContent('Cancelled');
    expect(screen.queryByText('Paid cash')).toBeNull();
    // What it means for the till, in the words the confirm used.
    expect(screen.getByText('€45.50 off your revenue. Hand it back at the counter.')).toBeTruthy();
    expect(screen.queryByText('Cancel walk-in')).toBeNull();
    expect(screen.queryByText('Mark cash paid')).toBeNull();
  });

  it('a cancelled unpaid one says the pitch is free again', async () => {
    await open(counterRoster({ source: 'phone', status: 'cancelled', cancelled_at: '2026-11-15T10:00:00Z' }), actions(), walkIn());
    expect(screen.getByTestId('counter-cancelled')).toHaveTextContent(/^Booking cancelled\./);
    expect(screen.getByText('The pitch is released for new bookings.')).toBeTruthy();
    expect(screen.queryByText('Not paid')).toBeNull();
  });

  it('the cancel is announced to screen readers', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    try {
      const a = await open(counterRoster({ paid_method: 'cash', paid_at: 'x' }), actions(), walkIn());
      await act(() => fireEvent.press(screen.getByText('Cancel walk-in')));
      await act(() => fireEvent.press(screen.getByText('Cancel it')));
      expect(a.cancelCounter).toHaveBeenCalledWith('b-walk');
      expect(announce).toHaveBeenCalledWith('Booking cancelled.');
    } finally {
      announce.mockRestore();
    }
  });

  it('in Greek: «Ακυρώθηκε»', async () => {
    const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
    await i18n.changeLanguage('el');
    try {
      await open(counterRoster({ status: 'cancelled', paid_method: 'cash', paid_at: 'x', cancelled_at: '2026-11-15T10:00:00Z' }), actions(), walkIn());
      expect(screen.getByTestId('counter-cancelled')).toHaveTextContent(/^Η κράτηση ακυρώθηκε\./);
      expect(screen.getByTestId('counter-state')).toHaveTextContent('Ακυρώθηκε');
      expect(screen.queryByText('Πληρώθηκε με μετρητά')).toBeNull();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('cancels it on the second tap, saying the money comes off revenue', async () => {
    const a = await open(counterRoster({ paid_method: 'cash', paid_at: 'x' }), actions(), walkIn());
    await act(() => fireEvent.press(screen.getByText('Cancel walk-in')));
    expect(a.cancelCounter).not.toHaveBeenCalled();
    expect(screen.getByText('€45.50 off your revenue. Hand it back at the counter.')).toBeTruthy();
    await act(() => fireEvent.press(screen.getByText('Cancel it')));
    expect(a.cancelCounter).toHaveBeenCalledWith('b-walk');
  });
});

describe('BookingSheet: loading and errors', () => {
  it('shows an error with a retry', async () => {
    const onRetry = jest.fn();
    await render(
      <BookingSheet
        venueId="v1"
        visible
        onClose={jest.fn()}
        booking={appBooking()}
        state={{ status: 'error', message: "You're not staff at this venue." }}
        onRetry={onRetry}
        actions={actions()}
      />,
    );
    expect(screen.getByText("You're not staff at this venue.")).toBeTruthy();
    fireEvent.press(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalled();
  });
});

// P6e: staff offer a player to a short team (spec 13 "Venue-offered players").
// The roster's venue_players and can_offer_player are the server's; the app
// sends the booking id and the name, or the offer id, only.
describe('BookingSheet: venue players', () => {
  it('lists the players the venue offered, with their state', async () => {
    await open(
      appRoster({
        venue_players: [
          venuePlayer({ id: 'o1', name: 'Andreas', state: 'accepted' }),
          venuePlayer({ id: 'o2', name: 'Bambos', state: 'offered' }),
          venuePlayer({ id: 'o3', name: 'Christos', state: 'lapsed', can_withdraw: false }),
        ],
      }),
    );
    expect(screen.getByText('Venue players')).toBeTruthy();
    expect(screen.getByTestId('venue-player-o1')).toHaveTextContent(/Andreas.*Accepted/);
    expect(screen.getByTestId('venue-player-o2')).toHaveTextContent(/Bambos.*Offered, waiting for the booker/);
    expect(screen.getByTestId('venue-player-o3')).toHaveTextContent(/Christos.*Not answered before kickoff/);
    expect(screen.queryByRole('button', { name: 'Withdraw Christos' })).toBeNull();
  });

  it('withdraws a player with his offer id only', async () => {
    const a = await open(appRoster({ venue_players: [venuePlayer({ id: 'o1', name: 'Andreas', state: 'accepted' })] }));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Withdraw Andreas' })));
    expect(a.withdrawPlayer).toHaveBeenCalledWith('o1');
  });

  it('shows no venue players section when there is nothing to show or do', async () => {
    await open(appRoster());
    expect(screen.queryByText('Venue players')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Offer a player' })).toBeNull();
  });

  it('offers a player by name: the booking id and the name only', async () => {
    const a = await open(appRoster({ can_offer_player: true }));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Offer a player' })));
    expect(screen.getByText("The player plays free; the team's amounts don't change.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Offer the player' })).toBeDisabled();

    await act(() => fireEvent.changeText(screen.getByLabelText("Player's name"), 'Andreas'));
    expect(screen.getByText("Andreas plays free; the team's amounts don't change.")).toBeTruthy();
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Offer Andreas' })));
    expect(a.offerPlayer).toHaveBeenCalledWith('b-app', 'Andreas');
    // Done: the form closes.
    expect(screen.queryByLabelText("Player's name")).toBeNull();
  });

  it('keeps the form and shows the refusal when the server says no', async () => {
    const a = actions({ offerPlayer: jest.fn(async () => 'Every spot in this game is taken or already offered.') });
    await open(appRoster({ can_offer_player: true }), a);
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Offer a player' })));
    await act(() => fireEvent.changeText(screen.getByLabelText("Player's name"), 'Andreas'));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Offer Andreas' })));
    expect(screen.getByText('Every spot in this game is taken or already offered.')).toBeTruthy();
    expect(screen.getByLabelText("Player's name")).toBeTruthy();
  });

  it('can step back from the offer', async () => {
    const a = await open(appRoster({ can_offer_player: true }));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Offer a player' })));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Go back' })));
    expect(screen.queryByLabelText("Player's name")).toBeNull();
    expect(a.offerPlayer).not.toHaveBeenCalled();
  });

  it('never calls the player "he": every line uses his name', async () => {
    await open(
      appRoster({ can_offer_player: true, venue_players: [venuePlayer({ name: 'Andreas', state: 'accepted' })] }),
    );
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Offer a player' })));
    expect(screen.queryByText(/\bhe\b/i)).toBeNull();
  });
});

// N2: a team asked for players. The sheet says so, with how many and how
// many added; opened from Player requests, the name field is already open.
describe('BookingSheet: player requested (N2)', () => {
  async function openWith(roster: Roster, extra: { playerRequest?: { players: number; players_added: number } | null; initialOffering?: boolean }) {
    const a = actions();
    await render(
      <BookingSheet
        venueId="v1"
        visible
        onClose={jest.fn()}
        booking={appBooking()}
        state={{ status: 'ready', roster }}
        onRetry={jest.fn()}
        actions={a}
        {...extra}
      />,
    );
    return a;
  }

  it('shows the request with its facts, one per pill', async () => {
    await openWith(appRoster({ can_offer_player: true }), { playerRequest: { players: 2, players_added: 1 } });
    expect(screen.getByTestId('sheet-player-requested')).toHaveTextContent(/Player requested/);
    expect(screen.getByText('2 players')).toBeTruthy();
    expect(screen.getByText('1 added')).toBeTruthy();
  });

  it('shows the request even when no spot is left to offer', async () => {
    await openWith(appRoster({ can_offer_player: false }), { playerRequest: { players: 1, players_added: 0 } });
    expect(screen.getByText('Player requested')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Offer a player' })).toBeNull();
  });

  it('no request: nothing about one', async () => {
    await openWith(appRoster({ can_offer_player: true }), {});
    expect(screen.queryByText('Player requested')).toBeNull();
  });

  it('opened from Player requests: the name field is open, and the offer sends the booking id and name', async () => {
    const a = await openWith(appRoster({ can_offer_player: true }), {
      playerRequest: { players: 1, players_added: 0 },
      initialOffering: true,
    });
    expect(screen.getByLabelText("Player's name")).toBeTruthy();
    await act(() => fireEvent.changeText(screen.getByLabelText("Player's name"), 'Andreas'));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Offer Andreas' })));
    expect(a.offerPlayer).toHaveBeenCalledWith('b-app', 'Andreas');
  });

  it('opened from Player requests but no spot left: no name field', async () => {
    await openWith(appRoster({ can_offer_player: false }), { initialOffering: true });
    expect(screen.queryByLabelText("Player's name")).toBeNull();
  });
});

// P6e no-shows (spec 13 "No-shows"): each player's attendance as the server
// named it, their final no-shows at this venue, and staff's tick for a spot
// holder who came but didn't scan. What staff can do is the server's
// can_mark_arrived and can_unmark_arrived; the app sends the match id and the
// player's id only.
describe('BookingSheet: attendance and no-shows', () => {
  const players = [
    rosterPlayer({ share_id: 'a1', profile_id: 'u1', name: 'Andreas', attendance: 'checked_in', check_in_method: 'qr' }),
    rosterPlayer({ share_id: 'a2', profile_id: 'u2', name: 'Bambos', attendance: 'checked_in', check_in_method: 'captain' }),
    rosterPlayer({
      share_id: 'a3',
      profile_id: 'u3',
      name: 'Christos',
      attendance: 'checked_in',
      check_in_method: 'venue',
      can_unmark_arrived: true,
    }),
    rosterPlayer({ share_id: 'a4', profile_id: 'u4', name: 'Demos', attendance: 'not_yet', can_mark_arrived: true }),
    rosterPlayer({ share_id: 'a5', profile_id: 'u5', name: 'Eleni', attendance: 'missing', can_mark_arrived: true }),
    rosterPlayer({ share_id: 'a6', profile_id: 'u6', name: 'Fotis', attendance: 'no_show', no_show_count: 2 }),
  ];

  // Retest 14 December: QR check-in is gone (spec 05, 30 November), and the
  // label already says Attendance, so the value is short: Not yet, then
  // Arrived once staff or the captain marked them.
  it("shows each player's attendance in short words", async () => {
    await open(appRoster({ players }));
    expect(screen.getByTestId('player-a1')).toHaveTextContent(/Andreas.*Attendance.*Arrived/);
    expect(screen.getByTestId('player-a2')).toHaveTextContent(/Bambos.*Attendance.*Arrived/);
    expect(screen.getByTestId('player-a3')).toHaveTextContent(/Christos.*Attendance.*Arrived/);
    expect(screen.getByTestId('player-a4')).toHaveTextContent(/Demos.*Attendance.*Not yet/);
    expect(screen.getByTestId('player-a5')).toHaveTextContent(/Eleni.*Attendance.*Didn't arrive/);
    expect(screen.queryByText(/check(ed)? in/i)).toBeNull();
    expect(screen.getByTestId('player-a6')).toHaveTextContent(/Fotis.*No-show/);
  });

  it('shows no attendance when the game has no match yet', async () => {
    await open(
      appRoster({ match_id: null, players: [rosterPlayer({ share_id: 'a1', name: 'Andreas', attendance: null })] }),
    );
    expect(screen.getByTestId('player-a1')).not.toHaveTextContent(/check|No-show|Ticked/i);
  });

  it("captions a player's no-shows at this venue only when there are some", async () => {
    await open(appRoster({ players }));
    expect(screen.getByTestId('player-a6')).toHaveTextContent(/2 no-shows here/);
    expect(screen.getByTestId('player-a1')).not.toHaveTextContent(/no-show/);
  });

  it('says "1 no-show here" for one', async () => {
    await open(appRoster({ players: [rosterPlayer({ share_id: 'a1', no_show_count: 1 })] }));
    expect(screen.getByTestId('player-a1')).toHaveTextContent(/1 no-show here/);
  });

  /** A button in one player's row. */
  const inRow = (shareId: string, name: string) =>
    within(screen.getByTestId(`player-${shareId}`)).queryByRole('button', { name });

  it('marks a player arrived in one tap, with the match id and their id only', async () => {
    const a = await open(appRoster({ players }));
    await act(() => fireEvent.press(inRow('a4', 'Mark arrived')!));
    expect(a.markArrived).toHaveBeenCalledWith('m1', 'u4');
    expect(a.markArrived).toHaveBeenCalledTimes(1);
  });

  it('offers "Mark arrived" only where the server says staff can', async () => {
    await open(appRoster({ players }));
    expect(inRow('a4', 'Mark arrived')).toBeTruthy();
    expect(inRow('a5', 'Mark arrived')).toBeTruthy();
    for (const shareId of ['a1', 'a2', 'a3', 'a6']) {
      expect(inRow(shareId, 'Mark arrived')).toBeNull();
    }
  });

  it('offers "Undo arrived" only for a venue tick', async () => {
    const a = await open(appRoster({ players }));
    for (const shareId of ['a1', 'a2', 'a4', 'a5', 'a6']) {
      expect(inRow(shareId, 'Undo arrived')).toBeNull();
    }
    await act(() => fireEvent.press(inRow('a3', 'Undo arrived')!));
    expect(a.unmarkArrived).toHaveBeenCalledWith('m1', 'u3');
  });

  it("shows the server's refusal in words, in that player's row", async () => {
    const a = actions({ unmarkArrived: jest.fn(async () => "They've already voted, so this can't be undone.") });
    await open(appRoster({ players }), a);
    await act(() => fireEvent.press(inRow('a3', 'Undo arrived')!));
    expect(screen.getByTestId('player-a3')).toHaveTextContent(/They've already voted, so this can't be undone\./);
    expect(screen.getByTestId('player-a4')).not.toHaveTextContent(/voted/);
  });
});

// S22 (b): staff tap a player through to the venue's customer screen, never
// the social profile. The sheet closes first; the customer opens only once it
// has left the screen (onDismissed, PR 283).
describe('BookingSheet: open a customer (S22 b)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  async function settle() {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }

  function Harness({ roster, onOpenCustomer }: { roster: Roster; onOpenCustomer: jest.Mock }) {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const [visible, setVisible] = useState(true);
    return (
      <BookingSheet
        venueId="v1"
        visible={visible}
        onClose={() => setVisible(false)}
        booking={appBooking()}
        state={{ status: 'ready', roster }}
        onRetry={jest.fn()}
        actions={actions()}
        onOpenCustomer={onOpenCustomer}
      />
    );
  }

  it('a player opens their customer screen after the sheet has gone', async () => {
    const onOpenCustomer = jest.fn();
    await render(<Harness roster={appRoster()} onOpenCustomer={onOpenCustomer} />);
    await settle();
    await fireEvent.press(screen.getByTestId('player-s2-open'));
    expect(onOpenCustomer).not.toHaveBeenCalled();
    await settle();
    expect(onOpenCustomer).toHaveBeenCalledTimes(1);
    expect(onOpenCustomer).toHaveBeenCalledWith({ kind: 'player', id: 'u2' });
  });

  it('a walk-in or phone contact opens as a contact', async () => {
    const onOpenCustomer = jest.fn();
    await render(<Harness roster={counterRoster()} onOpenCustomer={onOpenCustomer} />);
    await settle();
    await fireEvent.press(screen.getByTestId('counter-contact-open'));
    await settle();
    expect(onOpenCustomer).toHaveBeenCalledWith({ kind: 'contact', id: 'c1' });
  });

  it('closing the sheet any other way opens nobody', async () => {
    const onOpenCustomer = jest.fn();
    await render(<Harness roster={appRoster()} onOpenCustomer={onOpenCustomer} />);
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await settle();
    expect(onOpenCustomer).not.toHaveBeenCalled();
  });

  it('without onOpenCustomer, names are text', async () => {
    await open(appRoster());
    expect(screen.queryByTestId('player-s2-open')).toBeNull();
    expect(within(screen.getByTestId('player-s2')).getByText('Eleni')).toBeTruthy();
  });
});

// P1d screens: "Refund a player" (spec 13 "Venue cancellation policy", Panos,
// 8 and 9 December). It runs from the cutoff until the booking is paid out,
// after the game too (an injury), so the server's options decide, not the
// booking's status; [] shows nothing.
describe('BookingSheet: goodwill refund', () => {
  const eleni: GoodwillOption = {
    share_id: 's2',
    profile_id: 'u2',
    player_name: 'Eleni',
    cancelled: false,
    card_back_cents: 100,
    credit_back_cents: 500,
    cash_back_cents: 0,
    total_cents: 600,
  };

  afterEach(() => {
    mockRpc.mockReset().mockImplementation(async () => ({ data: [], error: null }));
  });

  it('shows nothing when the server sends []', async () => {
    await open(appRoster());
    expect(mockRpc).toHaveBeenCalledWith('venue_goodwill_refund_options', { p_booking_id: 'b-app' });
    expect(screen.queryByText('Refund a player')).toBeNull();
  });

  it('shows the section on a confirmed app game the server lists players for', async () => {
    mockRpc.mockImplementation(async () => ({ data: [eleni], error: null }));
    await open(appRoster());
    expect(await screen.findByText('Refund a player')).toBeTruthy();
    expect(screen.getByText('€6.00 back · €1.00 to card · €5.00 to credit')).toBeTruthy();
  });

  it('shows it on a played booking not yet paid out', async () => {
    mockRpc.mockImplementation(async () => ({ data: [eleni], error: null }));
    await open(appRoster({ booking_day: '2026-11-15', collection_started: true, can_run_collection: false }));
    expect(await screen.findByText('Refund a player')).toBeTruthy();
    expect(screen.getByTestId('goodwill-refund-s2')).toBeTruthy();
  });

  it('never on a cancelled booking or a walk-in', async () => {
    mockRpc.mockImplementation(async () => ({ data: [eleni], error: null }));
    await open(appRoster({ status: 'cancelled' }));
    await open(counterRoster(), actions(), walkIn());
    expect(mockRpc).not.toHaveBeenCalled();
    expect(screen.queryByText('Refund a player')).toBeNull();
  });
});

// Spec 13 "Moving bookings, refunds until kickoff and phone numbers", section
// 1 (spec 05 section 18): Call for every player venue_booking_phones returns,
// WhatsApp only when that booking's is_minor is false; the booker first; a
// booker without a share gets them on the Booked by line (Dimitris, 13
// December). Numbers are read when the sheet opens and never kept.
describe('BookingSheet: Call and WhatsApp', () => {
  type PhoneRow = { booking_id: string; profile_id: string; name: string; phone: string; is_minor: boolean; is_booker: boolean };
  const phoneRow = (o: Partial<PhoneRow>): PhoneRow => ({
    booking_id: 'b-app',
    profile_id: 'u1',
    name: 'Nikos Georgiou',
    phone: '+357 99 123456',
    is_minor: false,
    is_booker: true,
    ...o,
  });
  let phones: PhoneRow[] | 'fail' = [];
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);

  beforeEach(() => {
    phones = [];
    openURL.mockClear();
    mockRpc.mockReset().mockImplementation(async (fn: unknown) => {
      if (fn !== 'venue_booking_phones') return { data: [], error: null };
      return phones === 'fail' ? { data: null, error: { message: 'boom' } } : { data: phones, error: null };
    });
  });
  afterAll(() => {
    openURL.mockRestore();
    mockRpc.mockReset().mockImplementation(async () => ({ data: [], error: null }));
  });

  it('reads the numbers for this booking at this venue, ids only', async () => {
    await open(appRoster());
    expect(mockRpc).toHaveBeenCalledWith('venue_booking_phones', { p_venue_id: 'v1', p_booking_id: 'b-app' });
  });

  it('Call opens tel: and WhatsApp opens wa.me for an adult', async () => {
    phones = [phoneRow({})];
    await open(appRoster());
    const call = await screen.findByTestId('player-s1-call');
    expect(call.props.accessibilityLabel).toBe('Call Nikos Georgiou');
    await act(() => fireEvent.press(call));
    expect(openURL).toHaveBeenCalledWith('tel:+35799123456');
    const whatsApp = screen.getByTestId('player-s1-whatsapp');
    expect(whatsApp.props.accessibilityLabel).toBe('WhatsApp Nikos Georgiou');
    await act(() => fireEvent.press(whatsApp));
    expect(openURL).toHaveBeenCalledWith('https://wa.me/35799123456');
  });

  it('an under-18 gets Call and no WhatsApp', async () => {
    phones = [phoneRow({ profile_id: 'u2', name: 'Eleni', phone: '99111222', is_minor: true, is_booker: false })];
    await open(appRoster());
    expect(await screen.findByTestId('player-s2-call')).toBeTruthy();
    expect(screen.queryByTestId('player-s2-whatsapp')).toBeNull();
  });

  it('a number with no country code gets Call only (my call)', async () => {
    phones = [phoneRow({ profile_id: 'u3', name: 'Marios', phone: '7700900123', is_booker: false })];
    await open(appRoster());
    expect(await screen.findByTestId('player-s3-call')).toBeTruthy();
    expect(screen.queryByTestId('player-s3-whatsapp')).toBeNull();
  });

  it('no buttons for a player the server did not return', async () => {
    phones = [phoneRow({})];
    await open(appRoster());
    await screen.findByTestId('player-s1-call');
    for (const id of ['s2', 's3', 's4']) {
      expect(screen.queryByTestId(`player-${id}-call`)).toBeNull();
      expect(screen.queryByTestId(`player-${id}-whatsapp`)).toBeNull();
    }
  });

  it('puts the booker first, the rest in the server’s order', async () => {
    const [nikos, eleni, marios, petros] = appRoster().players;
    await open(appRoster({ players: [eleni, marios, nikos, petros] }));
    const order = screen.getAllByTestId(/^player-s\d$/).map((n) => n.props.testID);
    expect(order).toEqual(['player-s1', 'player-s2', 'player-s3', 'player-s4']);
  });

  it('a booker without a share gets the buttons on the Booked by line', async () => {
    const [, eleni] = appRoster().players;
    phones = [phoneRow({ profile_id: 'u9', name: 'Andreas' }), phoneRow({ profile_id: 'u2', name: 'Eleni', is_booker: false })];
    await open(appRoster({ booker_name: 'Andreas', players: [eleni] }));
    const call = await screen.findByTestId('booker-call');
    expect(call.props.accessibilityLabel).toBe('Call Andreas');
    await act(() => fireEvent.press(screen.getByTestId('booker-whatsapp')));
    expect(openURL).toHaveBeenCalledWith('https://wa.me/35799123456');
    expect(screen.getByTestId('player-s2-call')).toBeTruthy();
  });

  it('a booker with a share has the buttons on their row, not twice', async () => {
    phones = [phoneRow({})];
    await open(appRoster());
    await screen.findByTestId('player-s1-call');
    expect(screen.queryByTestId('booker-call')).toBeNull();
  });

  it('a booker under 18 without a share: Call only', async () => {
    const [, eleni] = appRoster().players;
    phones = [phoneRow({ profile_id: 'u9', name: 'Andreas', is_minor: true })];
    await open(appRoster({ booker_name: 'Andreas', players: [eleni] }));
    expect(await screen.findByTestId('booker-call')).toBeTruthy();
    expect(screen.queryByTestId('booker-whatsapp')).toBeNull();
  });

  it('a failed read says so in one line; Try again reads again; the sheet still works', async () => {
    phones = 'fail';
    const a = await open(appRoster());
    expect(await screen.findByText('Couldn’t load phone numbers. Try again.')).toBeTruthy();
    expect(screen.queryByTestId('player-s1-call')).toBeNull();
    await act(() => fireEvent.press(screen.getByText('Mark €6.00 paid')));
    await act(() => fireEvent.press(screen.getByText('Confirm €6.00 received')));
    expect(a.tickCash).toHaveBeenCalledWith('s2');
    phones = [phoneRow({})];
    await act(() => fireEvent.press(within(screen.getByTestId('booking-sheet-phones-failed')).getByText('Try again')));
    expect(await screen.findByTestId('player-s1-call')).toBeTruthy();
    expect(screen.queryByText('Couldn’t load phone numbers. Try again.')).toBeNull();
  });

  it('reads nothing for a cancelled booking, a walk-in or training', async () => {
    await open(appRoster({ status: 'cancelled' }));
    await open(counterRoster(), actions(), walkIn());
    expect(mockRpc).not.toHaveBeenCalledWith('venue_booking_phones', expect.anything());
  });

  // Android retest, 14 December (B6, b6-dashboard-booking-sheet): the
  // booker's name wrapped one word a line, squeezed by the paid status and
  // Call/WhatsApp. The status goes under the name; the name has the line.
  it.each([
    ['light', 1],
    ['light', 2],
    ['dark', 1],
    ['dark', 2],
  ] as const)('in Greek, %s at %sx: the caption sits under the name, never beside it', async (appearance, textScale) => {
    const { flatStyle, neverCut, withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
    await i18n.changeLanguage('el');
    try {
      phones = [phoneRow({})];
      await render(
        withTheme(
          <BookingSheet
            venueId="v1"
            visible
            onClose={jest.fn()}
            booking={appBooking()}
            state={{ status: 'ready', roster: appRoster() }}
            onRetry={jest.fn()}
            actions={actions()}
          />,
          { appearance, textScale },
        ),
      );
      await screen.findByTestId('player-s1-call');
      // Retest 14 December: the booker's card: the name, and «Έκανε την κράτηση» under it.
      const card = screen.getByTestId('booker-card');
      const name = within(card).getByText('Nikos Georgiou');
      expect(neverCut(name)).toBe(true);
      const caption = within(card).getByText('Έκανε την κράτηση');
      expect(caption).not.toBe(name);
      // Another player: the no-shows or nothing under the name, the payment in the card below.
      const line = screen.getByTestId('player-s2-line');
      expect(flatStyle(line).flexDirection ?? 'column').toBe('column');
      expect(neverCut(within(line).getByText('Eleni'))).toBe(true);
    } finally {
      await act(async () => {
        await i18n.changeLanguage('en');
      });
    }
  });

  it('keeps no number: opening the sheet again reads the server again', async () => {
    phones = [phoneRow({})];
    await open(appRoster());
    await screen.findByTestId('player-s1-call');
    await open(appRoster());
    await screen.findByTestId('player-s1-call');
    expect(mockRpc.mock.calls.filter(([fn]) => fn === 'venue_booking_phones')).toHaveLength(2);
  });
});

// Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
// section 3: Move on a booking (app, walk-in or phone) and its moves. Move
// closes this sheet first; the Move sheet opens once it has left the screen
// (iOS shows one Modal at a time, as for the customer screen).
describe('BookingSheet: Move and the moves', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  async function settle() {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }

  const pitches = [
    { id: 'p1', name: 'Pitch 1', size: '5-a-side', formats: ['5-a-side'], is_open: true },
    { id: 'p2', name: 'Pitch 2', size: '7-a-side', formats: ['5-a-side', '7-a-side'], is_open: true },
  ];

  function Harness({ roster, booking, onMove }: { roster: Roster; booking: ReturnType<typeof appBooking>; onMove: jest.Mock }) {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const [visible, setVisible] = useState(true);
    return (
      <BookingSheet
        venueId="v1"
        visible={visible}
        onClose={() => setVisible(false)}
        booking={booking}
        state={{ status: 'ready', roster }}
        onRetry={jest.fn()}
        actions={actions()}
        move={{ onMove, pitches, me: { id: 'owner', name: 'Eleni' } }}
      />
    );
  }

  it('an app booking: Move closes the sheet, then opens the Move sheet for it', async () => {
    const onMove = jest.fn();
    await render(<Harness roster={appRoster()} booking={appBooking()} onMove={onMove} />);
    await settle();
    await fireEvent.press(screen.getByTestId('booking-move'));
    expect(onMove).not.toHaveBeenCalled();
    await settle();
    expect(onMove).toHaveBeenCalledWith(appBooking());
  });

  it('a walk-in moves the same way', async () => {
    const onMove = jest.fn();
    await render(<Harness roster={counterRoster()} booking={walkIn()} onMove={onMove} />);
    await settle();
    await fireEvent.press(screen.getByTestId('booking-move'));
    await settle();
    expect(onMove).toHaveBeenCalledWith(walkIn());
  });

  it('a cancelled booking has no Move', async () => {
    await render(<Harness roster={appRoster({ status: 'cancelled' })} booking={appBooking()} onMove={jest.fn()} />);
    await settle();
    expect(screen.queryByTestId('booking-move')).toBeNull();
  });

  it('closing the sheet any other way opens no Move sheet', async () => {
    const onMove = jest.fn();
    await render(<Harness roster={appRoster()} booking={appBooking()} onMove={onMove} />);
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await settle();
    expect(onMove).not.toHaveBeenCalled();
  });

  it('without move, no Move button', async () => {
    await open(appRoster());
    expect(screen.queryByTestId('booking-move')).toBeNull();
  });

  it('a format change waiting for the booker shows «Awaiting payment» on the booking (spec 13 section 4)', async () => {
    await render(
      <BookingSheet
        venueId="v1"
        visible
        onClose={jest.fn()}
        booking={appBooking()}
        state={{ status: 'ready', roster: appRoster() }}
        onRetry={jest.fn()}
        actions={actions()}
        move={{ onMove: jest.fn(), pitches, me: null, wait: formatWait() }}
      />,
    );
    await settle();
    expect(within(screen.getByTestId('booking-move-wait')).getByText('Awaiting payment')).toBeTruthy();
    expect(within(screen.getByTestId('booking-move-wait')).getByText('€41.80')).toBeTruthy();
  });
});

// iPhone retest, 14 December (venue-calendar-mockup.png): the sheet's
// sections. The time is the title, the day under it; chips for the kind,
// format, pitch(es) and players; the booker's card; the payment card; Move
// and «Πρότεινε άτομο» side by side; Cancel on its own row; the moves folded.
describe('BookingSheet: retest 14 December layout', () => {
  const PITCHES = [
    { id: 'p1', name: 'E2E Pitch Android', size: '5-a-side', formats: ['5-a-side'], is_open: true },
    { id: 'p2', name: 'Pitch 2', size: '7-a-side', formats: ['5-a-side', '7-a-side'], is_open: true },
  ];

  async function sheet(roster: Roster, booking = appBooking(), a = actions(), more: object = {}) {
    await render(
      <BookingSheet
        venueId="v1"
        visible
        onClose={jest.fn()}
        booking={booking}
        state={{ status: 'ready', roster }}
        onRetry={jest.fn()}
        actions={a}
        pitches={PITCHES}
        {...more}
      />,
    );
    return a;
  }

  it('an app booking: the time as the title, the full day, then kind, format, pitch and players', async () => {
    await sheet(appRoster(), appBooking({ joined: 1, capacity: 10 }));
    expect(screen.getAllByRole('header')[0]).toHaveTextContent('18:00–19:00');
    expect(screen.getByTestId('booking-sheet-day')).toHaveTextContent('Monday 16 November');
    const facts = screen.getByTestId('booking-sheet-facts');
    expect(within(facts).getByTestId('booking-sheet-kind')).toHaveTextContent('App');
    expect(within(facts).getByTestId('booking-sheet-format')).toHaveTextContent('5-a-side');
    expect(within(facts).getByTestId('booking-sheet-pitch')).toHaveTextContent('E2E Pitch Android');
    expect(within(facts).getByTestId('booking-sheet-players')).toHaveTextContent('1 of 10');
  });

  it('a booking over two pitches names both', async () => {
    await sheet(appRoster(), appBooking({ pitch_ids: ['p1', 'p2'] }));
    expect(screen.getByTestId('booking-sheet-pitch')).toHaveTextContent('E2E Pitch Android + Pitch 2');
  });

  it('reads in Greek', async () => {
    const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
    await i18n.changeLanguage('el');
    try {
      await sheet(appRoster(), appBooking({ joined: 1, capacity: 10 }));
      expect(screen.getByTestId('booking-sheet-day')).toHaveTextContent(/Δευτέρα 16 Νοεμβρίου/);
      expect(screen.getByTestId('booking-sheet-format')).toHaveTextContent('5x5');
      expect(screen.getByTestId('booking-sheet-players')).toHaveTextContent('1 από 10');
      expect(screen.getByTestId('booker-card')).toHaveTextContent(/Έκανε την κράτηση/);
      expect(screen.getByTestId('player-s1')).toHaveTextContent(/Πληρωμή.*Πληρώθηκε στην εφαρμογή/);
    } finally {
      await act(async () => {
        await i18n.changeLanguage('en');
      });
    }
  });

  it("the booker's card: initial, name, «Made the booking» and the no-shows", async () => {
    const roster = appRoster();
    roster.players[0] = { ...roster.players[0], no_show_count: 7 };
    await sheet(roster);
    const card = screen.getByTestId('booker-card');
    expect(within(card).getByText('NG')).toBeTruthy();
    expect(within(card).getByText('Nikos Georgiou')).toBeTruthy();
    expect(within(card).getByText(/Made the booking · 7 no-shows here/)).toBeTruthy();
  });

  it('the payment card: the state chip, the amount and attendance, as the server sent them', async () => {
    await sheet(appRoster());
    const card = screen.getByTestId('player-s1');
    expect(within(card).getByTestId('player-s1-state')).toHaveTextContent('Paid in app');
    expect(card).toHaveTextContent(/Charged.*€6\.80/);
    expect(card).toHaveTextContent(/Attendance.*Arrived/);
  });

  it('cash: the cash tick stays in the payment card of the player who chose cash', async () => {
    const a = await sheet(appRoster());
    const cash = screen.getByTestId('player-s2');
    expect(within(cash).getByTestId('player-s2-state')).toHaveTextContent('Cash, not yet paid');
    await fireEvent.press(within(cash).getByText(/^Mark .*paid$/));
    await fireEvent.press(within(screen.getByTestId('player-s2')).getByText(/^Confirm/));
    expect(a.tickCash).toHaveBeenCalledWith('s2');
    expect(within(screen.getByTestId('player-s1')).queryByText(/^Mark /)).toBeNull();
  });

  it('Move and «Offer a player» side by side, Cancel on its own row, the moves folded', async () => {
    mockMoves.data = [
      {
        id: 'm1',
        seq: 1,
        moved_by: 'owner',
        moved_at: '2026-11-15T08:00:00Z',
        from_day: '2026-11-16',
        from_start_time: '17:00:00',
        from_end_time: '18:00:00',
        from_pitch_ids: ['p2'],
        to_day: '2026-11-16',
        to_start_time: '18:00:00',
        to_end_time: '19:00:00',
        to_pitch_ids: ['p1'],
      },
    ];
    try {
      await sheet(appRoster({ can_offer_player: true }), appBooking(), actions(), {
        move: { onMove: jest.fn(), pitches: PITCHES, me: { id: 'owner', name: 'Eleni' } },
      });
      const row = screen.getByTestId('booking-sheet-actions');
      expect(within(row).getByTestId('booking-move')).toBeTruthy();
      expect(within(row).getByText('Offer a player')).toBeTruthy();
      expect(within(row).queryByText('Cancel booking')).toBeNull();
      expect(screen.getByText('Cancel booking')).toBeTruthy();
      const toggle = await screen.findByTestId('booking-move-history-toggle');
      expect(toggle).toHaveTextContent('Moves (1)');
      expect(screen.queryByTestId('booking-move-history')).toBeNull();
      await fireEvent.press(toggle);
      expect(screen.getByTestId('booking-move-history')).toHaveTextContent(/Pitch 2 → .*E2E Pitch Android/);
      // «Offer a player» opens the name field and leaves the row.
      await fireEvent.press(within(row).getByText('Offer a player'));
      expect(screen.getByText("Player's name")).toBeTruthy();
      expect(screen.queryByTestId('booking-offer-player')).toBeNull();
    } finally {
      mockMoves.data = [];
    }
  });

  it('a walk-in: kind, format and pitch chips, the contact with Call, the payment card', async () => {
    const a = await sheet(counterRoster({ contact: { id: 'c1', name: 'Andreas', phone: '+35799123456' } }), walkIn());
    const facts = screen.getByTestId('booking-sheet-facts');
    expect(within(facts).getByTestId('booking-sheet-kind')).toHaveTextContent('Walk-in');
    expect(within(facts).getByTestId('booking-sheet-format')).toHaveTextContent('5-a-side');
    expect(within(facts).getByTestId('booking-sheet-pitch')).toHaveTextContent('Pitch 2');
    expect(within(facts).queryByTestId('booking-sheet-players')).toBeNull();
    const contact = screen.getByTestId('counter-contact');
    // Bug hunt 15 December: written as the phone's dialer writes it (its spaces
    // never break: lib/venue-phones.test.ts).
    expect(contact).toHaveTextContent(/Andreas.*Made the booking · \+357 99 123456/);
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await fireEvent.press(screen.getByTestId('counter-call'));
    expect(open).toHaveBeenCalledWith('tel:+35799123456');
    open.mockRestore();
    const payment = screen.getByTestId('counter-payment');
    expect(within(payment).getByTestId('counter-state')).toHaveTextContent('Not paid');
    expect(payment).toHaveTextContent(/Charged.*€45\.50/);
    await fireEvent.press(within(payment).getByText('Mark cash paid'));
    await fireEvent.press(within(screen.getByTestId('counter-payment')).getByText('Confirm €45.50 cash'));
    expect(a.markCounterPaid).toHaveBeenCalledWith('b-walk', 'cash');
    expect(screen.getByText('Cancel walk-in')).toBeTruthy();
  });

  it('a phone booking: the phone chip, and a contact with no number gets no Call', async () => {
    await sheet(
      counterRoster({ source: 'phone', contact: { id: 'c2', name: 'Maria', phone: null } }),
      walkIn({ id: 'b-phone', source: 'phone', contact_name: 'Maria' }),
    );
    expect(screen.getByTestId('booking-sheet-kind')).toHaveTextContent('Phone');
    expect(screen.getByTestId('booking-sheet-pitch')).toHaveTextContent('Pitch 2');
    expect(screen.queryByTestId('counter-call')).toBeNull();
    expect(screen.getByText('Cancel phone booking')).toBeTruthy();
  });

  // Spec 13 worked example E: the booker paid €64.50, then €41.80 for the
  // format change. The server's plan sends the difference as its own line,
  // and its people line has the booker's two added up (example J: €106.30).
  // The sheet shows the server's total; it adds nothing itself.
  describe('worked example E: cancelling after a format change to a bigger size', () => {
    const roster = appRoster({
      players: [rosterPlayer({ share_id: 's1', profile_id: 'u1', name: 'E2E Android One', is_booker: true, amount_cents: 6450 })],
    });
    const quote = venueQuote({
      lines: [
        {
          ...venueQuote().lines[0],
          share_id: 's1',
          profile_id: 'u1',
          is_booker: true,
          action: 'refund',
          paid_cents: 6450,
          value_cents: 6450,
          refund_cents: 6450,
        },
        {
          ...venueQuote().lines[0],
          share_id: null,
          move_charge_id: 'mc1',
          profile_id: 'u1',
          is_booker: true,
          action: 'refund',
          paid_cents: 4180,
          fee_cents: 180,
          value_cents: 4180,
          refund_cents: 4180,
          stripe_intent_id: 'pi_move',
        } as (typeof quote)['lines'][number],
      ],
      people: [
        {
          ...venueQuote().lines[0],
          share_id: 's1',
          profile_id: 'u1',
          is_booker: true,
          action: 'refund',
          paid_cents: 10630,
          fee_cents: 630,
          value_cents: 10630,
          refund_cents: 10630,
          cash_back_cents: 0,
        },
      ],
      venue_stripe_fee_cents: 0,
    });

    it('the quote names one amount for the booker: €106.30 back to their card', async () => {
      await sheet(roster, appBooking(), actions({ venueQuote: jest.fn(async () => ({ quote })) }));
      await fireEvent.press(screen.getByText('Cancel booking'));
      expect(await screen.findByText('E2E Android One: €106.30 back to their card.')).toBeTruthy();
      expect(screen.queryByText('E2E Android One: €64.50 back to their card.')).toBeNull();
    });

    it('and the same amount once cancelled', async () => {
      const a = await sheet(roster, appBooking(), actions({ venueQuote: jest.fn(async () => ({ quote })) }));
      await fireEvent.press(screen.getByText('Cancel booking'));
      await fireEvent.press(await screen.findByText('Cancel and refund'));
      expect(a.venueCancel).toHaveBeenCalledWith('b-app', 'q-1');
      expect(screen.getByText('Booking cancelled. Every player has been told.')).toBeTruthy();
      expect(screen.getByTestId('booking-sheet-cancelled-amounts')).toHaveTextContent('E2E Android One: €106.30 back to their card.');
    });

    it("the app adds nothing: without the server's people line, only its share line shows", async () => {
      const { people: _people, ...withoutPeople } = quote;
      await sheet(roster, appBooking(), actions({ venueQuote: jest.fn(async () => ({ quote: withoutPeople })) }));
      await fireEvent.press(screen.getByText('Cancel booking'));
      expect(await screen.findByText('E2E Android One: €64.50 back to their card.')).toBeTruthy();
      expect(screen.queryByText(/€106\.30/)).toBeNull();
    });
  });
});
