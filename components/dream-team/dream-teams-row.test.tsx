import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { flatStyle } from '@/components/ui/test-utils';
import { colors } from '@/constants/futty-theme';
import type { DreamSummary } from '@/lib/dream-teams';

import { DreamTeamsRow } from './dream-teams-row';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const summary = (saved: number[]): DreamSummary =>
  ([5, 6, 7, 9, 11] as const).map((format) => ({
    format,
    saved: saved.includes(format),
    formation: null,
    starters: 0,
  }));

beforeEach(() => jest.clearAllMocks());

describe('your own', () => {
  it('shows the five labels 5 · 6 · 7 · 9 · 11, saved ones selected', async () => {
    await render(<DreamTeamsRow state={{ status: 'ready', summary: summary([7]) }} own onRetry={jest.fn()} />);
    expect(screen.getByText('Dream teams')).toBeTruthy();
    expect(['5', '6', '7', '9', '11'].map((l) => screen.getByText(l))).toHaveLength(5);
    expect(screen.getByTestId('profile-dream-team-7').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('profile-dream-team-5').props.accessibilityState).toMatchObject({ selected: false, disabled: false });
    expect(screen.getByLabelText('9-a-side dream team')).toBeTruthy();
    expect(flatStyle(screen.getByTestId('profile-dream-team-7-circle')).backgroundColor).toBe(colors.green);
    expect(flatStyle(screen.getByTestId('profile-dream-team-5-circle')).backgroundColor).toBe(colors.fill);
  });

  it('a saved team opens its view; an empty one the edit screen', async () => {
    await render(<DreamTeamsRow state={{ status: 'ready', summary: summary([7]) }} own onRetry={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('profile-dream-team-7'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/dream-team/[format]', params: { format: '7' } });
    await fireEvent.press(screen.getByTestId('profile-dream-team-5'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/dream-team/edit/[format]', params: { format: '5' } });
  });

  it('loading: a skeleton; error: one line and Try again', async () => {
    const { rerender } = await render(<DreamTeamsRow state={{ status: 'loading' }} own onRetry={jest.fn()} />);
    expect(screen.getByTestId('profile-dream-teams-skeleton')).toBeTruthy();
    const onRetry = jest.fn();
    await rerender(<DreamTeamsRow state={{ status: 'error', message: 'x' }} own onRetry={onRetry} />);
    expect(screen.getByText('Your dream teams couldn’t load.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('someone else’s', () => {
  it('opens a saved team with their id; empty ones are disabled', async () => {
    await render(
      <DreamTeamsRow state={{ status: 'ready', summary: summary([5, 11]) }} own={false} profileId="p1" onRetry={jest.fn()} />,
    );
    await fireEvent.press(screen.getByTestId('profile-dream-team-11'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/dream-team/[format]', params: { format: '11', profileId: 'p1' } });
    expect(screen.getByTestId('profile-dream-team-6').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('profile-dream-team-6'));
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('hides when they have none, while loading, or on an error', async () => {
    const cases = [
      { status: 'ready' as const, summary: summary([]) },
      { status: 'loading' as const },
      { status: 'error' as const, message: 'x' },
    ];
    for (const state of cases) {
      await render(<DreamTeamsRow state={state} own={false} profileId="p1" onRetry={jest.fn()} />);
      expect(screen.queryByTestId('profile-dream-teams')).toBeNull();
    }
  });
});
