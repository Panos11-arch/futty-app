import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Keyboard, ScrollView, StyleSheet } from 'react-native';

import { AfterPayView, afterPayAmount, type AfterPayViewProps } from '@/components/booking/after-pay-view';
import { lightPalette } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import { BOX_TOP_GAP } from '@/components/booking/suggestion-scroll';
import type { BookingDetailData } from '@/lib/booking-detail';
import { bookerDetail } from '@/lib/booking-detail.fixtures';
import { v2Fixture } from '@/lib/booking-opposition.fixtures';
import { primeRules } from '@/lib/rules.fixtures';

const mockRpc = jest.fn(async (..._a: unknown[]) => ({ data: null as unknown, error: { message: 'none' } as { message: string } | null }));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
const mockSearchPlayers = jest.fn(async () => ({ data: [] as unknown[], error: null }));
jest.mock('@/lib/community', () => ({ searchPlayers: (...a: unknown[]) => mockSearchPlayers(...(a as [])) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

beforeEach(() => primeRules());

const sideA = v2Fixture().sides[0];
const openHalf = v2Fixture({ sides: [sideA], opposition: { found: false, open: true, invited: 0 } });

function props(detail: BookingDetailData, overrides: Partial<AfterPayViewProps> = {}): AfterPayViewProps {
  return {
    state: { status: 'ready', data: detail },
    onRetry: jest.fn(),
    onInviteFriend: jest.fn(async () => null),
    onShare: jest.fn(),
    onSearchTeams: jest.fn(async () => [
      { id: 't1', name: 'Apollon', city: 'Limassol' },
      { id: 't2', name: 'Apoel', city: null },
    ]),
    onInviteOpposition: jest.fn(async () => null),
    onPublishOpposition: jest.fn(async () => null),
    onPublishGame: jest.fn(async () => null),
    onDone: jest.fn(),
    ...overrides,
  };
}

describe('AfterPayView: At the venue (S5A)', () => {
  const card = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    name: `Item ${id}`,
    photoUrl: null,
    price: '€3.50',
    was: null,
    afterGame: false,
    ...over,
  });

  it('up to 3 food and drink cards and the amenity icons', async () => {
    const atVenue = {
      amenities: ['restaurant' as const, 'parking' as const],
      food: [card('a'), card('b', { afterGame: true, price: '€3.00', was: '€4.00' }), card('c')],
      hasAfterGameOffers: true,
    };
    await render(<AfterPayView {...props(bookerDetail(), { atVenue })} />);
    const section = within(screen.getByTestId('after-pay-at-venue'));
    expect(section.getByText('At the venue')).toBeTruthy();
    expect(section.getByTestId('after-pay-food-a')).toBeTruthy();
    expect(within(section.getByTestId('after-pay-food-b')).getByText('After game')).toBeTruthy();
    expect(section.getByTestId('after-pay-amenities').props.accessibilityLabel).toBe('Restaurant, Parking');
  });

  it('only what the venue entered: amenities alone, or nothing at all', async () => {
    await render(<AfterPayView {...props(bookerDetail(), { atVenue: { amenities: ['shop'], food: [], hasAfterGameOffers: false } })} />);
    expect(screen.queryByTestId('after-pay-food')).toBeNull();
    expect(screen.getByTestId('after-pay-amenities')).toBeTruthy();
    await render(<AfterPayView {...props(bookerDetail(), { atVenue: { amenities: [], food: [], hasAfterGameOffers: false } })} />);
    expect(screen.queryByTestId('after-pay-at-venue')).toBeNull();
    await render(<AfterPayView {...props(bookerDetail(), { atVenue: null })} />);
    expect(screen.queryByText('At the venue')).toBeNull();
  });
});

describe('AfterPayView (B3: the screen after paying)', () => {
  it('shows the pitch name, the day and time and the venue; "Go to booking" opens it', async () => {
    const p = props(bookerDetail({ v2: openHalf }));
    await render(<AfterPayView {...p} />);
    expect(screen.getByText('Pitch 2')).toBeTruthy();
    expect(screen.getByText('Mon 16 Nov · 19:00–20:00')).toBeTruthy();
    expect(screen.getByText('Nuevo Campo')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('after-pay-done'));
    expect(p.onDone).toHaveBeenCalled();
  });

  // Retest 14 December: right after paying by card the screen said «Paid
  // €64.50», then «€64.50 held». Only the server's state shows: while the
  // share is still pending (the webhook on its way), a short "Confirming"
  // pill in place of the status and the amount.
  it('while the payment is confirming: no Paid and no amount, then the server\'s held state', async () => {
    const pending = bookerDetail({ v2: openHalf });
    pending.booking = { ...pending.booking, status: 'pending_payment' };
    pending.me = { ...pending.me!, status: 'pending', amount_cents: 6450 };
    const view = await render(<AfterPayView {...props(pending)} />);
    expect(screen.getByTestId('after-pay-confirming')).toHaveTextContent('Confirming your payment…');
    expect(screen.queryByTestId('after-pay-status')).toBeNull();
    expect(screen.queryByTestId('after-pay-amount')).toBeNull();
    expect(screen.queryByText(/Paid/)).toBeNull();
    expect(screen.queryByText(/€64\.50/)).toBeNull();

    const confirmed = bookerDetail({ v2: openHalf });
    confirmed.booking = { ...confirmed.booking, status: 'confirmed' };
    confirmed.me = { ...confirmed.me!, status: 'authorized', amount_cents: 6450 };
    await view.rerender(<AfterPayView {...props(confirmed)} />);
    expect(screen.queryByTestId('after-pay-confirming')).toBeNull();
    expect(within(screen.getByTestId('after-pay-status')).getByText('Confirmed')).toBeTruthy();
    expect(screen.getByTestId('after-pay-amount')).toHaveTextContent('€64.50 held');
    expect(screen.queryByText(/Paid/)).toBeNull();
  });

  // The held case: the card is only held (its free hour), so it says held
  // from the first frame, even before the booking is confirmed.
  it('held: Held and «€64.50 held», never Paid', async () => {
    const detail = bookerDetail({ v2: openHalf });
    detail.booking = { ...detail.booking, status: 'pending_payment' };
    await render(<AfterPayView {...props({ ...detail, me: { ...detail.me!, status: 'authorized', amount_cents: 6450 } })} />);
    expect(within(screen.getByTestId('after-pay-status')).getByText('Held')).toBeTruthy();
    expect(screen.getByTestId('after-pay-amount')).toHaveTextContent('€64.50 held');
    expect(screen.queryByText(/Paid/)).toBeNull();
    expect(screen.queryByTestId('after-pay-confirming')).toBeNull();
  });

  // The taken case: the server says paid.
  it('taken: Paid and «€64.50 paid», Confirmed once the booking is', async () => {
    const detail = bookerDetail({ v2: openHalf });
    detail.booking = { ...detail.booking, status: 'pending_payment' };
    const me = { ...detail.me!, status: 'paid', amount_cents: 6450 };
    const view = await render(<AfterPayView {...props({ ...detail, me })} />);
    expect(within(screen.getByTestId('after-pay-status')).getByText('Paid')).toBeTruthy();
    expect(screen.getByTestId('after-pay-amount')).toHaveTextContent('€64.50 paid');
    await view.rerender(<AfterPayView {...props({ ...detail, booking: { ...detail.booking, status: 'confirmed' }, me })} />);
    expect(within(screen.getByTestId('after-pay-status')).getByText('Confirmed')).toBeTruthy();
    expect(screen.getByTestId('after-pay-amount')).toHaveTextContent('€64.50 paid');
  });

  // Bug hunt 1a, bug 28: the status sits on the card colour, so
  // «Επιβεβαιώθηκε» isn't dark green on black.
  it('the amount from the server\'s state, and the status on the card colour', async () => {
    const detail = bookerDetail({ v2: openHalf });
    await render(<AfterPayView {...props({ ...detail, me: { ...detail.me!, status: 'authorized', amount_cents: 6450 } })} />);
    const status = screen.getByTestId('after-pay-status');
    expect(StyleSheet.flatten(status.props.style).backgroundColor).toBe(lightPalette.surface);
    expect(afterPayAmount({ ...detail.me!, status: 'authorized', amount_cents: 6450 })).toBe('€64.50 held');
    expect(afterPayAmount({ ...detail.me!, status: 'paid', amount_cents: 6450 })).toBe('€64.50 paid');
    expect(afterPayAmount({ ...detail.me!, status: 'pending', amount_cents: 6450 })).toBeNull();
    expect(afterPayAmount({ ...detail.me!, status: 'covered', amount_cents: 0 })).toBeNull();
    expect(afterPayAmount(null)).toBeNull();
  });

  it('in Greek: «Πληρώθηκαν 64,50 €», and the short username placeholder of the booking page', async () => {
    await i18n.changeLanguage('el');
    try {
      const detail = bookerDetail({ v2: openHalf });
      expect(afterPayAmount({ ...detail.me!, status: 'paid', amount_cents: 6450 })).toMatch(/^Πληρώθηκαν 64,50\s€$/);
      await render(<AfterPayView {...props(detail)} />);
      // Bug 24: «Πρόσκληση με όνομα χρήσ» was cut; the booking page's words fit.
      expect(screen.getByPlaceholderText('Γράψε όνομα χρήστη')).toBeTruthy();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('Invite friends: by username, and the share menu', async () => {
    const p = props(bookerDetail({ v2: v2Fixture({ kind: 'whole', sides: [], opposition: null }) }));
    await render(<AfterPayView {...p} />);
    const friends = within(screen.getByTestId('after-pay-invite-friends'));
    await fireEvent.changeText(friends.getByLabelText('Username'), 'nikos');
    await fireEvent.press(screen.getByTestId('after-pay-invite'));
    expect(p.onInviteFriend).toHaveBeenCalledWith('nikos');
    await waitFor(() => expect(screen.getByText("Invite sent to nikos.")).toBeTruthy());
    await fireEvent.press(screen.getByTestId('after-pay-share'));
    expect(p.onShare).toHaveBeenCalled();
  });

  it('a whole pitch has no "Invite opposition"', async () => {
    await render(<AfterPayView {...props(bookerDetail({ v2: v2Fixture({ kind: 'whole', sides: [], opposition: null }) }))} />);
    expect(screen.queryByTestId('after-pay-opposition')).toBeNull();
  });

  it('a half pitch: invite players and teams as the opposition', async () => {
    const p = props(bookerDetail({ v2: openHalf }));
    await render(<AfterPayView {...p} />);
    const opposition = within(screen.getByTestId('after-pay-opposition'));
    await fireEvent.changeText(opposition.getByLabelText("Player's username"), 'nikos');
    await fireEvent.press(screen.getByTestId('after-pay-add-player'));
    expect(screen.getByTestId('after-pay-player-nikos')).toBeTruthy();
    await fireEvent.changeText(opposition.getByLabelText('Search teams'), 'apo');
    // R1: suggestions while typing, after a short pause.
    await waitFor(() => expect(p.onSearchTeams).toHaveBeenCalledWith('apo'));
    await fireEvent.press(await screen.findByTestId('after-pay-team-t1'));
    await fireEvent.press(screen.getByTestId('after-pay-send-opposition'));
    expect(p.onInviteOpposition).toHaveBeenCalledWith({ usernames: ['nikos'], teamIds: ['t1'], sideATeamId: null });
    await waitFor(() => expect(screen.getByText('Invites sent: the first captain to accept plays you.')).toBeTruthy());
  });

  it("keyboard: Username, Player's username and Search teams: Search closes it; a team tapped with it up is added", async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    try {
      const p = props(bookerDetail({ v2: openHalf }));
      await render(<AfterPayView {...p} />);
      const page = screen.getByTestId('after-pay-page');
      expect(page.props.keyboardShouldPersistTaps).toBe('handled');
      expect(page.props.keyboardDismissMode).toBe('on-drag');
      expect(page.props.automaticallyAdjustKeyboardInsets).toBe(true);
      const opposition = within(screen.getByTestId('after-pay-opposition'));
      for (const field of [
        within(screen.getByTestId('after-pay-invite-friends')).getByLabelText('Username'),
        opposition.getByLabelText("Player's username"),
        opposition.getByLabelText('Search teams'),
      ]) {
        expect(field.props.returnKeyType).toBe('search');
        dismiss.mockClear();
        await fireEvent(field, 'submitEditing');
        expect(dismiss).toHaveBeenCalled();
      }
      await fireEvent.changeText(opposition.getByLabelText('Search teams'), 'apo');
      await fireEvent.press(await screen.findByTestId('after-pay-team-t1'));
      expect(screen.getByText('Added')).toBeTruthy();
    } finally {
      dismiss.mockRestore();
    }
  });

  // S20A, Play as (Panos, 28 November): the team he plays as, when he
  // invites a team; from my_play_as_teams, with its default prefilled.
  const playAs = [
    { team_id: 'a1', name: 'Kamares FC', is_default: false },
    { team_id: 'a2', name: 'Larnaca Lions', is_default: true },
  ];

  async function pickTeam(p: AfterPayViewProps, id = 't1') {
    await render(<AfterPayView {...p} />);
    await fireEvent.changeText(within(screen.getByTestId('after-pay-opposition')).getByLabelText('Search teams'), 'apo');
    await fireEvent.press(await screen.findByTestId(`after-pay-team-${id}`));
  }

  it('Play as: shown once a team is picked, prefilled, and sent with the invite', async () => {
    const p = props(bookerDetail({ v2: openHalf }), { playAsTeams: playAs });
    await render(<AfterPayView {...p} />);
    expect(screen.queryByTestId('after-pay-play-as')).toBeNull();
    await fireEvent.changeText(within(screen.getByTestId('after-pay-opposition')).getByLabelText('Search teams'), 'apo');
    await fireEvent.press(await screen.findByTestId('after-pay-team-t1'));
    const picker = within(screen.getByTestId('after-pay-play-as'));
    expect(picker.getByText('Play as')).toBeTruthy();
    expect(screen.getByTestId('after-pay-play-as-a2').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByTestId('after-pay-play-as-a1').props.accessibilityState?.selected).toBe(false);
    await fireEvent.press(screen.getByTestId('after-pay-send-opposition'));
    expect(p.onInviteOpposition).toHaveBeenCalledWith({ usernames: [], teamIds: ['t1'], sideATeamId: 'a2' });
  });

  it('Play as: another team, or No team', async () => {
    const p = props(bookerDetail({ v2: openHalf }), { playAsTeams: playAs });
    await pickTeam(p);
    await fireEvent.press(screen.getByTestId('after-pay-play-as-a1'));
    await fireEvent.press(screen.getByTestId('after-pay-send-opposition'));
    expect(p.onInviteOpposition).toHaveBeenLastCalledWith({ usernames: [], teamIds: ['t1'], sideATeamId: 'a1' });
    await pickTeam(p);
    await fireEvent.press(screen.getByTestId('after-pay-play-as-none'));
    await fireEvent.press(screen.getByTestId('after-pay-send-opposition'));
    expect(p.onInviteOpposition).toHaveBeenLastCalledWith({ usernames: [], teamIds: ['t1'], sideATeamId: null });
  });

  it('Play as: a team being invited isn\u2019t offered', async () => {
    const p = props(bookerDetail({ v2: openHalf }), {
      playAsTeams: [{ team_id: 't1', name: 'Apollon', is_default: true }, ...playAs.slice(0, 1)],
    });
    await pickTeam(p);
    expect(screen.queryByTestId('after-pay-play-as-t1')).toBeNull();
    expect(screen.getByTestId('after-pay-play-as-none').props.accessibilityState?.selected).toBe(true);
    await fireEvent.press(screen.getByTestId('after-pay-send-opposition'));
    expect(p.onInviteOpposition).toHaveBeenCalledWith({ usernames: [], teamIds: ['t1'], sideATeamId: null });
  });

  it('Play as: no picker when he captains no team, or invites only players', async () => {
    const p = props(bookerDetail({ v2: openHalf }), { playAsTeams: [] });
    await pickTeam(p);
    expect(screen.queryByTestId('after-pay-play-as')).toBeNull();
    const players = props(bookerDetail({ v2: openHalf }), { playAsTeams: playAs });
    await render(<AfterPayView {...players} />);
    await fireEvent.changeText(within(screen.getByTestId('after-pay-opposition')).getByLabelText("Player's username"), 'nikos');
    await fireEvent.press(screen.getByTestId('after-pay-add-player'));
    expect(screen.queryByTestId('after-pay-play-as')).toBeNull();
  });

  it('nothing to send until a player or a team is picked', async () => {
    await render(<AfterPayView {...props(bookerDetail({ v2: openHalf }))} />);
    expect(screen.getByTestId('after-pay-send-opposition').props.accessibilityState?.disabled).toBe(true);
  });

  it('"Publish" makes it a public opposition post; off again unpublishes', async () => {
    const p = props(bookerDetail({ v2: openHalf }));
    await render(<AfterPayView {...p} />);
    await fireEvent(screen.getByTestId('after-pay-publish-opposition'), 'valueChange', true);
    expect(p.onPublishOpposition).toHaveBeenCalledWith(true);
  });

  it('opposition found: says so, nothing more to invite', async () => {
    await render(<AfterPayView {...props(bookerDetail({ v2: v2Fixture() }))} />);
    expect(screen.queryByTestId('after-pay-opposition')).toBeNull();
    expect(screen.getByText('Opposition found.')).toBeTruthy();
  });

  it('"Publish game": open spots in Find a game, on and off', async () => {
    const p = props(bookerDetail({ v2: openHalf }));
    await render(<AfterPayView {...p} />);
    await fireEvent(screen.getByTestId('after-pay-publish-game'), 'valueChange', true);
    expect(p.onPublishGame).toHaveBeenCalledWith(true);
  });

  // S6: a game started from Find a match ("Start a match").
  it('preselected "Publish game" starts on and publishes once; it can still go off', async () => {
    const p = props(bookerDetail({ v2: openHalf }), { preselect: 'players' });
    await render(<AfterPayView {...p} />);
    await waitFor(() => expect(p.onPublishGame).toHaveBeenCalledWith(true));
    expect(p.onPublishGame).toHaveBeenCalledTimes(1);
    expect(p.onPublishOpposition).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('after-pay-publish-game').props.value).toBe(true));
    await fireEvent(screen.getByTestId('after-pay-publish-game'), 'valueChange', false);
    expect(p.onPublishGame).toHaveBeenLastCalledWith(false);
  });

  it('preselected opposition "Publish" starts on; nothing is preselected without it', async () => {
    const p = props(bookerDetail({ v2: openHalf }), { preselect: 'opposition' });
    await render(<AfterPayView {...p} />);
    await waitFor(() => expect(p.onPublishOpposition).toHaveBeenCalledWith(true));
    expect(p.onPublishGame).not.toHaveBeenCalled();

    const plain = props(bookerDetail({ v2: openHalf }));
    await render(<AfterPayView {...plain} />);
    expect(plain.onPublishGame).not.toHaveBeenCalled();
    expect(plain.onPublishOpposition).not.toHaveBeenCalled();
  });

  it('a refused publish shows why and the switch goes back', async () => {
    const p = props(bookerDetail({ v2: openHalf }), { onPublishGame: jest.fn(async () => 'Every spot is taken.') });
    await render(<AfterPayView {...p} />);
    await fireEvent(screen.getByTestId('after-pay-publish-game'), 'valueChange', true);
    await waitFor(() => expect(screen.getByText('Every spot is taken.')).toBeTruthy());
    expect(screen.getByTestId('after-pay-publish-game').props.value).toBe(false);
  });

  it('side B’s captain invites his own players and can publish his side, but not the opposition', async () => {
    const v2 = v2Fixture({ captain_of: 'b', my_side: 'b' });
    await render(<AfterPayView {...props(bookerDetail({ is_booker: false, v2 }))} />);
    expect(screen.getByTestId('after-pay-invite-friends')).toBeTruthy();
    expect(screen.getByTestId('after-pay-publish-game')).toBeTruthy();
    expect(screen.queryByTestId('after-pay-opposition')).toBeNull();
  });
});

// S20: Book together and Team vs team (from a friend chat) preselect the
// friend and the friend's team; the player can remove them; none when the
// server no longer allows them. Nothing about money changes.
describe('AfterPayView: preselected from a friend chat (S20)', () => {
  const whole = () => bookerDetail({ v2: v2Fixture({ kind: 'whole', sides: [], opposition: null }) });
  const ben = { profile_id: 'p-ben', name: 'Ben Friend' };
  const benFc = { id: 't-ben', name: 'Ben FC', city: 'Limassol' };

  it('Book together: the friend is picked; Invite invites them by id', async () => {
    const onInviteFriendById = jest.fn(async () => null);
    const p = props(whole(), { preselectFriend: ben, onInviteFriendById });
    await render(<AfterPayView {...p} />);
    expect(screen.getByTestId('after-pay-friend-p-ben')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('after-pay-invite-friend'));
    expect(onInviteFriendById).toHaveBeenCalledWith('p-ben');
    await waitFor(() =>
      expect(screen.getByText("Invite sent to Ben Friend.")).toBeTruthy(),
    );
    expect(screen.queryByTestId('after-pay-friend-p-ben')).toBeNull();
    expect(p.onInviteFriend).not.toHaveBeenCalled();
    // Invite by username is still there.
    expect(within(screen.getByTestId('after-pay-invite-friends')).getByLabelText('Username')).toBeTruthy();
  });

  it('the friend arrives after the screen opens', async () => {
    const onInviteFriendById = jest.fn(async () => null);
    const view = await render(<AfterPayView {...props(whole(), { onInviteFriendById })} />);
    expect(screen.queryByTestId('after-pay-friend-p-ben')).toBeNull();
    await view.rerender(<AfterPayView {...props(whole(), { onInviteFriendById, preselectFriend: ben })} />);
    expect(screen.getByTestId('after-pay-friend-p-ben')).toBeTruthy();
  });

  it('the server refuses: one line, the friend stays picked', async () => {
    const onInviteFriendById = jest.fn(async () => "You can't invite this player.");
    await render(<AfterPayView {...props(whole(), { preselectFriend: ben, onInviteFriendById })} />);
    await fireEvent.press(screen.getByTestId('after-pay-invite-friend'));
    expect(await screen.findByText("You can't invite this player.")).toBeTruthy();
    expect(screen.getByTestId('after-pay-friend-p-ben')).toBeTruthy();
  });

  it('tapping the friend removes them', async () => {
    await render(<AfterPayView {...props(whole(), { preselectFriend: ben, onInviteFriendById: jest.fn() })} />);
    await fireEvent.press(screen.getByTestId('after-pay-friend-p-ben'));
    expect(screen.queryByTestId('after-pay-friend-p-ben')).toBeNull();
    expect(screen.queryByTestId('after-pay-invite-friend')).toBeNull();
  });

  it('no friend allowed (null): Invite friends as before', async () => {
    await render(<AfterPayView {...props(whole(), { preselectFriend: null, onInviteFriendById: jest.fn() })} />);
    expect(screen.queryByTestId('after-pay-invite-friend')).toBeNull();
    expect(screen.getByTestId('after-pay-invite')).toBeTruthy();
  });

  it('Team vs team: the team starts picked and goes with Send invites', async () => {
    const p = props(bookerDetail({ v2: openHalf }), { preselectTeam: benFc });
    await render(<AfterPayView {...p} />);
    expect(screen.getByTestId('after-pay-team-chip-t-ben')).toBeTruthy();
    expect(screen.getByTestId('after-pay-send-opposition').props.accessibilityState?.disabled).toBe(false);
    await fireEvent.press(screen.getByTestId('after-pay-send-opposition'));
    expect(p.onInviteOpposition).toHaveBeenCalledWith({ usernames: [], teamIds: ['t-ben'], sideATeamId: null });
  });

  it('Team vs team: the player can remove the team', async () => {
    const p = props(bookerDetail({ v2: openHalf }), { preselectTeam: benFc });
    await render(<AfterPayView {...p} />);
    await fireEvent.press(screen.getByTestId('after-pay-team-chip-t-ben'));
    expect(screen.queryByTestId('after-pay-team-chip-t-ben')).toBeNull();
    expect(screen.getByTestId('after-pay-send-opposition').props.accessibilityState?.disabled).toBe(true);
  });

  it('no team allowed (null), or a whole pitch: no preselection', async () => {
    await render(<AfterPayView {...props(bookerDetail({ v2: openHalf }), { preselectTeam: null })} />);
    expect(screen.queryByTestId('after-pay-team-chip-t-ben')).toBeNull();
    await screen.unmount();
    await render(<AfterPayView {...props(whole(), { preselectTeam: benFc })} />);
    expect(screen.queryByTestId('after-pay-opposition')).toBeNull();
  });
});

describe('AfterPayView: S20A (b) quick invites', () => {
  it('Invite all friends and Invite a team, in Invite friends', async () => {
    const inviteMany = {
      teams: [{ id: 't1', name: 'Kato United' }],
      onInviteAllFriends: jest.fn().mockResolvedValue({ count: 3, error: null }),
      onInviteTeam: jest.fn().mockResolvedValue({ count: 1, error: null }),
    };
    const whole = bookerDetail({ v2: v2Fixture({ kind: 'whole', sides: [], opposition: null }) });
    await render(<AfterPayView {...props(whole, { inviteMany })} />);
    const section = within(screen.getByTestId('after-pay-invite-friends'));
    await fireEvent.press(section.getByTestId('after-pay-invite-all-friends'));
    await waitFor(() => expect(inviteMany.onInviteAllFriends).toHaveBeenCalledTimes(1));
    await fireEvent.press(section.getByTestId('after-pay-invite-team'));
    await fireEvent.press(section.getByTestId('after-pay-invite-team-t1'));
    await waitFor(() => expect(inviteMany.onInviteTeam).toHaveBeenCalledWith('t1'));
  });

  it('left out: not shown', async () => {
    await render(<AfterPayView {...props(bookerDetail({ v2: v2Fixture({ kind: 'whole', sides: [], opposition: null }) }))} />);
    expect(screen.getByTestId('after-pay-invite-friends')).toBeTruthy();
    expect(screen.queryByTestId('after-pay-invite-all-friends')).toBeNull();
  });
});

describe('AfterPayView: R1 (Futty Redesign 2, 03 Booked)', () => {
  it('Invite friends, Invite a team and Share are circles', async () => {
    const onShare = jest.fn();
    const onInviteAllFriends = jest.fn(async () => ({ count: 2, error: null }));
    await render(
      <AfterPayView
        {...props(bookerDetail(), {
          onShare,
          inviteMany: { teams: [{ id: 't1', name: 'Lions' }], onInviteAllFriends, onInviteTeam: jest.fn() },
        })}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Invite friends' }));
    expect(onInviteAllFriends).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Invite a team' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('after-pay-share'));
    expect(onShare).toHaveBeenCalled();
  });

  it('typing one letter of a username suggests players; tapping one fills the box', async () => {
    mockSearchPlayers.mockResolvedValueOnce({
      data: [{ id: 'u1', username: 'stavros', full_name: 'Stavros Charalambous' }],
      error: null,
    });
    const p = props(bookerDetail());
    await render(<AfterPayView {...p} />);
    const field = within(screen.getByTestId('after-pay-invite-friends')).getByLabelText('Username');
    await fireEvent.changeText(field, 's');
    await fireEvent.press(await screen.findByTestId('after-pay-invite-suggestion-u1'));
    expect(field.props.value).toBe('stavros');
    await fireEvent.press(screen.getByTestId('after-pay-invite'));
    expect(p.onInviteFriend).toHaveBeenCalledWith('stavros');
  });

  it('one letter in Search teams suggests teams; nothing found is one line', async () => {
    const p = props(bookerDetail({ v2: openHalf }), { onSearchTeams: jest.fn(async () => []) });
    await render(<AfterPayView {...p} />);
    await fireEvent.changeText(within(screen.getByTestId('after-pay-opposition')).getByLabelText('Search teams'), 'q');
    await waitFor(() => expect(p.onSearchTeams).toHaveBeenCalledWith('q'));
    expect(await screen.findByText('No player or team called "q"')).toBeTruthy();
  });

  it('a picked team reads Added; tapping it again removes it', async () => {
    const p = props(bookerDetail({ v2: openHalf }));
    await render(<AfterPayView {...p} />);
    await fireEvent.changeText(within(screen.getByTestId('after-pay-opposition')).getByLabelText('Search teams'), 'a');
    await fireEvent.press(await screen.findByTestId('after-pay-team-t1'));
    expect(screen.getByTestId('after-pay-team-chip-t1')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Remove Apollon' }));
    expect(screen.queryByTestId('after-pay-team-chip-t1')).toBeNull();
  });
});

describe('AfterPayView: R5a fixes (decided by Panos)', () => {
  const now = new Date('2026-11-16T10:00:00Z');
  const stavros = { id: 'u1', username: 'stavros', full_name: 'Stavros Charalambous' };

  it('fix 1: Find me an opponent sits next to Invite opposition and opens Find opponent', async () => {
    const onFindOpponent = jest.fn();
    await render(<AfterPayView {...props(bookerDetail({ v2: openHalf }), { onFindOpponent, now })} />);
    const opposition = within(screen.getByTestId('after-pay-opposition'));
    await fireEvent.press(opposition.getByTestId('after-pay-find-opponent'));
    expect(onFindOpponent).toHaveBeenCalledTimes(1);
    expect(opposition.getByRole('button', { name: 'Find me an opponent' })).toBeTruthy();
  });

  it('fix 1: under the booking page’s condition only: live, half pitch, side A’s captain, opposition open', async () => {
    const onFindOpponent = jest.fn();
    const cases: BookingDetailData[] = [
      bookerDetail({ v2: v2Fixture({ kind: 'whole', sides: [], opposition: null }) }),
      bookerDetail({ v2: v2Fixture({ sides: [sideA], opposition: { found: true, open: false, invited: 0 } }) }),
      bookerDetail({ v2: { ...openHalf, captain_of: 'b' } }),
    ];
    const cancelled = bookerDetail({ v2: openHalf });
    cancelled.booking = { ...cancelled.booking, status: 'cancelled' };
    cases.push(cancelled);
    for (const detail of cases) {
      await render(<AfterPayView {...props(detail, { onFindOpponent, now })} />);
      expect(screen.queryByTestId('after-pay-find-opponent')).toBeNull();
    }
    // Kicked off: not live any more.
    await render(<AfterPayView {...props(bookerDetail({ v2: openHalf }), { onFindOpponent, now: new Date('2026-11-16T17:00:00Z') })} />);
    expect(screen.queryByTestId('after-pay-find-opponent')).toBeNull();
  });

  it('fix 3: typing "s" in Invite by username lists the players the booking page lists, each with Invite', async () => {
    mockSearchPlayers.mockResolvedValue({ data: [stavros], error: null });
    const p = props(bookerDetail({ v2: openHalf }), { now });
    await render(<AfterPayView {...p} />);
    await fireEvent.changeText(within(screen.getByTestId('after-pay-invite-friends')).getByLabelText('Username'), 's');
    const list = within(await screen.findByTestId('after-pay-invite-suggestions'));
    expect(await list.findByText('Stavros Charalambous')).toBeTruthy();
    expect(list.getByText('@stavros')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('after-pay-invite-suggestion-u1-invite'));
    expect(p.onInviteFriend).toHaveBeenCalledWith('stavros');
    await waitFor(() => expect(screen.getByText('Invite sent to stavros.')).toBeTruthy());
    mockSearchPlayers.mockReset();
    mockSearchPlayers.mockResolvedValue({ data: [], error: null });
  });

  it("fix 3: typing \"s\" in Player's username lists the same players; Invite adds one to the opposition", async () => {
    mockSearchPlayers.mockResolvedValue({ data: [stavros], error: null });
    const p = props(bookerDetail({ v2: openHalf }), { now });
    await render(<AfterPayView {...p} />);
    await fireEvent.changeText(within(screen.getByTestId('after-pay-opposition')).getByLabelText("Player's username"), 's');
    const list = within(await screen.findByTestId('after-pay-opposition-suggestions'));
    expect(await list.findByText('Stavros Charalambous')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('after-pay-opposition-suggestion-u1-invite'));
    expect(screen.getByTestId('after-pay-player-stavros')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('after-pay-send-opposition'));
    expect(p.onInviteOpposition).toHaveBeenCalledWith({ usernames: ['stavros'], teamIds: [], sideATeamId: null });
    mockSearchPlayers.mockReset();
    mockSearchPlayers.mockResolvedValue({ data: [], error: null });
  });

  it('fix 4: Search teams scrolls up so its results stay above the keyboard', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo');
    try {
      await render(<AfterPayView {...props(bookerDetail({ v2: openHalf }), { now })} />);
      await fireEvent(screen.getByTestId('after-pay-opposition'), 'layout', { nativeEvent: { layout: { x: 0, y: 600, width: 360, height: 400 } } });
      await fireEvent(screen.getByTestId('after-pay-team-search-wrap'), 'layout', { nativeEvent: { layout: { x: 0, y: 120, width: 320, height: 48 } } });
      scrollTo.mockClear();
      await fireEvent(within(screen.getByTestId('after-pay-opposition')).getByLabelText('Search teams'), 'focus');
      expect(scrollTo).toHaveBeenCalledWith({ y: 600 + 120 - BOX_TOP_GAP, animated: true });
      scrollTo.mockClear();
      await fireEvent.changeText(within(screen.getByTestId('after-pay-opposition')).getByLabelText('Search teams'), 'a');
      expect(scrollTo).toHaveBeenCalledWith({ y: 600 + 120 - BOX_TOP_GAP, animated: true });
    } finally {
      scrollTo.mockRestore();
    }
  });
});

describe('AfterPayView: R5a bugs B and C (Panos, 3 December)', () => {
  const now = new Date('2026-11-16T10:00:00Z');
  const stavros = { id: 'u1', username: 'stavros', full_name: 'Stavros Charalambous' };
  const layout = (y: number) => ({ nativeEvent: { layout: { x: 0, y, width: 360, height: 48 } } });

  beforeEach(() => mockSearchPlayers.mockResolvedValue({ data: [stavros], error: null }));
  afterEach(() => {
    mockSearchPlayers.mockReset();
    mockSearchPlayers.mockResolvedValue({ data: [], error: null });
  });

  /** The list is the box's next sibling: it opens right under the box. */
  function expectRightUnder(listId: string, boxId: string) {
    const list = screen.getByTestId(listId);
    const box = screen.getByTestId(boxId);
    expect(list.parent).toBe(box.parent);
    const kids = box.parent!.children;
    expect(kids.indexOf(list)).toBe(kids.indexOf(box) + 1);
  }

  it.each([
    ['Invite by username', 'after-pay-invite-friends', 'after-pay-invite-box', 'Username', 300, 140],
    ["Player's username", 'after-pay-opposition', 'after-pay-opposition-box', "Player's username", 700, 96],
  ])('B: %s scrolls to the top when focused and when typed in', async (_name, sectionId, boxId, label, sectionY, boxY) => {
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo');
    const shown: (() => void)[] = [];
    const addListener = Keyboard.addListener.bind(Keyboard);
    const listen = jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: () => void) => {
      if (event === 'keyboardDidShow') shown.push(cb);
      return addListener(event as never, cb);
    }) as never);
    try {
      await render(<AfterPayView {...props(bookerDetail({ v2: openHalf }), { now })} />);
      await fireEvent(screen.getByTestId(sectionId), 'layout', layout(sectionY));
      await fireEvent(screen.getByTestId(boxId), 'layout', layout(boxY));
      const field = within(screen.getByTestId(sectionId)).getByLabelText(label);
      scrollTo.mockClear();
      await fireEvent(field, 'focus');
      expect(scrollTo).toHaveBeenCalledWith({ y: sectionY + boxY - BOX_TOP_GAP, animated: true });
      scrollTo.mockClear();
      await fireEvent.changeText(field, 's');
      expect(scrollTo).toHaveBeenCalledWith({ y: sectionY + boxY - BOX_TOP_GAP, animated: true });
      // And again once the keyboard is up (the screen only makes room then).
      scrollTo.mockClear();
      await act(async () => shown.forEach((cb) => cb()));
      expect(scrollTo).toHaveBeenCalledWith({ y: sectionY + boxY - BOX_TOP_GAP, animated: true });
    } finally {
      scrollTo.mockRestore();
      listen.mockRestore();
    }
  });

  it('B: each list opens right under its box', async () => {
    await render(<AfterPayView {...props(bookerDetail({ v2: openHalf }), { now })} />);
    await fireEvent.changeText(within(screen.getByTestId('after-pay-invite-friends')).getByLabelText('Username'), 's');
    await screen.findByTestId('after-pay-invite-suggestions');
    expectRightUnder('after-pay-invite-suggestions', 'after-pay-invite-box');
    await fireEvent.changeText(within(screen.getByTestId('after-pay-opposition')).getByLabelText("Player's username"), 's');
    await screen.findByTestId('after-pay-opposition-suggestions');
    expectRightUnder('after-pay-opposition-suggestions', 'after-pay-opposition-box');
  });

  it('C: with a list open, dragging the screen keeps the keyboard; with none, it closes it', async () => {
    await render(<AfterPayView {...props(bookerDetail({ v2: openHalf }), { now })} />);
    const page = () => screen.getByTestId('after-pay-page');
    expect(page().props.keyboardDismissMode).toBe('on-drag');
    await fireEvent.changeText(within(screen.getByTestId('after-pay-invite-friends')).getByLabelText('Username'), 's');
    await screen.findByTestId('after-pay-invite-suggestions');
    expect(page().props.keyboardDismissMode).toBe('none');
    expect(page().props.keyboardShouldPersistTaps).toBe('handled');
    // A name picked on the first tap: the box is filled, the list closes.
    await fireEvent.press(await screen.findByTestId('after-pay-invite-suggestion-u1'));
    expect(within(screen.getByTestId('after-pay-invite-friends')).getByLabelText('Username').props.value).toBe('stavros');
    expect(screen.queryByTestId('after-pay-invite-suggestions')).toBeNull();
    expect(page().props.keyboardDismissMode).toBe('on-drag');
  });

  it("C: the names' own list scrolls inside the screen and takes the first tap", async () => {
    await render(<AfterPayView {...props(bookerDetail({ v2: openHalf }), { now })} />);
    await fireEvent.changeText(within(screen.getByTestId('after-pay-opposition')).getByLabelText("Player's username"), 's');
    await screen.findByTestId('after-pay-opposition-suggestions');
    const inner = screen.getByTestId('after-pay-opposition-suggestions-scroll');
    expect(inner.props.nestedScrollEnabled).toBe(true);
    expect(inner.props.keyboardShouldPersistTaps).toBe('handled');
    expect(screen.getByTestId('after-pay-page').props.keyboardDismissMode).toBe('none');
  });

  it('A: waiting for the confirmation keeps the opposition’s place with a skeleton (half pitch, side A only)', async () => {
    const closed = v2Fixture({ sides: [sideA], opposition: { found: false, open: false, invited: 0 } });
    const pending = bookerDetail({ v2: closed });
    pending.booking = { ...pending.booking, status: 'pending_payment' } as BookingDetailData['booking'];
    await render(<AfterPayView {...props(pending, { now, awaitingConfirmation: true })} />);
    expect(screen.getByTestId('after-pay-opposition-waiting')).toBeTruthy();
    expect(screen.queryByTestId('after-pay-opposition')).toBeNull();
    // Not waiting, or a whole pitch: no skeleton.
    await render(<AfterPayView {...props(pending, { now })} />);
    expect(screen.queryByTestId('after-pay-opposition-waiting')).toBeNull();
    const whole = bookerDetail({ v2: v2Fixture({ kind: 'whole', sides: [], opposition: null }) });
    whole.booking = { ...whole.booking, status: 'pending_payment' } as BookingDetailData['booking'];
    await render(<AfterPayView {...props(whole, { now, awaitingConfirmation: true })} />);
    expect(screen.queryByTestId('after-pay-opposition-waiting')).toBeNull();
  });
});

describe('AfterPayView: the venue’s items open its menu (spec 13, in-app orders)', () => {
  const espresso = { id: 'i1', name: 'Espresso', category: 'Coffee', description: null, price_cents: 200, photo_path: null, dietary_tags: null, is_alcohol: false, orderable: true };
  function serverMenu(reason: string | null, items: unknown[] = [espresso]) {
    mockRpc.mockImplementation(async (fn: unknown) =>
      fn === 'venue_order_menu'
        ? { data: { booking_id: 'b1', venue_id: 'v1', venue_name: 'Demo Arena', can_order_before_kickoff: reason === null, can_order_after_match: reason === null, reason, items }, error: null }
        : { data: null, error: { message: 'none' } },
    );
  }
  const atVenue = {
    amenities: [],
    food: [{ id: 'i1', name: 'Espresso', photoUrl: null, price: '€2.00', was: null, afterGame: false }],
    hasAfterGameOffers: false,
  };
  // The fixture's game is on 16 November (Cyprus).
  const gameDay = new Date('2026-11-16T08:00:00Z');

  beforeEach(() => {
    mockRpc.mockClear();
    mockPush.mockClear();
  });

  it('on the game day an item opens the menu to order from, with the booking', async () => {
    serverMenu(null);
    const detail = bookerDetail();
    await render(<AfterPayView {...props(detail, { atVenue, now: gameDay })} />);
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith('venue_order_menu', { p_booking_id: 'b1' }));
    await act(async () => {});
    await fireEvent.press(screen.getByTestId('after-pay-food-i1'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/venue/menu', params: { venueId: detail.venue.id, bookingId: 'b1' } });
  });

  it('another day an item opens it read-only, with one line on when ordering opens', async () => {
    serverMenu('no_booking_today');
    const detail = bookerDetail();
    await render(<AfterPayView {...props(detail, { atVenue, now: new Date('2026-11-14T08:00:00Z') })} />);
    expect(await screen.findByText('Ordering opens on the day of the game.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('after-pay-food-i1'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/venue/menu', params: { venueId: detail.venue.id } });
  });

  it('a cancelled booking’s items open nothing', async () => {
    serverMenu(null);
    const detail = bookerDetail();
    detail.booking.status = 'cancelled';
    await render(<AfterPayView {...props(detail, { atVenue, now: gameDay })} />);
    await act(async () => {});
    await fireEvent.press(screen.getByTestId('after-pay-food-i1'));
    expect(mockPush).not.toHaveBeenCalled();
  });
});
