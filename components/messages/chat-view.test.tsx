import { fireEvent, render, screen } from '@testing-library/react-native';
import { Modal, StyleSheet, Text } from 'react-native';

import { ChatView, type ChatViewProps } from '@/components/messages/chat-view';
import { loadWithFile } from '@/components/ui/test-utils';
import { colors } from '@/constants/futty-theme';
import type { ChatMessage } from '@/lib/messages';

loadWithFile(Modal);

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});

function msg(id: string, over: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id,
    sender_id: 'them',
    sender_name: 'Ben',
    mine: false,
    body: `body ${id}`,
    client_id: null,
    created_at: '2026-11-25T08:00:00Z',
    ...over,
  };
}

function view(props: Partial<ChatViewProps> = {}) {
  return render(
    <ChatView header={<Text>Header</Text>} messages={[]} onSend={jest.fn()} emptyLine="No messages yet. Say hello." {...props} />
  );
}

describe('ChatView', () => {
  it('loading: the skeleton, the header, no list', async () => {
    await view({ messages: null });
    expect(screen.getByTestId('chat-skeleton')).toBeTruthy();
    expect(screen.getByText('Header')).toBeTruthy();
    expect(screen.queryByTestId('chat-list')).toBeNull();
  });

  it('empty: one line', async () => {
    await view();
    expect(screen.getByText('No messages yet. Say hello.')).toBeTruthy();
  });

  it('error: one line with Try again', async () => {
    const onRetryLoad = jest.fn();
    await view({ messages: null, loadError: "You're no longer in this chat.", onRetryLoad });
    expect(screen.getByText("You're no longer in this chat.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetryLoad).toHaveBeenCalled();
  });

  it('data: bubbles, a date pill and my ticks', async () => {
    await view({
      messages: [msg('2', { mine: true, sender_id: 'me' }), msg('1')],
      tickFor: () => 'delivered',
    });
    expect(screen.getByText('body 1')).toBeTruthy();
    expect(screen.getByText('body 2')).toBeTruthy();
    expect(screen.getByTestId('tick-delivered')).toBeTruthy();
    expect(screen.getAllByRole('header').length).toBeGreaterThanOrEqual(1);
  });

  it('send goes to onSend', async () => {
    const onSend = jest.fn().mockResolvedValue(true);
    await view({ onSend });
    await fireEvent.changeText(screen.getByLabelText('Message'), 'hello');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledWith('hello');
  });

  it('a failed send: the line, and the bubble retries with its client id', async () => {
    const onRetrySend = jest.fn();
    await view({
      messages: [msg('k1', { mine: true, client_id: 'k1', pending: 'failed' })],
      tickFor: (m) => m.pending ?? 'sent',
      onRetrySend,
      sendError: 'Too many messages. Try again in a minute.',
    });
    expect(screen.getByText('Too many messages. Try again in a minute.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('bubble-mine'));
    expect(onRetrySend).toHaveBeenCalledWith('k1');
  });

  it('refused: one line instead of the input, with its action', async () => {
    const onPress = jest.fn();
    await view({ refusal: 'You blocked this player. Unblock to message.', refusalAction: { label: 'Unblock', onPress } });
    expect(screen.queryByLabelText('Message')).toBeNull();
    expect(screen.getByText('You blocked this player. Unblock to message.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Unblock' }));
    expect(onPress).toHaveBeenCalled();
  });

  it('long press: Copy and Report, each with the message', async () => {
    const onCopy = jest.fn();
    const onReport = jest.fn();
    await view({ messages: [msg('1')], onCopy, onReport });
    await fireEvent(screen.getByTestId('bubble-theirs'), 'longPress');
    await fireEvent.press(screen.getByTestId('chat-action-copy'));
    expect(onCopy).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }));
    await fireEvent(screen.getByTestId('bubble-theirs'), 'longPress');
    await fireEvent.press(screen.getByTestId('chat-action-report'));
    expect(onReport).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }));
  });

  it('a message still sending has no long-press menu', async () => {
    await view({ messages: [msg('k', { mine: true, pending: 'sending', client_id: 'k' })], onCopy: jest.fn() });
    await fireEvent(screen.getByTestId('bubble-mine'), 'longPress');
    expect(screen.queryByTestId('chat-action-copy')).toBeNull();
  });

  it('scrolling up and back down reports where the player is; the pill shows unseen ones', async () => {
    const onAtBottomChange = jest.fn();
    await view({ messages: [msg('1')], unseen: 2, onAtBottomChange });
    const list = screen.getByTestId('chat-list');
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { y: 600 }, contentSize: { height: 2000 }, layoutMeasurement: { height: 600 } } });
    expect(onAtBottomChange).toHaveBeenLastCalledWith(false);
    await fireEvent.press(screen.getByRole('button', { name: '2 new messages' }));
    expect(onAtBottomChange).toHaveBeenLastCalledWith(true);
  });

  it('pages upward at the top of the history, only when there is more', async () => {
    const onLoadOlder = jest.fn();
    await view({ messages: [msg('1')], hasOlder: true, onLoadOlder, loadingOlder: true });
    await fireEvent(screen.getByTestId('chat-list'), 'endReached');
    expect(onLoadOlder).toHaveBeenCalled();
    expect(screen.getByTestId('chat-loading-older')).toBeTruthy();
  });
});

// S13A: what Futty AI's chat adds to the same chat, all optional.
describe('ChatView options (S13A)', () => {
  it('empty: its own content instead of the line', async () => {
    await view({ emptyLine: undefined, empty: <Text>Quick replies</Text> });
    expect(screen.getByText('Quick replies')).toBeTruthy();
    expect(screen.queryByTestId('chat-empty')).toBeNull();
  });

  it('renderMessage draws each message; typing shows below the newest', async () => {
    await view({
      messages: [msg('2'), msg('1')],
      renderMessage: (item) => <Text>{`drawn ${item.message.id}`}</Text>,
      typing: <Text>typing</Text>,
    });
    expect(screen.getByText('drawn 1')).toBeTruthy();
    expect(screen.getByText('drawn 2')).toBeTruthy();
    expect(screen.queryByTestId('bubble-theirs')).toBeNull();
    expect(screen.getByText('typing')).toBeTruthy();
  });

  it('a send error with Try again', async () => {
    const onPress = jest.fn();
    await view({ sendError: "Couldn't reach Futty AI. Try again.", sendErrorAction: { label: 'Try again', onPress } });
    await fireEvent.press(screen.getByTestId('chat-send-retry'));
    expect(onPress).toHaveBeenCalled();
  });

  it('the input: something left of it, above it, and sending with no text', async () => {
    const onSend = jest.fn().mockResolvedValue(true);
    await view({ onSend, inputLeading: <Text>attach</Text>, inputAbove: <Text>photos</Text>, canSendEmpty: true });
    expect(screen.getByText('attach')).toBeTruthy();
    expect(screen.getByText('photos')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('chat-send'));
    expect(onSend).toHaveBeenCalledWith('');
  });

  it('without canSendEmpty there is no send button until there is text', async () => {
    await view();
    expect(screen.queryByTestId('chat-send')).toBeNull();
  });
});

// R8: the look reaches every part; without it (Messages, Futty AI) nothing changes.
describe("ChatView look='pills' (R8)", () => {
  // Newest first: their run of two, then mine.
  const run = [
    msg('m3', { mine: true, sender_id: 'me', sender_name: 'Me', created_at: '2026-11-25T08:02:00Z' }),
    msg('m2', { created_at: '2026-11-25T08:01:00Z' }),
    msg('m1', { created_at: '2026-11-25T08:00:00Z' }),
  ];

  it("their name once on the first of the run, their circle once on the last; mine on night; Send always there", async () => {
    await view({ messages: run, look: 'pills' });
    expect(screen.getAllByTestId('bubble-sender', { includeHiddenElements: true })).toHaveLength(1);
    expect(screen.getAllByTestId('bubble-sender-avatar', { includeHiddenElements: true })).toHaveLength(1);
    expect(screen.getAllByTestId('bubble-sender-slot')).toHaveLength(2);
    expect(StyleSheet.flatten(screen.getByTestId('bubble-mine').props.style).backgroundColor).toBe(colors.night);
    expect(StyleSheet.flatten(screen.getByTestId('date-pill').props.style).backgroundColor).toBe(colors.fill);
    expect(screen.getByTestId('chat-send').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('the default (classic): no names or circles, mine on green, no Send until there is text', async () => {
    await view({ messages: run });
    expect(screen.queryByTestId('bubble-sender', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId('bubble-sender-slot')).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId('bubble-mine').props.style).backgroundColor).toBe(colors.green);
    expect(screen.queryByTestId('chat-send')).toBeNull();
  });
});

// Bug hunt 11–12 December, bug 12: Tina's chat didn't scroll to new messages.
describe('ChatView followNewest (Futty AI)', () => {
  const { FlatList } = jest.requireActual<typeof import('react-native')>('react-native');
  let scrolls: jest.SpyInstance;
  beforeEach(() => {
    scrolls = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
    jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 0;
    });
  });
  afterEach(() => jest.restoreAllMocks());

  function chat(messages: ChatMessage[], props: Partial<ChatViewProps> = {}) {
    return <ChatView header={<Text>Header</Text>} messages={messages} onSend={jest.fn()} followNewest {...props} />;
  }

  it('my new message, the typing line and the answer each scroll to the end', async () => {
    const r = await render(chat([msg('1')]));
    expect(scrolls).not.toHaveBeenCalled();

    await r.rerender(chat([msg('2', { mine: true }), msg('1')]));
    expect(scrolls).toHaveBeenLastCalledWith({ offset: 0, animated: true });
    expect(scrolls).toHaveBeenCalledTimes(1);

    await r.rerender(chat([msg('2', { mine: true }), msg('1')], { typing: <Text>typing</Text> }));
    expect(scrolls).toHaveBeenCalledTimes(2);

    await r.rerender(chat([msg('3'), msg('2', { mine: true }), msg('1')]));
    expect(scrolls).toHaveBeenCalledTimes(3);
  });

  it('without it (Messages), a new message from them does not move the list', async () => {
    const r = await render(chat([msg('1')], { followNewest: false }));
    await r.rerender(chat([msg('2'), msg('1')], { followNewest: false }));
    expect(scrolls).not.toHaveBeenCalled();
  });
});
