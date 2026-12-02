// Invite friends to a post (Panos, 1 December; rules from Dimitris, 2
// December): Futty friends first (avatar, name, level) with Invite; Share
// link for people outside Futty. On a post's page Invite sends at once and
// shows Invited; on a new post it picks the friend, sent once it's posted.
import './mocks';

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Modal } from 'react-native';

import { InviteFriendsSheet } from '@/components/community/invite-friends-sheet';
import { loadWithFile } from '@/components/ui/test-utils';
import { haptic } from '@/lib/haptics';
import type { InviteFriend } from '@/lib/posts/post-invites';

loadWithFile(Modal);

const mockFetch = jest.fn();
const mockInvite = jest.fn();
const mockShare = jest.fn();
jest.mock('@/lib/posts/post-invites', () => ({
  ...jest.requireActual('@/lib/posts/post-invites'),
  fetchInviteFriends: (...a: unknown[]) => mockFetch(...a),
  inviteToPost: (...a: unknown[]) => mockInvite(...a),
}));
jest.mock('@/lib/invite-links', () => ({ shareFuttyInvite: () => mockShare() }));

const friend = (id: string, over: Partial<InviteFriend> = {}): InviteFriend => ({
  profile_id: id,
  name: `Player ${id}`,
  avatar_style: null,
  avatar_kit_colour: null,
  avatar_number: null,
  avatar_illustration: null,
  level: 6.4,
  invited: false,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockFetch.mockResolvedValue({ friends: [friend('a'), friend('b', { invited: true, level: null })] });
  mockInvite.mockResolvedValue({ error: null });
  mockShare.mockResolvedValue({ error: null });
});

describe('on a post', () => {
  const openSheet = async () => {
    await render(<InviteFriendsSheet visible onClose={jest.fn()} target={{ kind: 'post', postId: 'p1' }} />);
    await screen.findByTestId('post-invite-row-a');
  };

  it('lists the friends who can see it (the server’s list), each with avatar, name and level', async () => {
    await openSheet();
    expect(mockFetch).toHaveBeenCalledWith({ postId: 'p1' });
    expect(screen.getByText('Invite friends')).toBeTruthy();
    expect(screen.getByText('Player a')).toBeTruthy();
    expect(screen.getByText('Level 6.4')).toBeTruthy();
    expect(screen.getByTestId('post-invite-a')).toHaveTextContent('Invite');
    // Already invited: Invited, and it can't be sent twice.
    expect(screen.getByTestId('post-invite-b')).toHaveTextContent('Invited');
    expect(screen.getByTestId('post-invite-b')).toBeDisabled();
  });

  it('Invite sends at once, then shows Invited, with a light haptic', async () => {
    await openSheet();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('post-invite-a'));
    });
    expect(mockInvite).toHaveBeenCalledWith('p1', 'a');
    expect(screen.getByTestId('post-invite-a')).toHaveTextContent('Invited');
    expect(screen.getByTestId('post-invite-a')).toBeDisabled();
    expect(haptic.success).toHaveBeenCalled();
  });

  it('a refusal says why in one line and the row stays Invite', async () => {
    mockInvite.mockResolvedValue({ error: 'cant_see_post' });
    await openSheet();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('post-invite-a'));
    });
    expect(screen.getByTestId('post-invite-error')).toHaveTextContent('They can’t see this post.');
    expect(screen.getByTestId('post-invite-a')).toHaveTextContent('Invite');
    expect(haptic.error).toHaveBeenCalled();
  });

  it('Share link still opens the share sheet for people outside Futty', async () => {
    await openSheet();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('post-invite-share-link'));
    });
    expect(mockShare).toHaveBeenCalledTimes(1);
  });

  it('loading, error with Try again, and empty (one line, Share link stays)', async () => {
    mockFetch.mockReturnValue(new Promise(() => {}));
    const view = await render(<InviteFriendsSheet visible onClose={jest.fn()} target={{ kind: 'post', postId: 'p1' }} />);
    expect(screen.getByTestId('post-invite-skeleton')).toBeTruthy();
    await view.unmount();

    mockFetch.mockResolvedValueOnce({ error: 'boom' });
    await render(<InviteFriendsSheet visible onClose={jest.fn()} target={{ kind: 'post', postId: 'p1' }} />);
    expect(await screen.findByText('Couldn’t load your friends.')).toBeTruthy();
    mockFetch.mockResolvedValueOnce({ friends: [] });
    await act(async () => {
      await fireEvent.press(screen.getByText('Try again'));
    });
    expect(await screen.findByTestId('post-invite-empty')).toHaveTextContent('No friends to invite');
    expect(screen.getByTestId('post-invite-share-link')).toBeTruthy();
  });
});

describe('on a new post', () => {
  it('reads by the audience being written; Invite picks and unpicks, nothing is sent yet', async () => {
    const onToggle = jest.fn();
    mockFetch.mockResolvedValue({ friends: [friend('a'), friend('b')] });
    const view = await render(
      <InviteFriendsSheet visible onClose={jest.fn()} target={{ kind: 'draft', audience: 'city', picked: ['b'], onToggle }} />,
    );
    await screen.findByTestId('post-invite-row-a');
    expect(mockFetch).toHaveBeenCalledWith({ audience: 'city' });
    expect(screen.getByTestId('post-invite-a')).toHaveTextContent('Invite');
    expect(screen.getByTestId('post-invite-b')).toHaveTextContent('Invited');
    // A picked friend can be unpicked while writing.
    expect(screen.getByTestId('post-invite-b')).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId('post-invite-a'));
    expect(onToggle).toHaveBeenLastCalledWith('a');
    await fireEvent.press(screen.getByTestId('post-invite-b'));
    expect(onToggle).toHaveBeenLastCalledWith('b');
    expect(mockInvite).not.toHaveBeenCalled();
    await view.unmount();
  });

  it('words: the heading and buttons are labels', async () => {
    await render(<InviteFriendsSheet visible onClose={jest.fn()} target={{ kind: 'post', postId: 'p1' }} />);
    await screen.findByTestId('post-invite-row-a');
    for (const label of ['Invite friends', 'Share link']) expect(label.split(' ').length).toBeLessThanOrEqual(3);
    expect(screen.queryByText(/\.\s/)).toBeNull();
  });
});
