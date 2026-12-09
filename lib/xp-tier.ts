// Bronze/Silver/Gold/Platinum XP tiers — same thresholds as the Profile tab's
// LEVEL_TIERS (app/(tabs)/profile.tsx), used here for squad post filters
// (item 5): a player's or team's level, derived from profiles.xp / teams.xp.
// N4b-5c: the tiers are values ("Gold": squad posts save them); tierLabel
// shows one in the player's language, by the glossary's names.
import { t } from '@/lib/i18n';

/** Every tier the app names, in order, as ids (the streak badges add diamond and champion). */
const TIER_IDS = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'champion'] as const;
type TierId = (typeof TIER_IDS)[number];

const value = <T extends TierId>(id: T) => (id.charAt(0).toUpperCase() + id.slice(1)) as Capitalize<T>;

/** The tier values: "Bronze" … "Champion". */
export const TIER_NAMES = TIER_IDS.map(value);

export const XP_TIERS = [value('bronze'), value('silver'), value('gold'), value('platinum')] as const;
export type XpTier = (typeof XP_TIERS)[number];

const [BRONZE, SILVER, GOLD, PLATINUM] = XP_TIERS;

const TIER_THRESHOLDS: { name: XpTier; min: number }[] = [
  { name: BRONZE, min: 0 },
  { name: SILVER, min: 100 },
  { name: GOLD, min: 250 },
  { name: PLATINUM, min: 500 },
];

export function xpTier(xp: number): XpTier {
  return [...TIER_THRESHOLDS].reverse().find((tier) => xp >= tier.min)?.name ?? BRONZE;
}

/** S22 (b): a player's tier, or none when the server sent no xp (it holds xp
 *  back across a block, PR 301) or no row. Never shown as Bronze. */
export function xpTierOrNull(xp: number | null | undefined): XpTier | null {
  return xp == null ? null : xpTier(xp);
}

/** N4b-5c: "Gold" shown in the player's language («Χρυσό»); any other value as it is. */
export function tierLabel(tier: string): string {
  const id = tier.toLowerCase();
  return (TIER_IDS as readonly string[]).includes(id) && value(id as TierId) === tier ? t(`stats.teams.tiers.${id}`) : tier;
}
