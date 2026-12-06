import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import ModerationItemScreen, { suspensionEnd } from '@/app/admin/moderation/[kind]/[id]';
import ModerationQueueScreen from '@/app/admin/moderation/index';
import type { ModerationItem, QueueItem } from '@/lib/posts/moderation-admin';

let mockAdmin = true;
const mockQueue = jest.fn();
const mockItem = jest.fn();
const mockModerate = jest.fn();
let mockPickedDate: Date | null = null;

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams ?? {},
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/match/use-tournament', () => ({ useIsAppAdmin: () => ({ admin: mockAdmin, reload: jest.fn() }) }));
jest.mock('@/lib/posts/moderation-admin', () => ({
  ...jest.requireActual('@/lib/posts/moderation-admin'),
  fetchModerationQueue: () => mockQueue(),
  fetchModerationItem: (...a: unknown[]) => mockItem(...a),
}));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockModerate(...a) } }));
jest.mock('@/lib/posts/photos', () => ({ signedPhotoUrls: async (p: string[]) => p.map((x) => `https://s/${x}`) }));
jest.mock('@react-native-community/datetimepicker', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { Pressable } = jest.requireActual<typeof import('react-native')>('react-native');
  const Picker = ({ testID, onChange }: { testID: string; onChange: (e: { type: string }, d?: Date) => void }) =>
    createElement(Pressable, { testID, onPress: () => onChange({ type: 'set' }, mockPickedDate ?? undefined) });
  return { __esModule: true, default: Picker, DateTimePickerAndroid: { open: jest.fn() } };
});

function row(over: Partial<QueueItem> = {}): QueueItem {
  return {
    target_kind: 'post',
    target_id: 't1',
    source: 'report',
    subject_id: 's1',
    subject_name: 'Ann',
    report_count: 2,
    reasons: ['Spam'],
    urgent: false,
    hidden: false,
    preview: 'Buy now',
    oldest_at: '2026-11-29T00:00:00Z',
    age_hours: 3,
    over_12h: false,
    ...over,
  };
}

const ITEM: ModerationItem = {
  post: { id: 'p1', author_id: 's1', body: 'Buy now at my shop', photoPaths: ['posts/p1/0.jpg'] },
  comment: null,
  flag: null,
  reports: [{ id: 'r1', reporterId: 'x', reason: 'Spam', urgent: true, createdAt: '2026-11-29T08:00:00Z', resolvedAt: null }],
  actions: [{ adminId: 'a', action: 'warn', reason: 'First warning', until: null, createdAt: '2026-11-20T08:00:00Z' }],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockAdmin = true;
  mockPickedDate = null;
  Platform.OS = 'ios';
  (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { kind: 'post', id: 'p1' };
  mockModerate.mockResolvedValue({ data: 'a1', error: null });
});

describe('the queue', () => {
  it('admins only: nothing for anyone else, and the server is never asked', async () => {
    mockAdmin = false;
    await render(<ModerationQueueScreen />);
    expect(screen.getByTestId('moderation-queue-none')).toBeTruthy();
    expect(mockQueue).not.toHaveBeenCalled();
  });

  it('skeleton, then the rows in the server\'s order (urgent first, then oldest)', async () => {
    let resolve: (v: unknown) => void = () => {};
    mockQueue.mockReturnValue(new Promise((r) => (resolve = r)));
    await render(<ModerationQueueScreen />);
    expect(screen.getByTestId('moderation-queue-skeleton')).toBeTruthy();
    resolve({ data: [row({ target_id: 'a', urgent: true }), row({ target_id: 'b', age_hours: 20 })], error: null });
    await screen.findByTestId('moderation-queue-row-a');
    const ids = screen.getAllByTestId(/^moderation-queue-row-/).map((n) => n.props.testID);
    expect(ids).toEqual(['moderation-queue-row-a', 'moderation-queue-row-b']);
    expect(within(screen.getByTestId('moderation-queue-row-a')).getByText('Urgent')).toBeTruthy();
  });

  it('each item\'s age; anything over 12 hours is highlighted', async () => {
    mockQueue.mockResolvedValue({
      data: [row({ target_id: 'new', age_hours: 3 }), row({ target_id: 'old', age_hours: 14, over_12h: true })],
      error: null,
    });
    await render(<ModerationQueueScreen />);
    expect(await screen.findByText('Ann · 2 reports · 3 h')).toBeTruthy();
    expect(screen.getByText('Ann · 2 reports · 14 h')).toBeTruthy();
    expect(screen.getByTestId('moderation-queue-row-old').props.accessibilityLabel).toContain('Over 12 h');
    expect(screen.getByTestId('moderation-queue-row-new').props.accessibilityLabel).not.toContain('Over 12 h');
    const late = [screen.getByTestId('moderation-queue-row-old').props.style].flat(5);
    const fresh = [screen.getByTestId('moderation-queue-row-new').props.style].flat(5);
    expect(JSON.stringify(late)).not.toEqual(JSON.stringify(fresh));
  });

  it('flags and hidden items say what they are', async () => {
    mockQueue.mockResolvedValue({
      data: [row({ target_id: 'f', target_kind: 'flag', source: 'age_mismatch', report_count: 0 }), row({ target_id: 'h', hidden: true })],
      error: null,
    });
    await render(<ModerationQueueScreen />);
    expect(await screen.findByText('Age check')).toBeTruthy();
    expect(within(screen.getByTestId('moderation-queue-row-h')).getByText('Hidden')).toBeTruthy();
  });

  it('N3b: a venue review and a reply say what they are, with their text', async () => {
    mockQueue.mockResolvedValue({
      data: [
        row({ target_kind: 'venue_review', target_id: 'r1', preview: 'Rude staff', hidden: true }),
        row({ target_kind: 'venue_review_reply', target_id: 'rr1', preview: 'Rude reply' }),
      ],
      error: null,
    });
    await render(<ModerationQueueScreen />);
    expect(await screen.findByText('Venue review')).toBeTruthy();
    expect(screen.getByText('Venue review reply')).toBeTruthy();
    expect(screen.getByText('Rude staff')).toBeTruthy();
    expect(screen.getByText('Rude reply')).toBeTruthy();
  });

  it('a row opens the item', async () => {
    mockQueue.mockResolvedValue({ data: [row({ target_id: 'p9', target_kind: 'comment' })], error: null });
    await render(<ModerationQueueScreen />);
    await fireEvent.press(await screen.findByTestId('moderation-queue-row-p9'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/admin/moderation/[kind]/[id]', params: { kind: 'comment', id: 'p9' } });
  });

  it('empty: one line', async () => {
    mockQueue.mockResolvedValue({ data: [], error: null });
    await render(<ModerationQueueScreen />);
    expect(await screen.findByText('Nothing to review.')).toBeTruthy();
  });

  it('an error: one line and Try again', async () => {
    mockQueue.mockResolvedValueOnce({ data: null, error: 'x' });
    await render(<ModerationQueueScreen />);
    expect(await screen.findByText("Couldn't load the queue.")).toBeTruthy();
    mockQueue.mockResolvedValueOnce({ data: [row()], error: null });
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('moderation-queue-row-t1')).toBeTruthy();
  });
});

describe('an item', () => {
  it('admins only', async () => {
    mockAdmin = false;
    await render(<ModerationItemScreen />);
    expect(screen.getByTestId('moderation-item-none')).toBeTruthy();
    expect(mockItem).not.toHaveBeenCalled();
  });

  it('content, photos, reports and history', async () => {
    mockItem.mockResolvedValue({ data: ITEM, error: null });
    await render(<ModerationItemScreen />);
    expect(await screen.findByText('Buy now at my shop')).toBeTruthy();
    expect(mockItem).toHaveBeenCalledWith('post', 'p1');
    await waitFor(() => expect(screen.getByTestId('moderation-photos-0')).toBeTruthy());
    expect(screen.getByText('Spam')).toBeTruthy();
    expect(screen.getByText('Warn: First warning')).toBeTruthy();
  });

  it('the reason is required, with the hint under it', async () => {
    mockItem.mockResolvedValue({ data: ITEM, error: null });
    await render(<ModerationItemScreen />);
    await screen.findByTestId('moderation-reason');
    expect(screen.getByText('Short reason only. No post text or personal details.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('moderation-action-remove'));
    expect(screen.getByTestId('moderation-submit')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('moderation-reason'), '   ');
    expect(screen.getByTestId('moderation-submit')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('moderation-reason'), 'Spam');
    expect(screen.getByTestId('moderation-submit')).toBeEnabled();
  });

  it('a post offers remove, restore, dismiss, warn, suspend, ban and lift', async () => {
    mockItem.mockResolvedValue({ data: ITEM, error: null });
    await render(<ModerationItemScreen />);
    await screen.findByTestId('moderation-reason');
    for (const a of ['remove', 'restore', 'dismiss', 'warn', 'suspend', 'ban', 'lift']) {
      expect(screen.getByTestId(`moderation-action-${a}`)).toBeTruthy();
    }
  });

  it('a flag has no remove or restore', async () => {
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { kind: 'flag', id: 'f1' };
    mockItem.mockResolvedValue({
      data: { ...ITEM, post: null, flag: { id: 'f1', kind: 'auto_text', profile_id: 's1', details: { text: 'bad words' } } },
      error: null,
    });
    await render(<ModerationItemScreen />);
    expect(await screen.findByText('bad words')).toBeTruthy();
    expect(screen.queryByTestId('moderation-action-remove')).toBeNull();
    expect(screen.queryByTestId('moderation-action-restore')).toBeNull();
  });

  it.each(['remove', 'restore', 'dismiss', 'warn', 'ban'])('%s calls admin_moderate with the reason, then goes back', async (action) => {
    mockItem.mockResolvedValue({ data: ITEM, error: null });
    await render(<ModerationItemScreen />);
    await fireEvent.press(await screen.findByTestId(`moderation-action-${action}`));
    await fireEvent.changeText(screen.getByTestId('moderation-reason'), ' Spam ');
    await fireEvent.press(screen.getByTestId('moderation-submit'));
    expect(mockModerate).toHaveBeenCalledWith('admin_moderate', {
      p_target_kind: 'post', p_target_id: 'p1', p_action: action, p_reason: 'Spam', p_until: null,
    });
    expect(router.back).toHaveBeenCalled();
  });

  it('N3b: a venue review shows its venue, stars and comment, and can be hidden', async () => {
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { kind: 'venue_review', id: 'r1' };
    mockItem.mockResolvedValue({
      data: {
        ...ITEM,
        post: null,
        review: { id: 'r1', profile_id: 's1', stars: 2, comment: 'Rude staff', venueName: 'Nuevo Campo' },
        reply: null,
      },
      error: null,
    });
    await render(<ModerationItemScreen />);
    expect(await screen.findByText('Rude staff')).toBeTruthy();
    expect(screen.getByTestId('moderation-venue')).toHaveTextContent('Nuevo Campo');
    expect(within(screen.getByTestId('moderation-review-stars')).getByText('2')).toBeTruthy();
    expect(screen.getByText('Venue review')).toBeTruthy();
    for (const a of ['remove', 'restore']) expect(screen.getByTestId(`moderation-action-${a}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('moderation-action-remove'));
    await fireEvent.changeText(screen.getByTestId('moderation-reason'), 'Hate');
    await fireEvent.press(screen.getByTestId('moderation-submit'));
    expect(mockModerate).toHaveBeenCalledWith('admin_moderate', {
      p_target_kind: 'venue_review', p_target_id: 'r1', p_action: 'remove', p_reason: 'Hate', p_until: null,
    });
  });

  it("N3b: a venue's reply shows the review it answers, and can be restored", async () => {
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { kind: 'venue_review_reply', id: 'rr1' };
    mockItem.mockResolvedValue({
      data: {
        ...ITEM,
        post: null,
        review: null,
        reply: { id: 'rr1', written_by: 'staff1', body: 'Rude reply', venueName: 'Nuevo Campo', reviewComment: 'Cold showers' },
      },
      error: null,
    });
    await render(<ModerationItemScreen />);
    expect(await screen.findByText('Rude reply')).toBeTruthy();
    expect(within(screen.getByTestId('moderation-reply-review')).getByText('Cold showers')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('moderation-action-restore'));
    await fireEvent.changeText(screen.getByTestId('moderation-reason'), 'Fine');
    await fireEvent.press(screen.getByTestId('moderation-submit'));
    expect(mockModerate).toHaveBeenCalledWith('admin_moderate', {
      p_target_kind: 'venue_review_reply', p_target_id: 'rr1', p_action: 'restore', p_reason: 'Fine', p_until: null,
    });
  });

  it('lift acts on the player', async () => {
    mockItem.mockResolvedValue({ data: ITEM, error: null });
    await render(<ModerationItemScreen />);
    await fireEvent.press(await screen.findByTestId('moderation-action-lift'));
    await fireEvent.changeText(screen.getByTestId('moderation-reason'), 'Appeal upheld');
    await fireEvent.press(screen.getByTestId('moderation-submit'));
    expect(mockModerate).toHaveBeenCalledWith('admin_moderate', expect.objectContaining({ p_target_kind: 'profile', p_target_id: 's1', p_action: 'lift' }));
  });

  it('suspend needs an end date, then sends it', async () => {
    mockItem.mockResolvedValue({ data: ITEM, error: null });
    await render(<ModerationItemScreen />);
    await fireEvent.press(await screen.findByTestId('moderation-action-suspend'));
    await fireEvent.changeText(screen.getByTestId('moderation-reason'), 'Abuse');
    expect(screen.getByTestId('moderation-submit')).toBeDisabled();
    expect(screen.getByText('Pick a date')).toBeTruthy();
    mockPickedDate = new Date('2026-12-06T00:00:00Z');
    await fireEvent.press(screen.getByTestId('moderation-until'));
    await fireEvent.press(screen.getByTestId('moderation-until-picker'));
    expect(screen.getByTestId('moderation-submit')).toBeEnabled();
    await fireEvent.press(screen.getByTestId('moderation-submit'));
    const args = mockModerate.mock.calls[0][1] as { p_action: string; p_until: string };
    expect(args.p_action).toBe('suspend');
    expect(new Date(args.p_until).getTime()).toBeGreaterThan(new Date('2026-12-05T12:00:00Z').getTime());
  });

  it('a refusal is one line and stays on the item', async () => {
    mockItem.mockResolvedValue({ data: ITEM, error: null });
    mockModerate.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    await render(<ModerationItemScreen />);
    await fireEvent.press(await screen.findByTestId('moderation-action-remove'));
    await fireEvent.changeText(screen.getByTestId('moderation-reason'), 'Spam');
    await fireEvent.press(screen.getByTestId('moderation-submit'));
    expect(screen.getByTestId('moderation-error')).toHaveTextContent('This item is gone. Go back.');
    expect(router.back).not.toHaveBeenCalled();
  });

  it('an error loading: Try again', async () => {
    mockItem.mockResolvedValueOnce({ data: null, error: 'x' });
    await render(<ModerationItemScreen />);
    expect(await screen.findByText("Couldn't load this item.")).toBeTruthy();
  });

  it('suspensionEnd keeps the time of day', () => {
    const now = new Date(2026, 10, 29, 15, 30);
    const end = new Date(suspensionEnd(new Date(2026, 11, 6), now));
    expect([end.getDate(), end.getHours(), end.getMinutes()]).toEqual([6, 15, 30]);
  });
});
