import './mocks';

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import NewPostScreen, { CAMERA_DENIED, PHOTO_DENIED } from '@/app/post/new';
import { haptic } from '@/lib/haptics';
import type { PostDefaults } from '@/lib/posts/posts';

const mockDefaults = jest.fn();
const mockCreatePost = jest.fn();
const mockShareable = jest.fn();
const mockPick = jest.fn();
const mockPrepare = jest.fn();
const mockUpload = jest.fn();
const mockRequestGuidelines = jest.fn();
const mockFeedChanged = jest.fn();

jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/posts/posts', () => ({
  ...jest.requireActual('@/lib/posts/posts'),
  fetchPostDefaults: () => mockDefaults(),
  createPost: (...a: unknown[]) => mockCreatePost(...a),
  fetchShareableMatches: () => mockShareable(),
}));
jest.mock('@/lib/posts/photos', () => ({
  pickPhotos: (...a: unknown[]) => mockPick(...a),
  preparePhoto: (...a: unknown[]) => mockPrepare(...a),
  uploadPendingPhoto: (...a: unknown[]) => mockUpload(...a),
}));
jest.mock('@/lib/posts/guidelines-gate', () => ({ requestGuidelines: () => mockRequestGuidelines() }));
const mockInviteFriends = jest.fn();
const mockSendInvites = jest.fn();
jest.mock('@/lib/posts/post-invites', () => ({
  ...jest.requireActual('@/lib/posts/post-invites'),
  fetchInviteFriends: (...a: unknown[]) => mockInviteFriends(...a),
  sendPostInvites: (...a: unknown[]) => mockSendInvites(...a),
}));
jest.mock('@/lib/invite-links', () => ({ shareFuttyInvite: jest.fn() }));
jest.mock('@/lib/posts/use-posts', () => ({
  ...jest.requireActual('@/lib/posts/use-posts'),
  markFeedChanged: () => mockFeedChanged(),
}));

const ADULT: PostDefaults = {
  audiences: ['everyone', 'followers', 'city'],
  defaultAudience: 'everyone',
  photos: true,
  agreed: true,
  guidelinesVersion: 1,
};
const MINOR: PostDefaults = {
  audiences: ['followers', 'everyone'],
  defaultAudience: 'followers',
  photos: false,
  agreed: true,
  guidelinesVersion: 1,
};

async function open(defaults: PostDefaults = ADULT) {
  mockDefaults.mockResolvedValue({ data: defaults, error: null });
  await render(<NewPostScreen />);
  await screen.findByTestId('post-composer-input');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCreatePost.mockResolvedValue({ postId: 'p1', error: null });
  mockPrepare.mockResolvedValue(new Uint8Array([0xff, 0xd8]));
  mockUpload.mockImplementation(async () => ({ path: `pending/me/${mockUpload.mock.calls.length}.jpg`, error: null }));
  mockShareable.mockResolvedValue({ data: [], error: null });
  mockInviteFriends.mockResolvedValue({
    friends: [{ profile_id: 'f1', name: 'Friend f1', avatar_style: null, avatar_kit_colour: null, avatar_number: null, avatar_illustration: null, level: 5, invited: false }],
  });
  mockSendInvites.mockResolvedValue({ sent: 1 });
});

describe('loading and errors', () => {
  it('skeleton while the server answers', async () => {
    mockDefaults.mockReturnValue(new Promise(() => {}));
    await render(<NewPostScreen />);
    expect(screen.getByTestId('post-composer-skeleton')).toBeTruthy();
  });

  it('posts switched off: one line and Go back, no composer', async () => {
    mockDefaults.mockResolvedValue({ data: null, error: 'posts_disabled' });
    await render(<NewPostScreen />);
    expect(await screen.findByText('Posts are off right now. Try again later.')).toBeTruthy();
    expect(screen.queryByTestId('post-composer-input')).toBeNull();
    await fireEvent.press(screen.getByText('Go back'));
    expect(router.back).toHaveBeenCalled();
  });

  it('another error: its line and Try again', async () => {
    mockDefaults.mockResolvedValueOnce({ data: null, error: 'account_suspended' });
    await render(<NewPostScreen />);
    expect(await screen.findByText('Your account is suspended. See your notifications.')).toBeTruthy();
    mockDefaults.mockResolvedValueOnce({ data: ADULT, error: null });
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('post-composer-input')).toBeTruthy();
  });
});

describe('text', () => {
  it('Post is off until there is something to send', async () => {
    await open();
    expect(screen.getByTestId('post-submit')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('post-composer-input'), '   ');
    expect(screen.getByTestId('post-submit')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('post-composer-input'), 'Great game');
    expect(screen.getByTestId('post-submit')).toBeEnabled();
    expect(screen.getByText('10/1000')).toBeTruthy();
  });

  it('the field stops at 1000 characters', async () => {
    await open();
    expect(screen.getByTestId('post-composer-input').props.maxLength).toBe(1000);
  });

  it('sends text with the picked audience, then goes back and refreshes the feeds', async () => {
    await open();
    await fireEvent.changeText(screen.getByTestId('post-composer-input'), ' Great game ');
    await fireEvent.press(screen.getByTestId('post-audience-followers'));
    await fireEvent.press(screen.getByTestId('post-submit'));
    expect(mockCreatePost).toHaveBeenCalledWith({ body: ' Great game ', audience: 'followers', matchId: null, photoPaths: [] });
    expect(haptic.success).toHaveBeenCalled();
    expect(mockFeedChanged).toHaveBeenCalled();
    expect(router.back).toHaveBeenCalled();
  });
});

describe('audience', () => {
  it('an adult: Everyone, Followers, My city; Everyone by default', async () => {
    await open();
    expect(screen.getByText('Who sees it')).toBeTruthy();
    expect(screen.getByTestId('post-audience-everyone').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('post-audience-followers')).toBeTruthy();
    expect(screen.getByTestId('post-audience-my-city')).toBeTruthy();
  });

  it('My city sends city', async () => {
    await open();
    await fireEvent.changeText(screen.getByTestId('post-composer-input'), 'Hi');
    await fireEvent.press(screen.getByTestId('post-audience-my-city'));
    await fireEvent.press(screen.getByTestId('post-submit'));
    expect(mockCreatePost).toHaveBeenCalledWith(expect.objectContaining({ audience: 'city' }));
  });

  it('under 18: Followers by default, Everyone optional, no My city, no photo buttons', async () => {
    await open(MINOR);
    expect(screen.getByTestId('post-audience-followers').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('post-audience-everyone')).toBeTruthy();
    expect(screen.queryByTestId('post-audience-my-city')).toBeNull();
    expect(screen.queryByTestId('post-take-photo')).toBeNull();
    expect(screen.queryByTestId('post-choose-photo')).toBeNull();
    expect(screen.queryByText('Take photo')).toBeNull();
    expect(screen.queryByText('Choose photo')).toBeNull();
  });
});

describe('photos', () => {
  it('Take photo opens the camera; the photo is prepared, uploaded and sent', async () => {
    await open();
    mockPick.mockResolvedValue({ status: 'picked', assets: [{ uri: 'file:///a.jpg', width: 4000, height: 3000 }] });
    await fireEvent.press(screen.getByTestId('post-take-photo'));
    expect(mockPick).toHaveBeenCalledWith('camera', 4);
    await fireEvent.press(screen.getByTestId('post-submit'));
    expect(mockPrepare).toHaveBeenCalledWith({ uri: 'file:///a.jpg', width: 4000, height: 3000 });
    expect(mockUpload).toHaveBeenCalledWith('me', expect.any(Uint8Array));
    expect(mockCreatePost).toHaveBeenCalledWith(expect.objectContaining({ body: '', photoPaths: ['pending/me/1.jpg'] }));
  });

  it('Choose photo opens the library with what is left; at 4 both buttons are off', async () => {
    await open();
    mockPick.mockResolvedValueOnce({ status: 'picked', assets: [{ uri: 'a' }, { uri: 'b' }, { uri: 'c' }] });
    await fireEvent.press(screen.getByTestId('post-choose-photo'));
    expect(mockPick).toHaveBeenLastCalledWith('library', 4);
    mockPick.mockResolvedValueOnce({ status: 'picked', assets: [{ uri: 'd' }] });
    await fireEvent.press(screen.getByTestId('post-choose-photo'));
    expect(mockPick).toHaveBeenLastCalledWith('library', 1);
    expect(screen.getByTestId('post-choose-photo')).toBeDisabled();
    expect(screen.getByTestId('post-take-photo')).toBeDisabled();
  });

  it('a photo can be removed', async () => {
    await open();
    mockPick.mockResolvedValue({ status: 'picked', assets: [{ uri: 'a' }] });
    await fireEvent.press(screen.getByTestId('post-choose-photo'));
    await fireEvent.press(screen.getByTestId('post-photo-remove-0'));
    expect(screen.queryByTestId('post-photo-remove-0')).toBeNull();
    expect(screen.getByTestId('post-submit')).toBeDisabled();
  });

  it('denied access: one line saying what to do', async () => {
    await open();
    mockPick.mockResolvedValue({ status: 'denied' });
    await fireEvent.press(screen.getByTestId('post-take-photo'));
    expect(screen.getByText(CAMERA_DENIED)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('post-choose-photo'));
    expect(screen.getByText(PHOTO_DENIED)).toBeTruthy();
  });

  it('an upload that fails: nothing is posted', async () => {
    await open();
    mockPick.mockResolvedValue({ status: 'picked', assets: [{ uri: 'a' }] });
    mockUpload.mockResolvedValue({ path: null, error: 'upload_failed' });
    await fireEvent.press(screen.getByTestId('post-choose-photo'));
    await fireEvent.press(screen.getByTestId('post-submit'));
    expect(screen.getByText("Couldn't upload a photo. Try again.")).toBeTruthy();
    expect(mockCreatePost).not.toHaveBeenCalled();
  });
});

describe('shared result', () => {
  const match = {
    match_id: 'm1',
    kickoff_at: '2026-11-20T18:00:00Z',
    format: '5-a-side',
    side_a_label: 'Kato',
    side_b_label: 'Lions',
    side_a_score: 3,
    side_b_score: 2,
  };

  it('picks one of my confirmed matches and sends it', async () => {
    mockShareable.mockResolvedValue({ data: [match], error: null });
    await open();
    await fireEvent.press(screen.getByTestId('post-share-result'));
    await fireEvent.press(await screen.findByTestId('post-result-pick-m1'));
    expect(within(screen.getByTestId('post-result-picked')).getByText('Kato 3 : 2 Lions')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('post-submit'));
    expect(mockCreatePost).toHaveBeenCalledWith(expect.objectContaining({ matchId: 'm1' }));
  });

  it('a side nobody logged shows "–", not 0', async () => {
    mockShareable.mockResolvedValue({ data: [{ ...match, side_b_score: null }], error: null });
    await open();
    await fireEvent.press(screen.getByTestId('post-share-result'));
    await fireEvent.press(await screen.findByTestId('post-result-pick-m1'));
    expect(within(screen.getByTestId('post-result-picked')).getByText('Kato 3 : – Lions')).toBeTruthy();
    expect(screen.queryByText('Kato 3 : 0 Lions')).toBeNull();
  });

  it('no matches yet: one line', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('post-share-result'));
    expect(await screen.findByText('No confirmed matches yet.')).toBeTruthy();
  });

  it('the picked result can be removed', async () => {
    mockShareable.mockResolvedValue({ data: [match], error: null });
    await open();
    await fireEvent.press(screen.getByTestId('post-share-result'));
    await fireEvent.press(await screen.findByTestId('post-result-pick-m1'));
    await fireEvent.press(screen.getByTestId('post-result-remove'));
    expect(screen.getByTestId('post-share-result')).toBeTruthy();
  });
});

describe('guidelines first', () => {
  it('not agreed: the guidelines open, and nothing is sent until they agree', async () => {
    let agree: (v: boolean) => void = () => {};
    mockRequestGuidelines.mockReturnValue(new Promise<boolean>((r) => (agree = r)));
    await open({ ...ADULT, agreed: false });
    await fireEvent.changeText(screen.getByTestId('post-composer-input'), 'Hi');
    await fireEvent.press(screen.getByTestId('post-submit'));
    expect(mockRequestGuidelines).toHaveBeenCalled();
    expect(mockCreatePost).not.toHaveBeenCalled();
    await act(async () => agree(true));
    await waitFor(() => expect(mockCreatePost).toHaveBeenCalled());
  });

  it('leaving the guidelines without agreeing sends nothing', async () => {
    mockRequestGuidelines.mockResolvedValue(false);
    await open({ ...ADULT, agreed: false });
    await fireEvent.changeText(screen.getByTestId('post-composer-input'), 'Hi');
    await fireEvent.press(screen.getByTestId('post-submit'));
    expect(mockCreatePost).not.toHaveBeenCalled();
  });

  it('already agreed: straight through', async () => {
    await open();
    await fireEvent.changeText(screen.getByTestId('post-composer-input'), 'Hi');
    await fireEvent.press(screen.getByTestId('post-submit'));
    expect(mockRequestGuidelines).not.toHaveBeenCalled();
  });
});

describe('every refusal is its exact line', () => {
  it.each([
    ["This post can't be published: it looks like harassment"],
    ["This photo can't be posted."],
    ["Couldn't post right now, try again."],
    ["You've posted a lot today. Try again tomorrow."],
  ])('%s', async (line) => {
    mockCreatePost.mockResolvedValue({ postId: null, error: line });
    await open();
    await fireEvent.changeText(screen.getByTestId('post-composer-input'), 'Hi');
    await fireEvent.press(screen.getByTestId('post-submit'));
    expect(screen.getByTestId('post-composer-error')).toHaveTextContent(line);
    expect(haptic.error).toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
  });
});

describe('Words rules', () => {
  it('buttons start with a verb and have at most 3 words', async () => {
    await open();
    for (const label of ['Take photo', 'Choose photo', 'Share result', 'Post']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
      expect(label.split(' ').length).toBeLessThanOrEqual(3);
    }
  });
});

// Invite friends on a new post (rules from Dimitris, 2 December): friends are
// picked while writing, from those the audience being written reaches, and
// the invites go once the post is posted.
describe('Invite friends', () => {
  const pickFriend = async (id: string) => {
    await fireEvent.press(screen.getByTestId('post-composer-invite-friends'));
    await fireEvent.press(await screen.findByTestId(`post-invite-${id}`));
  };

  it('lists the friends the chosen audience reaches; a pick shows on the button; nothing is sent before Post', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('post-audience-my-city'));
    await pickFriend('f1');
    expect(mockInviteFriends).toHaveBeenLastCalledWith({ audience: 'city' });
    expect(screen.getByTestId('post-invite-f1')).toHaveTextContent('Invited');
    expect(screen.getByTestId('post-composer-invite-friends')).toHaveTextContent('Invite friends · 1');
    expect(mockSendInvites).not.toHaveBeenCalled();
  });

  it('Post sends the picked invites for the new post', async () => {
    await open();
    await fireEvent.changeText(screen.getByTestId('post-composer-input'), 'Who’s in?');
    await pickFriend('f1');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('post-submit'));
    });
    expect(mockCreatePost).toHaveBeenCalled();
    expect(mockSendInvites).toHaveBeenCalledWith('p1', ['f1']);
    expect(router.back).toHaveBeenCalled();
  });

  it('a second tap unpicks; with nobody picked no invite is sent', async () => {
    await open();
    await fireEvent.changeText(screen.getByTestId('post-composer-input'), 'Hi');
    await pickFriend('f1');
    await fireEvent.press(screen.getByTestId('post-invite-f1'));
    expect(screen.getByTestId('post-invite-f1')).toHaveTextContent('Invite');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('post-submit'));
    });
    expect(mockSendInvites).not.toHaveBeenCalled();
  });

  it('a refused post sends no invites', async () => {
    mockCreatePost.mockResolvedValue({ postId: null, error: 'Slow down.' });
    await open();
    await fireEvent.changeText(screen.getByTestId('post-composer-input'), 'Hi');
    await pickFriend('f1');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('post-submit'));
    });
    expect(mockSendInvites).not.toHaveBeenCalled();
  });
});
