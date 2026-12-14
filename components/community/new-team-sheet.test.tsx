// S20A (a): New team: a name, a town, a kit colour and friends to invite.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { NewTeamSheet } from '@/components/community/new-team-sheet';
import { i18n } from '@/lib/i18n';

const mockCreate = jest.fn();
const mockReload = jest.fn();
let mockFriends: Record<string, unknown> = { status: 'loading' };

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/use-friends', () => ({
  useFriends: () => ({ state: mockFriends, reload: mockReload }),
}));
jest.mock('@/lib/teams', () => ({
  ...jest.requireActual('@/lib/teams'),
  createMyTeam: (...a: unknown[]) => mockCreate(...a),
}));

const friend = (id: string, name: string, kind = 'friend') => ({
  kind,
  request_id: kind === 'request' ? `r-${id}` : null,
  profile_id: id,
  name,
  first_name: name.split(' ')[0],
  avatar_style: null,
  avatar_kit_colour: null,
  avatar_number: null,
  avatar_illustration: null,
  level: null,
});

const onClose = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  // R4e: the live name check; every name is free unless a test says so.
  mockRpc.mockResolvedValue({ data: { taken: false, my_team_id: null }, error: null });
  mockFriends = { status: 'ready', rows: [friend('p-ben', 'Ben Friend'), friend('p-cy', 'Cy Friend'), friend('p-req', 'Req Pending', 'request')] };
});

async function open() {
  await render(<NewTeamSheet visible onClose={onClose} />);
}

describe('New team sheet', () => {
  // Panos, 5 December: with the keyboard open the sheet is shorter than the
  // form, and Create team was drawn over the kit chips and Add friends. The
  // form scrolls above the keyboard instead (as Filters does), so nothing
  // spills under the button, and a tap on a chip works with the keyboard up.
  it('the form scrolls inside the sheet, above Create team', async () => {
    await open();
    const { within } = jest.requireActual<typeof import('@testing-library/react-native')>('@testing-library/react-native');
    const scroll = screen.getByTestId('new-team-scroll');
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
    const inside = within(scroll);
    expect(inside.getByTestId('new-team-name')).toBeTruthy();
    expect(inside.getByTestId('new-team-kit-white')).toBeTruthy();
    expect(inside.getByText('Add friends')).toBeTruthy();
    expect(inside.queryByTestId('new-team-create')).toBeNull();
    expect(screen.getByTestId('new-team-create')).toBeTruthy();
  });

  it('shows a skeleton while friends load', async () => {
    mockFriends = { status: 'loading' };
    await open();
    expect(screen.getByTestId('new-team-friends-skeleton')).toBeTruthy();
  });

  it('friends failed: one line and Try again', async () => {
    mockFriends = { status: 'error', message: "Friends couldn't load." };
    await open();
    expect(screen.getByText("Friends couldn't load.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('no friends: one line and Find friends', async () => {
    mockFriends = { status: 'ready', rows: [] };
    await open();
    expect(screen.getByText('No friends yet.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Find friends' }));
    expect(onClose).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith('/friends');
  });

  it('no friends: the team can still be created, with no one invited', async () => {
    mockFriends = { status: 'ready', rows: [] };
    mockCreate.mockResolvedValue({ data: { id: 'tm9' }, error: null });
    await open();
    await fireEvent.changeText(screen.getByLabelText('Team name'), 'Kato United');
    expect(screen.getByRole('button', { name: 'Create team' })).not.toBeDisabled();
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Create team' }));
    });
    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ memberIds: [] })));
  });

  it('lists friends only, not pending requests', async () => {
    await open();
    expect(screen.getByTestId('new-team-friend-p-ben')).toBeTruthy();
    expect(screen.getByTestId('new-team-friend-p-cy')).toBeTruthy();
    expect(screen.queryByText('Req Pending')).toBeNull();
  });

  it('creates the team with the kit and the picked friends, then opens it', async () => {
    mockCreate.mockResolvedValue({ data: { id: 'tm9' }, error: null });
    await open();
    expect(screen.getByRole('button', { name: 'Create team' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Team name'), ' Kato United ');
    await fireEvent.press(screen.getByRole('button', { name: 'Limassol' }));
    await fireEvent.press(screen.getByTestId('new-team-kit-sky'));
    expect(screen.getByTestId('new-team-kit-sky')).toBeSelected();

    const ben = screen.getByTestId('new-team-friend-p-ben');
    await fireEvent.press(ben);
    expect(ben).toBeChecked();
    await fireEvent.press(screen.getByTestId('new-team-friend-p-cy'));
    await fireEvent.press(screen.getByTestId('new-team-friend-p-cy'));
    expect(screen.getByTestId('new-team-friend-p-cy')).not.toBeChecked();

    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Create team' }));
    });
    expect(mockCreate).toHaveBeenCalledWith({
      name: 'Kato United',
      city: 'Limassol',
      kitColour: 'kitSky',
      rosterSize: 11,
      substituteSlots: 0,
      memberIds: ['p-ben'],
    });
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'tm9' } }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('S10A: from tournament registration, hands the new team back instead of opening it', async () => {
    mockCreate.mockResolvedValue({ data: { id: 'tm9' }, error: null });
    const onCreated = jest.fn();
    await render(<NewTeamSheet visible onClose={onClose} onCreated={onCreated} />);
    await fireEvent.changeText(screen.getByLabelText('Team name'), 'Kato United');
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Create team' }));
    });
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('tm9'));
    expect(router.push).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('defaults: Nicosia and a red kit, no friends needed', async () => {
    mockCreate.mockResolvedValue({ data: { id: 'tm1' }, error: null });
    await open();
    await fireEvent.changeText(screen.getByLabelText('Team name'), 'Solo FC');
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Create team' }));
    });
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Solo FC', city: 'Nicosia', kitColour: 'kitRed', memberIds: [] }),
    );
  });

  it('a refused team says why in one line and stays open', async () => {
    mockCreate.mockResolvedValue({ data: null, error: { message: 'not_friends' } });
    await open();
    await fireEvent.changeText(screen.getByLabelText('Team name'), 'X');
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Create team' }));
    });
    expect(await screen.findByText('Only friends can join. Add them as a friend first.')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('every kit chip and friend row has a label', async () => {
    await open();
    for (const colour of ['Red', 'Blue', 'Sky', 'Green', 'Yellow', 'Orange', 'Black', 'White']) {
      expect(screen.getByRole('button', { name: colour })).toBeTruthy();
    }
    expect(screen.getByRole('checkbox', { name: 'Ben Friend' })).toBeTruthy();
  });

  // R4e: a team name exists once in all of Futty.
  it('a taken name: the line under Team name, and Create is disabled', async () => {
    jest.useFakeTimers();
    try {
      mockRpc.mockImplementation((_fn: string, args: { p_name: string }) =>
        Promise.resolve({ data: { taken: args.p_name === 'Latsia FC', my_team_id: null }, error: null }),
      );
      await open();
      await fireEvent.changeText(screen.getByLabelText('Team name'), 'Latsia FC');
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect(mockRpc).toHaveBeenCalledWith('check_team_name', { p_name: 'Latsia FC' });
      expect(screen.getByText('This team name already exists.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Create team' })).toBeDisabled();

      await fireEvent.changeText(screen.getByLabelText('Team name'), 'Latsia Rovers');
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect(screen.queryByText('This team name already exists.')).toBeNull();
      expect(screen.getByRole('button', { name: 'Create team' })).not.toBeDisabled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('the server says team_name_taken: the same line, Create disabled until the name changes', async () => {
    mockCreate.mockResolvedValue({ data: null, error: { message: 'team_name_taken' } });
    await open();
    await fireEvent.changeText(screen.getByLabelText('Team name'), 'Latsia FC');
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Create team' }));
    });
    expect(await screen.findByText('This team name already exists.')).toBeTruthy();
    expect(screen.getAllByText('This team name already exists.')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Create team' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Team name'), 'Latsia FC 2');
    expect(screen.queryByText('This team name already exists.')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });
});

// City names in Greek (Panos's retest, 14 December): the town chips through
// cityLabel; the team is still saved with the English name.
describe('New team sheet: the town chips in Greek', () => {
  afterEach(() => i18n.changeLanguage('en'));

  it('«Λεμεσός» on the chip, "Limassol" saved', async () => {
    await i18n.changeLanguage('el');
    mockCreate.mockResolvedValue({ data: { id: 'tm9' }, error: null });
    await open();
    for (const city of ['Λευκωσία', 'Λεμεσός', 'Λάρνακα', 'Πάφος']) expect(screen.getByRole('button', { name: city })).toBeTruthy();
    expect(screen.queryByText('Limassol')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Όνομα ομάδας'), 'Kato United');
    await fireEvent.press(screen.getByRole('button', { name: 'Λεμεσός' }));
    expect(screen.getByTestId('new-team-city-limassol')).toBeSelected();
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Φτιάξε ομάδα' }));
    });
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ city: 'Limassol' }));
  });
});
