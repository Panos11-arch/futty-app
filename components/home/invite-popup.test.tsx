// I1: one pop-up for every invite (decisions 1-10). The shared Sheet is a
// stand-in here that records when it shows and hides, so a test can see that
// one sheet steps through the invites and only closes after the last.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AppState } from 'react-native';

import { InvitePopup } from '@/components/home/invite-popup';
import { withTheme } from '@/components/ui/test-utils';
import { dateKeyToDate, dayLabel } from '@/lib/days';
import type { InviteGame, InvitePerson, WaitingInvite } from '@/lib/invites';

const mockPeek = jest.fn();
const mockClear = jest.fn();
const mockPreview = jest.fn();
const mockAcceptLink = jest.fn();
const mockWaiting = jest.fn();
const mockAnswer = jest.fn();
/** Every visible value the sheet was rendered with, in order. */
const mockSheetVisible: boolean[] = [];

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
let mockBlur: (() => void) | undefined;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    useFocusEffect: (effect: () => (() => void) | void) =>
      useEffect(() => {
        const cleanup = effect();
        if (cleanup) mockBlur = cleanup;
        return cleanup ?? undefined;
      }, [effect]),
  };
});
jest.mock('@/components/ui', () => {
  const actual = jest.requireActual<typeof import('@/components/ui')>('@/components/ui');
  const { Pressable, Text, View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    ...actual,
    Sheet: (p: { visible: boolean; title: string; onClose: () => void; onDismissed?: () => void; children?: unknown }) => {
      mockSheetVisible.push(p.visible);
      return (
        <View>
          {p.visible ? (
            <View testID="sheet">
              <Text accessibilityRole="header">{p.title}</Text>
              <Pressable testID="sheet-close" accessibilityLabel="Close" onPress={p.onClose} />
              {p.children as never}
            </View>
          ) : null}
          <Pressable testID="stub-dismissed" onPress={() => p.onDismissed?.()} />
        </View>
      );
    },
  };
});
jest.mock('@/lib/invite-links', () => ({
  ...jest.requireActual('@/lib/invite-links'),
  peekPendingInviteCode: (...a: unknown[]) => mockPeek(...a),
  clearPendingInviteCode: (...a: unknown[]) => mockClear(...a),
  previewInviteLink: (...a: unknown[]) => mockPreview(...a),
  acceptInviteLink: (...a: unknown[]) => mockAcceptLink(...a),
}));
jest.mock('@/lib/invites', () => ({
  ...jest.requireActual('@/lib/invites'),
  myWaitingInvites: (...a: unknown[]) => mockWaiting(...a),
  answerInvite: (...a: unknown[]) => mockAnswer(...a),
}));

const CODE = 'Ab3dE6gH9k';
const panos: InvitePerson = { id: 'p-panos', firstName: 'Panos', username: 'panos' };
const giorgos: InvitePerson = { id: 'p-giorgos', firstName: 'Giorgos', username: 'giorgos' };
const nobody: InvitePerson = { id: null, firstName: null, username: null };
const game = (over: Partial<InviteGame> = {}): InviteGame => ({
  bookingId: 'b1',
  day: '2026-12-11',
  startTime: '20:00',
  venueName: 'E2E Arena',
  format: '5-a-side',
  shareCents: 645,
  cashOk: false,
  ...over,
});
const gameInvite = (id: string, over: Partial<InviteGame> = {}, from = panos): WaitingInvite => ({
  inviteId: id,
  kind: 'booking',
  from,
  game: game({ bookingId: `b-${id}`, ...over }),
});
const teamInvite = (id: string, name: string, from = giorgos): WaitingInvite => ({
  inviteId: id,
  kind: 'team',
  from,
  team: { id: `t-${id}`, name },
});

let appStateHandler: ((s: string) => void) | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  mockSheetVisible.length = 0;
  mockBlur = undefined;
  mockPeek.mockResolvedValue(null);
  mockClear.mockResolvedValue(undefined);
  mockWaiting.mockResolvedValue([]);
  mockAnswer.mockResolvedValue({ error: null });
  mockAcceptLink.mockResolvedValue({ kind: 'friend' });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    appStateHandler = handler as (s: string) => void;
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});

async function show(settings = {}) {
  await render(withTheme(<InvitePopup />, settings));
  await act(async () => undefined);
}

async function showHeld(held: boolean) {
  const view = await render(withTheme(<InvitePopup held={held} />));
  await act(async () => undefined);
  return view;
}

/** Everything on screen, as text. */
function words() {
  return JSON.stringify(screen.toJSON());
}

/** The heading, the line and the pills are never limited to a number of lines. */
function expectWhole() {
  const texts = [
    // The heading is the sheet's title.
    screen.getByRole('header'),
    ...(screen.queryByTestId('invite-popup-line') ? [screen.getByTestId('invite-popup-line')] : []),
    ...(screen.queryByTestId('invite-popup-pills') ? within(screen.getByTestId('invite-popup-pills')).queryAllByText(/.+/) : []),
  ];
  for (const t of texts) expect(t.props.numberOfLines).toBeUndefined();
}

describe('Invite pop-up', () => {
  it('nothing waiting: nothing shown', async () => {
    await show();
    expect(mockWaiting).toHaveBeenCalledTimes(1);
    expect(mockPreview).not.toHaveBeenCalled();
    expect(screen.queryByTestId('invite-popup')).toBeNull();
    expect(mockSheetVisible.every((v) => !v)).toBe(true);
  });

  it('held by another pop-up: waits, then opens once released', async () => {
    mockWaiting.mockResolvedValue([teamInvite('t1', 'Latsia FC')]);
    const view = await showHeld(true);
    expect(mockWaiting).toHaveBeenCalled();
    expect(screen.queryByTestId('invite-popup')).toBeNull();
    await view.rerender(withTheme(<InvitePopup held={false} />));
    expect(screen.getByText('Join Latsia FC?')).toBeTruthy();
  });

  it('while it loads: nothing shown', async () => {
    mockWaiting.mockReturnValue(new Promise(() => undefined));
    await show();
    expect(screen.queryByTestId('invite-popup')).toBeNull();
  });

  it('a failed load shows nothing (no error over Home)', async () => {
    mockWaiting.mockResolvedValue({ error: 'network' });
    await show();
    expect(screen.queryByTestId('invite-popup')).toBeNull();
  });

  it('one game invite: its heading, pills and share, no counter', async () => {
    mockWaiting.mockResolvedValue([gameInvite('i1')]);
    await show();
    expect(screen.getByText('Join Panos’s game?')).toBeTruthy();
    const pills = within(screen.getByTestId('invite-popup-pills'));
    expect(pills.getByText(dayLabel(dateKeyToDate('2026-12-11')))).toBeTruthy();
    expect(pills.getByText('20:00')).toBeTruthy();
    expect(pills.getByText('E2E Arena')).toBeTruthy();
    expect(pills.getByText('5-a-side')).toBeTruthy();
    expect(screen.getByText('Your share is €6.45.')).toBeTruthy();
    expect(screen.queryByTestId('invite-popup-counter')).toBeNull();
    expect(screen.getByTestId('invite-popup-accept')).toBeTruthy();
    expect(screen.queryByTestId('invite-popup-cash')).toBeNull();
  });

  it('nothing to pay: no share line', async () => {
    mockWaiting.mockResolvedValue([gameInvite('i1', { shareCents: 0 })]);
    await show();
    expect(screen.getByText('Join Panos’s game?')).toBeTruthy();
    expect(screen.queryByTestId('invite-popup-line')).toBeNull();
  });

  it('a sender nobody may see is not named', async () => {
    mockWaiting.mockResolvedValue([gameInvite('i1', {}, nobody), teamInvite('i2', 'Latsia FC', nobody)]);
    await show();
    expect(screen.getByText('Join the game?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('invite-popup-decline'));
    expect(screen.getByText('Join Latsia FC?')).toBeTruthy();
    expect(screen.queryByTestId('invite-popup-line')).toBeNull();
  });

  it('the kept link, then games, then teams, one sheet: "Invite n of 3", closing after the last', async () => {
    mockPeek.mockResolvedValue(CODE);
    mockPreview.mockResolvedValue({ kind: 'friend', owner: panos });
    mockWaiting.mockResolvedValue([gameInvite('g1'), teamInvite('t1', 'Latsia FC')]);
    await show();
    expect(screen.getByTestId('invite-popup-counter')).toHaveTextContent('Invite 1 of 3');
    expect(screen.getByText('Add Panos?')).toBeTruthy();
    expect(screen.getByText('Panos invited you to Futty with their link.')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('invite-popup-accept'));
    expect(mockAcceptLink).toHaveBeenCalledWith(CODE, undefined);
    expect(mockClear).toHaveBeenCalled();
    expect(screen.getByTestId('invite-popup-counter')).toHaveTextContent('Invite 2 of 3');
    expect(screen.getByText('Join Panos’s game?')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('invite-popup-decline'));
    expect(mockAnswer).toHaveBeenLastCalledWith('g1', 'decline', undefined);
    expect(screen.getByTestId('invite-popup-counter')).toHaveTextContent('Invite 3 of 3');
    expect(screen.getByText('Join Latsia FC?')).toBeTruthy();
    expect(screen.getByText('Giorgos invited you to their team.')).toBeTruthy();

    // One sheet the whole way: it never hid between invites.
    const firstShown = mockSheetVisible.indexOf(true);
    expect(mockSheetVisible.slice(firstShown).every((v) => v)).toBe(true);

    await fireEvent.press(screen.getByTestId('invite-popup-accept'));
    expect(mockAnswer).toHaveBeenLastCalledWith('t1', 'accept', undefined);
    expect(screen.queryByTestId('invite-popup')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('declining a link drops it and sends nothing', async () => {
    mockPeek.mockResolvedValue(CODE);
    mockPreview.mockResolvedValue({ kind: 'friend', owner: panos });
    await show();
    await fireEvent.press(screen.getByTestId('invite-popup-decline'));
    expect(mockClear).toHaveBeenCalled();
    expect(mockAcceptLink).not.toHaveBeenCalled();
    expect(mockAnswer).not.toHaveBeenCalled();
    expect(screen.queryByTestId('invite-popup')).toBeNull();
  });

  it('a game link comes first and its game isn’t shown twice', async () => {
    mockPeek.mockResolvedValue(CODE);
    mockPreview.mockResolvedValue({ kind: 'game', owner: panos, game: game({ bookingId: 'b-g1' }) });
    mockWaiting.mockResolvedValue([gameInvite('g1'), teamInvite('t1', 'Latsia FC')]);
    await show();
    expect(screen.getByTestId('invite-popup-counter')).toHaveTextContent('Invite 1 of 2');
  });

  it('a kept link that no longer works says so once, then goes', async () => {
    mockPeek.mockResolvedValue(CODE);
    mockPreview.mockResolvedValue({ refusal: 'link_not_found' });
    await show();
    expect(screen.getByText('This link no longer works. Ask for a new one.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('invite-popup-done'));
    expect(mockClear).toHaveBeenCalled();
    expect(screen.queryByTestId('invite-popup')).toBeNull();
  });

  it('a kept link that fails to load stays kept, and the invites still show', async () => {
    mockPeek.mockResolvedValue(CODE);
    mockPreview.mockResolvedValue({ error: 'network' });
    mockWaiting.mockResolvedValue([teamInvite('t1', 'Latsia FC')]);
    await show();
    expect(screen.getByText('Join Latsia FC?')).toBeTruthy();
    expect(mockClear).not.toHaveBeenCalled();
  });

  it('Accept on a game closes the sheet first, then opens its payment', async () => {
    mockWaiting.mockResolvedValue([gameInvite('g1'), teamInvite('t1', 'Latsia FC')]);
    await show();
    await fireEvent.press(screen.getByTestId('invite-popup-accept'));
    expect(mockAnswer).toHaveBeenCalledWith('g1', 'accept', undefined);
    expect(screen.queryByTestId('invite-popup')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('stub-dismissed'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking-payment', params: { bookingId: 'b-g1' } });
  });

  it('a game link: Accept opens the payment of the booking the server gives', async () => {
    mockPeek.mockResolvedValue(CODE);
    mockPreview.mockResolvedValue({ kind: 'game', owner: panos, game: game({ bookingId: 'b9' }) });
    mockAcceptLink.mockResolvedValue({ kind: 'game', bookingId: 'b9' });
    await show();
    await fireEvent.press(screen.getByTestId('invite-popup-accept'));
    expect(mockClear).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('stub-dismissed'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking-payment', params: { bookingId: 'b9' } });
  });

  // E1 decision 7: an EFEK team's link and invites.
  it('an EFEK team link: "Join [team]?", the one-team line; Accept opens the team', async () => {
    mockPeek.mockResolvedValue(CODE);
    mockPreview.mockResolvedValue({
      kind: 'team',
      owner: panos,
      team: { id: 'team-9', name: 'Soton FC', tournamentName: 'EFEK tournament' },
    });
    mockWaiting.mockResolvedValue([
      { inviteId: 'i9', kind: 'team', from: panos, team: { id: 'team-9', name: 'Soton FC', tournamentName: 'EFEK tournament' } },
    ]);
    mockAcceptLink.mockResolvedValue({ kind: 'team', teamId: 'team-9' });
    await show();
    // The link's own invite isn't shown twice.
    expect(screen.queryByTestId('invite-popup-counter')).toBeNull();
    expect(screen.getByText('Join Soton FC?')).toBeTruthy();
    expect(screen.getByText('Panos invited you to their team in the EFEK tournament. You can be in only one EFEK team.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('invite-popup-accept'));
    expect(mockAcceptLink).toHaveBeenCalledWith(CODE, undefined);
    expect(router.push).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('stub-dismissed'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/efek/[teamId]', params: { teamId: 'team-9' } });
  });

  it('an EFEK invite from a captain nobody may see still says the one-team rule', async () => {
    mockWaiting.mockResolvedValue([
      { inviteId: 'i9', kind: 'team', from: nobody, team: { id: 'team-9', name: 'Soton FC', tournamentName: 'EFEK tournament' } },
    ]);
    await show();
    expect(screen.getByText('You can be in only one EFEK team.')).toBeTruthy();
  });

  it('a full EFEK team link says so in one line', async () => {
    mockPeek.mockResolvedValue(CODE);
    mockPreview.mockResolvedValue({ refusal: 'team_full' });
    await show();
    expect(screen.getByText('This team is full.')).toBeTruthy();
  });

  it('a normal team invite keeps its line', async () => {
    mockWaiting.mockResolvedValue([teamInvite('t1', 'Latsia FC')]);
    await show();
    expect(screen.getByText('Giorgos invited you to their team.')).toBeTruthy();
  });

  it.each([
    ['card', 'invite-popup-card-pay'],
    ['cash', 'invite-popup-cash'],
  ])('where cash is allowed: Pay by card or Pay in cash (%s)', async (method, testID) => {
    mockWaiting.mockResolvedValue([gameInvite('g1', { cashOk: true })]);
    await show();
    expect(screen.queryByTestId('invite-popup-accept')).toBeNull();
    expect(screen.getByText('Pay by card')).toBeTruthy();
    expect(screen.getByText('Pay in cash')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(testID));
    expect(mockAnswer).toHaveBeenCalledWith('g1', 'accept', method);
  });

  it('a game link with cash passes the method to accept_invite_link', async () => {
    mockPeek.mockResolvedValue(CODE);
    mockPreview.mockResolvedValue({ kind: 'game', owner: panos, game: game({ cashOk: true }) });
    mockAcceptLink.mockResolvedValue({ kind: 'game', bookingId: 'b1' });
    await show();
    await fireEvent.press(screen.getByTestId('invite-popup-cash'));
    expect(mockAcceptLink).toHaveBeenCalledWith(CODE, 'cash');
  });

  it('an error shows inside the sheet with Try again, which answers again', async () => {
    mockWaiting.mockResolvedValue([teamInvite('t1', 'Latsia FC')]);
    mockAnswer.mockResolvedValueOnce({ error: 'No places left on the team (pending invites count too).' });
    await show();
    await fireEvent.press(screen.getByTestId('invite-popup-accept'));
    expect(screen.getByText('No places left on the team (pending invites count too).')).toBeTruthy();
    expect(screen.getByTestId('invite-popup')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('invite-popup-retry'));
    expect(mockAnswer).toHaveBeenCalledTimes(2);
    expect(mockAnswer).toHaveBeenLastCalledWith('t1', 'accept', undefined);
    expect(screen.queryByTestId('invite-popup')).toBeNull();
  });

  it('a link refused on Accept: redeem’s line, never the server’s words', async () => {
    mockPeek.mockResolvedValue(CODE);
    mockPreview.mockResolvedValue({ kind: 'friend', owner: panos });
    mockAcceptLink.mockResolvedValue({ error: 'blocked' });
    await show();
    await fireEvent.press(screen.getByTestId('invite-popup-accept'));
    expect(screen.getByText('You can’t add this player.')).toBeTruthy();
    expect(mockClear).not.toHaveBeenCalled();
  });

  it('Close hides it until the app comes back to the front; the link stays kept', async () => {
    mockPeek.mockResolvedValue(CODE);
    mockPreview.mockResolvedValue({ kind: 'friend', owner: panos });
    await show();
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(screen.queryByTestId('invite-popup')).toBeNull();
    expect(mockClear).not.toHaveBeenCalled();

    // The app comes back to the front: shown again.
    await act(async () => appStateHandler?.('active'));
    await waitFor(() => expect(screen.getByText('Add Panos?')).toBeTruthy());
  });

  it('each time the app comes back to the front it loads again', async () => {
    await show();
    expect(mockWaiting).toHaveBeenCalledTimes(1);
    mockWaiting.mockResolvedValue([teamInvite('t1', 'Latsia FC')]);
    await act(async () => appStateHandler?.('background'));
    expect(mockWaiting).toHaveBeenCalledTimes(1);
    await act(async () => appStateHandler?.('active'));
    await waitFor(() => expect(screen.getByText('Join Latsia FC?')).toBeTruthy());
  });

  it('not while Home is behind another screen (the sign-up steps, the starting-level questions)', async () => {
    mockWaiting.mockResolvedValue([teamInvite('t1', 'Latsia FC')]);
    await show();
    expect(screen.getByTestId('invite-popup')).toBeTruthy();
    await act(async () => mockBlur?.());
    expect(screen.queryByTestId('invite-popup')).toBeNull();
  });

  it.each([
    ['100%, light', { textScale: 1, appearance: 'light' }],
    ['200%, dark', { textScale: 2, appearance: 'dark' }],
  ])('%s: every word whole, never cut with "…"', async (_label, settings) => {
    const long = 'Athletic Club of Strovolos and Latsia United';
    mockWaiting.mockResolvedValue([
      gameInvite('g1', { venueName: 'The Very Long Named Five A Side Arena of Nicosia', cashOk: true }),
      teamInvite('t1', long),
    ]);
    await show(settings);
    expect(words()).not.toContain('…');
    expectWhole();
    expect(screen.getByText('The Very Long Named Five A Side Arena of Nicosia')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('invite-popup-decline'));
    expect(screen.getByText(`Join ${long}?`)).toBeTruthy();
    expectWhole();
  });
});
