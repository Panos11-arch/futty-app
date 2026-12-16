// S21: building your dream team (SofaScore's "Create your team", Futty's style).
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import DreamTeamEditScreen from '@/app/dream-team/edit/[format]';
import { type StyleProp, StyleSheet, type TextStyle } from 'react-native';

import { lightPalette, radius } from '@/constants/futty-theme';
import type { DreamTeam, Footballer } from '@/lib/dream-teams';

import { CASES, expectLastCardClear, expectNoSidewaysScroll, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

const colourOf = (node: { props: Record<string, unknown> }) => StyleSheet.flatten(node.props.style as StyleProp<TextStyle>)?.color;

let mockParams: Record<string, string> = {};
let mockState: Record<string, unknown>;
const mockReload = jest.fn();
const mockSave = jest.fn();
const mockAutofill = jest.fn();
const mockSearch = jest.fn();
const mockSuccess = jest.fn();
let mockLastTitle: string | undefined;

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: {
    Screen: ({ options }: { options: { title?: string } }) => {
      mockLastTitle = options.title;
      return null;
    },
  },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { success: () => mockSuccess(), tap: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/use-dream-team', () => ({ useDreamTeam: () => ({ ...mockState, reload: mockReload }) }));
jest.mock('@/lib/dream-teams', () => ({
  ...jest.requireActual('@/lib/dream-teams'),
  saveDreamTeam: (...a: unknown[]) => mockSave(...a),
  fetchAutofill: (...a: unknown[]) => mockAutofill(...a),
  searchFootballers: (...a: unknown[]) => mockSearch(...a),
}));

const fb = (id: string, position: Footballer['position'], name: string): Footballer => ({
  id,
  name,
  nationality: 'Spain',
  position,
  birthYear: 1980,
  activeFrom: 2000,
  activeTo: 2015,
  shirtColours: [],
});
const valdes = fb('Q9001', 'GK', 'Víctor Valdés');
const puyol = fb('Q9002', 'DEF', 'Carles Puyol');
const xavi = fb('Q9003', 'MID', 'Xavi');

const team = (over: Partial<DreamTeam> = {}): DreamTeam => ({
  ownerId: 'me',
  ownerName: 'Ann Lee',
  ownerUsername: 'ann',
  mine: true,
  canShareLink: true,
  format: 5,
  formation: null,
  updatedAt: null,
  players: [],
  ...over,
});

async function layout() {
  await fireEvent(screen.getByTestId('dream-team-board'), 'layout', { nativeEvent: { layout: { width: 320, height: 0 } } });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  mockParams = { format: '5' };
  mockState = { status: 'ready', team: team() };
  mockSave.mockResolvedValue({ data: team(), error: null });
  mockSearch.mockResolvedValue({ data: [puyol], error: null });
  mockAutofill.mockImplementation(async (position: Footballer['position'], _exclude: string[], count: number) =>
    Array.from({ length: count }, (_, i) => fb(`${position}${i}`, position, `Auto ${position} ${i}`)),
  );
});

it('a new team: "Your 5-a-side", "Players 0/5" in red, the default formation and an empty pitch', async () => {
  await render(<DreamTeamEditScreen />);
  await layout();
  expect(mockLastTitle).toBe('Your 5-a-side');
  expect(screen.getByText('Players')).toBeTruthy();
  const count = screen.getByTestId('dream-team-count');
  expect(count.props.children).toBe('0/5');
  expect(colourOf(count)).toBe(lightPalette.danger);
  expect(screen.getByTestId('dream-team-formation-1-2-1').props.accessibilityState).toMatchObject({ selected: true });
  for (const f of ['2-1-1', '2-2']) expect(screen.getByTestId(`dream-team-formation-${f}`)).toBeTruthy();
  expect(screen.getByLabelText('Goalkeeper: empty')).toBeTruthy();
  expect(screen.getByTestId('dream-team-autofill')).toBeTruthy();
  expect(screen.getByTestId('dream-team-save')).toBeTruthy();
});

it('R4c: the formation switch is pill chips, the picked one filled with a check; the count is a pill', async () => {
  const { radius } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
  const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  await render(<DreamTeamEditScreen />);
  await layout();
  const picked = screen.getByTestId('dream-team-formation-1-2-1');
  expect(flatStyle(picked)).toMatchObject({ borderRadius: radius.pill, backgroundColor: lightPalette.selectedFill });
  expect(screen.getByTestId('dream-team-formation-1-2-1-check')).toBeTruthy();
  expect(flatStyle(screen.getByTestId('dream-team-formation-2-2')).backgroundColor).toBe(lightPalette.surface);
  await fireEvent.press(screen.getByTestId('dream-team-formation-2-2'));
  expect(screen.getByTestId('dream-team-formation-2-2').props.accessibilityState).toMatchObject({ selected: true });
  expect(flatStyle(screen.getByTestId('dream-team-count-pill'))).toMatchObject({
    borderRadius: radius.pill,
    backgroundColor: lightPalette.dangerLight,
  });
});

it('starts from the saved team', async () => {
  mockState = {
    status: 'ready',
    team: team({ formation: '2-2', players: [{ ...valdes, slot: 'S1' }, { ...xavi, slot: 'B1' }] }),
  };
  await render(<DreamTeamEditScreen />);
  await layout();
  expect(screen.getByTestId('dream-team-formation-2-2').props.accessibilityState).toMatchObject({ selected: true });
  expect(screen.getByTestId('dream-team-count').props.children).toBe('1/5');
  expect(screen.getByLabelText('Goalkeeper: Víctor Valdés')).toBeTruthy();
  expect(screen.getByLabelText('Bench: Xavi')).toBeTruthy();
});

it('tapping an empty spot searches that position; picking fills it', async () => {
  await render(<DreamTeamEditScreen />);
  await layout();
  await fireEvent.press(screen.getByTestId('dream-team-slot-S2'));
  expect(screen.getByText('Pick a Defender')).toBeTruthy();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 300));
  });
  expect(mockSearch).toHaveBeenCalledWith('', 'DEF');
  await fireEvent.press(screen.getByTestId('dream-team-search-row'));
  expect(screen.getByLabelText('Defender: Carles Puyol')).toBeTruthy();
  expect(screen.getByTestId('dream-team-count').props.children).toBe('1/5');
});

it('a filled spot offers Replace and Remove', async () => {
  mockState = { status: 'ready', team: team({ formation: '1-2-1', players: [{ ...valdes, slot: 'S1' }] }) };
  await render(<DreamTeamEditScreen />);
  await layout();
  await fireEvent.press(screen.getByTestId('dream-team-slot-S1'));
  expect(screen.getByTestId('dream-team-replace')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('dream-team-remove'));
  expect(screen.getByLabelText('Goalkeeper: empty')).toBeTruthy();
  expect(screen.getByTestId('dream-team-count').props.children).toBe('0/5');
});

it('Replace opens the search for that spot', async () => {
  mockState = { status: 'ready', team: team({ formation: '1-2-1', players: [{ ...valdes, slot: 'S1' }] }) };
  await render(<DreamTeamEditScreen />);
  await layout();
  await fireEvent.press(screen.getByTestId('dream-team-slot-S1'));
  await fireEvent.press(screen.getByTestId('dream-team-replace'));
  // The search opens once the footballer sheet has gone (iOS).
  expect(await screen.findByText('Pick a Goalkeeper')).toBeTruthy();
});

it('Auto-fill fills every empty spot; the count turns green when full', async () => {
  await render(<DreamTeamEditScreen />);
  await layout();
  await fireEvent.press(screen.getByTestId('dream-team-autofill'));
  const count = screen.getByTestId('dream-team-count');
  expect(count.props.children).toBe('5/5');
  expect(colourOf(count)).toBe(lightPalette.positive);
  expect(mockAutofill).toHaveBeenCalledWith('GK', [], 1);
  expect(screen.getByTestId('dream-team-autofill').props.accessibilityState).toMatchObject({ disabled: true });
});

it('Auto-fill failing: one line', async () => {
  mockAutofill.mockRejectedValue(new Error('Something went wrong. Try again.'));
  await render(<DreamTeamEditScreen />);
  await layout();
  await fireEvent.press(screen.getByTestId('dream-team-autofill'));
  expect(screen.getByText('Something went wrong. Try again.')).toBeTruthy();
});

it('changing formation keeps the players and moves the spots', async () => {
  mockState = { status: 'ready', team: team({ formation: '1-2-1', players: [{ ...xavi, slot: 'S3' }] }) };
  await render(<DreamTeamEditScreen />);
  await layout();
  expect(screen.getByLabelText('Midfielder: Xavi')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('dream-team-formation-2-2'));
  expect(screen.getByLabelText('Defender: Xavi')).toBeTruthy();
});

it('Save (a partial team is fine) sends the slots, buzzes, and opens the team', async () => {
  mockState = { status: 'ready', team: team({ players: [{ ...valdes, slot: 'S1' }] }) };
  await render(<DreamTeamEditScreen />);
  await fireEvent.press(screen.getByTestId('dream-team-save'));
  expect(mockSave).toHaveBeenCalledWith(5, '1-2-1', { S1: valdes });
  expect(mockSuccess).toHaveBeenCalled();
  expect(router.replace).toHaveBeenCalledWith({ pathname: '/dream-team/[format]', params: { format: '5' } });
});

it('Save from the view goes back to it', async () => {
  mockParams = { format: '5', from: 'view' };
  await render(<DreamTeamEditScreen />);
  await fireEvent.press(screen.getByTestId('dream-team-save'));
  expect(router.back).toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
});

it('Save refused: one line, stays on the screen, no buzz', async () => {
  mockSave.mockResolvedValue({ data: null, error: 'A player is in twice. Remove one.' });
  await render(<DreamTeamEditScreen />);
  await fireEvent.press(screen.getByTestId('dream-team-save'));
  expect(screen.getByText('A player is in twice. Remove one.')).toBeTruthy();
  expect(mockSuccess).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
});

describe('states', () => {
  it('loading: a skeleton and no Save', async () => {
    mockState = { status: 'loading' };
    await render(<DreamTeamEditScreen />);
    expect(screen.getByTestId('dream-team-edit-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('dream-team-save')).toBeNull();
  });

  it('error: one line and Try again', async () => {
    mockState = { status: 'error', message: 'Something went wrong. Try again.' };
    await render(<DreamTeamEditScreen />);
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalled();
  });

  it('a format that does not exist: Team not found', async () => {
    mockParams = { format: '8' };
    await render(<DreamTeamEditScreen />);
    expect(screen.getByText('Team not found')).toBeTruthy();
    expect(screen.queryByTestId('dream-team-save')).toBeNull();
  });
});

// R4c part B: light and dark, 100% and 200% (slider and phone).
describe('Dream Team edit at every text size (R4c)', () => {
  it.each(CASES)('%s, %s: formation chips, the count pill, Auto-fill fits its label', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    await show(<DreamTeamEditScreen />, scheme, slider, phone);
    await layout();
    const picked = screen.getByTestId('dream-team-formation-1-2-1');
    expect(picked.props.accessibilityState).toMatchObject({ selected: true });
    expect(StyleSheet.flatten(picked.props.style)).toMatchObject({ borderRadius: radius.pill, backgroundColor: p.selectedFill });
    expect(StyleSheet.flatten(screen.getByTestId('dream-team-count-pill').props.style).backgroundColor).toBe(p.dangerLight);
    expect(StyleSheet.flatten(screen.getByTestId('dream-team-autofill').props.style).alignSelf).not.toBe('stretch');
    expectLastCardClear();
    expectNoSidewaysScroll();
  });
});
