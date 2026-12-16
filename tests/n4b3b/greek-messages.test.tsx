// N4b-3b: Messages in Greek: the inbox (loading, error, empty, rows), a
// chat (empty, a failed message, More, Block and Report, Book together) and
// the parts (new messages, unread, the input's limit). Greek words present,
// no English of this step left, light and dark, at 100% and 200%, names never
// cut. English is pinned by tests/messages and components/messages' tests.
import '../messages/mocks';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { Modal } from 'react-native';

import ChatScreen from '@/app/messages/[id]';
import InboxScreen from '@/app/messages';
import { ChatBubble } from '@/components/messages/chat-bubble';
import { ChatInput } from '@/components/messages/chat-input';
import { InboxRow } from '@/components/messages/inbox-row';
import { NewMessagesPill } from '@/components/messages/new-messages-pill';
import { loadWithFile } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import type { ChatMessage, ConversationHeader, InboxRow as Row } from '@/lib/messages';
import type { ChatState, InboxState } from '@/lib/use-messages';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

import { englishLeft } from './greek-check';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/moderation', () => ({
  blockUser: jest.fn(() => Promise.resolve({ error: { message: 'nope' } })),
  unblockUser: jest.fn(() => Promise.resolve({ error: null })),
  submitReport: jest.fn(() => Promise.resolve({ error: null })),
}));
jest.mock('@/lib/clipboard', () => ({ copyText: jest.fn() }));

let mockInbox: { state: InboxState; refreshing: boolean; refresh: jest.Mock; retry: jest.Mock };
let mockChat: ChatState;
jest.mock('@/lib/use-messages', () => ({
  useInbox: () => mockInbox,
  useConversation: () => ({
    state: mockChat,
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

loadWithFile(Modal);

const LONG = 'Χαράλαμπος Παπαχριστοδούλου-Κωνσταντινίδης';

function row(over: Partial<Row> = {}): Row {
  return {
    id: 'c1',
    kind: 'captains',
    title: LONG,
    subtitle: 'Ομόνοια Λευκωσίας Βετεράνοι',
    other_profile_id: 'p2',
    other_team_id: 't2',
    avatar_style: 'initials',
    avatar_kit_colour: null,
    avatar_number: null,
    last_body: 'Τα λέμε την Παρασκευή',
    last_at: new Date().toISOString(),
    last_mine: true,
    unread: 3,
    ...over,
  };
}

const header: ConversationHeader = {
  id: 'c1',
  kind: 'friends',
  title: LONG,
  subtitle: null,
  other_profile_id: 'p2',
  other_team_id: null,
  my_team_id: null,
  avatar_style: 'initials',
  avatar_kit_colour: null,
  avatar_number: null,
  send_refusal: null,
  blocked_by_me: false,
  other_read_at: null,
  other_delivered_at: null,
  friend_team_id: 't9',
  my_captain_team_id: 't1',
};

function msg(over: Partial<ChatMessage> = {}): ChatMessage {
  return { id: 'm1', sender_id: 'me', sender_name: 'Εγώ', mine: true, body: 'Γεια', client_id: null, created_at: '2026-11-25T07:00:00Z', ...over };
}

function inbox(state: InboxState) {
  mockInbox = { state, refreshing: false, refresh: jest.fn(), retry: jest.fn() };
}

beforeEach(async () => {
  await i18n.changeLanguage('el');
  (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { id: 'c1' };
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

describe('the inbox in Greek', () => {
  it('error and empty', async () => {
    inbox({ status: 'error', message: 'Κάτι πήγε στραβά. Δοκίμασε ξανά.' });
    await show(<InboxScreen />, 'light', 1, 1);
    expect(screen.getByRole('button', { name: 'Δοκίμασε ξανά' })).toBeTruthy();
    await act(async () => screen.unmount());
    inbox({ status: 'ready', rows: [] });
    await show(<InboxScreen />, 'light', 1, 1);
    expect(screen.getByText('Δεν υπάρχουν μηνύματα ακόμα.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Άνοιξε πρωταθλήματα' })).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it('a row: "Εσύ:", the unread count (plural) and Greek labels', async () => {
    inbox({ status: 'ready', rows: [row()] });
    await show(<InboxScreen />, 'light', 1, 1);
    expect(screen.getByText('Εσύ: Τα λέμε την Παρασκευή')).toBeTruthy();
    expect(screen.getByTestId('inbox-row-c1').props.accessibilityLabel).toContain('3 αδιάβαστα');
    expect(screen.getByTestId('inbox-avatar-c1').props.accessibilityLabel).toBe(`${LONG}, προφίλ`);
    expect(screen.getByTestId('inbox-name-c1').props.accessibilityLabel).toBe(`Άνοιγμα: ${LONG}`);
    expect(englishLeft()).toEqual([]);
  });

  it.each(CASES)('%s, %s: the name and team wrap, never cut', async (scheme, _l, slider, phone) => {
    inbox({ status: 'ready', rows: [row({ unread: 1 })] });
    await show(<InboxScreen />, scheme, slider, phone);
    expectNotCut(LONG);
    expectNotCut('Ομόνοια Λευκωσίας Βετεράνοι');
    expect(screen.getByTestId('inbox-row-c1').props.accessibilityLabel).toContain('1 αδιάβαστο');
    expect(englishLeft()).toEqual([]);
  });
});

describe('a chat in Greek', () => {
  it('empty: one Greek line; Book together and Challenge their team', async () => {
    mockChat = { status: 'ready', header, messages: [], hasOlder: false };
    await show(<ChatScreen />, 'light', 1, 1);
    expect(screen.getByText('Δεν υπάρχουν μηνύματα ακόμα.')).toBeTruthy();
    expect(screen.getByText('Κλείστε μαζί')).toBeTruthy();
    expect(screen.getByText('Προκάλεσε την ομάδα τους')).toBeTruthy();
    expect(screen.getByLabelText('Πίσω')).toBeTruthy();
    expect(screen.getByLabelText('Περισσότερα')).toBeTruthy();
    expect(screen.getByPlaceholderText('Μήνυμα')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it('More, then Block: the Greek sheet; a failed block says so in Greek', async () => {
    mockChat = { status: 'ready', header, messages: [msg()], hasOlder: false };
    await show(<ChatScreen />, 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('chat-more'));
    expect(screen.getByText('Αναφορά')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('chat-block'));
    // The block sheet opens once the ⋯ sheet has gone (iOS).
    expect(await screen.findByText(`Αποκλεισμός: ${LONG};`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('chat-block-confirm'));
    expect(await screen.findByText('Δεν ήταν δυνατή η ενημέρωση. Δοκίμασε ξανά.')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it('blocked by me: the Greek line and Unblock', async () => {
    mockChat = { status: 'ready', header: { ...header, send_refusal: 'blocked', blocked_by_me: true }, messages: [], hasOlder: false };
    await show(<ChatScreen />, 'light', 1, 1);
    expect(screen.getByText('Έχεις αποκλείσει αυτό το προφίλ. Πάτα «Άρση αποκλεισμού» για μηνύματα.')).toBeTruthy();
    expect(screen.getAllByText('Άρση αποκλεισμού').length).toBeGreaterThan(0);
  });

  it.each(CASES)('%s, %s: the header name wraps, never cut', async (scheme, _l, slider, phone) => {
    mockChat = { status: 'ready', header, messages: [msg()], hasOlder: false };
    await show(<ChatScreen />, scheme, slider, phone);
    expectNotCut(LONG);
    expect(englishLeft()).toEqual([]);
  });
});

describe('the chat parts in Greek', () => {
  it('a failed message: the Greek line, hint and labels', async () => {
    await show(<ChatBubble body="Γεια" createdAt="2026-11-25T07:00:00Z" mine tick="failed" firstInGroup lastInGroup onRetry={jest.fn()} onLongPress={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByText('Δεν στάλθηκε. Πάτα για νέα προσπάθεια.')).toBeTruthy();
    const bubble = screen.getByTestId('bubble-mine');
    expect(bubble.props.accessibilityHint).toBe('Πάτα για να σταλεί ξανά');
    expect(bubble.props.accessibilityLabel).toMatch(/^Εσύ, Γεια, \d\d:\d\d, Δεν στάλθηκε$/);
    expect(bubble.props.accessibilityActions).toEqual([{ name: 'longpress', label: 'Αντιγραφή ή αναφορά' }]);
  });

  it('their message: "Η άλλη πλευρά" without a name', async () => {
    await show(<ChatBubble body="Γεια" createdAt="2026-11-25T07:00:00Z" mine={false} tick={null} firstInGroup lastInGroup />, 'light', 1, 1);
    expect(screen.getByTestId('bubble-theirs').props.accessibilityLabel).toMatch(/^Η άλλη πλευρά, Γεια/);
  });

  it('new messages: Greek one and other', async () => {
    await show(<NewMessagesPill count={1} onPress={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByText('1 νέο μήνυμα')).toBeTruthy();
    await act(async () => screen.unmount());
    await show(<NewMessagesPill count={4} onPress={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByText('4 νέα μηνύματα')).toBeTruthy();
  });

  it('the input: Greek label, Send and the limit line', async () => {
    await show(<ChatInput onSend={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByLabelText('Μήνυμα')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('chat-input'), 'α'.repeat(1001));
    expect(screen.getByText('Μέχρι 1000 χαρακτήρες.')).toBeTruthy();
    // Send shows once there is text it can send.
    await fireEvent.changeText(screen.getByTestId('chat-input'), 'Γεια');
    expect(screen.getByLabelText('Αποστολή')).toBeTruthy();
  });

  it('an inbox row on its own: Greek and nothing cut', async () => {
    await show(<InboxRow row={row({ last_mine: false })} onOpen={jest.fn()} />, 'dark', 2, 1);
    expect(screen.getByText('Τα λέμε την Παρασκευή')).toBeTruthy();
    expectNotCut(LONG);
    expect(englishLeft()).toEqual([]);
  });
});
