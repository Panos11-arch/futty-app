import { fireEvent, render, screen } from '@testing-library/react-native';

import { TextField } from '@/components/ui/text-field';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { colors, controlSize, darkPalette, radius, type } from '@/constants/futty-theme';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

describe('TextField', () => {
  it('shows its label and helper and passes typing through', async () => {
    const onChangeText = jest.fn();
    await render(<TextField label="Team name" helper="Shown to other players" onChangeText={onChangeText} />);
    expect(screen.getByText('Team name')).toBeTruthy();
    expect(screen.getByText('Shown to other players')).toBeTruthy();
    const input = screen.getByLabelText('Team name');
    await fireEvent.changeText(input, 'Larnaca Lions');
    expect(onChangeText).toHaveBeenCalledWith('Larnaca Lions');
    expect(flatStyle(input)).toMatchObject({ backgroundColor: colors.fill, borderColor: colors.fill });
    expect(flatStyle(input).minHeight).toBeGreaterThanOrEqual(44);
  });

  // iOS: a lineHeight larger than the font's own pushes single-line text and
  // the placeholder down until they clip (RN's iOS TextInput adds a baseline
  // offset for it). Multiline text still needs the line spacing.
  it('sets no lineHeight on a single-line field, and keeps it on a multiline one', async () => {
    await render(<TextField label="Email" />);
    expect(flatStyle(screen.getByLabelText('Email')).lineHeight).toBeUndefined();
    expect(flatStyle(screen.getByLabelText('Email')).fontSize).toBe(type.body.fontSize);

    await render(<TextField label="Notes" multiline />);
    expect(flatStyle(screen.getByLabelText('Notes')).lineHeight).toBe(type.body.lineHeight);
  });

  it('shows an error in place of the helper', async () => {
    await render(<TextField label="Email" helper="We never share it" error="Enter a valid email" />);
    expect(screen.queryByText('We never share it')).toBeNull();
    expect(flatStyle(screen.getByText('Enter a valid email')).color).toBe(colors.danger);
    const input = screen.getByLabelText('Email');
    expect(flatStyle(input).borderColor).toBe(colors.danger);
    expect(input.props.accessibilityHint).toBe('Enter a valid email');
  });
});

// R0 (Futty Redesign 2): inputs and search are 48 pills; multi-line text
// uses the card radius.
describe('TextField shapes', () => {
  it('is a 48 pill by default', async () => {
    await render(<TextField label="Username" />);
    expect(flatStyle(screen.getByLabelText('Username'))).toMatchObject({
      minHeight: controlSize.input,
      borderRadius: radius.pill,
    });
  });

  it('multi-line uses the card radius', async () => {
    await render(<TextField label="Description" multiline />);
    expect(flatStyle(screen.getByLabelText('Description')).borderRadius).toBe(radius.card);
  });

  it('can hide its visible label and keep it for screen readers', async () => {
    await render(<TextField label="Phone number" hideLabel />);
    expect(screen.queryByText('Phone number')).toBeNull();
    expect(screen.getByLabelText('Phone number')).toBeTruthy();
  });

  it('follows dark mode', async () => {
    await render(withTheme(<TextField label="Name" />, { appearance: 'dark' }));
    expect(flatStyle(screen.getByLabelText('Name'))).toMatchObject({ backgroundColor: darkPalette.fill, color: darkPalette.ink });
  });
});

describe('TextField search', () => {
  it('is a 48 pill with a leading search icon and no visible label', async () => {
    await render(<TextField variant="search" label="Search players and teams" placeholder="Players and teams" value="" />);
    expect(screen.queryByText('Search players and teams')).toBeNull();
    expect(screen.getByLabelText('Search players and teams').props.placeholder).toBe('Players and teams');
    expect(screen.getByTestId('icon-magnifyingglass')).toBeTruthy();
    expect(flatStyle(screen.getByTestId('text-field-search'))).toMatchObject({
      minHeight: controlSize.input,
      borderRadius: radius.pill,
      // R2 review (4 December): the grey fill vanished on the screen
      // background, so search is a raised pill with a hairline border.
      backgroundColor: colors.surfaceRaised,
      borderColor: colors.border,
      borderWidth: 1,
    });
  });

  it('shows the clear circle only while there is text', async () => {
    const view = await render(<TextField variant="search" label="Search" value="" onChangeText={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
    await view.rerender(<TextField variant="search" label="Search" value="Sta" onChangeText={() => {}} />);
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeTruthy();
  });

  it('clearing empties the field and tells the screen', async () => {
    const onChangeText = jest.fn();
    const onClear = jest.fn();
    await render(
      <TextField variant="search" label="Search" value="Sta" onChangeText={onChangeText} onClear={onClear} testID="booking-invite-search" />,
    );
    await fireEvent.press(screen.getByTestId('booking-invite-search-clear'));
    expect(onChangeText).toHaveBeenCalledWith('');
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('passes typing through and keeps its testID on the input', async () => {
    const onChangeText = jest.fn();
    await render(<TextField variant="search" label="Search" value="" onChangeText={onChangeText} testID="community-search" />);
    await fireEvent.changeText(screen.getByTestId('community-search'), 'Pe');
    expect(onChangeText).toHaveBeenCalledWith('Pe');
  });
});
