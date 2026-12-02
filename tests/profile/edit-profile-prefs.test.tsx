import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Alert } from 'react-native';

import EditProfileScreen from '@/app/edit-profile';
import { flatStyle, loadWithFile } from '@/components/ui/test-utils';
import { controlSize, radius } from '@/constants/futty-theme';

// The screen pulls in many React Native modules; load them with the file, not inside the first test.
loadWithFile(EditProfileScreen);

const mockUpdate = jest.fn();
const mockBack = jest.fn();
let mockProfile: Record<string, unknown> & { reload: jest.Mock } = {
  status: 'ready',
  reload: jest.fn(),
  profile: {
    id: 'me',
    email: 'me@futty.test',
    username: 'andreas',
    full_name: 'Andreas',
    phone: null,
    gender: null,
    date_of_birth: null,
    bio: null,
    city: null,
    position: 'Midfielder',
    preferred_foot: 'Left',
    preferred_days: ['sat'],
    preferred_times: [],
    show_phone_publicly: false,
    role: 'player',
    is_premium: false,
    xp: 0,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    goals: 0,
    created_at: '',
  },
};
const mockAuth = { isUsernameAvailable: jest.fn().mockResolvedValue(true) };

// The screen asks before a back gesture or button drops unsaved changes
// (QA 24 November, bug 5): it listens for the navigator's beforeRemove.
type BeforeRemove = { preventDefault: () => void; data: { action: { type: string } } };
let mockBeforeRemove: ((e: BeforeRemove) => void) | null = null;
const mockDispatch = jest.fn();
const mockPush = jest.fn();
let mockFocus: (() => void) | null = null;
jest.mock('expo-router', () => ({
  router: { back: () => mockBack(), push: (...a: unknown[]) => mockPush(...a) },
  useFocusEffect: (effect: () => void) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    mockFocus = effect;
    useEffect(() => effect(), [effect]);
  },
  useNavigation: () => ({
    addListener: (event: string, listener: (e: BeforeRemove) => void) => {
      if (event === 'beforeRemove') mockBeforeRemove = listener;
      return () => undefined;
    },
    dispatch: (...a: unknown[]) => mockDispatch(...a),
  }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('@/lib/use-profile', () => ({
  ...jest.requireActual<typeof import('@/lib/use-profile')>('@/lib/use-profile'),
  useProfile: () => mockProfile,
  updateProfile: (...a: unknown[]) => mockUpdate(...a),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

beforeEach(() => {
  mockUpdate.mockReset().mockResolvedValue({ error: null });
  mockBack.mockReset();
  mockDispatch.mockReset();
  mockAuth.isUsernameAvailable.mockReset().mockResolvedValue(true);
  mockBeforeRemove = null;
});

/** Leaves the screen as a back gesture would; true when it was stopped. */
function leave() {
  const action = { type: 'GO_BACK' };
  const preventDefault = jest.fn();
  mockBeforeRemove?.({ preventDefault, data: { action } });
  return { stopped: preventDefault.mock.calls.length > 0, action };
}

describe('Edit profile: preferences', () => {
  it('saves position, foot, preferred days and times', async () => {
    await render(<EditProfileScreen />);
    await fireEvent.press(screen.getByText('Forward'));
    await fireEvent.press(screen.getByText('Right'));
    await fireEvent.press(screen.getByLabelText('Monday'));
    await fireEvent.press(screen.getByLabelText('Saturday')); // already chosen: turns it off
    await fireEvent.press(screen.getByLabelText('Thursday'));
    await fireEvent.press(screen.getByText('Evening'));
    await fireEvent.press(screen.getByText('Save changes'));

    expect(mockUpdate).toHaveBeenCalledWith(
      'me',
      expect.objectContaining({
        position: 'Forward',
        preferred_foot: 'Right',
        preferred_days: ['mon', 'thu'],
        preferred_times: ['evening'],
      }),
    );
    expect(mockBack).toHaveBeenCalled();
  }, 20000);

  // S12, A1: the date of birth is set once and locked; Edit profile neither
  // shows it nor sends it.
  it('has no date of birth field and never sends one', async () => {
    await render(<EditProfileScreen />);
    expect(screen.queryByText('Date of birth')).toBeNull();
    expect(screen.queryByLabelText(/date of birth/i)).toBeNull();
    await fireEvent.press(screen.getByText('Save changes'));
    expect(mockUpdate.mock.calls[0][1]).not.toHaveProperty('date_of_birth');
  });

  it('keeps the saved preferences when nothing changes', async () => {
    await render(<EditProfileScreen />);
    await fireEvent.press(screen.getByText('Save changes'));
    expect(mockUpdate).toHaveBeenCalledWith('me', expect.objectContaining({ preferred_days: ['sat'], preferred_times: [] }));
  });
});

// QA 24 November, bug 4: the username error sits under the username field.
describe('Edit profile: username errors', () => {
  it('an empty username: the rules under the field, nothing saved', async () => {
    await render(<EditProfileScreen />);
    await fireEvent.changeText(screen.getByDisplayValue('andreas'), '');
    await fireEvent.press(screen.getByText('Save changes'));
    const field = screen.getByTestId('edit-profile-username-field');
    expect(within(field).getByTestId('edit-profile-username-error')).toBeTruthy();
    expect(within(field).getByText(/letters, numbers/i)).toBeTruthy();
    expect(screen.getAllByText(/letters, numbers/i)).toHaveLength(1);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('a taken username: said under the field', async () => {
    mockAuth.isUsernameAvailable.mockResolvedValue(false);
    await render(<EditProfileScreen />);
    await fireEvent.changeText(screen.getByDisplayValue('andreas'), 'maria');
    await fireEvent.press(screen.getByText('Save changes'));
    const field = screen.getByTestId('edit-profile-username-field');
    expect(within(field).getByText('"maria" is already taken.')).toBeTruthy();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('a server error is one plain line, never the server text', async () => {
    mockUpdate.mockResolvedValue({ error: { message: 'duplicate key value violates unique constraint "profiles_pkey"' } });
    await render(<EditProfileScreen />);
    await fireEvent.press(screen.getByText('Save changes'));
    expect(screen.getByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.queryByText(/duplicate key/)).toBeNull();
    expect(mockBack).not.toHaveBeenCalled();
  });
});

// QA 24 November, bug 5: leaving with unsaved changes asks first.
describe('Edit profile: unsaved changes', () => {
  let alert: jest.SpyInstance;
  beforeEach(() => {
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });
  afterEach(() => alert.mockRestore());

  it('nothing changed: leaves without asking', async () => {
    await render(<EditProfileScreen />);
    expect(leave().stopped).toBe(false);
    expect(alert).not.toHaveBeenCalled();
  });

  it('a change: asks, Keep editing stays, Discard leaves', async () => {
    await render(<EditProfileScreen />);
    await fireEvent.changeText(screen.getByDisplayValue('Andreas'), 'Andreas K');
    const { stopped, action } = leave();
    expect(stopped).toBe(true);
    expect(alert).toHaveBeenCalledWith('Discard changes?', undefined, expect.any(Array));
    const buttons = alert.mock.calls[0][2] as { text: string; style?: string; onPress?: () => void }[];
    expect(buttons.map((b) => b.text)).toEqual(['Keep editing', 'Discard']);
    expect(buttons[1].style).toBe('destructive');
    buttons[0].onPress?.();
    expect(mockDispatch).not.toHaveBeenCalled();
    buttons[1].onPress?.();
    expect(mockDispatch).toHaveBeenCalledWith(action);
  });

  it('after saving: leaves without asking', async () => {
    await render(<EditProfileScreen />);
    await fireEvent.changeText(screen.getByDisplayValue('Andreas'), 'Andreas K');
    await fireEvent.press(screen.getByText('Save changes'));
    expect(mockBack).toHaveBeenCalled();
    expect(leave().stopped).toBe(false);
    expect(alert).not.toHaveBeenCalled();
  });
});

// R3 (Futty Redesign 2, 11).
describe('Edit profile: the look', () => {
  const loaded = mockProfile;
  afterEach(() => {
    mockProfile = loaded;
    mockPush.mockReset();
    loaded.reload.mockReset();
  });

  it('seven day circles, Mo to Su, read out in full, with their selected state', async () => {
    await render(<EditProfileScreen />);
    const days = [
      ['Mo', 'Monday'],
      ['Tu', 'Tuesday'],
      ['We', 'Wednesday'],
      ['Th', 'Thursday'],
      ['Fr', 'Friday'],
      ['Sa', 'Saturday'],
      ['Su', 'Sunday'],
    ];
    expect(screen.getAllByRole('checkbox').map((d) => d.props.accessibilityLabel)).toEqual(days.map(([, full]) => full));
    for (const [short] of days) expect(screen.getByText(short)).toBeTruthy();
    expect(screen.getByLabelText('Saturday').props.accessibilityState).toMatchObject({ selected: true, checked: true });
    expect(screen.getByLabelText('Monday').props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByTestId('edit-profile-day-mon'));
    expect(screen.getByLabelText('Monday').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('a choice is a chip: the chosen one selected, with the check', async () => {
    await render(<EditProfileScreen />);
    const chip = (id: string) => screen.getByTestId(`edit-profile-${id}`);
    expect(chip('position-midfielder').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('edit-profile-position-midfielder-check')).toBeTruthy();
    for (const id of ['gender-prefer-not-to-say', 'city-nicosia', 'foot-both', 'time-evening']) {
      expect(chip(id).props.accessibilityState).toMatchObject({ selected: false });
      await fireEvent.press(chip(id));
      expect(chip(id).props.accessibilityState).toMatchObject({ selected: true });
    }
  });

  it('inputs are 48 pills; the description has the card corners', async () => {
    await render(<EditProfileScreen />);
    for (const label of ['Username', 'Full name', 'Favourite player']) {
      expect(flatStyle(screen.getByLabelText(label))).toMatchObject({ minHeight: controlSize.input, borderRadius: radius.pill });
    }
    expect(flatStyle(screen.getByLabelText('Description')).borderRadius).toBe(radius.card);
  });

  it('Save is a centred pill, not full width', async () => {
    await render(<EditProfileScreen />);
    const save = screen.getByTestId('edit-profile-save');
    expect(flatStyle(save).alignSelf).not.toBe('stretch');
    expect(flatStyle(save).minHeight).toBe(controlSize.pill.lg);
    expect(flatStyle(save.parent as never)).toMatchObject({ flexDirection: 'row', justifyContent: 'center' });
  });

  it('Show my number saves as before', async () => {
    await render(<EditProfileScreen />);
    await fireEvent(screen.getByTestId('edit-profile-show-phone'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    expect(mockUpdate.mock.calls[0][1]).toMatchObject({ show_phone_publicly: true });
  });

  it('saves the same fields as before', async () => {
    await render(<EditProfileScreen />);
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    expect(mockUpdate.mock.calls[0][1]).toEqual({
      username: 'andreas',
      full_name: 'Andreas',
      phone: null,
      gender: null,
      bio: null,
      city: null,
      position: 'Midfielder',
      preferred_foot: 'Left',
      favourite_player: null,
      preferred_days: ['sat'],
      preferred_times: [],
      show_phone_publicly: false,
    });
  });

  it('the avatar opens Edit avatar', async () => {
    await render(<EditProfileScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Edit avatar' }));
    expect(mockPush).toHaveBeenCalledWith('/edit-avatar');
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('back from Edit avatar: reloads, and keeps what was typed', async () => {
    const view = await render(<EditProfileScreen />);
    expect(loaded.reload).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('Full name'), 'Andreas K');
    await act(async () => mockFocus?.());
    expect(loaded.reload).toHaveBeenCalledTimes(1);
    mockProfile = { ...loaded, status: 'loading', profile: undefined };
    await view.rerender(<EditProfileScreen />);
    expect(screen.queryByTestId('edit-profile-skeleton')).toBeNull();
    expect(screen.getByLabelText('Full name').props.value).toBe('Andreas K');
    mockProfile = {
      ...loaded,
      profile: { ...(loaded.profile as object), avatar_style: 'kit', avatar_kit_colour: 'kitRed', avatar_number: 9 },
    };
    await view.rerender(<EditProfileScreen />);
    expect(screen.getByTestId('avatar-kit')).toBeTruthy();
    expect(screen.getByLabelText('Full name').props.value).toBe('Andreas K');
  });

  it('a profile that can’t load: one line and Try again', async () => {
    mockProfile = { status: 'error', message: 'offline', reload: loaded.reload };
    await render(<EditProfileScreen />);
    expect(screen.getByText('Couldn’t load your profile.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(loaded.reload).toHaveBeenCalledTimes(1);
  });
});
