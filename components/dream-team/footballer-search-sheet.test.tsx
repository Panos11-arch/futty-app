import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import type { Footballer } from '@/lib/dream-teams';

import { FootballerSearchSheet, SEARCH_DEBOUNCE_MS } from './footballer-search-sheet';

const mockSearch = jest.fn();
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
});
afterEach(() => jest.useRealTimers());

const open = (over: Partial<Parameters<typeof FootballerSearchSheet>[0]> = {}) =>
  render(
    <FootballerSearchSheet visible position="GK" inTeam={[]} onPick={jest.fn()} onClose={jest.fn()} {...over} />,
  );

it('opens filtered to the spot’s position, most famous first, with a skeleton until results', async () => {
  await open();
  expect(screen.getByText('Pick a GK')).toBeTruthy();
  expect(screen.getByTestId('dream-team-search-skeleton')).toBeTruthy();
  await settle();
  expect(mockSearch).toHaveBeenCalledWith('', 'GK');
  expect(screen.getByText('Víctor Valdés')).toBeTruthy();
  expect(screen.getByText('Spain · GK · 2002–2017')).toBeTruthy();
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
  expect(screen.getByText('Spain · GK · 2002–2017 · In team')).toBeTruthy();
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
  expect(mockSearch).toHaveBeenCalledWith('', null);
  expect(screen.queryByTestId('dream-team-search-all-positions')).toBeNull();
  expect(screen.getByText('Spain · GK · 2002–2017 · Guessed')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('guess-search-input'), 'valdes');
  await settle();
  await fireEvent.press(screen.getByTestId('guess-search-row'));
  expect(onPick).toHaveBeenCalledWith(valdes);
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
    expect(within(row).getByLabelText('Flag of Spain')).toBeTruthy();
    expect(within(row).getByText('Víctor Valdés')).toBeTruthy();
    expect(row.props.accessibilityLabel).toBe('Víctor Valdés, Spain · GK · 2002–2017');
    expect(row.props.accessibilityRole).toBe('button');
  });

  it('no country code: a plain circle, never a wrong flag', async () => {
    mockSearch.mockResolvedValue({ data: [{ ...valdes, countryCode: null }], error: null });
    await open();
    await settle();
    const row = screen.getByTestId('dream-team-search-row');
    expect(within(row).queryByLabelText(/^Flag of/)).toBeNull();
    expect(within(row).getByLabelText('Unknown country')).toBeTruthy();
  });

  it('every row has its flag, in the guess variant too', async () => {
    const xavi = { ...valdes, id: 'Q9003', name: 'Xavi', countryCode: 'ES' };
    const kane = { ...valdes, id: 'Q9005', name: 'Harry Kane', nationality: 'England', countryCode: 'GB-ENG' };
    mockSearch.mockResolvedValue({ data: [xavi, kane], error: null });
    await open({ variant: 'guess', position: null });
    await settle();
    const rows = screen.getAllByTestId('guess-search-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByLabelText('Flag of Spain')).toBeTruthy();
    expect(within(rows[1]).getByLabelText('Flag of England')).toBeTruthy();
  });

  it('a row is at least 44 points tall', async () => {
    await open();
    await settle();
    const style = StyleSheet.flatten(screen.getByTestId('dream-team-search-row').props.style);
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
  });
});
