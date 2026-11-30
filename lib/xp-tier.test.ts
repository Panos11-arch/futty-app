import { xpTier, xpTierOrNull } from './xp-tier';

describe('xpTier', () => {
  it.each([
    [0, 'Bronze'],
    [99, 'Bronze'],
    [100, 'Silver'],
    [250, 'Gold'],
    [500, 'Platinum'],
    [9999, 'Platinum'],
  ])('%i XP is %s', (xp, tier) => {
    expect(xpTier(xp)).toBe(tier);
  });
});

describe('xpTierOrNull (S22 b: xp the server held back)', () => {
  it('no tier when the server sent no xp (across a block) or no row', () => {
    expect(xpTierOrNull(null)).toBeNull();
    expect(xpTierOrNull(undefined)).toBeNull();
  });

  it('0 XP is still Bronze, not hidden', () => {
    expect(xpTierOrNull(0)).toBe('Bronze');
  });

  it('a real xp gives its tier', () => {
    expect(xpTierOrNull(260)).toBe('Gold');
  });
});
