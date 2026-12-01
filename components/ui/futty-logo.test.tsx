import { act, render, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { useEffect } from 'react';
import { View } from 'react-native';

import { FuttyLogo } from '@/components/ui/futty-logo';
import { flatStyle, loadWithFile } from '@/components/ui/test-utils';
import { colors } from '@/constants/futty-theme';
import { resetPremiumPlayerForTests } from '@/lib/premium-player-store';
import { useProfile } from '@/lib/use-profile';

// The server's profiles row for the signed-in player. Every read of it is
// counted: the Premium read (select 'is_premium') and useProfile's own read.
let mockRow: Record<string, unknown> | null;
let mockError: { message: string } | null;
const mockReads: string[] = [];
let mockHold: Promise<void> | null = null;
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: (columns: string) => ({
        eq: () => ({
          maybeSingle: async () => {
            mockReads.push(columns);
            if (mockHold) await mockHold;
            return { data: mockRow, error: mockError };
          },
        }),
      }),
    }),
  },
}));

let mockUser: { id: string } | null = { id: 'me' };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));

const mockFocusEffects: (() => void)[] = [];
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    // Runs on mount like the real one, and again whenever a test calls focus().
    useFocusEffect: (effect: () => void) =>
      useEffect(() => {
        mockFocusEffects.push(effect);
        effect();
        return () => {
          mockFocusEffects.splice(mockFocusEffects.indexOf(effect), 1);
        };
      }, [effect]),
  };
});

loadWithFile(Image);

const premiumReads = () => mockReads.filter((c) => c === 'is_premium').length;
const focus = () => act(async () => mockFocusEffects.forEach((effect) => effect()));
const settle = () => act(async () => {});

function Inbox({ rows }: { rows: number }) {
  return (
    <View>
      {Array.from({ length: rows }, (_, i) => (
        <FuttyLogo key={i} />
      ))}
    </View>
  );
}

beforeEach(() => {
  mockReads.length = 0;
  mockFocusEffects.length = 0;
  mockHold = null;
  mockRow = { is_premium: false };
  mockError = null;
  mockUser = { id: 'me' };
  resetPremiumPlayerForTests();
});

describe('FuttyLogo', () => {
  it('shows the basic logo while Premium is loading', async () => {
    mockHold = new Promise(() => {});
    await render(<FuttyLogo />);
    const logo = screen.getByTestId('futty-logo-basic');
    expect(logo.props.accessibilityLabel).toBe('Futty');
    expect(flatStyle(logo).backgroundColor).toBe(colors.surface);
    expect(screen.queryByTestId('futty-logo-premium')).toBeNull();
  });

  it('shows the basic logo (mint F on white) to a basic player', async () => {
    await render(<FuttyLogo />);
    await settle();
    expect(screen.getByTestId('futty-logo-basic')).toBeTruthy();
    expect(screen.queryByTestId('futty-logo-premium')).toBeNull();
  });

  it('shows the Premium logo (neon F on black) to a Premium player', async () => {
    mockRow = { is_premium: true };
    await render(<FuttyLogo size={64} />);
    await settle();
    const logo = screen.getByTestId('futty-logo-premium');
    expect(logo.props.accessibilityLabel).toBe('Futty Premium');
    expect(flatStyle(logo)).toMatchObject({ width: 64, height: 64, backgroundColor: colors.logoBlack });
    expect(screen.queryByTestId('futty-logo-basic')).toBeNull();
  });

  it.each([
    ['fails', () => (mockError = { message: 'offline' })],
    ['has no row', () => (mockRow = null)],
  ])('shows the basic logo when the read %s', async (_, fail) => {
    fail();
    await render(<FuttyLogo />);
    await settle();
    expect(screen.getByTestId('futty-logo-basic')).toBeTruthy();
  });

  it('shows the basic logo and reads nothing when nobody is signed in', async () => {
    mockUser = null;
    await render(<FuttyLogo />);
    await settle();
    expect(screen.getByTestId('futty-logo-basic')).toBeTruthy();
    expect(mockReads).toEqual([]);
  });
});

describe('one read for the whole app', () => {
  it('50 logos on one screen (the notifications inbox) make one profile read', async () => {
    mockRow = { is_premium: true };
    await render(<Inbox rows={50} />);
    await settle();
    expect(screen.getAllByTestId('futty-logo-premium')).toHaveLength(50);
    expect(mockReads).toEqual(['is_premium']);
  });

  it('a logo on the next screen reads nothing: it already has the answer', async () => {
    mockRow = { is_premium: true };
    const view = await render(<FuttyLogo />);
    await settle();
    await view.rerender(<Inbox rows={20} />);
    await settle();
    expect(screen.getAllByTestId('futty-logo-premium')).toHaveLength(20);
    expect(premiumReads()).toBe(1);
  });

  it('back into focus: one read again for all its logos, not on first mount', async () => {
    await render(<Inbox rows={50} />);
    await settle();
    expect(premiumReads()).toBe(1);
    await focus();
    await settle();
    expect(premiumReads()).toBe(2);
  });

  it('another player signing in reads his own answer, Basic until it arrives', async () => {
    mockRow = { is_premium: true };
    const view = await render(<FuttyLogo />);
    await settle();
    expect(screen.getByTestId('futty-logo-premium')).toBeTruthy();
    mockUser = { id: 'next-player' };
    mockRow = { is_premium: false };
    mockHold = new Promise(() => {});
    await view.rerender(<FuttyLogo key="next" />);
    expect(screen.getByTestId('futty-logo-basic')).toBeTruthy();
    expect(premiumReads()).toBe(2);
  });
});

describe('the Premium switch', () => {
  it('keeps the Premium logo while a refetch is loading, so it does not flicker', async () => {
    mockRow = { is_premium: true };
    await render(<FuttyLogo />);
    await settle();
    mockHold = new Promise(() => {});
    await focus();
    expect(screen.getByTestId('futty-logo-premium')).toBeTruthy();
  });

  it('every logo switches at once when Premium changes (the reload after a purchase)', async () => {
    function PremiumScreen({ reload }: { reload: number }) {
      const profile = useProfile();
      const { reload: reloadProfile } = profile;
      useEffect(() => {
        if (reload) void reloadProfile();
      }, [reload, reloadProfile]);
      return null;
    }
    const view = await render(
      <View>
        <Inbox rows={10} />
        <PremiumScreen reload={0} />
      </View>,
    );
    await settle();
    expect(screen.getAllByTestId('futty-logo-basic')).toHaveLength(10);

    // The purchase is verified: the server now says Premium, and the
    // Premium screen reloads the profile (app/premium-plan.tsx).
    mockRow = { ...mockRow, is_premium: true };
    await view.rerender(
      <View>
        <Inbox rows={10} />
        <PremiumScreen reload={1} />
      </View>,
    );
    await settle();
    expect(screen.getAllByTestId('futty-logo-premium')).toHaveLength(10);
    expect(screen.queryByTestId('futty-logo-basic')).toBeNull();
    // The logos didn't read again: the profile reload told them.
    expect(premiumReads()).toBe(1);
  });

  it('switches back to Basic when Premium ends', async () => {
    mockRow = { is_premium: true };
    await render(<Inbox rows={3} />);
    await settle();
    mockRow = { is_premium: false };
    await focus();
    await settle();
    expect(screen.getAllByTestId('futty-logo-basic')).toHaveLength(3);
  });
});
