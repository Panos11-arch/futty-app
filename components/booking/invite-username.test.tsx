import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Keyboard } from 'react-native';

import { InviteUsername, inviteSuggestions } from '@/components/booking/invite-username';
import { flatStyle } from '@/components/ui/test-utils';
import { controlSize, lightPalette, radius } from '@/constants/futty-theme';
import type { CommunityPlayer } from '@/lib/community';
import { clearSearchSuggestionsCache, SUGGESTION_DEBOUNCE_MS } from '@/lib/search-suggestions';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
const mockSearchPlayers = jest.fn();
const mockSearchTeams = jest.fn();
jest.mock('@/lib/community', () => ({ searchPlayers: (...a: unknown[]) => mockSearchPlayers(...a) }));
jest.mock('@/lib/booking-opposition', () => ({ searchTeams: (...a: unknown[]) => mockSearchTeams(...a) }));

const stavros: CommunityPlayer = { id: 'u-stavros', username: 'stavros', full_name: 'Stavros Charalambous' };
const savvas: CommunityPlayer = { id: 'u-savvas', username: 'savvas', full_name: 'Savvas Andreou' };
const noName: CommunityPlayer = { id: 'u-none', username: null, full_name: 'Sofia Hidden' };
const myTeam = { id: 't-mine', name: 'Strovolos United', city: 'Nicosia', kit_colour: null, is_member: true, is_followed: false };
const otherTeam = { id: 't-other', name: 'Sporting Larnaca', city: null, kit_colour: null, is_member: false, is_followed: true };

type Props = Parameters<typeof InviteUsername>[0];

function setup(over: Partial<Props> = {}): Props {
  return { value: '', onChangeText: jest.fn(), onInvite: jest.fn(), inviting: false, ...over };
}

/** A controlled box, as the booking page holds it. */
function Controlled(props: Partial<Props>) {
  const [value, setValue] = useState('');
  return <InviteUsername {...setup(props)} value={value} onChangeText={setValue} />;
}

async function typeAndWait(text = 's') {
  await fireEvent.changeText(screen.getByLabelText('Username'), text);
  await act(async () => jest.advanceTimersByTime(SUGGESTION_DEBOUNCE_MS));
}

let hideKeyboard: (() => void) | null = null;

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  clearSearchSuggestionsCache();
  mockSearchPlayers.mockResolvedValue({ data: [stavros, savvas, noName], error: null });
  mockSearchTeams.mockResolvedValue([myTeam, otherTeam]);
  hideKeyboard = null;
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: () => void) => {
    if (event === 'keyboardWillHide' || event === 'keyboardDidHide') hideKeyboard = cb;
    return { remove: jest.fn() };
  }) as never);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('inviteSuggestions', () => {
  it('players with a username only, at most five', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `u${i}`, username: `p${i}`, full_name: `P ${i}` }));
    expect(inviteSuggestions([noName, ...many]).map((p) => p.id)).toEqual(['u0', 'u1', 'u2', 'u3', 'u4']);
  });

  it('the exact username already typed is not suggested again', () => {
    expect(inviteSuggestions([stavros, savvas], 'stavros').map((p) => p.id)).toEqual(['u-savvas']);
  });
});

describe('InviteUsername', () => {
  it('a 48pt search pill: search icon and "Type a username"', async () => {
    await render(<InviteUsername {...setup()} />);
    const field = screen.getByLabelText('Username');
    expect(field.props.placeholder).toBe('Type a username');
    expect(field.props.testID).toBe('booking-detail-invite-username');
    expect(screen.getByTestId('booking-detail-invite-search-icon', { includeHiddenElements: true })).toBeTruthy();
    const style = flatStyle(screen.getByTestId('booking-detail-invite-box'));
    expect(style.borderRadius).toBe(radius.pill);
    expect(style.minHeight).toBe(controlSize.input);
  });

  it('Invite is off while empty', async () => {
    await render(<InviteUsername {...setup()} />);
    expect(screen.getByTestId('booking-detail-invite-send').props.accessibilityState.disabled).toBe(true);
  });

  it('typing "s" suggests Stavros from the first letter, after 150ms', async () => {
    await render(<Controlled />);
    await fireEvent.changeText(screen.getByLabelText('Username'), 's');
    await act(async () => jest.advanceTimersByTime(SUGGESTION_DEBOUNCE_MS - 1));
    expect(mockSearchPlayers).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTime(1));
    expect(mockSearchPlayers).toHaveBeenCalledWith('s');
    expect(screen.getByTestId('booking-detail-invite-suggestion-u-stavros')).toBeTruthy();
    expect(screen.getByText('@stavros')).toBeTruthy();
    // No username: can't be invited by username, so not suggested.
    expect(screen.queryByText('Sofia Hidden')).toBeNull();
  });

  it("players only, unless the screen passes my teams' invite", async () => {
    await render(<Controlled />);
    await typeAndWait();
    expect(mockSearchTeams).not.toHaveBeenCalled();
    expect(screen.queryByText('Teams')).toBeNull();
  });

  it('tapping a player fills the box and turns Invite green; the list closes', async () => {
    const onInvite = jest.fn();
    await render(<Controlled onInvite={onInvite} />);
    await typeAndWait();
    expect(flatStyle(screen.getByTestId('booking-detail-invite-send')).backgroundColor).not.toBe(lightPalette.green);

    await fireEvent.press(screen.getByTestId('booking-detail-invite-suggestion-u-stavros'));
    expect(screen.getByLabelText('Username').props.value).toBe('stavros');
    expect(flatStyle(screen.getByTestId('booking-detail-invite-send')).backgroundColor).toBe(lightPalette.green);
    expect(screen.queryByTestId('booking-detail-invite-suggestions')).toBeNull();

    await fireEvent.press(screen.getByTestId('booking-detail-invite-send'));
    expect(onInvite).toHaveBeenCalledWith();
  });

  it("a row's Invite pill invites that username at once", async () => {
    const onInvite = jest.fn();
    await render(<Controlled onInvite={onInvite} />);
    await typeAndWait();
    await fireEvent.press(screen.getByTestId('booking-detail-invite-suggestion-u-savvas-invite'));
    expect(onInvite).toHaveBeenCalledWith('savvas');
    expect(screen.queryByTestId('booking-detail-invite-suggestions')).toBeNull();
  });

  it('typing again after choosing makes Invite plain again', async () => {
    await render(<Controlled />);
    await typeAndWait();
    await fireEvent.press(screen.getByTestId('booking-detail-invite-suggestion-u-stavros'));
    await typeAndWait('stavrosz');
    expect(flatStyle(screen.getByTestId('booking-detail-invite-send')).backgroundColor).not.toBe(lightPalette.green);
  });

  it('my teams only, with Invite inviting the team (and its line)', async () => {
    const onInviteTeam = jest.fn(async () => ({ count: 3, error: null }));
    await render(<Controlled onInviteTeam={onInviteTeam} />);
    await typeAndWait();
    expect(mockSearchTeams).toHaveBeenCalledWith('s');
    expect(screen.getByTestId('booking-detail-invite-team-suggestion-t-mine')).toBeTruthy();
    expect(screen.queryByTestId('booking-detail-invite-team-suggestion-t-other')).toBeNull();
    await fireEvent.press(screen.getByTestId('booking-detail-invite-team-suggestion-t-mine-invite'));
    expect(onInviteTeam).toHaveBeenCalledWith('t-mine');
    expect(screen.getByTestId('booking-detail-invite-team-line')).toHaveTextContent('Invited 3 from Strovolos United.');
  });

  it("a team invite's error is its own line", async () => {
    const onInviteTeam = jest.fn(async () => ({ count: 0, error: 'Something went wrong.' }));
    await render(<Controlled onInviteTeam={onInviteTeam} />);
    await typeAndWait();
    await fireEvent.press(screen.getByTestId('booking-detail-invite-team-suggestion-t-mine-invite'));
    expect(screen.getByTestId('booking-detail-invite-team-line')).toHaveTextContent('Something went wrong.');
  });

  it('nothing found: one line', async () => {
    mockSearchPlayers.mockResolvedValue({ data: [], error: null });
    await render(<Controlled />);
    await typeAndWait('zz');
    expect(screen.getByTestId('booking-detail-invite-suggestions-none')).toHaveTextContent('No player or team called "zz"');
  });

  it('a failed search: one line with Try again; Invite still works by typing', async () => {
    mockSearchPlayers.mockResolvedValueOnce({ data: null, error: { message: 'You are offline.' } });
    const onInvite = jest.fn();
    await render(<Controlled onInvite={onInvite} />);
    await typeAndWait('stavros');
    expect(screen.getByTestId('booking-detail-invite-suggestions-error')).toHaveTextContent('You are offline.', { exact: false });
    await fireEvent.press(screen.getByTestId('booking-detail-invite-suggestions-retry'));
    await act(async () => jest.advanceTimersByTime(SUGGESTION_DEBOUNCE_MS));
    expect(mockSearchPlayers).toHaveBeenCalledTimes(2);
    await fireEvent.press(screen.getByTestId('booking-detail-invite-send'));
    expect(onInvite).toHaveBeenCalled();
  });

  it('the list closes when the keyboard closes', async () => {
    await render(<Controlled />);
    await typeAndWait();
    expect(screen.getByTestId('booking-detail-invite-suggestions')).toBeTruthy();
    await act(async () => hideKeyboard?.());
    expect(screen.queryByTestId('booking-detail-invite-suggestions')).toBeNull();
  });

  it('error and sent lines', async () => {
    await render(<InviteUsername {...setup({ value: 'x', error: 'No player with that username.' })} />);
    expect(screen.getByText('No player with that username.')).toBeTruthy();
    await render(<InviteUsername {...setup({ helper: 'Invite sent to maria.' })} />);
    expect(screen.getByText('Invite sent to maria.')).toBeTruthy();
  });
});

describe('InviteUsername: R5a bugs B and C (Panos, 3 December)', () => {
  it('tells the screen when the box is focused, typed in and left, and whether the list is open', async () => {
    const onShowBox = jest.fn();
    const onLeaveBox = jest.fn();
    const onListOpenChange = jest.fn();
    await render(<Controlled onShowBox={onShowBox} onLeaveBox={onLeaveBox} onListOpenChange={onListOpenChange} />);
    expect(onListOpenChange).toHaveBeenLastCalledWith(false);
    await fireEvent(screen.getByLabelText('Username'), 'focus');
    expect(onShowBox).toHaveBeenCalledTimes(1);
    await typeAndWait('s');
    expect(onShowBox).toHaveBeenCalledTimes(2);
    expect(onListOpenChange).toHaveBeenLastCalledWith(true);
    // A name picked: the list closes.
    await fireEvent.press(screen.getByTestId('booking-detail-invite-suggestion-u-stavros'));
    expect(onListOpenChange).toHaveBeenLastCalledWith(false);
    await fireEvent(screen.getByLabelText('Username'), 'blur');
    expect(onLeaveBox).toHaveBeenCalledTimes(1);
  });
});
