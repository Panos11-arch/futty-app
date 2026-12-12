// Switching formation answers at once: it moves the spots, and draws again
// only what changed. The flags (SVG, the slow part) are never drawn again.
import { fireEvent, render, screen } from '@testing-library/react-native';

import DreamTeamEditScreen from '@/app/dream-team/edit/[format]';
import type { DreamPlayer, Footballer } from '@/lib/dream-teams';

import { DreamBoard } from './dream-board';

let mockDrawn: string[] = [];
const mockRpc = jest.fn();
let mockTeam: object;

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-dream-team', () => ({ useDreamTeam: () => mockTeam }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ format: '5' }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/components/ui/player-disc', () => ({
  ...jest.requireActual<typeof import('@/components/ui/player-disc')>('@/components/ui/player-disc'),
  PlayerDisc: ({ testID, name }: { testID: string; name: string }) => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    mockDrawn.push(testID.replace('dream-team-disc-', ''));
    return <Text>{name}</Text>;
  },
}));

const fb = (n: number): Footballer => ({
  id: `Q${n}`,
  name: `Player ${n}`,
  nationality: 'Spain',
  position: 'MID',
  birthYear: 1980,
  activeFrom: 2000,
  activeTo: 2010,
  shirtColours: [],
  countryCode: 'ES',
});
const five = { S1: fb(1), S2: fb(2), S3: fb(3), S4: fb(4), S5: fb(5) };
const onPressSlot = jest.fn();
const onSwap = jest.fn();

async function layout() {
  await fireEvent(screen.getByTestId('dream-team-board'), 'layout', { nativeEvent: { layout: { width: 343, height: 0 } } });
  mockDrawn = [];
}

beforeEach(() => jest.clearAllMocks());

it.each(['2-1-1', '2-2'])('a full team, 1-2-1 to %s: every player moves, none is drawn again', async (to) => {
  await render(<DreamBoard format={5} formation="1-2-1" lineup={five} onPressSlot={onPressSlot} onSwap={onSwap} />);
  await layout();
  await screen.rerender(<DreamBoard format={5} formation={to} lineup={five} onPressSlot={onPressSlot} onSwap={onSwap} />);
  expect(mockDrawn).toEqual([]);
  expect(screen.getByLabelText('Defender: Player 3')).toBeTruthy();
});

it('an empty spot is drawn again only when its position changes', async () => {
  await render(<DreamBoard format={5} formation="1-2-1" lineup={{ S1: fb(1) }} onPressSlot={onPressSlot} onSwap={onSwap} />);
  await layout();
  // S2 DEF, S3 MID, S4 MID, S5 FWD become S2 DEF, S3 DEF, S4 MID, S5 FWD.
  await screen.rerender(<DreamBoard format={5} formation="2-1-1" lineup={{ S1: fb(1) }} onPressSlot={onPressSlot} onSwap={onSwap} />);
  expect(mockDrawn).toEqual(['S3']);
});

it('a pick draws its own spot only', async () => {
  await render(<DreamBoard format={5} formation="1-2-1" lineup={{}} onPressSlot={onPressSlot} onSwap={onSwap} />);
  await layout();
  await screen.rerender(<DreamBoard format={5} formation="1-2-1" lineup={{ S4: fb(4) }} onPressSlot={onPressSlot} onSwap={onSwap} />);
  expect(mockDrawn).toEqual(['S4']);
});

it('a spot moved by a new formation is tapped with its new position', async () => {
  await render(<DreamBoard format={5} formation="1-2-1" lineup={five} onPressSlot={onPressSlot} onSwap={onSwap} />);
  await layout();
  await screen.rerender(<DreamBoard format={5} formation="2-2" lineup={five} onPressSlot={onPressSlot} onSwap={onSwap} />);
  await fireEvent.press(screen.getByTestId('dream-team-slot-S3'));
  expect(onPressSlot).toHaveBeenCalledWith('S3', 'DEF');
});

it('the edit screen: switching saves nothing and draws no player again', async () => {
  const players: DreamPlayer[] = Object.entries(five).map(([slot, f]) => ({ ...f, slot }));
  mockTeam = { status: 'ready', team: { formation: '1-2-1', players }, reload: jest.fn() };
  await render(<DreamTeamEditScreen />);
  await layout();
  for (const f of ['2-1-1', '2-2', '1-2-1']) {
    await fireEvent.press(screen.getByTestId(`dream-team-formation-${f}`));
    expect(screen.getByTestId(`dream-team-formation-${f}`).props.accessibilityState).toMatchObject({ selected: true });
  }
  expect(mockDrawn).toEqual([]);
  expect(mockRpc).not.toHaveBeenCalled();
});
