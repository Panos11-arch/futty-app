// Bronze/Silver/Gold/Platinum XP tiers — same thresholds as the Profile tab's
// LEVEL_TIERS (app/(tabs)/profile.tsx), used here for squad post filters
// (item 5): a player's or team's level, derived from profiles.xp / teams.xp.
export const XP_TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum'] as const;
export type XpTier = (typeof XP_TIERS)[number];

const TIER_THRESHOLDS: { name: XpTier; min: number }[] = [
  { name: 'Bronze', min: 0 },
  { name: 'Silver', min: 100 },
  { name: 'Gold', min: 250 },
  { name: 'Platinum', min: 500 },
];

export function xpTier(xp: number): XpTier {
  return [...TIER_THRESHOLDS].reverse().find((t) => xp >= t.min)?.name ?? 'Bronze';
}

/** S22 (b): a player's tier, or none when the server sent no xp (it holds xp
 *  back across a block, PR 301) or no row. Never shown as Bronze. */
export function xpTierOrNull(xp: number | null | undefined): XpTier | null {
  return xp == null ? null : xpTier(xp);
}
