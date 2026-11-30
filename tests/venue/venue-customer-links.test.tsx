// S22 (b): on the venue dashboard's Debts and Credits lists, staff tap a
// player through to the venue's customer screen (app/venue-customer.tsx) for
// this venue, never to the player's social profile.
import { act, render } from '@testing-library/react-native';
import { router } from 'expo-router';

import VenueCreditsScreen from '@/app/venue-credits';
import VenueDebtsScreen from '@/app/venue-debts';

type Opener = { onOpen?: (kind: 'player', id: string) => void };
let mockDebts: Opener = {};
let mockCredits: Opener = {};

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/venue/venue-screen', () => ({
  VenueScreen: ({ children }: { children: (venueId: string) => unknown }) => children('v1'),
}));
jest.mock('@/components/venue/debts-view', () => ({ DebtsView: (p: Opener) => ((mockDebts = p), null) }));
jest.mock('@/components/venue/credits-view', () => ({ CreditsView: (p: Opener) => ((mockCredits = p), null) }));

beforeEach(() => jest.clearAllMocks());

it.each([
  ['Debts', VenueDebtsScreen, () => mockDebts],
  ['Credits', VenueCreditsScreen, () => mockCredits],
])('%s: a player opens /venue-customer for this venue, by kind and id', async (_, Screen, props) => {
  await render(<Screen />);
  await act(async () => props().onOpen?.('player', 'u1'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/venue-customer', params: { venueId: 'v1', kind: 'player', id: 'u1' } });
  expect(router.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/player-profile' }));
});
