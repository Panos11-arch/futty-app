// A6b: Share on Rankings → Team of the Week. Anyone shares the team card; a
// player the server picked also gets "I made Team of the Week". Names are as
// the server sent them. The phone's share sheet opens over ours; ours closes after.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { TotwShare } from '@/components/match/totw-share';
import { haptic } from '@/lib/haptics';
import type { TeamOfTheWeek, TeamOfTheWeekPlayer } from '@/lib/match/stats-api';

const mockUser: { current: { id: string } | null } = { current: { id: 'p9' } };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser.current }) }));
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }) }));

// The card's <Svg> as a view whose ref can export, like the native one.
const mockToDataURL = jest.fn((cb: (base64: string) => void, _options?: object) => cb('iVBORw0KGgo='));
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text, View } = jest.requireActual<typeof import('react-native')>('react-native');
  const actual = jest.requireActual<typeof import('react-native-svg')>('react-native-svg');
  class MockSvg extends React.Component<object> {
    toDataURL(cb: (base64: string) => void, options?: object) {
      return mockToDataURL(cb, options);
    }
    render() {
      return React.createElement(View, this.props);
    }
  }
  return { ...actual, __esModule: true, default: MockSvg, Text: (props: object) => React.createElement(Text, props) };
});
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache/' } },
  File: class {
    uri: string;
    constructor(dir: { uri: string }, name: string) {
      this.uri = `${dir.uri}${name}`;
    }
    create() {}
    write() {}
  },
}));
const mockShare = jest.fn((..._args: unknown[]) => Promise.resolve());
jest.mock('expo-sharing', () => ({
  isAvailableAsync: () => Promise.resolve(true),
  shareAsync: (...args: unknown[]) => mockShare(...args),
}));

const TITLE = 'Share card';
const sheetUpAtShare: boolean[] = [];

const team = (over: Partial<TeamOfTheWeek> = {}): TeamOfTheWeek => ({
  id: 't1',
  week_start: '2026-11-16',
  kind: 'general',
  area: 'city',
  area_key: 'limassol',
  area_name: 'Limassol',
  league_id: null,
  format: '5-a-side',
  matches: 9,
  ...over,
});
const player = (id: string, name: string, slot: TeamOfTheWeekPlayer['slot'], sort: number): TeamOfTheWeekPlayer => ({
  profile_id: id,
  name,
  slot,
  sort,
  games: 2,
  goals: 1,
  assists: 0,
  clean_sheets: 0,
  average_rating: 7.4,
  player_of_the_week: sort === 1,
});
// "Nikos" is an under-18: the server sends his first name only.
const PLAYERS = [player('p1', 'Kostas Ioannou', 'gk', 1), player('p2', 'Chris Pappas', 'def', 2), player('p5', 'Nikos', 'fwd', 3)];

beforeEach(() => {
  jest.clearAllMocks();
  sheetUpAtShare.length = 0;
  mockUser.current = { id: 'p9' };
  mockRpc.mockResolvedValue({ data: { venue: { instagram: null } }, error: null });
  mockShare.mockImplementation(() => {
    sheetUpAtShare.push(screen.queryByText(TITLE) !== null);
    return Promise.resolve();
  });
});

async function open(t = team(), players = PLAYERS) {
  await render(<TotwShare team={t} players={players} />);
  await fireEvent.press(screen.getByTestId('totw-share'));
}

describe('TotwShare', () => {
  it('no players: no button', async () => {
    await render(<TotwShare team={team()} players={[]} />);
    expect(screen.queryByTestId('totw-share')).toBeNull();
  });

  it('anyone gets the team card, with every name as the server sent it', async () => {
    await open();
    expect(screen.getByText(TITLE)).toBeTruthy();
    expect(screen.getByTestId('share-totw-team')).toBeTruthy();
    expect(screen.getByText('Share team')).toBeTruthy();
    expect(screen.queryByTestId('share-totw-player')).toBeNull();
    expect(screen.getAllByTestId('card-team-line').map((n) => n.props.children)).toEqual(['Kostas Ioannou', 'Chris Pappas', 'Nikos']);
  });

  it('a picked player also gets "I made Team of the Week"', async () => {
    mockUser.current = { id: 'p5' };
    await open();
    expect(screen.getByTestId('share-totw-player')).toBeTruthy();
    expect(screen.getByText('Share my pick')).toBeTruthy();
    expect(screen.getByTestId('card-player').props.children).toBe('Nikos');
  });

  it("shares the team card over our sheet, then closes ours", async () => {
    await open();
    await fireEvent.press(screen.getByTestId('share-totw-team'));
    expect(haptic.tap).toHaveBeenCalled();
    expect(mockToDataURL.mock.calls[0][1]).toEqual({ width: 1080, height: 1920 });
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(1));
    expect(mockShare.mock.calls[0][0]).toBe('file:///cache/futty-totw-team-t1.png');
    expect(sheetUpAtShare).toEqual([true]);
    await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());
  });

  it("shares the player's card over our sheet", async () => {
    mockUser.current = { id: 'p5' };
    await open();
    await fireEvent.press(screen.getByTestId('share-totw-player'));
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(1));
    expect(mockShare.mock.calls[0][0]).toBe('file:///cache/futty-totw-player-t1.png');
    expect(sheetUpAtShare).toEqual([true]);
  });

  it('a failed share says so in our sheet, and Try again shares again', async () => {
    mockShare.mockImplementationOnce(() => Promise.reject(new Error('share')));
    await open();
    await fireEvent.press(screen.getByTestId('share-totw-team'));
    expect(await screen.findByText("The card couldn't be shared. Try again.")).toBeTruthy();
    expect(screen.getByText(TITLE)).toBeTruthy();
    expect(haptic.error).toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(2));
  });

  it('a failed export stays in the sheet, with Try again', async () => {
    mockToDataURL.mockImplementationOnce(() => {
      throw new Error('native');
    });
    await open();
    await fireEvent.press(screen.getByTestId('share-totw-team'));
    expect(screen.getByText("The card couldn't be shared. Try again.")).toBeTruthy();
    expect(screen.getByText(TITLE)).toBeTruthy();
    expect(mockShare).not.toHaveBeenCalled();
  });

  it("a venue's team shows the venue's @handle; a city's team asks for none", async () => {
    await open();
    expect(mockRpc).not.toHaveBeenCalled();
    mockRpc.mockResolvedValue({ data: { venue: { instagram: '@kamares5' } }, error: null });
    await open(team({ area: 'venue', area_key: 'v1', area_name: 'Kamares' }));
    expect(mockRpc).toHaveBeenCalledWith('venue_page', { p_venue_id: 'v1' });
    await waitFor(() => expect(screen.getByTestId('card-instagram').props.children).toBe('@kamares5'));
  });
});
