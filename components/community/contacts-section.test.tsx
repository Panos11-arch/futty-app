// Fix (29 November): "From your contacts" after "Don't Allow". While the OS
// can still ask, Try again asks; once it can't (iOS), Open Settings sends the
// person there and coming back to the app loads contacts if now allowed.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';

import { ContactsList, ContactsSection } from '@/components/community/contacts-section';

const mockRead = jest.fn();
const mockMatch = jest.fn();
const mockGranted = jest.fn();

jest.mock('@/lib/contacts', () => ({
  readDeviceContacts: (...a: unknown[]) => mockRead(...a),
  matchContacts: (...a: unknown[]) => mockMatch(...a),
  contactsPermissionGranted: (...a: unknown[]) => mockGranted(...a),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-blocks', () => ({ useBlocks: () => ({ isBlocked: () => false, toggle: jest.fn() }) }));
jest.mock('@/lib/invite', () => ({ shareContactInvite: jest.fn() }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const follows = { status: 'ready', isFollowing: () => false, toggle: jest.fn(), reload: jest.fn() } as never;
const LINE = 'Allow contacts to find friends on Futty.';
const ann = { id: 'c1', name: 'Ann Contact', phoneNumbers: ['+35799000001'], match: null };

let appStateHandler: ((state: string) => void) | null = null;
const mockRemove = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  appStateHandler = null;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    appStateHandler = handler as (state: string) => void;
    return { remove: mockRemove } as never;
  });
  jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  mockMatch.mockResolvedValue({ matched: [], unmatched: [ann], error: null });
});

describe('Contacts list: permission', () => {
  it('allowed: lists the contacts, no permission line', async () => {
    mockRead.mockResolvedValue({ status: 'granted', contacts: [ann] });
    await render(<ContactsList follows={follows} />);
    await waitFor(() => expect(screen.getByText('Ann Contact')).toBeTruthy());
    expect(screen.queryByText(LINE)).toBeNull();
  });

  it('denied but the OS can ask again: one line and Try again, which asks again', async () => {
    mockRead.mockResolvedValue({ status: 'denied', canAskAgain: true });
    await render(<ContactsList follows={follows} />);
    await waitFor(() => expect(screen.getByText(LINE)).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Open Settings' })).toBeNull();
    expect(appStateHandler).toBeNull();

    mockRead.mockResolvedValue({ status: 'granted', contacts: [ann] });
    await fireEvent.press(screen.getByTestId('contacts-try-again'));
    await waitFor(() => expect(screen.getByText('Ann Contact')).toBeTruthy());
    expect(mockRead).toHaveBeenCalledTimes(2);
  });

  it('denied and the OS will not ask again: the same line and Open Settings', async () => {
    mockRead.mockResolvedValue({ status: 'denied', canAskAgain: false });
    await render(<ContactsList follows={follows} />);
    await waitFor(() => expect(screen.getByText(LINE)).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Open Settings' }));
    expect(Linking.openSettings).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('contacts-open-settings')).toBeTruthy();
  });

  it('back from Settings with contacts now allowed: loads them', async () => {
    mockRead.mockResolvedValue({ status: 'denied', canAskAgain: false });
    await render(<ContactsList follows={follows} />);
    await waitFor(() => expect(screen.getByText(LINE)).toBeTruthy());
    expect(appStateHandler).not.toBeNull();

    mockGranted.mockResolvedValue(true);
    mockRead.mockResolvedValue({ status: 'granted', contacts: [ann] });
    await act(async () => {
      appStateHandler!('active');
    });
    await waitFor(() => expect(screen.getByText('Ann Contact')).toBeTruthy());
    expect(mockRemove).toHaveBeenCalled();
  });

  it('back from Settings still not allowed: stays on Open Settings without reloading', async () => {
    mockRead.mockResolvedValue({ status: 'denied', canAskAgain: false });
    await render(<ContactsList follows={follows} />);
    await waitFor(() => expect(screen.getByText(LINE)).toBeTruthy());

    mockGranted.mockResolvedValue(false);
    await act(async () => {
      appStateHandler!('active');
    });
    expect(mockGranted).toHaveBeenCalledTimes(1);
    expect(mockRead).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Open Settings' })).toBeTruthy();
    expect(screen.queryByTestId('contacts-skeleton')).toBeNull();
  });

  it('only a return to the app checks again, not going to the background', async () => {
    mockRead.mockResolvedValue({ status: 'denied', canAskAgain: false });
    await render(<ContactsList follows={follows} />);
    await waitFor(() => expect(screen.getByText(LINE)).toBeTruthy());
    await act(async () => {
      appStateHandler!('background');
    });
    expect(mockGranted).not.toHaveBeenCalled();
  });

  it('stops listening when the list closes', async () => {
    mockRead.mockResolvedValue({ status: 'denied', canAskAgain: false });
    await render(<ContactsList follows={follows} />);
    await waitFor(() => expect(screen.getByText(LINE)).toBeTruthy());
    await act(async () => {
      await screen.unmount();
    });
    expect(mockRemove).toHaveBeenCalled();
  });
});

describe('Contacts section', () => {
  it('asks for nothing until opened', async () => {
    mockRead.mockResolvedValue({ status: 'granted', contacts: [ann] });
    await render(<ContactsSection follows={follows} />);
    expect(mockRead).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('community-contacts'));
    await waitFor(() => expect(screen.getByText('Ann Contact')).toBeTruthy());
  });
});
