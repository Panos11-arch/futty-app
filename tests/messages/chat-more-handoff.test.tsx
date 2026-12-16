// iOS can't present a sheet while another sheet's Modal is still up, so the
// chat's ⋯ sheet opens Report or the block question only once it has gone
// (onDismissed). Same launch blocker as Tina's photo button (1.0.0 (14)).
import './mocks';

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import ChatScreen from '@/app/messages/[id]';
import type { ConversationHeader } from '@/lib/messages';
import type { ChatState } from '@/lib/use-messages';

jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/components/ui/sheet', () => jest.requireActual('../sheet-stub').sheetStub());

const params = globalThis as { mockSearchParams?: Record<string, string> };
let mockState: ChatState;
jest.mock('@/lib/use-messages', () => ({
  useConversation: () => ({
    state: mockState,
    loadingOlder: false,
    sendError: null,
    unseen: 0,
    send: jest.fn(),
    retry: jest.fn(),
    loadOlder: jest.fn(),
    setAtBottom: jest.fn(),
    reload: jest.fn(),
    reloadHeader: jest.fn(),
  }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
const mockUnblock = jest.fn();
jest.mock('@/lib/moderation', () => ({
  blockUser: jest.fn(async () => ({ error: null })),
  unblockUser: (...a: unknown[]) => mockUnblock(...a),
  submitReport: jest.fn(async () => ({ error: null })),
}));
jest.mock('@/lib/clipboard', () => ({ copyText: jest.fn() }));

const header: ConversationHeader = {
  id: 'c1',
  kind: 'captains',
  title: 'Ben',
  subtitle: 'Lions',
  other_profile_id: 'p2',
  other_team_id: 't2',
  my_team_id: 't1',
  avatar_style: 'initials',
  avatar_kit_colour: null,
  avatar_number: null,
  send_refusal: null,
  blocked_by_me: false,
  other_read_at: null,
  other_delivered_at: null,
  friend_team_id: null,
  my_captain_team_id: null,
};

function ready(h: Partial<ConversationHeader> = {}) {
  mockState = { status: 'ready', header: { ...header, ...h }, messages: [], hasOlder: false };
}

beforeEach(() => {
  jest.clearAllMocks();
  params.mockSearchParams = { id: 'c1' };
  mockUnblock.mockResolvedValue({ error: null });
  ready();
});

// The ⋯ sheet's title is the chat's title.
const MORE = 'Ben';

it('⋯ Report: the report sheet opens only once the ⋯ sheet has gone', async () => {
  await render(<ChatScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'More' }));
  await fireEvent.press(screen.getByTestId('chat-report'));
  expect(screen.queryByTestId(`sheet-open:${MORE}`)).toBeNull();
  expect(screen.queryByTestId('sheet-open:Report')).toBeNull();
  await fireEvent.press(screen.getByTestId(`sheet-dismissed:${MORE}`));
  expect(screen.getByTestId('sheet-open:Report')).toBeTruthy();
});

it('⋯ Block: the question opens only once the ⋯ sheet has gone', async () => {
  await render(<ChatScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'More' }));
  await fireEvent.press(screen.getByTestId('chat-block'));
  expect(screen.queryByTestId('chat-block-confirm')).toBeNull();
  await fireEvent.press(screen.getByTestId(`sheet-dismissed:${MORE}`));
  expect(screen.getByTestId('chat-block-confirm')).toBeTruthy();
});

it('⋯ Unblock needs no second sheet: it unblocks at once', async () => {
  ready({ blocked_by_me: true });
  await render(<ChatScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'More' }));
  await fireEvent.press(screen.getByTestId('chat-block'));
  await waitFor(() => expect(mockUnblock).toHaveBeenCalledWith('me', 'p2'));
  await fireEvent.press(screen.getByTestId(`sheet-dismissed:${MORE}`));
  expect(screen.queryByTestId('chat-block-confirm')).toBeNull();
});

it('closing the ⋯ sheet opens nothing', async () => {
  await render(<ChatScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'More' }));
  await fireEvent.press(screen.getByTestId(`sheet-close:${MORE}`));
  await fireEvent.press(screen.getByTestId(`sheet-dismissed:${MORE}`));
  expect(screen.queryByTestId('sheet-open:Report')).toBeNull();
  expect(screen.queryByTestId('chat-block-confirm')).toBeNull();
});
