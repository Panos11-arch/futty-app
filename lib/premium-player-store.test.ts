// The signed-in player's Premium, read once for the whole app (the Futty logo
// and the Card button share it).
import {
  notePremiumPlayer,
  premiumPlayerFor,
  premiumPlayerKnown,
  refreshPremiumPlayer,
  resetPremiumPlayerForTests,
  subscribePremiumPlayer,
} from '@/lib/premium-player-store';

const mockRead = jest.fn();
const mockEq = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: (column: string, value: string) => {
          mockEq(table, columns, column, value);
          return { maybeSingle: () => mockRead() };
        },
      }),
    }),
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  resetPremiumPlayerForTests();
});

describe('refreshPremiumPlayer', () => {
  it("reads only the player's own is_premium", async () => {
    mockRead.mockResolvedValue({ data: { is_premium: true }, error: null });
    await refreshPremiumPlayer('me');
    expect(mockEq).toHaveBeenCalledWith('profiles', 'is_premium', 'id', 'me');
    expect(premiumPlayerFor('me')).toBe(true);
  });

  it('shares a read under way: many callers, one read', async () => {
    mockRead.mockResolvedValue({ data: { is_premium: false }, error: null });
    await Promise.all(Array.from({ length: 50 }, () => refreshPremiumPlayer('me')));
    expect(mockRead).toHaveBeenCalledTimes(1);
    expect(premiumPlayerFor('me')).toBe(false);
  });

  it('reads again once the last read has finished', async () => {
    mockRead.mockResolvedValue({ data: { is_premium: false }, error: null });
    await refreshPremiumPlayer('me');
    mockRead.mockResolvedValue({ data: { is_premium: true }, error: null });
    await refreshPremiumPlayer('me');
    expect(mockRead).toHaveBeenCalledTimes(2);
    expect(premiumPlayerFor('me')).toBe(true);
  });

  it.each([
    ['an error', () => mockRead.mockResolvedValue({ data: null, error: { message: 'offline' } })],
    ['no row', () => mockRead.mockResolvedValue({ data: null, error: null })],
    ['a throw', () => mockRead.mockRejectedValue(new Error('network'))],
    ['a synchronous throw', () => mockRead.mockImplementation(() => { throw new Error('boom'); })],
  ])('keeps the last answer on %s', async (_, fail) => {
    notePremiumPlayer('me', true);
    fail();
    await expect(refreshPremiumPlayer('me')).resolves.toBeUndefined();
    expect(premiumPlayerFor('me')).toBe(true);
  });

  it('has no answer after a failed first read (the logo shows Basic)', async () => {
    mockRead.mockResolvedValue({ data: null, error: { message: 'offline' } });
    await refreshPremiumPlayer('me');
    expect(premiumPlayerFor('me')).toBeNull();
  });
});

describe('notePremiumPlayer', () => {
  it('tells every listener when the answer changes, and only then', () => {
    const listener = jest.fn();
    subscribePremiumPlayer(listener);
    notePremiumPlayer('me', true);
    notePremiumPlayer('me', true);
    expect(listener).toHaveBeenCalledTimes(1);
    notePremiumPlayer('me', false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('stops telling a listener that has unsubscribed', () => {
    const listener = jest.fn();
    const unsubscribe = subscribePremiumPlayer(listener);
    unsubscribe();
    notePremiumPlayer('me', true);
    expect(listener).not.toHaveBeenCalled();
  });

  it("is one player's answer: another player has none", () => {
    notePremiumPlayer('me', true);
    expect(premiumPlayerFor('me')).toBe(true);
    expect(premiumPlayerFor('someone-else')).toBeNull();
    expect(premiumPlayerFor(null)).toBeNull();
  });
});

describe('premiumPlayerKnown', () => {
  it('is true with an answer or a read under way, for that player only', async () => {
    expect(premiumPlayerKnown('me')).toBe(false);
    let finish: (v: unknown) => void = () => {};
    mockRead.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const read = refreshPremiumPlayer('me');
    expect(premiumPlayerKnown('me')).toBe(true);
    expect(premiumPlayerKnown('someone-else')).toBe(false);
    finish({ data: { is_premium: false }, error: null });
    await read;
    expect(premiumPlayerKnown('me')).toBe(true);
  });
});
