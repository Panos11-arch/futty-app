import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { InviteUsername, inviteSuggestions } from '@/components/booking/invite-username';
import { flatStyle } from '@/components/ui/test-utils';
import { lightPalette } from '@/constants/futty-theme';
import type { CommunityPlayer } from '@/lib/community';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));

const maria: CommunityPlayer = { id: 'u-maria', username: 'maria', full_name: 'Maria K' };
const marios: CommunityPlayer = { id: 'u-marios', username: 'marios', full_name: 'Marios P' };
const noName: CommunityPlayer = { id: 'u-none', username: null, full_name: 'No Username' };

function setup(over: Partial<Parameters<typeof InviteUsername>[0]> = {}) {
  const props = {
    value: '',
    onChangeText: jest.fn(),
    onInvite: jest.fn(),
    inviting: false,
    search: jest.fn(async () => ({ data: [maria, marios, noName], error: null })),
    ...over,
  };
  return props;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('inviteSuggestions', () => {
  it('players with a username only, at most five', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `u${i}`, username: `p${i}`, full_name: `P ${i}` }));
    expect(inviteSuggestions([noName, ...many]).map((p) => p.id)).toEqual(['u0', 'u1', 'u2', 'u3', 'u4']);
  });

  it('the exact username already typed is not suggested again', () => {
    expect(inviteSuggestions([maria, marios], 'maria').map((p) => p.id)).toEqual(['u-marios']);
  });
});

describe('InviteUsername', () => {
  it('an obvious box: search icon, placeholder, a visible border', async () => {
    await render(<InviteUsername {...setup()} />);
    const field = screen.getByLabelText('Username');
    expect(field.props.placeholder).toBe('Type a username');
    expect(field.props.testID).toBe('booking-detail-invite-username');
    expect(screen.getByTestId('booking-detail-invite-search-icon', { includeHiddenElements: true })).toBeTruthy();
    const box = screen.getByTestId('booking-detail-invite-box');
    const style = flatStyle(box);
    expect(style.borderWidth).toBeGreaterThan(0);
    expect(style.borderColor).not.toBe(style.backgroundColor);
  });

  it('Invite is off while empty', async () => {
    await render(<InviteUsername {...setup()} />);
    expect(screen.getByRole('button', { name: 'Invite' }).props.accessibilityState.disabled).toBe(true);
  });

  it('suggestions as you type, after a short pause; one character is too few', async () => {
    const p = setup({ value: 'm' });
    const { rerender } = await render(<InviteUsername {...p} />);
    await act(async () => jest.advanceTimersByTime(400));
    expect(p.search).not.toHaveBeenCalled();

    await rerender(<InviteUsername {...p} value="mar" />);
    await act(async () => jest.advanceTimersByTime(400));
    expect(p.search).toHaveBeenCalledWith('mar');
    expect(screen.getByTestId('booking-detail-invite-suggestion-u-maria')).toBeTruthy();
    expect(screen.getByText('@marios')).toBeTruthy();
    expect(screen.queryByText('No Username')).toBeNull();
  });

  it('choosing a suggestion fills the box and turns Invite green (primary)', async () => {
    const p = setup({ value: 'mar' });
    const { rerender } = await render(<InviteUsername {...p} />);
    await act(async () => jest.advanceTimersByTime(400));
    expect(flatStyle(screen.getByTestId('booking-detail-invite-send')).backgroundColor).not.toBe(lightPalette.green);

    await fireEvent.press(screen.getByRole('button', { name: 'Maria K, @maria' }));
    expect(p.onChangeText).toHaveBeenCalledWith('maria');
    await rerender(<InviteUsername {...p} value="maria" />);
    expect(flatStyle(screen.getByTestId('booking-detail-invite-send')).backgroundColor).toBe(lightPalette.green);
    expect(screen.queryByTestId('booking-detail-invite-suggestion-u-maria')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Invite' }));
    expect(p.onInvite).toHaveBeenCalled();
  });

  it('typing again after choosing makes Invite plain again', async () => {
    const p = setup({ value: 'mar' });
    const { rerender } = await render(<InviteUsername {...p} />);
    await act(async () => jest.advanceTimersByTime(400));
    await fireEvent.press(screen.getByRole('button', { name: 'Maria K, @maria' }));
    await rerender(<InviteUsername {...p} value="mariaz" />);
    expect(flatStyle(screen.getByTestId('booking-detail-invite-send')).backgroundColor).not.toBe(lightPalette.green);
  });

  it('a failed search shows no suggestions and Invite still works by typing', async () => {
    const p = setup({ value: 'maria', search: jest.fn(async () => ({ data: null, error: { message: 'x' } })) });
    await render(<InviteUsername {...p} />);
    await act(async () => jest.advanceTimersByTime(400));
    expect(screen.queryByTestId('booking-detail-invite-suggestion-u-maria')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Invite' }));
    expect(p.onInvite).toHaveBeenCalled();
  });

  it('error and sent lines', async () => {
    await render(<InviteUsername {...setup({ value: 'x', error: 'No player with that username.' })} />);
    expect(screen.getByText('No player with that username.')).toBeTruthy();
    await render(<InviteUsername {...setup({ helper: 'Invite sent to maria.' })} />);
    expect(screen.getByText('Invite sent to maria.')).toBeTruthy();
  });
});
