// Panos (5 December): typing "S" in a team's "Add a player" box suggested
// nobody, unlike the booking page. The box now suggests players from the
// first letter (search_players matches names and usernames), as
// InviteUsername does: tapping a row fills the box, its Invite pill invites
// that player at once.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Keyboard } from 'react-native';

import { AddPlayerRow } from '@/components/add-player-row';
import type { CommunityPlayer } from '@/lib/community';
import { clearSearchSuggestionsCache, SUGGESTION_DEBOUNCE_MS } from '@/lib/search-suggestions';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
const mockFind = jest.fn();
const mockInvite = jest.fn();
const mockSearchPlayers = jest.fn();
jest.mock('@/lib/teams', () => ({
  findProfileByUsername: (...a: unknown[]) => mockFind(...a),
  inviteTeamMember: (...a: unknown[]) => mockInvite(...a),
}));
jest.mock('@/lib/community', () => ({ searchPlayers: (...a: unknown[]) => mockSearchPlayers(...a) }));
jest.mock('@/lib/invite', () => ({ shareTeamInvite: jest.fn() }));
jest.mock('@/lib/invites', () => ({ describeInviteError: () => 'Couldn’t invite.' }));

const stavros: CommunityPlayer = { id: 'u-stavros', username: 'stavros', full_name: 'Stavros Charalambous' };
const savvas: CommunityPlayer = { id: 'u-savvas', username: 'savvas', full_name: 'Savvas Andreou' };

const onAdded = jest.fn();

async function setup(role: 'player' | 'substitute' = 'player') {
  await render(
    <AddPlayerRow teamId="t1" teamName="Lions" inviterUsername="me" role={role} remaining={10} onAdded={onAdded} />,
  );
  return screen.getByPlaceholderText('Their username');
}

async function typeAndWait(text: string) {
  await fireEvent.changeText(screen.getByPlaceholderText('Their username'), text);
  await act(async () => jest.advanceTimersByTime(SUGGESTION_DEBOUNCE_MS));
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  clearSearchSuggestionsCache();
  mockSearchPlayers.mockResolvedValue({ data: [stavros, savvas], error: null });
  mockInvite.mockResolvedValue({ error: null });
  jest.spyOn(Keyboard, 'addListener').mockImplementation((() => ({ remove: jest.fn() })) as never);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('AddPlayerRow suggestions', () => {
  it('suggests players by name from the first letter', async () => {
    await setup();
    await typeAndWait('S');
    expect(mockSearchPlayers).toHaveBeenCalledWith('S');
    expect(screen.getByText('Stavros Charalambous')).toBeTruthy();
    expect(screen.getByText('@stavros')).toBeTruthy();
    expect(screen.getByText('Savvas Andreou')).toBeTruthy();
  });

  it('tapping a player fills the box with their username', async () => {
    const field = await setup();
    await typeAndWait('S');
    await fireEvent.press(screen.getByTestId('add-player-suggestion-u-stavros'));
    expect(field.props.value).toBe('stavros');
    expect(mockInvite).not.toHaveBeenCalled();
  });

  it("a row's Invite pill invites that player at once, without a username lookup", async () => {
    await setup('substitute');
    await typeAndWait('Sta');
    await fireEvent.press(screen.getByTestId('add-player-suggestion-u-stavros-invite'));
    expect(mockFind).not.toHaveBeenCalled();
    expect(mockInvite).toHaveBeenCalledWith('t1', 'u-stavros', 'substitute');
    expect(await screen.findByText('Invite sent to stavros.')).toBeTruthy();
    expect(onAdded).toHaveBeenCalledWith('stavros');
  });

  it('a failed invite from a row shows the reason', async () => {
    mockInvite.mockResolvedValue({ error: { message: 'already_on_team' } });
    await setup();
    await typeAndWait('S');
    await fireEvent.press(screen.getByTestId('add-player-suggestion-u-savvas-invite'));
    expect(await screen.findByText('Couldn’t invite.')).toBeTruthy();
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('nobody found: one line', async () => {
    mockSearchPlayers.mockResolvedValue({ data: [], error: null });
    await setup();
    await typeAndWait('Zz');
    expect(screen.getByTestId('add-player-suggestions-none')).toBeTruthy();
  });

  // Panos, 6 December: the screen scrolls the box up and keeps the keyboard
  // while names are listed (components/booking/suggestion-scroll.ts).
  it('tells the screen when the box is used, left, and when names are listed', async () => {
    const onShowBox = jest.fn();
    const onLeaveBox = jest.fn();
    const onListOpenChange = jest.fn();
    await render(
      <AddPlayerRow
        teamId="t1"
        teamName="Lions"
        inviterUsername="me"
        role="player"
        remaining={10}
        onAdded={onAdded}
        onShowBox={onShowBox}
        onLeaveBox={onLeaveBox}
        onListOpenChange={onListOpenChange}
      />,
    );
    const field = screen.getByPlaceholderText('Their username');
    await fireEvent(field, 'focus');
    expect(onShowBox).toHaveBeenCalledTimes(1);
    await typeAndWait('S');
    expect(onShowBox).toHaveBeenCalledTimes(2);
    expect(onListOpenChange).toHaveBeenLastCalledWith(true);
    await fireEvent.press(screen.getByTestId('add-player-suggestion-u-stavros'));
    expect(onListOpenChange).toHaveBeenLastCalledWith(false);
    await fireEvent(field, 'blur');
    expect(onLeaveBox).toHaveBeenCalledTimes(1);
  });

  it('nothing typed: no search, no list', async () => {
    await setup();
    await typeAndWait('');
    expect(mockSearchPlayers).not.toHaveBeenCalled();
    expect(screen.queryByTestId('add-player-suggestions')).toBeNull();
  });
});
