// S24 (performance): in a chat, a bubble renders again only when its own
// message, place in a run or tick changes: never when a message is
// long-pressed, a send error shows, or the typing line appears. Long-press
// and Retry still reach the screen's latest handlers.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Modal, Text } from 'react-native';

import { ChatView, type ChatViewProps } from '@/components/messages/chat-view';
import { loadWithFile } from '@/components/ui/test-utils';
import type { ChatMessage } from '@/lib/messages';

loadWithFile(Modal);

const mockBubbleRenders: Record<string, number> = {};

jest.mock('@/components/messages/chat-bubble', () => {
  const { Pressable: P, Text: T, View: V } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    ChatBubble: (props: { body: string; onLongPress?: () => void; onRetry?: () => void; lastInGroup: boolean }) => {
      mockBubbleRenders[props.body] = (mockBubbleRenders[props.body] ?? 0) + 1;
      return (
        <V>
          <T>{props.body}</T>
          {props.onLongPress ? (
            <P accessibilityRole="button" accessibilityLabel={`hold ${props.body}`} onPress={props.onLongPress} />
          ) : null}
          {props.onRetry ? <P accessibilityRole="button" accessibilityLabel={`retry ${props.body}`} onPress={props.onRetry} /> : null}
        </V>
      );
    },
  };
});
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

// Newest first, as the screens pass them.
const older = msg('1');
const mine = msg('2', { mine: true, sender_id: 'me', created_at: '2026-11-25T08:01:00Z' });
const failed = msg('3', { mine: true, sender_id: 'me', created_at: '2026-11-25T08:02:00Z', pending: 'failed', client_id: 'c3' });

function props(over: Partial<ChatViewProps> = {}): ChatViewProps {
  return {
    header: <Text>Header</Text>,
    messages: [mine, older],
    onSend: jest.fn(),
    emptyLine: 'No messages yet. Say hello.',
    onCopy: jest.fn(),
    onReport: jest.fn(),
    ...over,
  };
}

beforeEach(() => {
  for (const k of Object.keys(mockBubbleRenders)) delete mockBubbleRenders[k];
});

describe('ChatView renders (S24)', () => {
  it('each bubble renders once on open', async () => {
    await render(<ChatView {...props()} />);
    expect(mockBubbleRenders).toEqual({ 'body 1': 1, 'body 2': 1 });
  });

  it('long-pressing a message (the action sheet) renders no bubble again', async () => {
    await render(<ChatView {...props()} />);
    await fireEvent.press(screen.getByRole('button', { name: 'hold body 1' }));
    expect(screen.getByTestId('chat-action-copy')).toBeTruthy();
    expect(mockBubbleRenders).toEqual({ 'body 1': 1, 'body 2': 1 });
  });

  it('a send error or the typing line renders no bubble again', async () => {
    const p = props();
    await render(<ChatView {...p} />);
    await screen.rerender(<ChatView {...p} sendError="Couldn't send. Try again." />);
    await screen.rerender(<ChatView {...p} sendError="Couldn't send. Try again." typing={<Text>Ben is typing</Text>} />);
    expect(mockBubbleRenders).toEqual({ 'body 1': 1, 'body 2': 1 });
  });

  it("a new message from someone else renders only the new one (the others' runs don't change)", async () => {
    const p = props();
    await render(<ChatView {...p} />);
    const reply = msg('4', { created_at: '2026-11-25T08:05:00Z', body: 'body 4' });
    await screen.rerender(<ChatView {...p} messages={[reply, mine, older]} />);
    expect(mockBubbleRenders).toEqual({ 'body 1': 1, 'body 2': 1, 'body 4': 1 });
  });

  it("long-press and Retry still reach the screen's latest handlers", async () => {
    const first = props({ messages: [failed, mine, older], onRetrySend: jest.fn() });
    await render(<ChatView {...first} />);
    const onCopy = jest.fn();
    const onRetrySend = jest.fn();
    await screen.rerender(<ChatView {...first} onCopy={onCopy} onRetrySend={onRetrySend} />);
    await fireEvent.press(screen.getByRole('button', { name: 'retry body 3' }));
    expect(onRetrySend).toHaveBeenCalledWith('c3');
    expect(first.onRetrySend).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'hold body 1' }));
    await act(async () => fireEvent.press(screen.getByTestId('chat-action-copy')));
    expect(onCopy).toHaveBeenCalledWith(older);
  });

  it('a pending message has no long-press, as before', async () => {
    await render(<ChatView {...props({ messages: [failed, older] })} />);
    expect(screen.queryByRole('button', { name: 'hold body 3' })).toBeNull();
    expect(screen.getByRole('button', { name: 'hold body 1' })).toBeTruthy();
  });
});
