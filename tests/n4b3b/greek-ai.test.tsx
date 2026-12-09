// N4b-3b: Futty AI in Greek: my chats (error, empty, data), a new chat (the
// quick replies send the Greek words shown, their testIDs stay; the answer's
// buttons; "Sent"), attaching photos, a saved chat's start time. The AI's own
// answers come from the server (in the player's language from N4c). English
// is pinned by tests/futty-ai and components/futty-ai's tests.
import 'react-native-gesture-handler/jestSetup';

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Modal } from 'react-native';

import FuttyAiChatScreen from '@/app/futty-ai/[id]';
import FuttyAiChatsScreen from '@/app/futty-ai/index';
import { AttachmentStrip } from '@/components/futty-ai/attachments';
import { loadWithFile } from '@/components/ui/test-utils';
import type { AiMessage } from '@/lib/futty-ai';
import { i18n } from '@/lib/i18n';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

import { englishLeft } from './greek-check';

loadWithFile(Modal);

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);
let mockParams: { id?: string } = { id: 'new' };
const mockTitles: string[] = [];
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), back: jest.fn() },
    Stack: {
      Screen: ({ options }: { options?: { title?: string } }) => {
        if (options?.title) mockTitles.push(options.title);
        return null;
      },
    },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (fn: () => void) => useEffect(fn, [fn]),
  };
});
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/use-premium-player', () => ({ usePremiumPlayer: () => false }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) };
});

const mockFetchChats = jest.fn();
const mockFetchChat = jest.fn();
const mockSend = jest.fn();
jest.mock('@/lib/futty-ai', () => ({
  ...jest.requireActual('@/lib/futty-ai'),
  fetchAiChats: () => mockFetchChats(),
  fetchAiChat: (id: string) => mockFetchChat(id),
  sendAiMessage: (input: unknown) => mockSend(input),
  photoUrls: () => Promise.resolve({}),
}));
const mockPick = jest.fn();
jest.mock('@/lib/futty-ai-photos', () => ({ pickAiPhotos: (...a: unknown[]) => mockPick(...a) }));

function msg(over: Partial<AiMessage>): AiMessage {
  return { id: 'm', role: 'user', body: '', actions: [], photo_paths: [], created_at: '2026-11-20T15:53:00Z', ...over };
}

const ANSWER = msg({ id: 'a1', role: 'assistant', body: 'Πάτα **Κλείσε γήπεδο**.', actions: ['book', 'contact_support'], created_at: '2026-11-20T15:53:05Z' });

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('el');
  mockParams = { id: 'new' };
  mockTitles.length = 0;
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

describe('my chats in Greek', () => {
  it('error, then empty', async () => {
    mockFetchChats.mockRejectedValueOnce(new Error('x')).mockResolvedValue([]);
    await show(<FuttyAiChatsScreen />, 'light', 1, 1);
    expect(await screen.findByText('Δεν ήταν δυνατή η φόρτωση των συνομιλιών σου. Δοκίμασε ξανά.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Δοκίμασε ξανά' }));
    expect(await screen.findByText('Δεν υπάρχουν συνομιλίες ακόμα.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Νέα συνομιλία' })).toBeTruthy();
    expect(mockTitles).toContain('Futty AI');
    expect(englishLeft()).toEqual([]);
  });

  it('data: the Greek date; New chat', async () => {
    mockFetchChats.mockResolvedValue([{ id: 'c1', title: 'Πώς κλείνω γήπεδο;', created_at: 'x', last_message_at: '2026-11-20T15:53:00Z' }]);
    await show(<FuttyAiChatsScreen />, 'light', 1, 1);
    const rows = await screen.findAllByTestId('futty-ai-chat-row');
    expect(within(rows[0]).getByText(/^20 Νοε/)).toBeTruthy();
    expect(within(screen.getByTestId('futty-ai-new-chat')).getByText('Νέα συνομιλία')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });
});

describe('a new chat in Greek', () => {
  it('the quick replies: Greek words, English testIDs; a tap sends the Greek words', async () => {
    mockSend.mockResolvedValue({ chat_id: 'c9', messages: [msg({ id: 'q1', body: 'Ακύρωσε κράτηση', created_at: new Date().toISOString() }), ANSWER] });
    await show(<FuttyAiChatScreen />, 'light', 1, 1);
    expect(screen.getByText('Ρώτα το Futty AI')).toBeTruthy();
    expect(within(screen.getByTestId('ai-quick-book-a-pitch')).getByText('Κλείσε γήπεδο')).toBeTruthy();
    expect(within(screen.getByTestId('ai-quick-how-do-payments-work')).getByText('Πώς γίνονται οι πληρωμές;')).toBeTruthy();
    expect(screen.getByPlaceholderText('Γράψε ένα μήνυμα')).toBeTruthy();
    expect(screen.getByLabelText('Πίσω')).toBeTruthy();
    expect(englishLeft()).toEqual([]);

    await fireEvent.press(screen.getByTestId('ai-quick-cancel-a-booking'));
    expect(mockSend).toHaveBeenCalledWith({ chatId: null, text: 'Ακύρωσε κράτηση', photos: [] });
    await waitFor(() => expect(screen.getByTestId('ai-action-book')).toBeTruthy());
    expect(within(screen.getByTestId('ai-action-book')).getByText('Κλείσε γήπεδο')).toBeTruthy();
    expect(screen.getByText('Email στην υποστήριξη')).toBeTruthy();
    expect(screen.getByText('Στάλθηκε · Μόλις τώρα')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it('a failed send: the Greek line, Not sent and Try again', async () => {
    mockSend.mockRejectedValue(new Error('Δεν ήταν δυνατή η σύνδεση με το Futty AI. Δοκίμασε ξανά.'));
    await show(<FuttyAiChatScreen />, 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('ai-quick-premium'));
    expect(await screen.findByText('Δεν ήταν δυνατή η σύνδεση με το Futty AI. Δοκίμασε ξανά.')).toBeTruthy();
    expect(screen.getByTestId('ai-not-sent').props.children).toBe('Δεν στάλθηκε');
    expect(englishLeft()).toEqual([]);
  });

  it('attach photos: the Greek sheet; camera off says what to do in Greek', async () => {
    mockPick.mockResolvedValue('denied');
    await show(<FuttyAiChatScreen />, 'light', 1, 1);
    expect(screen.getByTestId('ai-attach').props.accessibilityLabel).toBe('Επισύναψη φωτογραφιών');
    await fireEvent.press(screen.getByTestId('ai-attach'));
    expect(screen.getByText('Πρόσθεσε φωτογραφίες')).toBeTruthy();
    expect(screen.getByText('Τράβηξε φωτογραφία')).toBeTruthy();
    expect(screen.getByText('Διάλεξε φωτογραφίες')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ai-attach-camera'));
    expect(await screen.findByText('Η κάμερα είναι κλειστή. Επίτρεψέ την στις Ρυθμίσεις.')).toBeTruthy();
  });

  it('the attachment strip: Greek labels', async () => {
    await show(<AttachmentStrip uris={['file://a.jpg']} onRemove={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByLabelText('Φωτογραφία 1')).toBeTruthy();
    expect(screen.getByLabelText('Αφαίρεση φωτογραφίας 1')).toBeTruthy();
  });
});

describe('a saved chat in Greek', () => {
  beforeEach(() => {
    mockParams = { id: 'c1' };
    mockFetchChat.mockResolvedValue({
      chat: { id: 'c1', title: 'Πώς κλείνω;', created_at: '2026-11-20T15:53:00Z', last_message_at: 'x' },
      messages: [msg({ id: 'q1', body: 'Πώς κλείνω;' }), ANSWER],
    });
  });

  it('when it started, in Greek and Cyprus time', async () => {
    await show(<FuttyAiChatScreen />, 'light', 1, 1);
    expect(await screen.findByText('Ξεκίνησε 20 Νοε στις 17:53')).toBeTruthy();
    expect(screen.getByLabelText('Futty AI: Πάτα **Κλείσε γήπεδο**.')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it.each(CASES)('%s, %s: Greek; the start time and the buttons never cut', async (scheme, _l, slider, phone) => {
    await show(<FuttyAiChatScreen />, scheme, slider, phone);
    await screen.findByText('Ξεκίνησε 20 Νοε στις 17:53');
    expectNotCut('Ξεκίνησε 20 Νοε στις 17:53');
    expectNotCut('Email στην υποστήριξη');
    expect(englishLeft()).toEqual([]);
    await act(async () => {});
  });
});
