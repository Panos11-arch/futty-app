// S22: who liked a post, from tapping the like count. The list is exactly
// what post_likers returns (the server applies blocks and the two age
// communities); a row opens the profile sheet only after this sheet has gone.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Modal } from 'react-native';
import { useState } from 'react';

import { LikersSheet } from '@/components/community/likers-sheet';
import { ProfileSheetHost } from '@/components/friends/profile-sheet';
import { loadWithFile, withTheme } from '@/components/ui/test-utils';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/use-premium-player', () => ({ usePremiumPlayer: () => false }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }), SafeAreaView: View };
});
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
const mockLikers = jest.fn();
jest.mock('@/lib/posts/posts', () => ({
  ...jest.requireActual('@/lib/posts/posts'),
  fetchPostLikers: (...a: unknown[]) => mockLikers(...a),
}));
const mockCard = jest.fn();
jest.mock('@/lib/friends', () => ({
  ...jest.requireActual('@/lib/friends'),
  fetchProfileCard: (...a: unknown[]) => mockCard(...a),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));

loadWithFile(Modal);

const ROWS = [
  { profile_id: 'a', name: 'Ann Liker', avatar_style: 'initials' },
  { profile_id: 'b', name: 'Bea Liker', avatar_style: 'initials' },
];

function Harness({ host = true }: { host?: boolean }) {
  const [open, setOpen] = useState(true);
  const sheet = <LikersSheet postId="p1" visible={open} onClose={() => setOpen(false)} />;
  return withTheme(host ? <ProfileSheetHost>{sheet}</ProfileSheetHost> : sheet);
}

beforeEach(() => {
  mockPush.mockReset();
  mockLikers.mockReset().mockResolvedValue({ data: ROWS, error: null });
  mockCard.mockReset().mockReturnValue(new Promise(() => {}));
});

it('loading: skeletons', async () => {
  mockLikers.mockReturnValue(new Promise(() => {}));
  await render(<Harness />);
  expect(screen.getByTestId('likers-skeleton')).toBeTruthy();
  expect(mockLikers).toHaveBeenCalledWith('p1');
});

it('lists the server’s rows as they are, in order, under "Likes"', async () => {
  await render(<Harness />);
  expect(screen.getByText('Likes')).toBeTruthy();
  expect(await screen.findByTestId('likers-row-a')).toBeTruthy();
  expect(screen.getByTestId('likers-row-b')).toBeTruthy();
  expect(screen.getByText('Ann Liker')).toBeTruthy();
});

it('an error: one line and Try again', async () => {
  mockLikers.mockResolvedValueOnce({ data: null, error: 'boom' });
  await render(<Harness />);
  expect(await screen.findByText("Couldn't load. Try again.")).toBeTruthy();
  await fireEvent.press(screen.getByTestId('likers-retry'));
  expect(await screen.findByTestId('likers-row-a')).toBeTruthy();
});

it('none left (the server leaves some out): one line', async () => {
  mockLikers.mockResolvedValueOnce({ data: [], error: null });
  await render(<Harness />);
  expect(await screen.findByText('No likes yet.')).toBeTruthy();
});

it('a row closes this sheet first, then opens the profile sheet', async () => {
  await render(<Harness />);
  await fireEvent.press(await screen.findByTestId('likers-row-b'));
  // The profile sheet waits for this one to leave the screen (iOS: one Modal at a time).
  expect(mockCard).not.toHaveBeenCalled();
  expect(screen.queryByTestId('profile-sheet-sheet')).toBeNull();
  await waitFor(() => expect(screen.queryByTestId('likers-row-b')).toBeNull());
  await waitFor(() => expect(mockCard).toHaveBeenCalledWith({ profileId: 'b' }));
  expect(await screen.findByTestId('profile-sheet-sheet')).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
});

it('without a sheet host, a row opens the player page once this sheet has gone', async () => {
  await render(<Harness host={false} />);
  await fireEvent.press(await screen.findByTestId('likers-row-a'));
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'a' } }));
});
