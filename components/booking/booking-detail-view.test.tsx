import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import { Modal, StyleSheet, Text } from 'react-native';

import { BookingDetailView, oldRulesWords, type BookingDetailViewProps } from '@/components/booking/booking-detail-view';
import { fitScale } from '@/components/booking/whole-words';
import { loadWithFile } from '@/components/ui/test-utils';
import { lightPalette } from '@/constants/futty-theme';
import type { BookingDetailData } from '@/lib/booking-detail';
import { bookerDetail, line as quoteLine, mySpotQuote, playerDetail, switchInfo, wholeTeamQuote } from '@/lib/booking-detail.fixtures';
import { i18n } from '@/lib/i18n';
import { v2Fixture } from '@/lib/booking-opposition.fixtures';

// The cancel sheet is a Modal: load it with the file, not in the first test.
loadWithFile(Modal, BookingDetailView);

const mockRpc = jest.fn(async (..._a: unknown[]) => ({ data: null as unknown, error: { message: 'none' } as { message: string } | null }));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) }, useFocusEffect: jest.fn() }));
jest.mock('@/lib/calendar', () => ({ addBookingToCalendar: jest.fn(), syncBookingInCalendar: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const now = new Date('2026-11-16T08:00:00Z');
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

function props(detail: BookingDetailData, overrides: Partial<BookingDetailViewProps> = {}): BookingDetailViewProps {
  return {
    state: { status: 'ready', data: detail },
    onRetry: jest.fn(),
    onRefresh: jest.fn(),
    onQuote: jest.fn(async (scope) => ({ quote: scope === 'my_spot' ? mySpotQuote() : wholeTeamQuote() })),
    onConfirmCancel: jest.fn(async () => ({ status: 'cancelled' as const })),
    onInvite: jest.fn(async () => null),
    onShare: jest.fn(),
    onAddToCalendar: jest.fn(),
    inCalendar: false,
    onDirections: jest.fn(),
    onPayShare: jest.fn(),
    notice: null,
    squadNeed: <Text>Squad need panel</Text>,
    now,
    ...overrides,
  };
}

const rowFor = (name: string) => screen.getByTestId(`roster-${name}`);

describe('BookingDetailView: cancel', () => {
  it('shows the quote before cancelling, and a second tap confirms', async () => {
    const p = props(playerDetail());
    await render(<BookingDetailView {...p} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel my spot' }));
    expect(p.onQuote).toHaveBeenCalledWith('my_spot');
    expect(await screen.findByText('€1.00 is kept. €5.80 becomes credit at Nuevo Campo.')).toBeTruthy();
    expect(p.onConfirmCancel).not.toHaveBeenCalled();

    // S23a: the confirm says what it does in 3 words, no "Confirm:".
    expect(within(screen.getByTestId('cancel-confirm')).getByText('Cancel my spot')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cancel-confirm'));
    expect(p.onConfirmCancel).toHaveBeenCalledTimes(1);
    expect(p.onConfirmCancel).toHaveBeenCalledWith({ scope: 'my_spot', quote: 'q1' });
  });

  // Bug hunt 1a, bug 9: the booker's own (whole-pitch) booking says "Cancel
  // booking", and the sheet's confirm is the danger button, not green.
  it('the booker cancels the booking: the €6.00 charge shows first', async () => {
    const p = props(bookerDetail());
    await render(<BookingDetailView {...p} />);

    expect(screen.queryByRole('button', { name: 'Cancel whole team' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel booking' }));
    expect(p.onQuote).toHaveBeenCalledWith('whole_team');
    expect(await screen.findByText(/costs €6\.00/)).toBeTruthy();
    expect(screen.getByText('Cancel the booking?')).toBeTruthy();
    expect(p.onConfirmCancel).not.toHaveBeenCalled();

    const confirm = screen.getByTestId('cancel-confirm');
    expect(within(confirm).getByText('Cancel booking')).toBeTruthy();
    expect(StyleSheet.flatten(confirm.props.style)).toMatchObject({ borderColor: lightPalette.danger });
    expect(StyleSheet.flatten(confirm.props.style).backgroundColor).not.toBe(lightPalette.green);
    await fireEvent.press(screen.getByTestId('cancel-confirm'));
    expect(p.onConfirmCancel).toHaveBeenCalledWith({ scope: 'whole_team', quote: 'q2' });
  });

  it('a changed quote is shown again and needs another tap', async () => {
    const changed = mySpotQuote({ quote: 'q9', lines: [{ ...mySpotQuote().lines[0], kept_cents: 680, credit_cents: 0, action: 'keep' }] });
    const p = props(playerDetail(), {
      onConfirmCancel: jest.fn().mockResolvedValueOnce({ status: 'changed', quote: changed }).mockResolvedValue({ status: 'cancelled' }),
    });
    await render(<BookingDetailView {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel my spot' }));
    await screen.findByText(/becomes credit/);
    await fireEvent.press(screen.getByTestId('cancel-confirm'));

    expect(await screen.findByText('Nothing comes back. €6.80 is kept.')).toBeTruthy();
    expect(screen.getByText('The money changed. Check it again, then confirm.')).toBeTruthy();
    expect(p.onConfirmCancel).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('cancel-confirm'));
    expect(p.onConfirmCancel).toHaveBeenLastCalledWith({ scope: 'my_spot', quote: 'q9' });
  });

  it('a quote that fails to load shows why and offers no confirm', async () => {
    const p = props(playerDetail(), { onQuote: jest.fn(async () => ({ error: 'The game has started, so it can no longer be cancelled.' })) });
    await render(<BookingDetailView {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel my spot' }));
    expect(await screen.findByText('The game has started, so it can no longer be cancelled.')).toBeTruthy();
    expect(screen.queryByTestId('cancel-confirm')).toBeNull();
  });

  it('cancel buttons follow can_cancel', async () => {
    await render(<BookingDetailView {...props(playerDetail())} />);
    expect(screen.getByRole('button', { name: 'Cancel my spot' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel whole team' })).toBeNull();

    await render(<BookingDetailView {...props(bookerDetail({ can_cancel: { my_spot: false, whole_team: true } }))} />);
    expect(screen.queryByRole('button', { name: 'Cancel my spot' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel booking' })).toBeTruthy();
  });

  it("side B's captain who paid for everyone gets \"Cancel whole team\" for his side, with the server's quote", async () => {
    const v2 = v2Fixture({
      captain_of: 'b',
      my_side: 'b',
      sides: [
        { side: 'a', captain: { id: 'u1', name: 'Andreas' }, team: null, payment_mode: 'pay_all', players: 5, state: 'paid' },
        { side: 'b', captain: { id: 'p2', name: 'Bambos' }, team: null, payment_mode: 'pay_all', players: 5, state: 'paid' },
      ],
    });
    const p = props(playerDetail({ can_cancel: { my_spot: true, whole_team: false }, v2 }));
    await render(<BookingDetailView {...p} />);
    expect(screen.queryByRole('button', { name: 'Cancel my spot' })).toBeNull();
    expect(screen.getByTestId('booking-detail-cancel-whole-team')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel whole team' }));
    expect(p.onQuote).toHaveBeenCalledWith('whole_team');
  });

  it('a booking made before P4a: no money promise, says the old rules apply, and still needs a second tap', async () => {
    const detail = bookerDetail();
    const p = props({ ...detail, booking: { ...detail.booking, payment_mode: null } });
    await render(<BookingDetailView {...p} />);
    expect(screen.queryByRole('button', { name: 'Cancel my spot' })).toBeNull();
    expect(screen.queryByText(/You see exactly what happens to the money/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel booking' }));
    expect(p.onQuote).not.toHaveBeenCalled();
    expect(await screen.findByText(oldRulesWords())).toBeTruthy();
    expect(oldRulesWords()).toBe('Booked under the old rules, so those cancelling rules apply.');
    expect(p.onConfirmCancel).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('cancel-confirm'));
    expect(p.onConfirmCancel).toHaveBeenCalledWith({ scope: 'whole_team', quote: null });
  });

  // S23a, Words: no explanation under the cancel buttons; the sheet shows the money.
  it('no explanation under the cancel buttons', async () => {
    await render(<BookingDetailView {...props(playerDetail())} />);
    expect(screen.queryByText(/You see exactly what happens to the money/)).toBeNull();
  });

  it('closing the sheet while the quote loads keeps it closed when the quote arrives', async () => {
    let resolve: (r: { quote: ReturnType<typeof mySpotQuote> }) => void = () => {};
    const p = props(playerDetail(), { onQuote: jest.fn(() => new Promise((r) => (resolve = r))) });
    await render(<BookingDetailView {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel my spot' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Keep my spot' }));
    await act(async () => resolve({ quote: mySpotQuote() }));
    expect(screen.queryByTestId('cancel-confirm')).toBeNull();
    expect(screen.queryByText('€1.00 is kept. €5.80 becomes credit at Nuevo Campo.')).toBeNull();
  });
});

// Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
// section 3: after the venue moved the booking, the player's screen says so
// until kickoff, and a player who isn't the booker can cancel for a full
// refund (the server's booking_move_notice decides who).
describe('BookingDetailView: moved by the venue', () => {
  const notice = {
    moved_at: at(-60),
    from_day: '2026-11-20',
    from_start_time: '18:00:00',
    from_end_time: '19:00:00',
    from_pitches: 'Pitch 1',
    to_day: '2026-11-20',
    to_start_time: '19:00:00',
    to_pitches: 'Pitch 2',
    full_refund: true,
    full_refund_scope: 'my_spot' as const,
  };

  it('a player sees «was 18:00, Pitch 1» and cancels for a full refund in place of "Cancel my spot"', async () => {
    const p = props({ ...playerDetail(), moveNotice: notice });
    await render(<BookingDetailView {...p} />);
    // Retest 14 December: what changed, here the time and the pitch.
    expect(within(screen.getByTestId('booking-detail-moved')).getByText('Moved by the venue (was 18:00, Pitch 1)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel my spot' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Can’t make the new time: cancel for a full refund' }));
    expect(p.onQuote).toHaveBeenCalledWith('my_spot');
  });

  it('the booker sees the notice and keeps his usual cancel', async () => {
    const p = props({ ...bookerDetail(), moveNotice: { ...notice, full_refund: false, full_refund_scope: null } });
    await render(<BookingDetailView {...p} />);
    expect(screen.getByTestId('booking-detail-moved')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Can’t make the new time: cancel for a full refund' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel booking' })).toBeTruthy();
  });

  it('in Greek, the spec\'s words', async () => {
    await i18n.changeLanguage('el');
    try {
      await render(<BookingDetailView {...props({ ...playerDetail(), moveNotice: notice })} />);
      expect(screen.getByText('Μετακινήθηκε από το γήπεδο (ήταν 18:00, Pitch 1)')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Δεν μπορώ τη νέα ώρα: ακύρωση με πλήρη επιστροφή' })).toBeTruthy();
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});

describe('BookingDetailView: roster', () => {
  it('the booker sees everyone’s amounts, unchanged (580 -> €5.80)', async () => {
    await render(<BookingDetailView {...props(bookerDetail())} />);
    expect(within(rowFor('s1')).getByText('€5.80')).toBeTruthy();
    expect(within(rowFor('s2')).getByText('€0.80 + €5.00 cash')).toBeTruthy();
    expect(within(rowFor('s3')).getByText('€0.80 + €5.00 cash')).toBeTruthy();
    expect(within(rowFor('s4')).getByText('€5.80')).toBeTruthy();
  });

  it('another player sees only their own amount; everyone sees names and paid state', async () => {
    await render(<BookingDetailView {...props(playerDetail())} />);
    expect(within(rowFor('s2')).getByText('€0.80 + €5.00 cash')).toBeTruthy();
    for (const id of ['s1', 's3', 's4']) expect(within(rowFor(id)).queryByText(/€/)).toBeNull();
    expect(within(rowFor('s1')).getByText('Dimitris')).toBeTruthy();
    expect(within(rowFor('s1')).getByLabelText('Paid')).toBeTruthy();
    expect(within(rowFor('s2')).getByLabelText('Cash')).toBeTruthy();
    expect(within(rowFor('s3')).getByText('Paid in cash at the venue')).toBeTruthy();
    expect(within(rowFor('s4')).getByLabelText('Unpaid')).toBeTruthy();
  });
});

describe('BookingDetailView: countdown', () => {
  it('follows the server’s cutoff', async () => {
    const p = props(playerDetail({ next_cutoff: { kind: 'free_hour_ends', at: at(42) } }));
    await render(<BookingDetailView {...p} />);
    expect(screen.getByText('Free cancellation ends in 42 min')).toBeTruthy();

    // The booker paid €5.80 by card; the free hour is over.
    await render(<BookingDetailView {...props(bookerDetail({ next_cutoff: { kind: 'refunds_stop', at: at(28 * 60) } }))} />);
    expect(screen.getByText('Cancel in the next 1 d 4 h and you get credit at Nuevo Campo, minus €1.00.')).toBeTruthy();

    await render(<BookingDetailView {...props(bookerDetail({ next_cutoff: null }))} />);
    expect(screen.getByText('Cancelling now gives no money back.')).toBeTruthy();
  });

  it('no countdown for a player who hasn’t paid', async () => {
    const detail = bookerDetail({ next_cutoff: { kind: 'refunds_stop', at: at(28 * 60) } });
    await render(<BookingDetailView {...props({ ...detail, me: { ...detail.me!, status: 'pending' } })} />);
    expect(screen.queryByText(/Cancel in the next/)).toBeNull();
  });

  it('asks the server for the next cutoff once this one passes', async () => {
    const p = props(playerDetail({ next_cutoff: { kind: 'free_hour_ends', at: at(0) } }));
    await render(<BookingDetailView {...p} />);
    expect(p.onRefresh).toHaveBeenCalledTimes(1);
  });

  it('no countdown on a cancelled booking', async () => {
    const detail = bookerDetail({ next_cutoff: null });
    await render(<BookingDetailView {...props({ ...detail, booking: { ...detail.booking, status: 'cancelled' } })} />);
    expect(screen.queryByText(/money back/)).toBeNull();
    expect(screen.getByText(/^Booking cancelled\.?$/)).toBeTruthy();
  });
});

describe('BookingDetailView: paying a pending booking', () => {
  it('the booker sees the server’s deadline, in Cyprus time', async () => {
    const detail = bookerDetail();
    const pending = {
      ...detail,
      booking: { ...detail.booking, status: 'pending_payment', payment_window_ends_at: '2026-11-16T08:15:00+00:00' },
      me: { ...detail.me!, status: 'pending' },
    };
    await render(<BookingDetailView {...props(pending)} />);
    expect(screen.getByText('Pay by 10:15 or the booking is released.')).toBeTruthy();
  });

  it('not once the booking is confirmed', async () => {
    await render(<BookingDetailView {...props(bookerDetail())} />);
    expect(screen.queryByText(/or the booking is released/)).toBeNull();
  });
});

describe('BookingDetailView: actions', () => {
  it('Add to calendar, Directions and Share call the screen', async () => {
    const p = props(playerDetail());
    await render(<BookingDetailView {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Add to calendar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Directions' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Share' }));
    expect(p.onAddToCalendar).toHaveBeenCalledTimes(1);
    expect(p.onDirections).toHaveBeenCalledTimes(1);
    expect(p.onShare).toHaveBeenCalledTimes(1);
  });

  // Spec 13 "Moving bookings, refunds until kickoff and phone numbers",
  // section 1: Call on the player's booking screen, from venues.phone.
  it('Call rings the venue when it has a phone', async () => {
    const onCallVenue = jest.fn();
    await render(<BookingDetailView {...props({ ...playerDetail(), venueCallUrl: 'tel:+35725123456' }, { onCallVenue })} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Call' }));
    expect(onCallVenue).toHaveBeenCalledTimes(1);
  });

  it('no Call when the venue has no phone', async () => {
    await render(<BookingDetailView {...props({ ...playerDetail(), venueCallUrl: null }, { onCallVenue: jest.fn() })} />);
    expect(screen.queryByTestId('booking-detail-call')).toBeNull();
  });

  it('R1: they are circles in one quick-action row, with no Find opponent circle', async () => {
    await render(
      <BookingDetailView
        {...props(bookerDetail({ v2: v2Fixture({ roster_sides: { s1: 'a' }, opposition: { found: false, open: true, invited: 0 } }) }), {
          onFindOpponent: jest.fn(),
          onInviteOpposition: jest.fn(),
        })}
      />,
    );
    for (const id of ['booking-detail-share', 'booking-detail-calendar', 'booking-detail-directions']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    // Only the green pill: "Find opponent" is never a second circle.
    expect(screen.queryByRole('button', { name: 'Find opponent' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /Find me an opponent/ })).toHaveLength(1);
  });

  it('R1: the hero holds the venue, the facts as pills and the countdown', async () => {
    await render(<BookingDetailView {...props(playerDetail())} />);
    expect(screen.getByRole('header', { name: playerDetail().venue.name })).toBeTruthy();
    expect(screen.getByTestId('booking-detail-format')).toHaveTextContent(/^5-a-side/);
  });

  // Bug hunt 1a, bug 23: «5x5 · 5x5». The size only when it differs.
  it('the format once; the size too only when the game is played at another size', async () => {
    await i18n.changeLanguage('el');
    try {
      const fives = playerDetail();
      await render(<BookingDetailView {...props({ ...fives, booking: { ...fives.booking, players_per_side: 5 } })} />);
      expect(screen.getByTestId('booking-detail-format')).toHaveTextContent(/^5x5$/);
      const sixes = playerDetail();
      await render(<BookingDetailView {...props({ ...sixes, booking: { ...sixes.booking, players_per_side: 6 } })} />);
      expect(screen.getByTestId('booking-detail-format')).toHaveTextContent('5x5 · 6x6');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('a cancelled booking has no calendar circle', async () => {
    await render(
      <BookingDetailView {...props(playerDetail({ booking: { ...playerDetail().booking, status: 'cancelled' } }))} />,
    );
    expect(screen.queryByTestId('booking-detail-calendar')).toBeNull();
    // Bug hunt 1a, bug 33: nothing to share on a cancelled booking.
    expect(screen.queryByTestId('booking-detail-share')).toBeNull();
  });

  it('R1: my teams are suggested in the Invite search and invited from there', async () => {
    jest.useFakeTimers();
    const { clearSearchSuggestionsCache, SUGGESTION_DEBOUNCE_MS } = jest.requireActual<typeof import('@/lib/search-suggestions')>(
      '@/lib/search-suggestions',
    );
    clearSearchSuggestionsCache();
    const community = jest.requireActual<typeof import('@/lib/community')>('@/lib/community');
    const opposition = jest.requireActual<typeof import('@/lib/booking-opposition')>('@/lib/booking-opposition');
    jest.spyOn(community, 'searchPlayers').mockResolvedValue({ data: [], error: null });
    jest
      .spyOn(opposition, 'searchTeams')
      .mockResolvedValue([{ id: 't1', name: 'Strovolos United', city: null, kit_colour: null, is_member: true, is_followed: false }]);
    const onInviteTeam = jest.fn(async () => ({ count: 2, error: null }));
    await render(
      <BookingDetailView
        {...props(bookerDetail(), {
          inviteMany: { teams: [{ id: 't1', name: 'Strovolos United' }], onInviteAllFriends: jest.fn(), onInviteTeam },
        })}
      />,
    );
    await fireEvent.changeText(screen.getByTestId('booking-detail-invite-username'), 's');
    await act(async () => jest.advanceTimersByTime(SUGGESTION_DEBOUNCE_MS));
    await fireEvent.press(screen.getByTestId('booking-detail-invite-team-suggestion-t1-invite'));
    expect(onInviteTeam).toHaveBeenCalledWith('t1');
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('says when the game is already in the calendar', async () => {
    await render(<BookingDetailView {...props(playerDetail(), { inCalendar: true })} />);
    expect(screen.getByRole('button', { name: 'Update calendar' })).toBeTruthy();
  });

  it('invite and Need players are the booker’s only', async () => {
    await render(<BookingDetailView {...props(playerDetail())} />);
    expect(screen.queryByRole('button', { name: 'Invite' })).toBeNull();
    expect(screen.queryByText('Squad need panel')).toBeNull();

    await render(<BookingDetailView {...props(bookerDetail())} />);
    expect(screen.getByRole('button', { name: 'Invite' })).toBeTruthy();
    expect(screen.getByText('Squad need panel')).toBeTruthy();
  });

  it('invites by username and says so', async () => {
    const p = props(bookerDetail());
    await render(<BookingDetailView {...p} />);
    await fireEvent.changeText(screen.getByLabelText('Username'), ' maria ');
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Invite' }));
    });
    expect(p.onInvite).toHaveBeenCalledWith('maria');
    expect(await screen.findByText('Invite sent to maria.')).toBeTruthy();
  });

  it('keyboard: the Username box\'s Search key closes it; the page scrolls it and the Invite button into view', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    const p = props(bookerDetail());
    await render(<BookingDetailView {...p} />);
    const field = screen.getByLabelText('Username');
    expect(field.props.returnKeyType).toBe('search');
    await fireEvent(field, 'submitEditing');
    expect(dismiss).toHaveBeenCalled();
    const page = screen.getByTestId('booking-detail-page');
    expect(page.props.keyboardShouldPersistTaps).toBe('handled');
    expect(page.props.keyboardDismissMode).toBe('on-drag');
    expect(page.props.automaticallyAdjustKeyboardInsets).toBe(true);
    // Invite works on the first tap with the keyboard up.
    await fireEvent.changeText(field, 'maria');
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Invite' }));
    });
    expect(p.onInvite).toHaveBeenCalledWith('maria');
    dismiss.mockRestore();
  });

  it('an invite error shows on the field', async () => {
    const p = props(bookerDetail(), { onInvite: jest.fn(async () => 'No player with that username.') });
    await render(<BookingDetailView {...p} />);
    await fireEvent.changeText(screen.getByLabelText('Username'), 'nobody');
    await fireEvent.press(screen.getByRole('button', { name: 'Invite' }));
    expect(await screen.findByText('No player with that username.')).toBeTruthy();
  });

  it('an unpaid spot offers Pay my share with the server’s amount', async () => {
    const detail = playerDetail();
    const p = props({ ...detail, me: { ...detail.me!, status: 'pending', payment_method: 'card', amount_cents: 580, cash_cents: 0 } });
    await render(<BookingDetailView {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Pay €5.80' }));
    expect(p.onPayShare).toHaveBeenCalledTimes(1);
  });
});

describe('BookingDetailView: Gipedo Pano (P8)', () => {
  const gipedo = {
    team: { id: 't1', name: 'Lions' },
    opponent: { state: 'offered' as const, team: { id: 't2', name: 'Tigers' } },
    my_side: 'b' as const,
    pull_out: null,
    choice_due: false,
    choice: null,
    play_normal_cents: 6550,
    settlement: null,
  };

  it('the opponent captain holds their card from here, and sees where the game stands', async () => {
    const detail = playerDetail({ gipedo, me: { ...playerDetail().me!, status: 'pending', amount_cents: 6550 } });
    const p = props(detail);
    await render(<BookingDetailView {...p} />);
    expect(screen.getByText('Tigers offered to play. Waiting for their card to be held.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hold €65.50' }));
    expect(p.onPayShare).toHaveBeenCalled();
  });

  it('a captain pulls out through the panel, with the fee per player from the pull-out quote', async () => {
    const detail = bookerDetail({
      gipedo: {
        ...gipedo,
        my_side: 'a',
        opponent: { state: 'held', team: { id: 't2', name: 'Tigers' } },
        pull_out: { kind: 'fee', cents: 1200, fee_per_player_cents: 120 },
      },
      can_cancel: { my_spot: false, whole_team: false },
    });
    const onGipedoPullOut = jest.fn(async () => null);
    await render(<BookingDetailView {...props(detail, { onGipedoPullOut })} />);
    expect(screen.queryByRole('button', { name: 'Cancel whole team' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Pull out' }));
    expect(screen.getByText('€12.00 is taken from your hold (€1.20 per player) and the rest is released.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm: pull out' }));
    expect(onGipedoPullOut).toHaveBeenCalledTimes(1);
  });

  it('no Gipedo panel on an ordinary booking', async () => {
    await render(<BookingDetailView {...props(playerDetail())} />);
    expect(screen.queryByText('Gipedo Pano')).toBeNull();
  });
});

describe('BookingDetailView: switching 5 v 5 / 6 v 6 (P12)', () => {
  it('the booker who can switch sees it; a player never does', async () => {
    const onSwitch = jest.fn(async () => null);
    await render(<BookingDetailView {...props(bookerDetail({ switch: switchInfo() }), { onSwitch })} />);
    expect(screen.getByRole('button', { name: 'Switch to 5 v 5' })).toBeTruthy();

    await render(<BookingDetailView {...props(playerDetail({ switch: switchInfo({ can_switch: false, refusal: 'not_booker' }) }), { onSwitch })} />);
    expect(screen.queryByRole('button', { name: 'Switch to 5 v 5' })).toBeNull();
  });

  it('two taps switch it, with the side the server offered', async () => {
    const onSwitch = jest.fn(async () => null);
    await render(<BookingDetailView {...props(bookerDetail({ switch: switchInfo() }), { onSwitch })} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Switch to 5 v 5' }));
    expect(onSwitch).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm switch' }));
    expect(onSwitch).toHaveBeenCalledWith(5);
  });
});

describe('BookingDetailView: a La Rouleta (P4b)', () => {
  it('shows the row the screen gives, also once the games have started', async () => {
    await render(
      <BookingDetailView
        {...props(playerDetail(), { laRouleta: <Text>Games row</Text>, now: new Date('2026-11-16T17:30:00Z') })}
      />,
    );
    expect(within(screen.getByTestId('booking-la-rouleta')).getByText('Games row')).toBeTruthy();
  });

  it('not for a cancelled booking, nor without one', async () => {
    const detail = playerDetail();
    const cancelled = { ...detail, booking: { ...detail.booking, status: 'cancelled' } };
    await render(<BookingDetailView {...props(cancelled, { laRouleta: <Text>Games row</Text> })} />);
    expect(screen.queryByTestId('booking-la-rouleta')).toBeNull();
    await render(<BookingDetailView {...props(playerDetail())} />);
    expect(screen.queryByTestId('booking-la-rouleta')).toBeNull();
  });

  // A La Rouleta never switches format (spec 13, Panos 11 December): the
  // server's booking_switch_info gives nothing for it, so no «Αλλαγή σε…».
  it('never offers a format switch, in Greek', async () => {
    await i18n.changeLanguage('el');
    try {
      const detail = bookerDetail();
      const rouleta = { ...detail, booking: { ...detail.booking, capacity: 20, players_per_side: 5 }, switch: null };
      const onSwitch = jest.fn(async () => null);
      await render(<BookingDetailView {...props(rouleta, { laRouleta: <Text>Games row</Text>, onSwitch })} />);
      expect(screen.getByTestId('booking-la-rouleta')).toBeTruthy();
      expect(screen.queryByText(/Αλλαγή σε/)).toBeNull();
      expect(screen.queryByText(/Η αλλαγή γίνεται μία φορά/)).toBeNull();
      expect(onSwitch).not.toHaveBeenCalled();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  // Panos, 11 December, decisions 4 to 6.
  const rouletaOf = (teamCancelClosed: boolean, isCaptain = true) => ({
    teams: <Text>Teams block</Text>,
    teamCancelClosed,
    isCaptain,
  });

  it('its teams in place of who’s playing and the places count; no ordinary invites or Need players', async () => {
    await render(<BookingDetailView {...props(bookerDetail(), { rouleta: rouletaOf(false) })} />);
    expect(within(screen.getByTestId('booking-detail-rouleta-teams')).getByText('Teams block')).toBeTruthy();
    expect(screen.queryByText("Who's playing")).toBeNull();
    expect(screen.queryByText(/spots taken/)).toBeNull();
    expect(screen.queryByTestId('booking-detail-invite')).toBeNull();
    expect(screen.queryByText('Squad need panel')).toBeNull();
  });

  it('before confirmation the whole-team cancel stays (the server says who); once confirmed it goes, with one line', async () => {
    await render(<BookingDetailView {...props(bookerDetail(), { rouleta: rouletaOf(false) })} />);
    expect(screen.getByTestId('booking-detail-cancel-whole-team')).toBeTruthy();
    expect(screen.queryByTestId('booking-detail-team-cancel-closed')).toBeNull();
    await screen.unmount();
    await render(<BookingDetailView {...props(bookerDetail(), { rouleta: rouletaOf(true) })} />);
    expect(screen.queryByTestId('booking-detail-cancel-whole-team')).toBeNull();
    expect(screen.getByTestId('booking-detail-team-cancel-closed')).toHaveTextContent('Your team can no longer be cancelled.');
  });

  it('confirmed, a player who isn’t a captain: no line about the team', async () => {
    await render(<BookingDetailView {...props(playerDetail(), { rouleta: rouletaOf(true, false) })} />);
    expect(screen.queryByTestId('booking-detail-team-cancel-closed')).toBeNull();
  });

  it('in Greek: «Ακύρωση ομάδας» hidden once confirmed, and the line', async () => {
    await i18n.changeLanguage('el');
    try {
      await render(<BookingDetailView {...props(bookerDetail(), { rouleta: rouletaOf(true) })} />);
      expect(screen.queryByText('Ακύρωση ομάδας')).toBeNull();
      expect(screen.getByText('Η ομάδα δεν μπορεί πια να ακυρωθεί.')).toBeTruthy();
      expect(screen.queryByText('Κάλεσε άτομο')).toBeNull();
      expect(screen.queryByText('Κάλεσε ομάδα')).toBeNull();
      expect(screen.queryByText(/θέσεις πιασμένες/)).toBeNull();
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});

describe('BookingDetailView: weather (P11)', () => {
  it('shows the weather strip for a game still to come', async () => {
    await render(<BookingDetailView {...props(playerDetail(), { weather: <Text>Forecast here</Text> })} />);
    expect(within(screen.getByTestId('booking-weather')).getByText('Forecast here')).toBeTruthy();
  });

  it('not for a cancelled game', async () => {
    const detail = playerDetail();
    const cancelled = { ...detail, booking: { ...detail.booking, status: 'cancelled' } };
    await render(<BookingDetailView {...props(cancelled, { weather: <Text>Forecast here</Text> })} />);
    expect(screen.queryByTestId('booking-weather')).toBeNull();
  });

  it('not once the game has started', async () => {
    await render(
      <BookingDetailView {...props(playerDetail(), { weather: <Text>Forecast here</Text>, now: new Date('2026-11-16T17:30:00Z') })} />,
    );
    expect(screen.queryByTestId('booking-weather')).toBeNull();
  });
});

// No QR check-in anywhere (decided by Panos, 30 November): who played is the
// captain's tick and the venue's "Mark arrived" only.
describe('BookingDetailView: no check-in panel', () => {
  it.each([
    ['a player, before the game', playerDetail, new Date('2026-11-16T08:00:00Z')],
    ['a player, once the game has started', playerDetail, new Date('2026-11-16T17:30:00Z')],
    ['the booker', bookerDetail, new Date('2026-11-16T17:30:00Z')],
  ])('%s: no Check-in panel and no check-in words', async (_name, detail, now) => {
    await render(<BookingDetailView {...props(detail(), { now })} />);
    expect(screen.queryByTestId('booking-check-in')).toBeNull();
    expect(screen.queryByTestId('check-in-panel')).toBeNull();
    expect(screen.queryByText(/check.?in|scan|QR/i)).toBeNull();
  });
});

describe("BookingDetailView: a venue that isn't taking new players (P7)", () => {
  it('not live (from the server): one line instead of Invite a player', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ venueTakingPlayers: false }))} />);
    expect(screen.getByText("This venue isn't taking new players on Futty right now.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Invite' })).toBeNull();
    expect(screen.queryByText('Invite a player')).toBeNull();
    expect(screen.queryByText('Squad need panel')).toBeNull();
  });

  it('live: the invite is there, and no line', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ venueTakingPlayers: true }))} />);
    expect(screen.getByText('Invite a player')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Invite' })).toBeTruthy();
    expect(screen.queryByText("This venue isn't taking new players on Futty right now.")).toBeNull();
  });

  it('S20A (b): Invite all friends and Invite a team sit with the invite', async () => {
    const inviteMany = {
      teams: [{ id: 't1', name: 'Kato United' }],
      onInviteAllFriends: jest.fn().mockResolvedValue({ count: 2, error: null }),
      onInviteTeam: jest.fn().mockResolvedValue({ count: 1, error: null }),
    };
    await render(<BookingDetailView {...props(bookerDetail({ venueTakingPlayers: true }), { inviteMany })} />);
    await fireEvent.press(screen.getByTestId('booking-detail-invite-all-friends'));
    await waitFor(() => expect(inviteMany.onInviteAllFriends).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('booking-detail-invite-team')).toBeTruthy();
  });

  it('S20A (b): left out, no quick invites', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ venueTakingPlayers: true }))} />);
    expect(screen.queryByTestId('booking-detail-invite-all-friends')).toBeNull();
  });

  it("not known: the invite stays (the server still decides)", async () => {
    await render(<BookingDetailView {...props(bookerDetail({ venueTakingPlayers: null }))} />);
    expect(screen.getByText('Invite a player')).toBeTruthy();
  });
});

// P6e: the venue offers a player (spec 13 "Venue-offered players"). The
// booker answers from a banner; an accepted venue player is in the roster,
// tagged and with no amount; only the booker can remove him.
describe('BookingDetailView: venue players', () => {
  const offered = { id: 'o1', name: 'Kostas', state: 'offered' as const, can_answer: true, can_remove: false };
  const accepted = { id: 'o2', name: 'Loizos', state: 'accepted' as const, can_answer: false, can_remove: true };

  it('the booker sees the offer by name and accepts it with its id', async () => {
    const p = props(bookerDetail({ venue_players: [offered] }), { onAnswerVenuePlayer: jest.fn(async () => null) });
    await render(<BookingDetailView {...p} />);
    expect(screen.getByText('Player offered')).toBeTruthy();
    expect(screen.getByText("Kostas plays free; the team's amounts don't change.")).toBeTruthy();
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Accept Kostas' })));
    expect(p.onAnswerVenuePlayer).toHaveBeenCalledWith('o1', true);
  });

  it('the booker can decline it', async () => {
    const p = props(bookerDetail({ venue_players: [offered] }), { onAnswerVenuePlayer: jest.fn(async () => null) });
    await render(<BookingDetailView {...p} />);
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Decline Kostas' })));
    expect(p.onAnswerVenuePlayer).toHaveBeenCalledWith('o1', false);
  });

  it('shows a refusal under the offer', async () => {
    const p = props(bookerDetail({ venue_players: [offered] }), {
      onAnswerVenuePlayer: jest.fn(async () => 'Every spot is taken; no room for a venue player.'),
    });
    await render(<BookingDetailView {...p} />);
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Accept Kostas' })));
    expect(screen.getByText('Every spot is taken; no room for a venue player.')).toBeTruthy();
  });

  it('an accepted venue player is in the roster, tagged, with no amount, and takes a spot', async () => {
    const p = props(bookerDetail({ venue_players: [accepted] }), { onRemoveVenuePlayer: jest.fn(async () => null) });
    await render(<BookingDetailView {...p} />);
    const row = screen.getByTestId('venue-player-o2');
    expect(row).toHaveTextContent(/Loizos.*Venue player · Plays free/);
    expect(row).not.toHaveTextContent(/€/);
    expect(screen.getByText('5 of 12 spots taken')).toBeTruthy();
    await act(() => fireEvent.press(within(row).getByRole('button', { name: 'Remove Loizos' })));
    expect(p.onRemoveVenuePlayer).toHaveBeenCalledWith('o2');
  });

  it('another player sees the accepted venue player only: no offer, no Remove', async () => {
    const p = props(playerDetail({ venue_players: [{ name: 'Loizos', state: 'accepted' }] }));
    await render(<BookingDetailView {...p} />);
    expect(screen.getByText('Loizos')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove Loizos' })).toBeNull();
    expect(screen.queryByText('Player offered')).toBeNull();
  });

  it('no venue players: nothing extra', async () => {
    await render(<BookingDetailView {...props(bookerDetail())} />);
    expect(screen.queryByText(/venue offered/i)).toBeNull();
    expect(screen.getByText('4 of 12 spots taken')).toBeTruthy();
  });

  it('never calls the player "he": every line uses his name', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ venue_players: [offered, accepted] }))} />);
    expect(screen.queryByText(/\bhe\b/i)).toBeNull();
  });
});

// N2: the booker asks the venue for a player (spec 13 "Booking modes").
// The server says whether he can and how many; while a request is open the
// slot reads "Player requested" with Cancel; a player the venue adds is in
// the lineup by name with spec 13's line under him.
describe('BookingDetailView: request a player (N2)', () => {
  const canAsk = { can_request: true, max_players: 3, request: null };
  const openRequest = {
    can_request: false,
    max_players: 0,
    request: { id: 'r1', players: 2, players_added: 0, status: 'open' as const, created_at: at(-10) },
  };

  // Panos, 6 December: the pill says who it goes to (spec 13: "ask the venue for a player").
  it('the booker sees "Ask the venue" next to the spots, and it opens the sheet', async () => {
    const onRequestPlayer = jest.fn(async () => null);
    await render(<BookingDetailView {...props(bookerDetail(), { playerRequest: canAsk, onRequestPlayer })} />);
    const pill = screen.getByTestId('request-player');
    expect(pill).toHaveTextContent('Ask the venue');
    expect(screen.queryByTestId('request-player-sheet')).toBeNull();
    await fireEvent.press(pill);
    expect(screen.getByTestId('request-player-sheet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('request-player-plus'));
    await act(() => fireEvent.press(screen.getByTestId('request-player-send')));
    expect(onRequestPlayer).toHaveBeenCalledWith(2);
  });

  it('opens the sheet at once when asked to (the 6-hour warning)', async () => {
    await render(
      <BookingDetailView
        {...props(bookerDetail(), { playerRequest: canAsk, onRequestPlayer: jest.fn(async () => null), openRequestSheet: true })}
      />,
    );
    expect(screen.getByTestId('request-player-sheet')).toBeTruthy();
  });

  it('never opens the sheet for someone who can’t ask', async () => {
    await render(
      <BookingDetailView
        {...props(playerDetail(), { playerRequest: null, onRequestPlayer: jest.fn(async () => null), openRequestSheet: true })}
      />,
    );
    expect(screen.queryByTestId('request-player-sheet')).toBeNull();
    expect(screen.queryByTestId('request-player')).toBeNull();
  });

  it.each([
    ['the venue doesn’t offer players (or it’s a half pitch, or full)', { can_request: false, max_players: 0, request: null }],
    ['not the booker', null],
  ])('hidden when %s', async (_why, playerRequest) => {
    await render(
      <BookingDetailView {...props(bookerDetail(), { playerRequest, onRequestPlayer: jest.fn(async () => null) })} />,
    );
    expect(screen.queryByTestId('request-player')).toBeNull();
    expect(screen.queryByText('Player requested')).toBeNull();
  });

  it('hidden once the game has started', async () => {
    await render(
      <BookingDetailView
        {...props(bookerDetail(), {
          playerRequest: canAsk,
          onRequestPlayer: jest.fn(async () => null),
          now: new Date(Date.parse(bookerDetail().booking.kickoff_at) + 60_000),
        })}
      />,
    );
    expect(screen.queryByTestId('request-player')).toBeNull();
  });

  it('while open: "Player requested", and Cancel sends the request id', async () => {
    const onCancelPlayerRequest = jest.fn(async () => null);
    await render(
      <BookingDetailView {...props(bookerDetail(), { playerRequest: openRequest, onCancelPlayerRequest })} />,
    );
    expect(screen.queryByTestId('request-player')).toBeNull();
    expect(screen.getByTestId('player-requested')).toHaveTextContent('Player requested');
    await act(() => fireEvent.press(screen.getByTestId('cancel-player-request')));
    expect(onCancelPlayerRequest).toHaveBeenCalledWith('r1');
  });

  it('a refused cancel shows its line', async () => {
    await render(
      <BookingDetailView
        {...props(bookerDetail(), {
          playerRequest: openRequest,
          onCancelPlayerRequest: jest.fn(async () => 'This request has already closed.'),
        })}
      />,
    );
    await act(() => fireEvent.press(screen.getByTestId('cancel-player-request')));
    expect(screen.getByText('This request has already closed.')).toBeTruthy();
  });

  it.each(['answered', 'cancelled', 'lapsed'] as const)('a %s request shows no "Player requested"', async (status) => {
    await render(
      <BookingDetailView
        {...props(bookerDetail(), {
          playerRequest: { ...openRequest, request: { ...openRequest.request, status } },
        })}
      />,
    );
    expect(screen.queryByText('Player requested')).toBeNull();
  });

  it('the player the venue added is in the lineup by name, with spec 13’s line, for every player', async () => {
    await render(<BookingDetailView {...props(playerDetail({ venue_players: [{ name: 'Andreas', state: 'accepted' }] }))} />);
    expect(screen.getByText('Andreas')).toBeTruthy();
    expect(screen.getByText("Andreas plays free; the team's amounts don't change.")).toBeTruthy();
  });
});

describe('BookingDetailView: testIDs for the Maestro tests (.maestro)', () => {
  it('names the booking status, the cancel buttons, the quote lines and the confirm', async () => {
    const p = props(bookerDetail());
    await render(<BookingDetailView {...p} />);
    expect(screen.getByTestId(`booking-detail-status-${bookerDetail().booking.status}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('booking-detail-cancel-whole-team'));
    expect(await screen.findByTestId('cancel-quote-line-0')).toBeTruthy();
    expect(within(screen.getByTestId('cancel-quote')).getByText(/costs €6\.00/)).toBeTruthy();
    expect(screen.getByTestId('cancel-keep')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cancel-confirm'));
    expect(p.onConfirmCancel).toHaveBeenCalledWith({ scope: 'whole_team', quote: 'q2' });
  });

  it('names my-spot cancel, the notice and the cancelled message', async () => {
    await render(<BookingDetailView {...props(playerDetail(), { notice: 'Your spot is cancelled.' })} />);
    expect(screen.getByTestId('booking-detail-cancel-my-spot')).toBeTruthy();
    expect(within(screen.getByTestId('booking-detail-notice')).getByText('Your spot is cancelled.')).toBeTruthy();
    const detail = bookerDetail();
    await render(<BookingDetailView {...props({ ...detail, booking: { ...detail.booking, status: 'cancelled' } })} />);
    expect(screen.getByTestId('booking-detail-cancelled')).toBeTruthy();
    // No pill for a cancelled booking, so no status wrapper either.
    expect(screen.queryByTestId('booking-detail-status-cancelled')).toBeNull();
  });

  // QA 24 November, T4 and S5: one banner, the money from the server, and
  // nobody listed as paying. The Maestro cancel flow's words stay.
  it('a cancelled booking: one banner, the server’s money words, no roster', async () => {
    const detail = bookerDetail();
    await render(
      <BookingDetailView
        {...props({ ...detail, booking: { ...detail.booking, status: 'cancelled' } }, {
          notice: 'The booking is cancelled.',
          cancelledMoney: ['Nothing comes back. €0.80 is kept.', 'Your €60.00 guarantee hold is released.'],
        })}
      />,
    );
    expect(screen.getAllByTestId('banner')).toHaveLength(1);
    expect(screen.getByTestId('booking-detail-cancelled')).toBeTruthy();
    expect(screen.getByTestId('booking-detail-notice')).toBeTruthy();
    expect(screen.getByText(/^Booking cancelled\.?$/)).toBeTruthy();
    // QA 27 November (Panos): said once, never twice.
    expect(screen.queryByText(/The booking is cancelled\./)).toBeNull();
    const money = within(screen.getByTestId('booking-detail-cancelled-money'));
    expect(money.getByText('Nothing comes back. €0.80 is kept.')).toBeTruthy();
    expect(money.getByText('Your €60.00 guarantee hold is released.')).toBeTruthy();
    expect(screen.queryByText(/spots taken/)).toBeNull();
    expect(screen.queryByText("Who's playing")).toBeNull();
    expect(screen.queryByText(/Pays cash/)).toBeNull();
  });

  // QA 27 November (Panos): a paid-in-full whole-team booking cancelled in
  // the free window showed "This booking was cancelled." and "The booking is
  // cancelled." Said once now, with any charge sentence unchanged under it.
  it.each([
    ['no charge', 'The booking is cancelled.', null],
    ['a charge', 'The booking is cancelled. €6.00 was charged to your card.', '€6.00 was charged to your card.'],
    ['a charge in progress', 'The booking is cancelled. The €6.00 charge is being processed.', 'The €6.00 charge is being processed.'],
  ])('just cancelled (%s): the cancelled screen never shows both sentences', async (_name, notice, rest) => {
    const detail = bookerDetail();
    await render(<BookingDetailView {...props({ ...detail, booking: { ...detail.booking, status: 'cancelled' } }, { notice })} />);
    expect(screen.getAllByTestId('banner')).toHaveLength(1);
    const banner = within(screen.getByTestId('booking-detail-notice'));
    expect(banner.getByText(/^Booking cancelled\.?$/)).toBeTruthy();
    expect(screen.queryByText(/The booking is cancelled\./)).toBeNull();
    expect(screen.getAllByText(/cancelled/)).toHaveLength(1);
    if (rest) expect(banner.getByText(rest)).toBeTruthy();
  });

  it('only my spot, then the booking cancelled: "Your spot is cancelled." stays under the title', async () => {
    const detail = playerDetail();
    await render(
      <BookingDetailView {...props({ ...detail, booking: { ...detail.booking, status: 'cancelled' } }, { notice: 'Your spot is cancelled.' })} />,
    );
    const banner = within(screen.getByTestId('booking-detail-notice'));
    expect(banner.getByText(/^Booking cancelled\.?$/)).toBeTruthy();
    expect(banner.getByText('Your spot is cancelled.')).toBeTruthy();
  });

  it('a cancelled booking opened later: one banner, no notice', async () => {
    const detail = bookerDetail();
    await render(<BookingDetailView {...props({ ...detail, booking: { ...detail.booking, status: 'cancelled' } })} />);
    expect(screen.getAllByTestId('banner')).toHaveLength(1);
    expect(screen.getByText(/^Booking cancelled\.?$/)).toBeTruthy();
    expect(screen.queryByTestId('booking-detail-notice')).toBeNull();
    expect(screen.queryByTestId('booking-detail-cancelled-money')).toBeNull();
  });

  it('names a refused cancellation', async () => {
    const p = props(playerDetail(), { onConfirmCancel: jest.fn(async () => ({ status: 'error' as const, message: 'Too late.' })) });
    await render(<BookingDetailView {...p} />);
    await fireEvent.press(screen.getByTestId('booking-detail-cancel-my-spot'));
    await fireEvent.press(await screen.findByTestId('cancel-confirm'));
    expect(within(await screen.findByTestId('cancel-error')).getByText('Too late.')).toBeTruthy();
  });
});

describe('BookingDetailView: Booking v2 (B3)', () => {
  // A half pitch: s1 (Dimitris) on side A, s2-s4 on side B.
  const halfV2 = (overrides: Partial<import('@/lib/booking-opposition').BookingV2Info> = {}) =>
    v2Fixture({ roster_sides: { s1: 'a', s2: 'b', s3: 'b', s4: 'b' }, ...overrides });

  it('shows the pitch name', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ v2: halfV2() }))} />);
    expect(within(screen.getByTestId('booking-detail-pitch')).getByText('Pitch 2')).toBeTruthy();
  });

  // Bug hunt 15 December, bug 19: «E2E Pitch iOS + E2E Pitc…» and «1 από 14
  // θέσεις πιασμέν…» were cut at large text; the chips wrap instead.
  it('the pitch and spots chips wrap, never cut to one line', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ v2: halfV2({ pitch_label: 'E2E Pitch iOS + E2E Pitch Android' }) }))} />);
    expect(within(screen.getByTestId('booking-detail-pitch')).getByText('E2E Pitch iOS + E2E Pitch Android').props.numberOfLines).toBeUndefined();
    expect(screen.getByText(/spots taken|of \d+ (spots|places)/).props.numberOfLines).toBeUndefined();
  });

  it('a half pitch shows both sides, their captains, how each pays and who has paid or is held', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ v2: halfV2() }))} />);
    const a = within(screen.getByTestId('booking-detail-side-a'));
    expect(a.getByText('Side A · Andreas')).toBeTruthy();
    expect(a.getByText('Pays for everyone')).toBeTruthy();
    expect(a.getByLabelText('Held')).toBeTruthy();
    const b = within(screen.getByTestId('booking-detail-side-b'));
    expect(b.getByText('Side B · Bambos')).toBeTruthy();
    expect(b.getByText('Lions')).toBeTruthy();
    expect(b.getByText('Pays for myself')).toBeTruthy();
    expect(b.getByLabelText('Unpaid')).toBeTruthy();
  });

  it('the roster is grouped by side', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ v2: halfV2() }))} />);
    expect(within(screen.getByTestId('booking-detail-roster-a')).getByTestId('roster-s1')).toBeTruthy();
    const b = within(screen.getByTestId('booking-detail-roster-b'));
    expect(b.getByTestId('roster-s2')).toBeTruthy();
    expect(b.getByTestId('roster-s4')).toBeTruthy();
  });

  it('a whole pitch has no sides', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ v2: v2Fixture({ kind: 'whole', sides: [], roster_sides: {}, opposition: null }) }))} />);
    expect(screen.queryByTestId('booking-detail-sides')).toBeNull();
    expect(screen.getByTestId('roster-s1')).toBeTruthy();
  });

  it('side A’s captain can invite the opposition while it is open', async () => {
    const onInviteOpposition = jest.fn();
    const detail = bookerDetail({ v2: halfV2({ sides: [halfV2().sides[0]], opposition: { found: false, open: true, invited: 0 } }) });
    await render(<BookingDetailView {...props(detail, { onInviteOpposition })} />);
    await fireEvent.press(screen.getByTestId('booking-detail-invite-opposition'));
    expect(onInviteOpposition).toHaveBeenCalled();
  });

  it('no invite button once the opposition is found, or for side B', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ v2: halfV2() }), { onInviteOpposition: jest.fn() })} />);
    expect(screen.queryByTestId('booking-detail-invite-opposition')).toBeNull();
  });

  it('S20C: side A’s captain gets Find me an opponent and Browse teams while the opposition is open', async () => {
    const onFindOpponent = jest.fn();
    const onBrowseTeams = jest.fn();
    const detail = bookerDetail({ v2: halfV2({ sides: [halfV2().sides[0]], opposition: { found: false, open: true, invited: 0 } }) });
    await render(<BookingDetailView {...props(detail, { onFindOpponent, onBrowseTeams, onInviteOpposition: jest.fn() })} />);
    await fireEvent.press(screen.getByTestId('booking-detail-find-opponent'));
    await fireEvent.press(screen.getByTestId('booking-detail-browse-teams'));
    expect(onFindOpponent).toHaveBeenCalled();
    expect(onBrowseTeams).toHaveBeenCalled();
    expect(screen.getByTestId('booking-detail-invite-opposition')).toBeTruthy();
  });

  it('S20C: no opponent buttons once the opposition is found, for side B, or when it has closed', async () => {
    const handlers = { onFindOpponent: jest.fn(), onBrowseTeams: jest.fn() };
    const sideB = { ...halfV2(), captain_of: 'b' as const, opposition: { found: false, open: true, invited: 0 } };
    const closed = halfV2({ sides: [halfV2().sides[0]], opposition: { found: false, open: false, invited: 0 } });
    for (const v2 of [halfV2(), sideB, closed]) {
      await render(<BookingDetailView {...props(bookerDetail({ v2 }), handlers)} />);
      expect(screen.queryByTestId('booking-detail-find-opponent')).toBeNull();
      expect(screen.queryByTestId('booking-detail-browse-teams')).toBeNull();
      await screen.unmount();
    }
  });

  describe('R1: Fill the game', () => {
    const open = () => bookerDetail({ v2: halfV2({ sides: [halfV2().sides[0]], opposition: { found: false, open: true, invited: 0 } }) });

    it('Find me an opponent (green, left) and Invite opposition (right) in one row, in the Fill the game card', async () => {
      await render(<BookingDetailView {...props(open(), { onFindOpponent: jest.fn(), onInviteOpposition: jest.fn(), onBrowseTeams: jest.fn() })} />);
      const card = within(screen.getByTestId('booking-detail-fill'));
      expect(card.getByText('Fill the game')).toBeTruthy();
      const find = card.getByTestId('booking-detail-find-opponent');
      const invite = card.getByTestId('booking-detail-invite-opposition');
      expect(find.parent?.parent).toBe(invite.parent?.parent);
      const { lightPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
      const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
      expect(flatStyle(find).backgroundColor).toBe(lightPalette.green);
      expect(flatStyle(invite).backgroundColor).not.toBe(lightPalette.green);
      // Browse teams is the small pill under them.
      expect(card.getByTestId('booking-detail-browse-teams')).toBeTruthy();
    });

    it('Find me an opponent no longer needs Browse teams (the 1 December case)', async () => {
      await render(<BookingDetailView {...props(open(), { onFindOpponent: jest.fn(), onInviteOpposition: jest.fn() })} />);
      expect(screen.getByTestId('booking-detail-find-opponent')).toBeTruthy();
      expect(screen.getByTestId('booking-detail-invite-opposition')).toBeTruthy();
      expect(screen.queryByTestId('booking-detail-browse-teams')).toBeNull();
    });

    it('both hidden together when the opposition is closed, found or for side B', async () => {
      const handlers = { onFindOpponent: jest.fn(), onInviteOpposition: jest.fn(), onBrowseTeams: jest.fn() };
      const sideB = { ...halfV2(), captain_of: 'b' as const, opposition: { found: false, open: true, invited: 0 } };
      const closed = halfV2({ sides: [halfV2().sides[0]], opposition: { found: false, open: false, invited: 0 } });
      for (const v2 of [halfV2(), sideB, closed]) {
        await render(<BookingDetailView {...props(bookerDetail({ v2 }), handlers)} />);
        expect(screen.queryByTestId('booking-detail-find-opponent')).toBeNull();
        expect(screen.queryByTestId('booking-detail-invite-opposition')).toBeNull();
        await screen.unmount();
      }
    });

    it('both hidden once the game has started', async () => {
      const handlers = { onFindOpponent: jest.fn(), onInviteOpposition: jest.fn() };
      await render(<BookingDetailView {...props(open(), { ...handlers, now: new Date('2030-01-01T00:00:00Z') })} />);
      expect(screen.queryByTestId('booking-detail-find-opponent')).toBeNull();
      expect(screen.queryByTestId('booking-detail-invite-opposition')).toBeNull();
    });
  });

  it('the no-opponent choice, with the server’s amount, when it is due', async () => {
    const onPayWhole = jest.fn().mockResolvedValue(null);
    const detail = bookerDetail({
      v2: halfV2({
        sides: [halfV2().sides[0]],
        opposition: { found: false, open: false, invited: 1 },
        no_opponent: { due: true, choice: null, pitch_cents: 2000, fee_cents: 275, amount_cents: 2275, choose_by: '2026-11-16T12:00:00Z' },
      }),
    });
    await render(<BookingDetailView {...props(detail, { onPayWhole, onCancelFree: jest.fn() })} />);
    await fireEvent.press(within(screen.getByTestId('booking-detail-no-opponent')).getByRole('button', { name: 'Pay €22.75 and play' }));
    expect(onPayWhole).toHaveBeenCalled();
  });

  it('no choice before it is due', async () => {
    const detail = bookerDetail({
      v2: halfV2({ no_opponent: { due: false, choice: null, pitch_cents: 2000, fee_cents: 275, amount_cents: 2275, choose_by: '2026-11-16T12:00:00Z' } }),
    });
    await render(<BookingDetailView {...props(detail)} />);
    expect(screen.queryByTestId('booking-detail-no-opponent')).toBeNull();
  });
});

describe('BookingDetailView: Losers pay ways out (B1d, decided 23 and 24 November)', () => {
  const losersV2 = (overrides: Partial<import('@/lib/booking-opposition').BookingV2Info> = {}) =>
    v2Fixture({ losers_pay: true, roster_sides: { s1: 'a', s2: 'b' }, ...overrides });

  it('a captain pulls his team out on its own screen, never through the usual cancel', async () => {
    const onLosersPay = jest.fn();
    await render(<BookingDetailView {...props(bookerDetail({ v2: losersV2() }), { onLosersPay })} />);
    expect(screen.queryByTestId('booking-detail-cancel-my-spot')).toBeNull();
    expect(screen.queryByTestId('booking-detail-cancel-whole-team')).toBeNull();
    expect(screen.queryByTestId('booking-detail-losers-leave')).toBeNull();
    await fireEvent.press(screen.getByTestId('booking-detail-losers-pull-out'));
    expect(onLosersPay).toHaveBeenCalledWith('pull_out');
  });

  it('a player leaves on its own screen', async () => {
    const onLosersPay = jest.fn();
    await render(<BookingDetailView {...props(playerDetail({ v2: losersV2({ captain_of: null, my_side: 'b' }) }), { onLosersPay })} />);
    expect(screen.queryByTestId('booking-detail-cancel-my-spot')).toBeNull();
    expect(screen.queryByTestId('booking-detail-losers-pull-out')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Leave this game' }));
    expect(onLosersPay).toHaveBeenCalledWith('leave');
  });

  it('once he has left, no way out is offered', async () => {
    const detail = playerDetail({ v2: losersV2({ captain_of: null, my_side: 'b' }) });
    const left = { ...detail, me: detail.me ? { ...detail.me, status: 'credited' as const } : null };
    await render(<BookingDetailView {...props(left, { onLosersPay: jest.fn() })} />);
    expect(screen.queryByTestId('booking-detail-losers-leave')).toBeNull();
  });

  it('after kickoff, nothing', async () => {
    const detail = bookerDetail({ v2: losersV2() });
    await render(<BookingDetailView {...props(detail, { onLosersPay: jest.fn(), now: new Date(Date.parse(detail.booking.kickoff_at) + 60_000) })} />);
    expect(screen.queryByTestId('booking-detail-losers-pull-out')).toBeNull();
  });

  it('not Losers pay: the usual cancel buttons', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ v2: v2Fixture({ losers_pay: false }) }), { onLosersPay: jest.fn() })} />);
    expect(screen.queryByTestId('booking-detail-losers-pull-out')).toBeNull();
  });
});
describe('BookingDetailView: tap through (S22 b)', () => {
  const halfV2 = () => v2Fixture({ roster_sides: { s1: 'a', s2: 'b', s3: 'b', s4: 'b' } });

  it('a roster player opens with their profile id', async () => {
    const onOpenPlayer = jest.fn();
    await render(<BookingDetailView {...props(bookerDetail(), { onOpenPlayer })} />);
    await fireEvent.press(rowFor('s3'));
    expect(onOpenPlayer).toHaveBeenCalledWith('p3');
  });

  it("a side's captain opens their profile; its team opens the team page", async () => {
    const onOpenPlayer = jest.fn();
    await render(<BookingDetailView {...props(bookerDetail({ v2: halfV2() }), { onOpenPlayer })} />);
    await fireEvent.press(screen.getByTestId('booking-detail-side-b-captain'));
    expect(onOpenPlayer).toHaveBeenLastCalledWith('u2');
    await fireEvent.press(screen.getByTestId('booking-detail-side-b-team'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't2' } });
  });

  it('a side with no team has no team link', async () => {
    await render(<BookingDetailView {...props(bookerDetail({ v2: halfV2() }), { onOpenPlayer: jest.fn() })} />);
    expect(screen.getByTestId('booking-detail-side-a-captain')).toBeTruthy();
    expect(screen.queryByTestId('booking-detail-side-a-team')).toBeNull();
  });

  it('a venue player (no account) is never a profile link', async () => {
    const onOpenPlayer = jest.fn();
    await render(
      <BookingDetailView {...props(bookerDetail({ venue_players: [{ id: 'o2', name: 'Loizos', state: 'accepted' }] }), { onOpenPlayer })} />,
    );
    expect(within(screen.getByTestId('venue-player-o2')).queryByRole('button', { name: /Loizos, open/ })).toBeNull();
    await fireEvent.press(screen.getByTestId('venue-player-o2'));
    expect(onOpenPlayer).not.toHaveBeenCalled();
  });
});

// P1b (spec 13 "Venue cancellation policy", decided by Panos, 7 December):
// the booking's "Cancelling" card shows the server's three moments in Cyprus
// time, and the cancel button says what cancelling gives back now.
describe('BookingDetailView: the Cancelling card (7 December policy)', () => {
  const moments = (overrides: Partial<NonNullable<BookingDetailData['moments']>> = {}) => ({
    free_until: at(42), // 10:42 in Cyprus
    fee_until: '2026-11-16T11:00:00Z', // 13:00
    fee_cents: 50,
    card_back_cents: 595,
    credit_back_cents: 0,
    refund_cutoff_hours: 6,
    no_credit_refunds: true,
    ...overrides,
  });
  const preview = (l: Parameters<typeof quoteLine>[0]) => mySpotQuote({ lines: [quoteLine(l)] });
  function newPolicy(overrides: Partial<BookingDetailData> = {}): BookingDetailData {
    const detail = playerDetail({ next_cutoff: { kind: 'refunds_stop', at: '2026-11-16T11:00:00Z' } });
    return {
      ...detail,
      booking: { ...detail.booking, refund_cutoff_hours: 6, cancel_fee_cents: 50, no_credit_refunds: true },
      me: { ...detail.me!, status: 'authorized', payment_method: 'card', amount_cents: 645, cash_cents: 0 },
      moments: moments(),
      ...overrides,
    };
  }

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  // Panos, 11 December: with the line under Cancel my spot, the two buttons
  // wrapped into two centred rows of different widths. They're stacked, each
  // as wide as the page, with the line under its own button.
  it('Cancel my spot and Cancel whole team: stacked, both full width, the line under its button', async () => {
    const detail = newPolicy({
      can_cancel: { my_spot: true, whole_team: true },
      cancelPreview: preview({ profile_id: 'p2', window: 'free', action: 'release', paid_cents: 645, value_cents: 645, refund_cents: 645 }),
    });
    await render(<BookingDetailView {...props(detail)} />);
    const exits = screen.getByTestId('booking-detail-exits');
    expect(StyleSheet.flatten(exits.props.style)).toMatchObject({ flexDirection: 'column' });
    for (const id of ['booking-detail-cancel-my-spot', 'booking-detail-cancel-whole-team']) {
      expect(StyleSheet.flatten(screen.getByTestId(id).props.style)).toMatchObject({ alignSelf: 'stretch' });
    }
    expect(screen.getByTestId('booking-detail-cancel-my-spot-back')).toHaveTextContent('€6.45 back to your card');
  });

  it('free hour now: "Now" and the time left; the button gives the whole share back', async () => {
    const detail = newPolicy({
      cancelPreview: preview({ profile_id: 'p2', window: 'free', action: 'release', paid_cents: 645, value_cents: 645, refund_cents: 645 }),
    });
    await render(<BookingDetailView {...props(detail)} />);
    const card = screen.getByTestId('booking-detail-cancelling');
    expect(within(card).getByText('Cancelling')).toBeTruthy();
    const free = within(card).getByTestId('booking-detail-cancelling-free');
    expect(within(free).getByText('Free cancel until 10:42')).toBeTruthy();
    expect(within(free).getByText('Now')).toBeTruthy();
    expect(within(free).getByText('42 minutes left')).toBeTruthy();
    expect(within(card).getByText('€0.50 fee until 13:00')).toBeTruthy();
    expect(within(card).getByText('€5.95 back to your card')).toBeTruthy();
    expect(within(card).getByText('No refund after 13:00')).toBeTruthy();
    expect(within(card).getByText('Kickoff 19:00')).toBeTruthy();
    // The card replaces the countdown.
    expect(screen.queryByText(/Free cancellation ends/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel my spot' })).toBeTruthy();
    expect(screen.getByTestId('booking-detail-cancel-my-spot-back')).toHaveTextContent('€6.45 back to your card');
  });

  it('window 2: "Now" on the fee; the line under the button says €5.95 back', async () => {
    const detail = newPolicy({
      moments: moments({ free_until: null }),
      cancelPreview: preview({ profile_id: 'p2', action: 'keep_and_refund', paid_cents: 645, value_cents: 645, kept_cents: 50, refund_cents: 595 }),
    });
    await render(<BookingDetailView {...props(detail)} />);
    expect(screen.queryByTestId('booking-detail-cancelling-free')).toBeNull();
    const fee = screen.getByTestId('booking-detail-cancelling-fee');
    expect(within(fee).getByText('Now')).toBeTruthy();
    expect(within(fee).getByText('3 hours left')).toBeTruthy();
    expect(screen.queryByText(/Cancel in the next/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel my spot' })).toBeTruthy();
    expect(screen.getByTestId('booking-detail-cancel-my-spot-back')).toHaveTextContent('€5.95 back to your card');
  });

  it('no refund: only "No refund" (now) and kickoff; the line under the button says nothing back', async () => {
    const detail = newPolicy({
      moments: moments({ free_until: null, fee_until: at(-10) }),
      next_cutoff: null,
      cancelPreview: preview({ profile_id: 'p2', window: 'late', action: 'keep', paid_cents: 645, value_cents: 645, kept_cents: 645 }),
    });
    await render(<BookingDetailView {...props(detail)} />);
    expect(screen.queryByTestId('booking-detail-cancelling-fee')).toBeNull();
    expect(within(screen.getByTestId('booking-detail-cancelling-none')).getByText('Now')).toBeTruthy();
    expect(screen.queryByText('Cancelling now gives no money back.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel my spot' })).toBeTruthy();
    expect(screen.getByTestId('booking-detail-cancel-my-spot-back')).toHaveTextContent('Nothing back');
  });

  it('no free hour (booked inside the cutoff): no free line', async () => {
    await render(<BookingDetailView {...props(newPolicy({ moments: moments({ free_until: null }) }))} />);
    expect(screen.queryByText(/Free cancel until/)).toBeNull();
    expect(screen.getByText('€0.50 fee until 13:00')).toBeTruthy();
  });

  it('the labelled button still asks for the quote first', async () => {
    const detail = newPolicy({
      cancelPreview: preview({ profile_id: 'p2', window: 'free', action: 'release', paid_cents: 645, value_cents: 645, refund_cents: 645 }),
    });
    const p = props(detail);
    await render(<BookingDetailView {...p} />);
    await fireEvent.press(screen.getByTestId('booking-detail-cancel-my-spot'));
    expect(p.onQuote).toHaveBeenCalledWith('my_spot');
    expect(p.onConfirmCancel).not.toHaveBeenCalled();
  });

  it('a booking made before the policy keeps its countdown and plain button', async () => {
    const detail = newPolicy({ moments: null });
    const old = { ...detail, booking: { ...detail.booking, no_credit_refunds: false } };
    await render(<BookingDetailView {...props(old)} />);
    expect(screen.queryByTestId('booking-detail-cancelling')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel my spot' })).toBeTruthy();
    expect(screen.queryByTestId('booking-detail-cancel-my-spot-back')).toBeNull();
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    const detail = newPolicy({
      cancelPreview: preview({ profile_id: 'p2', window: 'free', action: 'release', paid_cents: 645, value_cents: 645, refund_cents: 645 }),
    });
    await render(<BookingDetailView {...props(detail)} />);
    expect(screen.getByText('Ακύρωση')).toBeTruthy();
    expect(screen.getByText('Δωρεάν ακύρωση έως 10:42')).toBeTruthy();
    expect(screen.getByText('Χρέωση ακύρωσης 0,50 € έως 13:00')).toBeTruthy();
    expect(screen.getByText('Επιστροφή 5,95 € στην κάρτα σου')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ακύρωση θέσης' })).toBeTruthy();
    expect(screen.getByTestId('booking-detail-cancel-my-spot-back')).toHaveTextContent('Επιστροφή 6,45 € στην κάρτα σου');
  });
});

// Phone test, 11 December: after Stripe's sheet said Done, the detail still
// offered "Pay €12.00" until the webhook landed about a minute later.
describe('BookingDetailView: a payment in flight', () => {
  const unpaid = () => {
    const detail = playerDetail();
    return { ...detail, me: { ...detail.me!, status: 'pending' as const, payment_method: 'card' as const, amount_cents: 1200 } };
  };

  it('offers Pay while the share is unpaid and nothing is in flight', async () => {
    await render(<BookingDetailView {...props(unpaid())} />);
    expect(screen.getByRole('button', { name: 'Pay €12.00' })).toBeTruthy();
  });

  it('one processing line and no Pay button', async () => {
    await render(<BookingDetailView {...props(unpaid(), { paymentConfirming: { phase: 'confirming', onRetry: jest.fn() } })} />);
    expect(screen.getByText('Confirming your payment…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pay €12.00' })).toBeNull();
  });

  it('the player’s own row says the payment is being confirmed, not "Not paid yet"', async () => {
    const detail = unpaid();
    const withMine = { ...detail, roster: detail.roster.map((r) => (r.is_me ? { ...r, state: 'unpaid' as const } : r)) };
    await render(<BookingDetailView {...props(withMine, { paymentConfirming: { phase: 'not_confirmed', onRetry: jest.fn() } })} />);
    expect(within(rowFor('s2')).getByText('Confirming your payment…')).toBeTruthy();
    expect(within(rowFor('s2')).queryByText('Not paid yet')).toBeNull();
    // Nikos's unpaid row is his own state.
    expect(within(rowFor('s4')).getByText('Not paid yet')).toBeTruthy();
    await screen.unmount();
    await render(<BookingDetailView {...props(withMine)} />);
    expect(within(rowFor('s2')).getByText('Not paid yet')).toBeTruthy();
  });

  it('not confirmed yet: Try again asks the server, Pay stays hidden', async () => {
    const onRetry = jest.fn();
    await render(<BookingDetailView {...props(unpaid(), { paymentConfirming: { phase: 'not_confirmed', onRetry } })} />);
    expect(screen.getByText('Payment not confirmed yet. Check again in a minute.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pay €12.00' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('BookingDetailView: Menu (spec 13, in-app orders)', () => {
  const espresso = { id: 'i1', name: 'Espresso', category: 'Coffee', description: null, price_cents: 200, photo_path: null, dietary_tags: null, is_alcohol: false, orderable: true };
  function serverMenu(reason: string | null, items: unknown[] = [espresso]) {
    mockRpc.mockImplementation(async (fn: unknown) =>
      fn === 'venue_order_menu'
        ? { data: { booking_id: 'b1', venue_id: 'v1', venue_name: 'Demo Arena', can_order_before_kickoff: reason === null, can_order_after_match: reason === null, reason, items }, error: null }
        : { data: null, error: { message: 'none' } },
    );
  }
  const venueId = (detail: BookingDetailData) => detail.venue.id;

  beforeEach(() => {
    mockRpc.mockClear();
    mockPush.mockClear();
  });

  it('on the game day it opens the menu to order from, with the booking', async () => {
    serverMenu(null);
    const detail = playerDetail();
    await render(<BookingDetailView {...props(detail)} />);
    await fireEvent.press(await screen.findByTestId('booking-detail-menu'));
    expect(mockRpc).toHaveBeenCalledWith('venue_order_menu', { p_booking_id: 'b1' });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/venue/menu', params: { venueId: venueId(detail), bookingId: 'b1' } });
    expect(screen.queryByText('Ordering opens on the day of the game.')).toBeNull();
  });

  it('another day it opens the menu read-only, with one line on when ordering opens', async () => {
    serverMenu('no_booking_today');
    const detail = playerDetail();
    detail.booking.booking_day = '2026-11-18';
    await render(<BookingDetailView {...props(detail)} />);
    await fireEvent.press(await screen.findByTestId('booking-detail-menu'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/venue/menu', params: { venueId: venueId(detail) } });
    expect(screen.getByText('Ordering opens on the day of the game.')).toBeTruthy();
  });

  it('no button for a cancelled booking', async () => {
    serverMenu(null);
    const detail = playerDetail();
    detail.booking.status = 'cancelled';
    await render(<BookingDetailView {...props(detail)} />);
    await act(async () => {});
    expect(screen.queryByTestId('booking-detail-menu')).toBeNull();
    expect(mockRpc).not.toHaveBeenCalledWith('venue_order_menu', expect.anything());
  });

  it('no button at a venue with no menu', async () => {
    serverMenu(null, []);
    await render(<BookingDetailView {...props(playerDetail())} />);
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith('venue_order_menu', { p_booking_id: 'b1' }));
    await act(async () => {});
    expect(screen.queryByTestId('booking-detail-menu')).toBeNull();
  });

  it('no button once the game is over (the server has closed ordering)', async () => {
    serverMenu('ordering_closed');
    await render(<BookingDetailView {...props(playerDetail())} />);
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith('venue_order_menu', { p_booking_id: 'b1' }));
    await act(async () => {});
    expect(screen.queryByTestId('booking-detail-menu')).toBeNull();
  });
});

// Re-check N5: Tina opened from a booking knows its own fee and refund.
describe('BookingDetailView: Ask Tina (re-check N5)', () => {
  it('a live booking offers Ask Tina, with her avatar, next to the quick actions', async () => {
    const onAskTina = jest.fn();
    await render(<BookingDetailView {...props(bookerDetail(), { onAskTina })} />);
    await fireEvent.press(screen.getByTestId('booking-detail-ask-tina'));
    expect(onAskTina).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Ask Tina' })).toBeTruthy();
  });

  it('none without the handler', async () => {
    await render(<BookingDetailView {...props(bookerDetail())} />);
    expect(screen.queryByTestId('booking-detail-ask-tina')).toBeNull();
  });
  // Bug hunt 15 December, bug 19: «Ρώτα την Τίνα» wraps between words only.
  // Re-check New 2: one Text at one size, like the other quick actions.
  it('its label wraps between words, like the other quick actions', async () => {
    await render(<BookingDetailView {...props(bookerDetail(), { onAskTina: jest.fn() })} />);
    const ask = screen.getByTestId('booking-detail-ask-tina-label-text', { includeHiddenElements: true });
    expect(ask).toHaveTextContent('Ask Tina');
    expect(ask.props.numberOfLines).toBeUndefined();
    expect(ask.props.adjustsFontSizeToFit).toBeFalsy();
  });

  // Re-check 15 December, New 2: at 200% «Κοινοποίηση» was tiny next to a
  // full-size «Κλήση», and «Προσθήκη στο ημερολόγιο» mixed three sizes. The
  // row's labels share one size: the largest at which every word fits.
  it('every quick action label in the row is drawn at one size', async () => {
    await i18n.changeLanguage('el');
    try {
      await render(<BookingDetailView {...props({ ...bookerDetail(), venueCallUrl: 'tel:+35725123456' }, { onAskTina: jest.fn(), onCallVenue: jest.fn() })} />);
      const labels = screen.getAllByTestId(/^booking-detail-(share|calendar|directions|call|ask-tina)-label$/, { includeHiddenElements: true });
      expect(labels).toHaveLength(5);
      for (const label of labels) {
        await fireEvent(label, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 80, height: 40 } } });
      }
      // «Κοινοποίηση» needs the most room: about half of its full size.
      const share = screen.getByTestId('booking-detail-share-label-measure', { includeHiddenElements: true });
      await fireEvent(share, 'textLayout', { nativeEvent: { lines: [{ width: 160 }] } });
      const sizes = labels.map((label) => {
        const text = within(label).getByTestId(/-text$/, { includeHiddenElements: true });
        return StyleSheet.flatten(text.props.style).fontSize as number;
      });
      const full = StyleSheet.flatten(share.props.style).fontSize as number;
      expect(new Set(sizes)).toEqual(new Set([full * fitScale(80, 160)]));
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});
