// R0 (Futty Redesign 2, 01 Booking): the dropdown under a search field.
// Presentational only: the screen fetches and passes the sections in.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { matchRange, SuggestionList, type SuggestionSection } from '@/components/ui/suggestion-list';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { darkPalette, fontFamilies } from '@/constants/futty-theme';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

function sections(onInvite = jest.fn(), onOpen = jest.fn()): SuggestionSection[] {
  return [
    {
      title: 'Players',
      items: [
        {
          key: 'p1',
          name: 'Stavros Charalambous',
          subtitle: '@stavros',
          avatar: { name: 'Stavros Charalambous' },
          onPress: () => onOpen('p1'),
          action: { label: 'Invite', onPress: () => onInvite('p1'), testID: 'invite-p1' },
          testID: 'suggestion-p1',
        },
        { key: 'p2', name: 'Savvas Andreou', subtitle: '@savvas', avatar: { name: 'Savvas Andreou' } },
      ],
    },
    {
      title: 'Teams',
      items: [
        {
          key: 't1',
          name: 'Strovolos United',
          badge: <Text>SU</Text>,
          action: { label: 'Invite', variant: 'secondary', onPress: () => onInvite('t1') },
        },
      ],
    },
  ];
}

describe('matchRange', () => {
  it.each([
    ['Stavros Charalambous', 's', [0, 1]],
    ['Stavros Charalambous', 'STA', [0, 3]],
    ['Stavros Charalambous', 'char', [8, 12]],
    ['Stavros Charalambous', '  sta ', [0, 3]],
    ['Stavros Charalambous', 'ros', null],
    ['Stavros Charalambous', '', null],
    ['Stavros Charalambous', 'Stavros Charalambous FC', null],
  ] as const)('%s with "%s" → %j', (name, query, expected) => {
    expect(matchRange(name, query)).toEqual(expected);
  });
});

describe('SuggestionList', () => {
  it('shows each section under its small heading, in order', async () => {
    await render(<SuggestionList sections={sections()} query="s" />);
    expect(screen.getByRole('header', { name: 'Players' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Teams' })).toBeTruthy();
    const names = screen
      .getAllByLabelText(/^(Stavros Charalambous|Savvas Andreou|Strovolos United)$/)
      .map((n) => n.props.accessibilityLabel);
    expect(names).toEqual(['Stavros Charalambous', 'Savvas Andreou', 'Strovolos United']);
  });

  it('puts the typed prefix in bold and the rest in the normal weight', async () => {
    await render(<SuggestionList sections={sections()} query="sta" />);
    expect(flatStyle(screen.getByText('Sta')).fontFamily).toBe(fontFamilies.inter.bold);
    const line = screen.getByText('Stavros Charalambous');
    expect(flatStyle(line).fontFamily).toBe(fontFamilies.inter.regular);
  });

  it('reads each row by its full name, and its subtitle as a hint', async () => {
    await render(<SuggestionList sections={sections()} query="sta" />);
    const row = screen.getByTestId('suggestion-p1');
    expect(row.props.accessibilityLabel).toBe('Stavros Charalambous');
    expect(row.props.accessibilityHint).toBe('@stavros');
  });

  // Panos's testing (3 December): "Stavros Charalamb…" was cut. A long name
  // or username wraps onto more lines, at 100% and 200% text, never cut.
  it('never cuts a long name or username', async () => {
    await render(<SuggestionList sections={sections()} query="" />);
    for (const label of ['Stavros Charalambous', '@stavros']) {
      const node = screen.getAllByText(label, { exact: false }).find((n) => n.props.numberOfLines !== undefined);
      expect(node).toBeUndefined();
    }
  });

  it('a row opens what it names; its pill does its own action', async () => {
    const onInvite = jest.fn();
    const onOpen = jest.fn();
    await render(<SuggestionList sections={sections(onInvite, onOpen)} query="s" />);
    await fireEvent.press(screen.getByTestId('suggestion-p1'));
    expect(onOpen).toHaveBeenCalledWith('p1');
    await fireEvent.press(screen.getByTestId('invite-p1'));
    expect(onInvite).toHaveBeenCalledWith('p1');
  });

  it('names each action after its row', async () => {
    await render(<SuggestionList sections={sections()} query="s" />);
    expect(screen.getByRole('button', { name: 'Invite Stavros Charalambous' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Invite Strovolos United' })).toBeTruthy();
  });

  it('a row without onPress is not a button', async () => {
    await render(<SuggestionList sections={sections()} query="s" />);
    expect(screen.queryByRole('button', { name: 'Savvas Andreou' })).toBeNull();
    expect(screen.getByLabelText('Savvas Andreou')).toBeTruthy();
  });

  it('shows a badge in place of an avatar', async () => {
    await render(<SuggestionList sections={sections()} query="s" />);
    // Drawn, but hidden from screen readers: the row reads the name.
    expect(screen.getByText('SU', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('SU')).toBeNull();
  });

  it('shows one skeleton row while loading', async () => {
    await render(<SuggestionList sections={[]} query="s" loading testID="booking-suggestions" />);
    expect(screen.getAllByTestId('suggestion-skeleton')).toHaveLength(1);
    expect(screen.getByTestId('booking-suggestions')).toBeTruthy();
  });

  it('keeps showing results while loading more, with the skeleton after them', async () => {
    await render(<SuggestionList sections={sections()} query="s" loading />);
    expect(screen.getByTestId('suggestion-p1')).toBeTruthy();
    expect(screen.getAllByTestId('suggestion-skeleton')).toHaveLength(1);
  });

  it('renders nothing when empty and not loading', async () => {
    const view = await render(<SuggestionList sections={[]} query="zz" testID="booking-suggestions" />);
    expect(view.toJSON()).toBeNull();
    await view.rerender(<SuggestionList sections={[{ title: 'Players', items: [] }]} query="zz" testID="booking-suggestions" />);
    expect(view.toJSON()).toBeNull();
  });

  it('hides a section with no rows', async () => {
    await render(<SuggestionList sections={[...sections(), { title: 'Venues', items: [] }]} query="s" />);
    expect(screen.queryByRole('header', { name: 'Venues' })).toBeNull();
  });

  it('scrolls inside a height of about five rows', async () => {
    await render(<SuggestionList sections={sections()} query="s" testID="list" />);
    const scroll = screen.getByTestId('list-scroll');
    const max = Number(flatStyle(scroll).maxHeight);
    expect(max).toBeGreaterThanOrEqual(5 * 56);
    expect(max).toBeLessThanOrEqual(6 * 64);
    expect(scroll.props.nestedScrollEnabled).toBe(true);
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
  });

  it('follows dark mode', async () => {
    await render(withTheme(<SuggestionList sections={sections()} query="s" testID="list" />, { appearance: 'dark' }));
    expect(flatStyle(screen.getByTestId('list')).backgroundColor).toBe(darkPalette.surface);
  });
});
