// A12, S18 and S18b: the Edit avatar screen. A player builds a footballer
// (face from the bundled Avataaars parts, a shirt in two colours with a
// pattern and a number) with a live preview, or uses their initials. Saved to
// the player's own row; the server checks every choice again. Facial hair only
// for adults, as the server says (my_ad_settings.under_age). Cancel keeps the
// old avatar. Old kits and illustrations keep showing until the player saves.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import EditAvatarScreen from '@/app/edit-avatar';
import { ILLUSTRATION_SVGS } from '@/assets/avatars/illustrations';
import { loadWithFile } from '@/components/ui/test-utils';
import { KIT_COLOUR_NAMES } from '@/constants/futty-theme';
import { KIT_PATTERNS, PLAYER_FACIAL_HAIR, PLAYER_HAIR_COLOURS, PLAYER_HAIR_STYLES, PLAYER_SKIN_TONES } from '@/lib/avatar-player';

loadWithFile(EditAvatarScreen);

const mockUpdate = jest.fn();
const mockBack = jest.fn();
const mockReload = jest.fn();
const mockTap = jest.fn();
const mockCanPick = jest.fn();
const baseProfile = {
  id: 'me',
  email: 'me@futty.test',
  username: 'andreas',
  full_name: 'Andreas Georgiou',
  phone: null,
  gender: null,
  date_of_birth: null,
  bio: null,
  city: null,
  position: null,
  preferred_foot: null,
  preferred_days: [],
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
  avatar_style: 'initials',
  avatar_kit_colour: null,
  avatar_number: null,
  avatar_illustration: null,
  avatar_player: null,
};
let mockProfile: Record<string, unknown> = { status: 'ready', reload: mockReload, profile: baseProfile };

jest.mock('expo-router', () => ({
  router: { back: () => mockBack() },
  // Draws the header buttons so Cancel can be pressed.
  Stack: {
    Screen: ({ options }: { options?: { headerLeft?: () => ReactNode } }) => (options?.headerLeft ? options.headerLeft() : null),
  },
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/avatar-builder', () => ({
  ...jest.requireActual<typeof import('@/lib/avatar-builder')>('@/lib/avatar-builder'),
  canPickFacialHair: () => mockCanPick(),
}));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: () => mockTap(), success: jest.fn(), error: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('@/lib/use-profile', () => ({
  ...jest.requireActual<typeof import('@/lib/use-profile')>('@/lib/use-profile'),
  useProfile: () => mockProfile,
  updateProfile: (...a: unknown[]) => mockUpdate(...a),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: (props: object) => React.createElement(View, props),
    Path: (props: object) => React.createElement(View, props),
    SvgXml: (props: object) => React.createElement(View, props),
  };
});

const preview = () => screen.getByTestId('avatar-preview');
/** The footballer's SVG in the preview: it changes with every choice. */
const previewXml = (): string => within(preview()).getByTestId('avatar-player').props.xml;
const selected = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.selected;
const withSaved = (fields: Record<string, unknown>) => {
  mockProfile = { status: 'ready', reload: mockReload, profile: { ...baseProfile, ...fields } };
};
/** Renders, then lets the server's age answer arrive. */
async function open() {
  await render(<EditAvatarScreen />);
  await act(async () => {});
}

const savedChoices = { skin: 'tone2', hair: 'dreads', hairColour: 'auburn', facialHair: 'beardLight', secondary: 'kitBlack', pattern: 'hoops' };
const savedPlayer = { avatar_style: 'player', avatar_kit_colour: 'kitGreen', avatar_number: 7, avatar_player: savedChoices };

beforeEach(() => {
  mockUpdate.mockReset().mockResolvedValue({ error: null });
  mockBack.mockReset();
  mockReload.mockReset();
  mockTap.mockReset();
  mockCanPick.mockReset().mockResolvedValue(true);
  mockProfile = { status: 'ready', reload: mockReload, profile: baseProfile };
});

describe('Edit avatar: the footballer builder (S18b)', () => {
  it('opens on a footballer with the live preview at the top', async () => {
    await open();
    expect(within(preview()).getByTestId('avatar-player')).toBeTruthy();
    expect(screen.getByLabelText('Andreas Georgiou, shirt 10')).toBeTruthy();
    expect(screen.getByTestId('edit-avatar-style-kit')).toBeTruthy();
    for (const heading of ['Skin', 'Hair', 'Hair colour', 'Facial hair', 'Shirt', 'Second colour', 'Pattern']) {
      expect(screen.getByText(heading)).toBeTruthy();
    }
    expect(screen.getByLabelText('Shirt number')).toHaveProp('value', '10');
  });

  it('offers every bundled choice and nothing else: no Kit tab, no 48 faces', async () => {
    await open();
    for (const v of PLAYER_SKIN_TONES) expect(screen.getByTestId(`edit-avatar-skin-${v}`)).toBeTruthy();
    for (const v of PLAYER_HAIR_STYLES) expect(screen.getByTestId(`edit-avatar-hair-${v}`)).toBeTruthy();
    for (const v of PLAYER_HAIR_COLOURS) expect(screen.getByTestId(`edit-avatar-hair-colour-${v}`)).toBeTruthy();
    for (const v of PLAYER_FACIAL_HAIR) expect(screen.getByTestId(`edit-avatar-facial-hair-${v}`)).toBeTruthy();
    for (const c of KIT_COLOUR_NAMES) {
      expect(screen.getByTestId(`edit-avatar-primary-${c}`)).toBeTruthy();
      expect(screen.getByTestId(`edit-avatar-secondary-${c}`)).toBeTruthy();
    }
    for (const v of KIT_PATTERNS) expect(screen.getByTestId(`edit-avatar-pattern-${v}`)).toBeTruthy();
    expect(screen.queryByText('Kit')).toBeNull();
    expect(screen.queryByTestId('edit-avatar-style-initials')).toBeNull();
    expect(screen.queryByTestId('avatar-sheet-item-avatar-01')).toBeNull();
    expect(screen.queryByText('Choose avatar')).toBeNull();
  });

  it('starts a new footballer from the saved kit colour and number', async () => {
    withSaved({ avatar_style: 'kit', avatar_kit_colour: 'kitBlue', avatar_number: 9 });
    await open();
    expect(screen.getByLabelText('Andreas Georgiou, shirt 9')).toBeTruthy();
    expect(selected('edit-avatar-primary-kitBlue')).toBe(true);
    expect(selected('edit-avatar-secondary-kitWhite')).toBe(true);
    expect(selected('edit-avatar-skin-tone3')).toBe(true);
    expect(selected('edit-avatar-hair-shortFlat')).toBe(true);
    expect(selected('edit-avatar-hair-colour-brownDark')).toBe(true);
    expect(selected('edit-avatar-facial-hair-none')).toBe(true);
    expect(selected('edit-avatar-pattern-plain')).toBe(true);
  });

  it('starts from a saved footballer with every choice marked', async () => {
    withSaved(savedPlayer);
    await open();
    expect(screen.getByLabelText('Andreas Georgiou, shirt 7')).toBeTruthy();
    for (const id of [
      'edit-avatar-skin-tone2',
      'edit-avatar-hair-dreads',
      'edit-avatar-hair-colour-auburn',
      'edit-avatar-facial-hair-beardLight',
      'edit-avatar-primary-kitGreen',
      'edit-avatar-secondary-kitBlack',
      'edit-avatar-pattern-hoops',
    ]) {
      expect(selected(id)).toBe(true);
    }
    expect(selected('edit-avatar-skin-tone1')).toBe(false);
  });

  it.each([
    ['skin', 'edit-avatar-skin-tone5'],
    ['hair', 'edit-avatar-hair-fro'],
    ['hair colour', 'edit-avatar-hair-colour-platinum'],
    ['facial hair', 'edit-avatar-facial-hair-moustacheFancy'],
    ['shirt', 'edit-avatar-primary-kitYellow'],
    ['second colour', 'edit-avatar-secondary-kitRed'],
    ['pattern', 'edit-avatar-pattern-stripes'],
  ])('picking a %s updates the preview', async (_, id) => {
    await open();
    const before = previewXml();
    await fireEvent.press(screen.getByTestId(id));
    expect(selected(id)).toBe(true);
    expect(previewXml()).not.toBe(before);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('the number updates the preview and stays between 1 and 99', async () => {
    withSaved({ ...savedPlayer, avatar_number: 99 });
    await open();
    await fireEvent.press(screen.getByTestId('edit-avatar-number-up'));
    expect(screen.getByLabelText('Andreas Georgiou, shirt 99')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('edit-avatar-number'), '1');
    await fireEvent.press(screen.getByTestId('edit-avatar-number-down'));
    expect(screen.getByLabelText('Andreas Georgiou, shirt 1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('edit-avatar-number-up'));
    expect(screen.getByLabelText('Andreas Georgiou, shirt 2')).toBeTruthy();
  });

  it('keeps only digits when typing', async () => {
    await open();
    await fireEvent.changeText(screen.getByLabelText('Shirt number'), '7a.');
    expect(screen.getByLabelText('Shirt number')).toHaveProp('value', '7');
    expect(screen.getByLabelText('Andreas Georgiou, shirt 7')).toBeTruthy();
  });

  it.each(['0', '100', ''])('refuses to save the number "%s"', async (typed) => {
    await open();
    await fireEvent.changeText(screen.getByLabelText('Shirt number'), typed);
    expect(screen.getByText('Pick a number from 1 to 99.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('edit-avatar-save'));
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('Save sends the choices to the player own row, with a light haptic, then goes back', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('edit-avatar-skin-tone4'));
    await fireEvent.press(screen.getByTestId('edit-avatar-hair-bun'));
    await fireEvent.press(screen.getByTestId('edit-avatar-hair-colour-red'));
    await fireEvent.press(screen.getByTestId('edit-avatar-facial-hair-beardMedium'));
    await fireEvent.press(screen.getByTestId('edit-avatar-primary-kitSky'));
    await fireEvent.press(screen.getByTestId('edit-avatar-secondary-kitBlack'));
    await fireEvent.press(screen.getByTestId('edit-avatar-pattern-sash'));
    await fireEvent.changeText(screen.getByTestId('edit-avatar-number'), '23');
    await fireEvent.press(screen.getByTestId('edit-avatar-save'));

    expect(mockUpdate).toHaveBeenCalledWith('me', {
      avatar_style: 'player',
      avatar_kit_colour: 'kitSky',
      avatar_number: 23,
      avatar_illustration: null,
      avatar_player: { skin: 'tone4', hair: 'bun', hairColour: 'red', facialHair: 'beardMedium', secondary: 'kitBlack', pattern: 'sash' },
    });
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockTap).toHaveBeenCalled();
  });

  it('a footballer replaces a saved illustration and clears it', async () => {
    withSaved({ avatar_style: 'illustration', avatar_illustration: 'avatar-02' });
    await open();
    await fireEvent.press(screen.getByTestId('edit-avatar-save'));
    expect(mockUpdate).toHaveBeenCalledWith('me', expect.objectContaining({ avatar_style: 'player', avatar_illustration: null }));
  });

  it('Cancel goes back without saving, so the old avatar stays', async () => {
    withSaved(savedPlayer);
    await open();
    await fireEvent.press(screen.getByTestId('edit-avatar-pattern-plain'));
    expect(screen.getByTestId('edit-avatar-cancel')).toHaveProp('accessibilityLabel', 'Cancel');
    await fireEvent.press(screen.getByTestId('edit-avatar-cancel'));
    expect(mockBack).toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe('Edit avatar: Use my initials', () => {
  it('previews initials and saves them with every look column cleared', async () => {
    withSaved(savedPlayer);
    await open();
    expect(screen.getByTestId('edit-avatar-initials')).toBeTruthy();
    expect(screen.getByTestId('avatar-sheet-use-initials')).toHaveProp('accessibilityLabel', 'Use my initials');
    await fireEvent.press(screen.getByTestId('avatar-sheet-use-initials'));

    expect(within(preview()).queryByTestId('avatar-player')).toBeNull();
    expect(within(preview()).getByText('AG')).toBeTruthy();
    // Already initials: the button goes.
    expect(screen.queryByTestId('avatar-sheet-use-initials')).toBeNull();

    await fireEvent.press(screen.getByTestId('edit-avatar-save'));
    expect(mockUpdate).toHaveBeenCalledWith('me', {
      avatar_style: 'initials',
      avatar_kit_colour: null,
      avatar_number: null,
      avatar_illustration: null,
      avatar_player: null,
    });
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });

  it('saves initials even with a number that is not valid', async () => {
    await open();
    await fireEvent.changeText(screen.getByTestId('edit-avatar-number'), '');
    await fireEvent.press(screen.getByTestId('avatar-sheet-use-initials'));
    await fireEvent.press(screen.getByTestId('edit-avatar-save'));
    expect(mockUpdate).toHaveBeenCalledWith('me', expect.objectContaining({ avatar_style: 'initials' }));
  });

  it('any choice brings the footballer back, keeping what was picked', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('edit-avatar-hair-curly'));
    await fireEvent.press(screen.getByTestId('avatar-sheet-use-initials'));
    await fireEvent.press(screen.getByTestId('edit-avatar-pattern-halves'));
    expect(within(preview()).getByTestId('avatar-player')).toBeTruthy();
    expect(selected('edit-avatar-hair-curly')).toBe(true);
    expect(screen.getByTestId('avatar-sheet-use-initials')).toBeTruthy();
  });
});

describe('Edit avatar: facial hair is for adults (from the server)', () => {
  it('shows facial hair to an adult', async () => {
    await open();
    expect(screen.getByText('Facial hair')).toBeTruthy();
  });

  it('hides facial hair from an under-18 and always saves none', async () => {
    mockCanPick.mockResolvedValue(false);
    // A beard picked before the date of birth was set: the builder still sends none.
    withSaved(savedPlayer);
    await open();
    expect(screen.queryByText('Facial hair')).toBeNull();
    expect(screen.queryByTestId('edit-avatar-facial-hair-none')).toBeNull();
    await fireEvent.press(screen.getByTestId('edit-avatar-save'));
    expect(mockUpdate).toHaveBeenCalledWith(
      'me',
      expect.objectContaining({ avatar_player: expect.objectContaining({ facialHair: 'none' }) })
    );
  });

  it('hides facial hair until the server answers', async () => {
    mockCanPick.mockReturnValue(new Promise(() => {}));
    await open();
    expect(screen.queryByText('Facial hair')).toBeNull();
  });

  it('hides facial hair when the server could not say, and leaves the saved choice to the server', async () => {
    mockCanPick.mockResolvedValue(null);
    withSaved(savedPlayer);
    await open();
    expect(screen.queryByText('Facial hair')).toBeNull();
    await fireEvent.press(screen.getByTestId('edit-avatar-save'));
    expect(mockUpdate).toHaveBeenCalledWith(
      'me',
      expect.objectContaining({ avatar_player: expect.objectContaining({ facialHair: 'beardLight' }) })
    );
  });
});

describe('Edit avatar: errors and states', () => {
  it('shows the server refusal on one line and lets the player try again', async () => {
    mockUpdate.mockResolvedValueOnce({ error: { message: 'network down' } });
    await open();
    await fireEvent.press(screen.getByTestId('edit-avatar-save'));

    expect(await screen.findByText('Couldn’t save your avatar: network down')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockUpdate).toHaveBeenCalledTimes(2);
  });

  it('turns the under-18 facial hair refusal into a line that says what to do', async () => {
    mockUpdate.mockResolvedValueOnce({ error: { message: 'avatar_facial_hair_adults_only' } });
    await open();
    await fireEvent.press(screen.getByTestId('edit-avatar-save'));
    expect(await screen.findByText('Facial hair is 18+. Pick None and save.')).toBeTruthy();
  });

  it('shows a skeleton while the profile loads', async () => {
    mockProfile = { status: 'loading', reload: mockReload };
    await open();
    expect(screen.getByTestId('edit-avatar-skeleton')).toBeTruthy();
  });

  it('shows a load error with a retry', async () => {
    mockProfile = { status: 'error', message: 'TypeError: Network request failed at fetch (node:internal)', reload: mockReload };
    await open();
    // One line: never the raw server message.
    expect(screen.getByText('Couldn’t load your profile.')).toBeTruthy();
    expect(screen.queryByText(/Network request failed/)).toBeNull();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalled();
  });

  it('shows a missing profile', async () => {
    mockProfile = { status: 'missing', reload: mockReload };
    await open();
    expect(screen.getByText('Profile not found. Try signing up again.')).toBeTruthy();
  });
});

describe('Edit avatar: old avatars keep showing until changed', () => {
  it('a saved illustration stays saved on Cancel', async () => {
    withSaved({ avatar_style: 'illustration', avatar_illustration: 'avatar-02' });
    await open();
    // The builder offers a footballer; the illustration is never in the picker.
    expect(within(preview()).queryByTestId('avatar-illustration')).toBeNull();
    expect(ILLUSTRATION_SVGS['avatar-02']).toBeTruthy();
    await fireEvent.press(screen.getByTestId('edit-avatar-cancel'));
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe('Edit avatar: words', () => {
  it('labels only: headings and buttons of 1 to 3 words, no explanations', async () => {
    await open();
    for (const label of ['Save avatar', 'Use my initials', 'Cancel', 'Skin', 'Hair colour', 'Second colour']) {
      expect(label.split(' ').length).toBeLessThanOrEqual(3);
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.queryByText(/Other players see this/)).toBeNull();
  });

  it('gives every swatch an accessibility label', async () => {
    await open();
    expect(screen.getByTestId('edit-avatar-skin-tone1')).toHaveProp('accessibilityLabel', 'Skin, Tone 1');
    expect(screen.getByTestId('edit-avatar-hair-colour-black')).toHaveProp('accessibilityLabel', 'Hair colour, Black');
    expect(screen.getByTestId('edit-avatar-primary-kitRed')).toHaveProp('accessibilityLabel', 'Shirt, Red');
    expect(screen.getByTestId('edit-avatar-secondary-kitWhite')).toHaveProp('accessibilityLabel', 'Second colour, White');
  });
});
