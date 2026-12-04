// S21: a dream team, read-only (yours or someone else's), and the share link.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import DreamTeamScreen from '@/app/dream-team/[format]';
import DreamTeamLinkScreen from '@/app/p/[username]/dream/[format]';
import { flatStyle } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';
import type { DreamTeam } from '@/lib/dream-teams';

import { CASES, expectLastCardClear, expectNotCut, expectNoSidewaysScroll, palette, show } from '../r4c/scale';

let mockParams: Record<string, string> = {};
let mockState: Record<string, unknown>;
let mockUser: { id: string } | null = { id: 'me' };
const mockReload = jest.fn();
const mockOwners: unknown[] = [];
const mockShare = jest.fn();

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
    Stack: { Screen: ({ options }: { options: { title?: string } }) => mockTitle(options.title) },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
let mockLastTitle: string | undefined;
function mockTitle(title?: string) {
  mockLastTitle = title;
  return null;
}
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/use-dream-team', () => ({
  useDreamTeam: (owner: unknown, format: unknown) => {
    mockOwners.push([owner, format]);
    return { ...mockState, reload: mockReload };
  },
}));
jest.mock('@/lib/dream-team-share', () => ({ shareDreamTeam: (...a: unknown[]) => mockShare(...a) }));

const valdes = {
  id: 'Q9001',
  name: 'Víctor Valdés',
  nationality: 'Spain',
  position: 'GK' as const,
  birthYear: 1982,
  activeFrom: 2002,
  activeTo: 2017,
  shirtColours: [],
};
const team = (over: Partial<DreamTeam> = {}): DreamTeam => ({
  ownerId: 'me',
  ownerName: 'Ann Lee',
  ownerUsername: 'ann',
  mine: true,
  canShareLink: true,
  format: 5,
  formation: '1-2-1',
  updatedAt: '2026-11-28T10:00:00Z',
  players: [{ ...valdes, slot: 'S1' }],
  ...over,
});

async function layout() {
  await fireEvent(screen.getByTestId('dream-team-board'), 'layout', { nativeEvent: { layout: { width: 320, height: 0 } } });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { format: '5' };
  mockUser = { id: 'me' };
  mockOwners.length = 0;
  mockState = { status: 'ready', team: team() };
  mockShare.mockResolvedValue({ status: 'shared' });
});

describe('your own team', () => {
  it('reads your own team by your id, titled "Your 5-a-side"', async () => {
    await render(<DreamTeamScreen />);
    expect(mockOwners[0]).toEqual([{ profileId: 'me' }, 5]);
    expect(mockLastTitle).toBe('Your 5-a-side');
    expect(screen.getByText('Your 5-a-side')).toBeTruthy();
    await layout();
    expect(screen.getByText('V. Valdés')).toBeTruthy();
  });

  it('Edit is the main action and opens the edit screen', async () => {
    await render(<DreamTeamScreen />);
    await fireEvent.press(screen.getByTestId('dream-team-edit'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/dream-team/edit/[format]', params: { format: '5', from: 'view' } });
  });

  it('Share sends the image with the link for an adult', async () => {
    await render(<DreamTeamScreen />);
    await fireEvent.press(screen.getByTestId('dream-team-share'));
    expect(mockShare).toHaveBeenCalledWith(expect.anything(), 'https://futty.app/p/ann/dream/5');
  });

  it('a minor shares the image only (A5)', async () => {
    mockState = { status: 'ready', team: team({ canShareLink: false }) };
    await render(<DreamTeamScreen />);
    await fireEvent.press(screen.getByTestId('dream-team-share'));
    expect(mockShare).toHaveBeenCalledWith(expect.anything(), null);
  });

  it('a failed share: one line', async () => {
    mockShare.mockResolvedValue({ status: 'error', message: "Your team couldn't be shared. Try again." });
    await render(<DreamTeamScreen />);
    await fireEvent.press(screen.getByTestId('dream-team-share'));
    expect(screen.getByText("Your team couldn't be shared. Try again.")).toBeTruthy();
  });

  it('no team yet: one line and Build team', async () => {
    mockState = { status: 'ready', team: team({ formation: null, players: [] }) };
    await render(<DreamTeamScreen />);
    expect(screen.getByText('No team yet')).toBeTruthy();
    await fireEvent.press(screen.getByText('Build team'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/dream-team/edit/[format]', params: { format: '5', from: 'view' } });
    expect(screen.queryByTestId('dream-team-edit')).toBeNull();
  });

  it('reloads when it comes back into view', async () => {
    await render(<DreamTeamScreen />);
    expect(mockReload).toHaveBeenCalled();
  });
});

describe('someone else’s team', () => {
  beforeEach(() => {
    mockParams = { format: '7', profileId: 'p1' };
    mockState = {
      status: 'ready',
      team: team({ ownerId: 'p1', ownerName: 'Ben Other', mine: false, canShareLink: false, format: 7, formation: '2-3-1' }),
    };
  });

  it('is titled with their first name, read-only, with no Edit or Share', async () => {
    await render(<DreamTeamScreen />);
    expect(mockOwners[0]).toEqual([{ profileId: 'p1' }, 7]);
    expect(mockLastTitle).toBe('Ben’s 7-a-side');
    expect(screen.queryByTestId('dream-team-edit')).toBeNull();
    expect(screen.queryByTestId('dream-team-share')).toBeNull();
  });

  it('tapping a player shows their details', async () => {
    await render(<DreamTeamScreen />);
    await layout();
    await fireEvent.press(screen.getByTestId('dream-team-slot-S1'));
    expect(screen.getByLabelText('Nationality: Spain')).toBeTruthy();
    expect(screen.getByLabelText('Position: Goalkeeper')).toBeTruthy();
    expect(screen.getByLabelText('Years active: 2002–2017')).toBeTruthy();
  });

  it('their empty format: one line and Go back', async () => {
    mockState = { status: 'ready', team: team({ mine: false, formation: null, players: [] }) };
    await render(<DreamTeamScreen />);
    await fireEvent.press(screen.getByText('Go back'));
    expect(router.back).toHaveBeenCalled();
  });
});

describe('states', () => {
  it('loading: a skeleton', async () => {
    mockState = { status: 'loading' };
    await render(<DreamTeamScreen />);
    expect(screen.getByTestId('dream-team-view-skeleton')).toBeTruthy();
  });

  it('error (a block): one line and Try again', async () => {
    mockState = { status: 'error', message: 'You can’t see this team.' };
    await render(<DreamTeamScreen />);
    expect(screen.getByText('You can’t see this team.')).toBeTruthy();
    mockReload.mockClear();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalled();
  });

  it('missing: Team not found and Go back', async () => {
    mockState = { status: 'missing' };
    await render(<DreamTeamScreen />);
    expect(screen.getByText('Team not found')).toBeTruthy();
  });

  it('a format that does not exist reads as missing', async () => {
    mockParams = { format: '8' };
    await render(<DreamTeamScreen />);
    expect(mockOwners[0]).toEqual([{ profileId: 'me' }, null]);
    expect(screen.getByText('Team not found')).toBeTruthy();
    expect(screen.queryByTestId('dream-team-board')).toBeNull();
  });
});

describe('the share link futty.app/p/<username>/dream/<n>', () => {
  it('opens the team by username', async () => {
    mockParams = { username: 'ann', format: '5' };
    mockState = { status: 'ready', team: team({ mine: false, canShareLink: false }) };
    await render(<DreamTeamLinkScreen />);
    expect(mockOwners[0]).toEqual([{ username: 'ann' }, 5]);
    expect(screen.getByTestId('dream-team-view')).toBeTruthy();
  });

  it('a bad username reads as missing', async () => {
    mockParams = { username: 'a!', format: '5' };
    await render(<DreamTeamLinkScreen />);
    expect(mockOwners[0]).toEqual([{ profileId: null }, 5]);
  });

  it('signed out: one line and Sign in', async () => {
    mockUser = null;
    mockParams = { username: 'ann', format: '5' };
    await render(<DreamTeamLinkScreen />);
    expect(screen.getByText('Sign in to see this team.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('dream-team-link-sign-in'));
    expect(router.replace).toHaveBeenCalledWith('/sign-in');
    expect(mockOwners).toHaveLength(0);
  });
});

// R4c part B: light and dark, 100% and 200% (slider and phone).
describe('Dream Team at every text size (R4c)', () => {
  it.each(CASES)('%s, %s: the night pitch, Share fits its label, nothing cut', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    await show(<DreamTeamScreen />, scheme, slider, phone);
    await layout();
    expect(flatStyle(screen.getByTestId('dream-team-board'))).toMatchObject({ borderRadius: radius.card, backgroundColor: p.night });
    expect(flatStyle(screen.getByTestId('dream-team-share')).alignSelf).not.toBe('stretch');
    expect(screen.getByTestId('dream-team-share').props.accessibilityLabel ?? 'Share').toBe('Share');
    expectNotCut('Your 5-a-side');
    expectLastCardClear();
    expectNoSidewaysScroll();
  });
});
