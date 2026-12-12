import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Keyboard, Modal, StyleSheet } from 'react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import type { Footballer } from '@/lib/dream-teams';

import { FootballerSearchSheet, SEARCH_DEBOUNCE_MS } from './footballer-search-sheet';

// Slow to load on a cold cache: with the file, not in the first test.
loadWithFile(Modal, FootballerSearchSheet);

const mockSearch = jest.fn();
// Same-name footballers (12 December): the games search their own list, one
// row per name; it answers through mockSearch with no position.
const mockGuessSearch = jest.fn((query: string) => mockSearch(query, null));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// The SVG drawings (flags, the silhouette) as plain views: parsing each
// flag's SVG under Jest is slow and not what these tests check.
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const plain = (props: object) => React.createElement(View, props);
  return { __esModule: true, default: plain, Path: plain, Circle: plain, Line: plain, Rect: plain, G: plain, SvgXml: plain };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/lib/dream-teams', () => ({
  ...jest.requireActual('@/lib/dream-teams'),
  searchFootballers: (...a: unknown[]) => mockSearch(...a),
  searchGuessFootballers: (query: string) => mockGuessSearch(query),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const valdes: Footballer = {
  id: 'Q9001',
  name: 'Víctor Valdés',
  nationality: 'Spain',
  position: 'GK',
  birthYear: 1982,
  activeFrom: 2002,
  activeTo: 2017,
  shirtColours: [],
};

async function settle() {
  await act(async () => {
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  mockSearch.mockReset().mockResolvedValue({ data: [valdes], error: null });
  mockGuessSearch.mockClear();
});
afterEach(() => jest.useRealTimers());

const open = (over: Partial<Parameters<typeof FootballerSearchSheet>[0]> = {}) =>
  render(
    <FootballerSearchSheet visible position="GK" inTeam={[]} onPick={jest.fn()} onClose={jest.fn()} {...over} />,
  );

it('opens filtered to the spot’s position, most famous first, with a skeleton until results', async () => {
  await open();
  expect(screen.getByText('Pick a Goalkeeper')).toBeTruthy();
  expect(screen.getByTestId('dream-team-search-skeleton')).toBeTruthy();
  await settle();
  expect(mockSearch).toHaveBeenCalledWith('', 'GK');
  expect(screen.getByText('Víctor Valdés')).toBeTruthy();
  // R4c: the facts as small pills.
  expect(screen.getAllByTestId('footballer-fact').map((f) => f.props.accessibilityLabel)).toEqual(['Spain', 'Goalkeeper', '2002–2017']);
});

it('searches what is typed, after a pause', async () => {
  await open();
  await settle();
  await fireEvent.changeText(screen.getByTestId('dream-team-search-input'), 'valdes');
  expect(mockSearch).toHaveBeenCalledTimes(1);
  await settle();
  expect(mockSearch).toHaveBeenLastCalledWith('valdes', 'GK');
});

it('Show all positions searches every position', async () => {
  await open();
  await settle();
  await fireEvent.press(screen.getByTestId('dream-team-search-all-positions'));
  await settle();
  expect(mockSearch).toHaveBeenLastCalledWith('', null);
});

it('the bench searches every position, with no toggle', async () => {
  await open({ position: null });
  await settle();
  expect(screen.getByText('Pick a sub')).toBeTruthy();
  expect(mockSearch).toHaveBeenCalledWith('', null);
  expect(screen.queryByTestId('dream-team-search-all-positions')).toBeNull();
});

it('picks a player and marks one already in the team', async () => {
  const onPick = jest.fn();
  await open({ onPick, inTeam: ['Q9001'] });
  await settle();
  expect(screen.getAllByTestId('footballer-fact').map((f) => f.props.accessibilityLabel)).toEqual(['Spain', 'Goalkeeper', '2002–2017', 'In team']);
  expect(screen.getByTestId('dream-team-search-row').props.accessibilityLabel).toBe('Víctor Valdés, Spain · Goalkeeper · 2002–2017 · In team');
  await fireEvent.press(screen.getByTestId('dream-team-search-row'));
  expect(onPick).toHaveBeenCalledWith(valdes);
});

it('nothing found: one line', async () => {
  mockSearch.mockResolvedValue({ data: [], error: null });
  await open();
  await settle();
  expect(screen.getByText('No players found')).toBeTruthy();
});

it('an error: one line and Try again', async () => {
  mockSearch.mockResolvedValueOnce({ data: null, error: 'Something went wrong. Try again.' });
  await open();
  await settle();
  expect(screen.getByText('Something went wrong. Try again.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Try again'));
  await settle();
  expect(mockSearch).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Víctor Valdés')).toBeTruthy();
});

it('does not search while closed', async () => {
  await open({ visible: false });
  await settle();
  expect(mockSearch).not.toHaveBeenCalled();
});

// G1: Guess the player picks from the same search, every position.
it('the guess variant: every position, guesses marked, its own testIDs', async () => {
  const onPick = jest.fn();
  await open({ variant: 'guess', position: null, inTeam: ['Q9001'], onPick });
  expect(screen.getByText('Guess')).toBeTruthy();
  expect(screen.getByTestId('guess-search-skeleton')).toBeTruthy();
  await settle();
  expect(mockGuessSearch).toHaveBeenCalledWith('');
  expect(mockSearch).toHaveBeenCalledWith('', null);
  expect(screen.queryByTestId('dream-team-search-all-positions')).toBeNull();
  // Android bug hunt 12 Dec (bug 19): the games' list is names only (no
  // nationality, position or years: they gave the clues away); a guess
  // already made is still marked.
  expect(screen.queryAllByTestId('footballer-fact').map((p) => p.props.accessibilityLabel)).toEqual(['Guessed']);
  expect(screen.getByTestId('guess-search-row').props.accessibilityLabel).toBe('Víctor Valdés, Guessed');
  // Android re-check (12 December): a row tagged Guessed can't be picked; its Pick pill reads as off.
  expect(screen.getByTestId('guess-search-row').props.accessibilityState).toEqual({ disabled: true });
  expect(screen.getByTestId('guess-search-pick').props.accessibilityState).toEqual({ disabled: true });
  await fireEvent.press(screen.getByTestId('guess-search-row'));
  expect(onPick).not.toHaveBeenCalled();
});

it('the guess variant picks a row not guessed yet', async () => {
  const onPick = jest.fn();
  await open({ variant: 'guess', position: null, inTeam: [], onPick });
  await settle();
  await fireEvent.changeText(screen.getByTestId('guess-search-input'), 'valdes');
  await settle();
  expect(screen.getByTestId('guess-search-row').props.accessibilityState).toEqual({ disabled: false });
  expect(screen.getByTestId('guess-search-pick').props.accessibilityState).toEqual({ disabled: false });
  await fireEvent.press(screen.getByTestId('guess-search-row'));
  expect(onPick).toHaveBeenCalledWith(valdes);
});

// Same-name footballers (12 December): the list stands for a name with one
// footballer; a name already guessed through another footballer of that
// name (the Grid places the one who fits) is still marked, accents ignored.
it('the guess variant marks a name already guessed, whichever footballer', async () => {
  await open({ variant: 'guess', position: null, inTeam: ['Q7'], takenNames: ['VICTOR VALDES'] });
  await settle();
  expect(screen.getByTestId('guess-search-row').props.accessibilityLabel).toBe('Víctor Valdés, Guessed');
});

it('the Dream Team search ignores names: only its own footballers are marked', async () => {
  await open({ inTeam: ['Q7'], takenNames: ['Víctor Valdés'] });
  await settle();
  expect(mockGuessSearch).not.toHaveBeenCalled();
  expect(screen.queryAllByTestId('footballer-fact').map((p) => p.props.accessibilityLabel)).not.toContain('In team');
});

// Android bug hunt 12 Dec (bug 19): «Μάντεψε» opened the search without
// focusing the field, so typing went nowhere. The games' search focuses
// itself; the Dream Team's doesn't (it opens on a list to browse).
it('the guess variant focuses the search field; the Dream Team does not', async () => {
  await open({ variant: 'guess', position: null });
  expect(screen.getByTestId('guess-search-input').props.autoFocus).toBe(true);
  await open({ position: 'GK' });
  expect(screen.getByTestId('dream-team-search-input').props.autoFocus).toBeFalsy();
});

it.each([
  ['Guess the player and Career path', { variant: 'guess' as const, position: null }],
  ['Grid', { variant: 'guess' as const, position: null, title: 'Sample FC × Spain' }],
])('%s: names only, never cut', async (_, over) => {
  mockSearch.mockResolvedValue({ data: [{ ...valdes, name: 'Víctor Valdés Arribas Long Second Name', countryCode: 'ES' }], error: null });
  await open(over);
  await settle();
  expect(screen.queryAllByTestId('footballer-search-flag')).toHaveLength(0);
  expect(screen.queryAllByTestId('footballer-fact')).toHaveLength(0);
  expect(screen.getByText('Víctor Valdés Arribas Long Second Name').props.numberOfLines).toBeUndefined();
});

it('the guess variant: nothing found', async () => {
  mockSearch.mockResolvedValue({ data: [], error: null });
  await open({ variant: 'guess', position: null });
  await settle();
  expect(screen.getByTestId('guess-search-empty')).toBeTruthy();
});

// G3: Grid's square names itself in the title ("Sample FC × Spain").
it('the guess variant can name what it is for', async () => {
  await open({ variant: 'guess', position: null, title: 'Sample FC × Spain' });
  expect(screen.getByText('Sample FC × Spain')).toBeTruthy();
  expect(screen.queryByText('Guess')).toBeNull();
});

// Step "Pitches like SofaScore": each row shows the footballer's flag beside the name.
describe('the flag beside each name', () => {
  it('a known country: its flag, in the row, beside the name', async () => {
    mockSearch.mockResolvedValue({ data: [{ ...valdes, countryCode: 'ES' }], error: null });
    await open();
    await settle();
    const row = screen.getByTestId('dream-team-search-row');
    // The flag circle, and Spain again as a fact pill.
    expect(within(row).getAllByLabelText('Spain')).toHaveLength(2);
    expect(within(row).getByTestId('footballer-search-flag')).toBeTruthy();
    expect(within(row).getByText('Víctor Valdés')).toBeTruthy();
    expect(row.props.accessibilityLabel).toBe('Víctor Valdés, Spain · Goalkeeper · 2002–2017');
    expect(row.props.accessibilityRole).toBe('button');
  });

  it('no nationality: no flag and no placeholder', async () => {
    mockSearch.mockResolvedValue({ data: [{ ...valdes, countryCode: null }], error: null });
    await open();
    await settle();
    const row = screen.getByTestId('dream-team-search-row');
    expect(within(row).queryByTestId('footballer-search-flag')).toBeNull();
    expect(within(row).queryByLabelText('Unknown country')).toBeNull();
    expect(within(row).getByText('Víctor Valdés')).toBeTruthy();
  });

  // Android bug hunt 12 Dec (bug 19): in the games a flag is a clue, so the
  // guess variant shows the name with a plain initials circle instead.
  it('the guess variant: no flag, an initials circle and the name', async () => {
    const xavi = { ...valdes, id: 'Q9003', name: 'Xavi', countryCode: 'ES' };
    const kane = { ...valdes, id: 'Q9005', name: 'Harry Kane', nationality: 'England', countryCode: 'GB-ENG' };
    mockSearch.mockResolvedValue({ data: [xavi, kane], error: null });
    await open({ variant: 'guess', position: null });
    await settle();
    const rows = screen.getAllByTestId('guess-search-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).queryByTestId('footballer-search-flag')).toBeNull();
    expect(within(rows[0]).getByTestId('guess-search-initials')).toBeTruthy();
    expect(within(rows[1]).queryByLabelText('England')).toBeNull();
    expect(rows[1].props.accessibilityLabel).toBe('Harry Kane');
    expect(within(rows[1]).queryByText(/2002|GK|DEF|MID|FWD/)).toBeNull();
  });

  it('a row is at least 44 points tall', async () => {
    await open();
    await settle();
    const style = StyleSheet.flatten(screen.getByTestId('dream-team-search-row').props.style);
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
  });
});

// Decided by Panos, 1 December: the flag from the moment the list appears.
// Android bug hunt 12 Dec (bug 19): the games' guess lists are names only,
// so this now covers the Dream Team's two lists.
describe.each([
  ['Dream Team', { position: 'GK' as const }],
  ['Pick a sub', { position: null }],
])('%s', (_, over) => {
  it('flags on the first list, before anything is typed', async () => {
    mockSearch.mockResolvedValue({
      data: [
        { ...valdes, countryCode: 'ES' },
        { ...valdes, id: 'Q2', name: 'Nobody', nationality: null, countryCode: null },
      ],
      error: null,
    });
    await open(over);
    await settle();
    expect(mockSearch).toHaveBeenCalledTimes(1);
    expect(mockSearch.mock.calls[0][0]).toBe('');
    expect(screen.getAllByTestId('footballer-search-flag')).toHaveLength(1);
  });
});

describe('the keyboard', () => {
  it.each(['skeleton', 'empty'])('tapping the %s space hides it and keeps the search open', async (state) => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const onClose = jest.fn();
    mockSearch.mockResolvedValue({ data: [], error: null });
    await open({ onClose });
    if (state === 'empty') await settle();
    await fireEvent.press(screen.getByTestId(`dream-team-search-${state}`));
    expect(dismiss).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId(`dream-team-search-${state}`)).toBeTruthy();
    dismiss.mockRestore();
  });

  it('a tap on the list hides it (handled taps pick), and the results stay', async () => {
    const onClose = jest.fn();
    await open({ onClose });
    await settle();
    const list = screen.getByTestId('dream-team-search-list');
    expect(list.props.keyboardShouldPersistTaps).toBe('handled');
    expect(list.props.keyboardDismissMode).toBe('on-drag');
    expect(screen.getAllByTestId('dream-team-search-row')).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
  });
});

// Decided by Panos, 1 December: scrolling never closes the search.
describe.each(['dream-team', 'guess'] as const)('the %s sheet stays open', (variant) => {
  it('scrolling the list does not close it: neither the sheet nor its content takes a drag', async () => {
    const onClose = jest.fn();
    await open({ variant, onClose });
    await settle();
    const list = screen.getByTestId(`${variant}-search-list`);
    await fireEvent(list, 'scrollBeginDrag', { nativeEvent: { contentOffset: { y: 0 } } });
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 200 } } });
    for (const id of ['sheet', 'sheet-content']) {
      expect(screen.getByTestId(id).props.onMoveShouldSetResponder).toBeUndefined();
      expect(screen.getByTestId(id).props.onMoveShouldSetResponderCapture).toBeUndefined();
    }
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getAllByTestId(`${variant}-search-row`)).toHaveLength(1);
  });

  it('the handle, the X and a tap outside close it', async () => {
    const onClose = jest.fn();
    await open({ variant, onClose });
    await settle();
    const { props } = screen.getByTestId('sheet-handle');
    const touch = (y: number, t: number) => ({
      nativeEvent: { touches: [{ pageX: 0, pageY: y }], changedTouches: [], pageX: 0, pageY: y, timestamp: t },
      touchHistory: {
        numberActiveTouches: 1,
        indexOfSingleActiveTouch: 0,
        mostRecentTimeStamp: t,
        touchBank: [
          {
            touchActive: true, startPageX: 0, startPageY: 0, startTimeStamp: 0,
            currentPageX: 0, currentPageY: y, currentTimeStamp: t,
            previousPageX: 0, previousPageY: 0, previousTimeStamp: 0,
          },
        ],
      },
    });
    await act(async () => {
      props.onMoveShouldSetResponderCapture(touch(20, 10));
      expect(props.onMoveShouldSetResponder(touch(20, 10))).toBe(true);
      props.onResponderGrant(touch(20, 10));
      props.onResponderMove(touch(220, 400));
      props.onResponderRelease(touch(220, 400));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    await fireEvent.press(screen.getByTestId('sheet-scrim', { includeHiddenElements: true }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});

// Futty Redesign 2 (15 Grid search): the guess variant only.
describe('the two looks', () => {
  const club = { kind: 'club' as const, id: 'Q1', name: 'Sample Club FC', shortName: 'Sample Club', colours: ['#FFFFFF', '#00529F'] };
  const nation = { kind: 'nation' as const, id: 'Q29', name: 'Spain', code: 'ES' };
  const position = { kind: 'position' as const, id: 'FWD', name: 'Forward' };
  const hidden = { includeHiddenElements: true };

  it('guess: a 48 search pill with a clear circle', async () => {
    await open({ variant: 'guess', position: null });
    expect(StyleSheet.flatten(screen.getByTestId('text-field-search').props.style)).toMatchObject({ minHeight: 48, borderRadius: 999 });
    await fireEvent.changeText(screen.getByTestId('guess-search-input'), 'pe');
    await fireEvent.press(screen.getByTestId('guess-search-input-clear'));
    expect(screen.getByTestId('guess-search-input').props.value).toBe('');
  });

  it('guess: the square’s club and country as circles, a real flag, never a code; whose move in Grid for two', async () => {
    await open({ variant: 'guess', position: null, title: 'Sample Club × Spain', categories: [club, nation], mark: 'o' });
    expect(screen.getByTestId('guess-search-category-0-badge', hidden)).toBeTruthy();
    expect(screen.getByTestId('guess-search-category-1-flag', hidden)).toBeTruthy();
    expect(screen.queryByText('ES', hidden)).toBeNull();
    expect(screen.getByTestId('guess-search-mark', hidden)).toHaveTextContent('O');
  });

  it('guess: a position as a circle; the daily Grid has no mark', async () => {
    await open({ variant: 'guess', position: null, categories: [club, position] });
    expect(screen.getByTestId('guess-search-category-1-position', hidden)).toHaveTextContent('FWD');
    expect(screen.queryByTestId('guess-search-mark', hidden)).toBeNull();
  });

  it('R4c: Dream Team has the same search pill, facts as pills and a Pick pill; never the circles', async () => {
    mockSearch.mockResolvedValue({ data: [{ ...valdes, countryCode: 'ES' }], error: null });
    await open({ categories: [club, nation], mark: 'x' });
    await settle();
    expect(StyleSheet.flatten(screen.getByTestId('text-field-search').props.style)).toMatchObject({ minHeight: 48, borderRadius: 999 });
    expect(screen.getByTestId('dream-team-search-input').props.placeholder).toBe('Search');
    expect(screen.getAllByTestId('footballer-fact').map((f) => f.props.accessibilityLabel)).toEqual(['Spain', 'Goalkeeper', '2002–2017']);
    expect(screen.getByText('Pick')).toBeTruthy();
    expect(screen.queryByTestId('guess-search-categories', hidden)).toBeNull();
    const row = StyleSheet.flatten(screen.getByTestId('dream-team-search-row').props.style);
    expect(row).toMatchObject({ minHeight: 44 });
    expect(StyleSheet.flatten(screen.getByTestId('footballer-search-flag').props.style)).toMatchObject({ width: 44, height: 44 });
    expect(screen.getByText('Víctor Valdés').props.numberOfLines).toBeUndefined();
  });
});
